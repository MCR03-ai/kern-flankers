// kern-flankers v2 — battle.training Armor (Season 3). Written by Claude (AI) for Moritz (moritzr).
// Draft: 2 MBT + 2 scouts. Ideas: BFS distance fields (no getting stuck), contact memory,
// focus fire on one target, MBTs halt to shoot (no move dispersion), face front armor,
// retreat when hurt, keep the pack together, check friendly-fire lanes, go home for ammo.
const FP = 65536, FULL = 4096;
let R, M, side, W, H, pass, objFields = [], homeField, spawn, enemySpawn, mem = {}, lastSay = -99;

const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const ang = (ax, ay, bx, by) => Math.round(Math.atan2(by - ay, bx - ax) / (2 * Math.PI) * FULL) & (FULL - 1);
const adiff = (a, b) => { let d = (b - a) & (FULL - 1); return d > FULL / 2 ? d - FULL : d; };
const clamp = v => Math.max(-FP, Math.min(FP, Math.round(v)));

function bfs(tx, ty) {
  const f = new Int32Array(W * H).fill(1e9), q = new Int32Array(W * H);
  let h = 0, t = 0;
  const s = ty * W + tx;
  if (s < 0 || s >= W * H) return f;
  f[s] = 0; q[t++] = s;
  while (h < t) {
    const i = q[h++], x = i % W, y = (i - x) / W, d = f[i] + 1;
    if (x > 0 && pass[i - 1] && f[i - 1] > d) { f[i - 1] = d; q[t++] = i - 1; }
    if (x < W - 1 && pass[i + 1] && f[i + 1] > d) { f[i + 1] = d; q[t++] = i + 1; }
    if (y > 0 && pass[i - W] && f[i - W] > d) { f[i - W] = d; q[t++] = i - W; }
    if (y < H - 1 && pass[i + W] && f[i + W] > d) { f[i + W] = d; q[t++] = i + W; }
  }
  return f;
}
// next waypoint: walk the field downhill a few steps from the unit's tile
function stepOn(field, x, y) {
  let tx = Math.floor(x / FP), ty = Math.floor(y / FP);
  for (let k = 0; k < 3; k++) {
    const i = ty * W + tx; let best = field[i], bx = tx, by = ty;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const v = field[ny * W + nx]; if (v < best) { best = v; bx = nx; by = ny; }
    }
    if (bx === tx && by === ty) break; tx = bx; ty = by;
  }
  return [tx * FP + FP / 2, ty * FP + FP / 2];
}
function drive(u, spec, gx, gy, thr) {
  const want = ang(u.x, u.y, gx, gy), d = adiff(u.heading, want);
  const o = { steer: clamp(d / spec.turnRate * FP), throttle: Math.round((Math.abs(d) > 700 ? 0.15 : thr) * FP) };
  if (u.blocked) { o.throttle = -FP; o.steer = FP; }
  return o;
}
function goTo(u, spec, field, gx, gy, thr = 1) {
  if (dist(u.x, u.y, gx, gy) < 1.5 * FP) return { throttle: 0 };
  const [wx, wy] = field ? stepOn(field, u.x, u.y) : [gx, gy];
  return drive(u, spec, wx, wy, thr);
}
// a friendly hull in the firing lane?
function laneBlocked(u, tx, ty, mine) {
  const vx = tx - u.x, vy = ty - u.y, L2 = vx * vx + vy * vy || 1;
  for (const f of mine) {
    if (f.id === u.id || !f.alive || f.kind === "drone") continue;
    const t = ((f.x - u.x) * vx + (f.y - u.y) * vy) / L2;
    if (t <= 0 || t >= 1) continue;
    if (dist(u.x + vx * t, u.y + vy * t, f.x, f.y) < 1.6 * FP) return true;
  }
  return false;
}

globalThis.controller = {
  draft(h) {
    const d = h.draft; if (!d) return undefined;
    const pick = ["mbt", "mbt", "scout", "scout"];
    return pick.reduce((c, k) => c + (d.costs[k] ?? 99), 0) <= d.budget ? pick : undefined;
  },
  hello(h) {
    R = h.rules; M = h.map; side = h.side; W = M.width; H = M.height;
    pass = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) pass[i] = (R.terrainSpeed[M.terrain[i]] ?? 0) > 0 ? 1 : 0;
    objFields = (h.objectives || []).map(o => bfs(Math.floor(o.x / FP), Math.floor(o.y / FP)));
    spawn = M.spawns[side]; enemySpawn = M.spawns[1 - side];
    homeField = bfs(spawn[0], spawn[1]);
    mem = {};
  },
  tick(o) {
    const out = [], t = o.tick, alive = o.units.filter(u => u.alive);
    // contact memory (4 s)
    for (const c of o.contacts) mem[c.id] = { ...c, seen: t };
    for (const k in mem) if (t - mem[k].seen > 80) delete mem[k];
    const enemies = Object.values(mem);
    const mbts = alive.filter(u => u.kind === "mbt"), scouts = alive.filter(u => u.kind === "scout");
    const core = mbts.length ? mbts : alive;
    let cx = 0, cy = 0; for (const u of core) { cx += u.x; cy += u.y; } cx /= core.length || 1; cy /= core.length || 1;

    // focus target: fresh contacts first, then low hp, near the pack; MBTs before scouts
    let focus = null, fs = -1e18;
    for (const e of enemies) {
      const fresh = t - e.seen < 2 ? 1 : 0.4, kindW = e.kind === "drone" ? 0.3 : e.kind === "mbt" ? 1.2 : 1;
      const s = fresh * kindW * (1.5 - e.hpFrac / FP) * 1e6 - dist(cx, cy, e.x, e.y);
      if (s > fs) { fs = s; focus = e; }
    }
    // objective choice: unlocked, weighted, near pack, not already safely ours
    const objs = o.objectives || [];
    const open = (ob) => ob.weight < 3 || t >= (R.centreOpensAt ?? 0) - 100;
    const objScore = (ob, x, y, i) => (open(ob) ? ob.weight : 0.3) / (8 + (objFields[i] ? objFields[i][Math.floor(y / FP) * W + Math.floor(x / FP)] : dist(x, y, ob.x, ob.y) / FP));
    let main = -1, ms = -1;
    objs.forEach((ob, i) => { const s = objScore(ob, cx, cy, i); if (s > ms) { ms = s; main = i; } });

    const scoutTargets = [];
    objs.forEach((ob, i) => { if (i !== main) scoutTargets.push(i); });

    for (const u of alive) {
      const spec = R.units[u.kind], gun = spec.gun, ord = { id: u.id };
      const hp = u.hp / u.maxHp;
      let mv = null;
      // nearest threat to me
      let near = null, nd = Infinity;
      for (const e of enemies) { const d = dist(u.x, u.y, e.x, e.y); if (d < nd) { nd = d; near = e; } }
      const tgt = focus && dist(u.x, u.y, focus.x, focus.y) <= gun.maxRange * 1.05 ? focus : near;
      const td = tgt ? dist(u.x, u.y, tgt.x, tgt.y) : Infinity;

      if (o.canMove) {
        if (u.kind === "mbt") {
          if (u.ammo === 0) mv = goTo(u, spec, homeField, spawn[0] * FP, spawn[1] * FP);
          else if (hp < 0.3 && near && nd < gun.maxRange) {
            // back off, keeping the front towards the enemy
            const away = ang(near.x, near.y, u.x, u.y), d = adiff(u.heading, (away + FULL / 2) & (FULL - 1));
            mv = { throttle: -FP, steer: clamp(d / spec.turnRate * FP) };
          } else if (tgt && td < gun.maxRange * 0.9) {
            // halt and fight: turn the hull front to the target, stop for an accurate shot
            const d = adiff(u.heading, ang(u.x, u.y, tgt.x, tgt.y));
            mv = { throttle: 0, steer: Math.abs(d) > 400 ? clamp(d / spec.turnRate * FP) : 0 };
          } else {
            const mate = mbts.find(m => m.id !== u.id);
            if (mate && dist(u.x, u.y, mate.x, mate.y) > 8 * FP && u.id > mate.id) mv = goTo(u, spec, null, mate.x, mate.y);
            else if (main >= 0) {
              const ob = objs[main], i = main;
              mv = goTo(u, spec, objFields[i], ob.x, ob.y, tgt ? 0.6 : 1);
            } else mv = goTo(u, spec, null, W * FP / 2, H * FP / 2);
          }
        } else if (u.kind === "scout") {
          const si = scouts.indexOf(u);
          const enemyMbtNear = enemies.some(e => e.kind === "mbt" && dist(u.x, u.y, e.x, e.y) < 22 * FP);
          if ((hp < 0.45 || enemyMbtNear) && mbts.length) {
            // fall back behind the MBTs (towards own spawn side of the pack)
            const bx = cx + (spawn[0] * FP - cx) * 0.15, by = cy + (spawn[1] * FP - cy) * 0.15;
            mv = goTo(u, spec, null, bx, by);
            if (tgt && td < gun.maxRange && dist(u.x, u.y, bx, by) < 3 * FP) mv = { throttle: 0, steer: clamp(adiff(u.heading, ang(u.x, u.y, tgt.x, tgt.y)) / spec.turnRate * FP) };
          } else {
            const pick = scoutTargets.length ? scoutTargets[si % scoutTargets.length] : main;
            if (pick >= 0) { const ob = objs[pick]; mv = goTo(u, spec, objFields[pick], ob.x, ob.y); }
            // scouts' gun rides the hull: when a weak target is in range, face it and stop
            if (tgt && td < gun.maxRange * 0.9 && tgt.kind !== "mbt") mv = { throttle: 0, steer: clamp(adiff(u.heading, ang(u.x, u.y, tgt.x, tgt.y)) / spec.turnRate * FP) };
          }
        } else if (main >= 0) { const ob = objs[main]; mv = goTo(u, spec, objFields[main], ob.x, ob.y); }
        // dodge artillery
        for (const inc of o.incoming || []) if (dist(u.x, u.y, inc.x, inc.y) < 3.5 * FP) {
          mv = drive(u, spec, u.x * 2 - inc.x, u.y * 2 - inc.y, 1); break;
        }
        if (mv) Object.assign(ord, mv);
      }
      // weapons
      if (tgt && gun.mode === "direct") {
        // lead moving targets a little
        const tt = td / (gun.shellSpeed || FP);
        const rad = tgt.heading / FULL * 2 * Math.PI, lx = Math.round(tgt.x + Math.cos(rad) * tgt.speed * tt), ly = Math.round(tgt.y + Math.sin(rad) * tgt.speed * tt);
        ord.aimAt = [lx, ly];
        const aimed = Math.abs(adiff(u.turret, ang(u.x, u.y, lx, ly))) <= gun.aimTolerance;
        const fresh = t - tgt.seen < 2;
        const steady = u.kind !== "mbt" || Math.abs(u.speed) < FP / 60 || td < 10 * FP;
        if (u.reload === 0 && aimed && fresh && steady && td <= gun.maxRange && u.ammo !== 0 && !laneBlocked(u, lx, ly, alive)) ord.fire = true;
      }
      out.push(ord);
    }
    const res = { units: out };
    if (t - lastSay > 400 && focus) { res.say = "v2: focus " + focus.kind; lastSay = t; }
    return res;
  },
};
