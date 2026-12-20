// Creatures among buildings: conch maidens keep their whole body out of walls, go round a house and in through an open
// door or up the stairs, prowl round a closed one instead of pushing at it, can't be carried through a wall by a slow
// frame, get out when something is built on top of them, and don't strike through walls. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.86&creative');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(async () => {
  const g = window.__game, b = g.build, V = g.camera.position.constructor, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
  // the flattest spot on the home island with room for a house and a walk round it
  const isl = g.gen.islands[0]; let S = null;
  for (let i = Math.floor((isl.x - isl.r) / 3); i < (isl.x + isl.r) / 3; i++) for (let j = Math.floor((isl.z - isl.r) / 3); j < (isl.z + isl.r) / 3; j++) {
    let lo = 1e9, hi = -1e9; for (let a = 0; a <= 8; a++) for (let c = 0; c <= 8; c++) { const h = g.gen.height((i + a) * 3, (j + c) * 3); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (lo > 1.5 && (!S || hi - lo < S.s)) S = { x: i * 3, z: j * 3, s: hi - lo };
  }
  const X = S.x + 9, Z = S.z + 9; let Y = -99; for (let i = -1; i <= 3; i++) for (let k = -1; k <= 3; k++) Y = Math.max(Y, g.gen.height(X + i * 3, Z + k * 3)); Y += 0.1;
  g.player.pos.set(X + 3, Y + 1, Z + 3); for (let i = 0; i < 200 && !g.terrain.isLoaded(X, Z); i++) { window.__step(1); await wait(30); } await wait(300); window.__step(2);
  g.mobs.spawnAround = () => {};
  let seed = 7; window.setSeed = (v) => { seed = v; }; g.mobs.rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const id = () => Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
  window.H = {
    X, Y, Z, V, wait,
    add(t, x, y, z, yaw = 0, l = g.tool.len[t], extra = {}) { const q = new g.camera.quaternion.constructor().setFromAxisAngle(new V(0, 1, 0), yaw * Math.PI / 180), k = id(); g.net.sendBuild({ op: 'add', pc: { id: k, t, m: 'wood', l, p: [x, y, z], q: q.toArray(), a: [], ...extra } }); return k; },
    wall(t, ax, i, k, y = Y) { return ax === 'x' ? H.add(t, X + i * 3, y, Z + k * 3) : H.add(t, X + k * 3, y, Z + i * 3, -90); },
    floors(y = Y) { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) H.add('floor', X + i * 3, y - 0.05, Z + j * 3); },
    // a 6 m x 6 m house; pick(axis, i, k) may name another piece than a wall for a spot (null: leave it out)
    house(pick = () => 'wall', y = Y) { H.floors(y); for (let i = 0; i < 2; i++) for (const [ax, k] of [['x', 0], ['x', 2], ['z', 0], ['z', 2]]) { const t = pick(ax, i, k); if (t) H.wall(t, ax, i, k, y); } },
    async clear() { for (const k of [...b.pieces.keys()]) b.remove(k); g.mobs.clear(); g.hp = 100; g.dead = false; window.__step(1); },
    async built() { await wait(60); window.__step(1); g.mobs.clear(); },
    me(x, y, z) { g.player.pos.set(x, y, z); },
    ring(n = 8, r = 12, type = 'crawler') { return Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283, x = X + 3 + Math.cos(a) * r, z = Z + 3 + Math.sin(a) * r; return g.mobs.make('t' + i, type, x, g.gen.height(x, z), z); }); },
    // run the creatures; collect how long each spends with its body in a wall, and standing still while not resting, striking or with you
    async sim(ms, seconds, hz = 60, night = 1) {
      const st = { inWall: 0, still: 0, n: 0, hits: 0, through: 0, inside: new Set() }, hist = ms.map(() => []), me = g.player.pos;
      for (let f = 0; f < seconds * hz; f++) {
        for (const e of g.mobs.simulate(1 / hz, [{ id: g.net.id, pos: me, alive: true, ride: false }], [], night, g.net.id)) if (e.to) { st.hits++; const o = new V(e.from[0], me.y + 1.4, e.from[1]), d = new V(me.x - o.x, 0, me.z - o.z), L = d.length(); if (b.raycast(o, d.normalize(), L)) st.through++; }
        if (f % Math.round(hz / 5)) continue;
        ms.forEach((m, i) => {
          if (!g.mobs.list.has(m.id)) return;
          st.n++;
          for (const pid of b.near(m.pos.x - 1, m.pos.z - 1, m.pos.x + 1, m.pos.z + 1)) { const pc = b.pieces.get(pid); if (pc.t === 'stairs' || pc.t === 'floor') continue; let hit = false; for (const h of [0.8, 1.2, 1.7]) for (let k = 0; k < 8; k++) if (b.pointInside(m.pos.x + Math.cos(k * 0.785) * 0.4, m.pos.y + h, m.pos.z + Math.sin(k * 0.785) * 0.4, 0, [pid])) hit = true; if (hit) { st.inWall++; break; } }
          if (m.pos.x > X + 0.2 && m.pos.x < X + 5.8 && m.pos.z > Z + 0.2 && m.pos.z < Z + 5.8) st.inside.add(m.id);
          const q = hist[i]; q.push([m.pos.x, m.pos.z]); if (q.length > 20) q.shift();
          const near = Math.hypot(m.pos.x - me.x, m.pos.z - me.z) < 2.4 && Math.abs(m.pos.y - me.y) < 1.6;
          if (q.length === 20 && !near && m.wind <= 0 && Math.max(...q.map((p) => Math.hypot(p[0] - m.pos.x, p[1] - m.pos.z))) < 0.3) st.still++; // 4 s on one spot
        });
        if (f % hz === 0) await wait(0);
      }
      return { inWall: st.inWall / Math.max(1, st.n), still: st.still / Math.max(1, st.n), hits: st.hits, through: st.through, inside: st.inside.size, with: ms.filter((m) => g.mobs.list.has(m.id) && Math.hypot(m.pos.x - me.x, m.pos.z - me.z) < 2.4 && Math.abs(m.pos.y - me.y) < 1.6).length };
    },
  };
});
const pct = (v) => `${(v * 100).toFixed(1)}%`;

const closed = await page.evaluate(async () => { await H.clear(); H.house(); await H.built(); H.me(H.X + 3, H.Y, H.Z + 3); return H.sim(H.ring(), 40); });
ok(closed.inWall === 0 && closed.inside === 0, `round a closed house no maiden's body goes into a wall (${pct(closed.inWall)} of the time), and none gets in`);
ok(closed.still < 0.02, `they prowl round it instead of standing stuck against a wall (${pct(closed.still)} of the time on one spot)`);
const slow = await page.evaluate(async () => { const ms = H.ring(); for (const m of ms) m.id; return H.sim(ms, 40, 20); });
ok(slow.inside === 0 && slow.hits === 0, `at 20 frames a second they can't slip through the walls either (${slow.inside} inside, ${slow.hits} strikes)`);

const doors = [];
for (const seed of [7, 222, 3333]) doors.push(await page.evaluate(async (seed) => { const g = window.__game; setSeed(seed); await H.clear(); H.house((a, i, k) => (a === 'x' && i === 0 && k === 2 ? 'doorway' : 'wall')); const d = H.add('door', H.X + 0.875, H.Y, H.Z + 6, 0, 1.25); await H.built(); H.me(H.X + 4.2, H.Y, H.Z + 1.6); const ms = H.ring(); const shut = await H.sim(ms, 15); g.net.sendBuild({ op: 'toggle', id: d }); await H.wait(50); const open = await H.sim(ms, 35); return { shut, open }; }, seed));
ok(doors.every((d) => d.shut.inside === 0 && d.open.inside >= 5 && d.open.hits > 0), `a shut door keeps them out; open it and they find the way in (${doors.map((d) => `${d.shut.inside}, then ${d.open.inside}`).join(' / ')} of 8 inside)`);
ok(doors.every((d) => d.open.inWall === 0 && d.open.still < 0.02), `…without sticking in the doorway or behind the open door (in a wall ${doors.map((d) => pct(d.open.inWall)).join(', ')}; stuck ${doors.map((d) => pct(d.open.still)).join(', ')})`);

const up = await page.evaluate(async () => { await H.clear(); H.floors(); H.house((a, i, k) => (a === 'z' && i === 0 && k === 0 ? 'doorway' : 'wall'), H.Y + 3); for (let i = 0; i < 2; i++) for (const [ax, k] of [['x', 0], ['x', 2], ['z', 0], ['z', 2]]) H.wall('wall', ax, i, k); H.add('stairs', H.X - 3, H.Y, H.Z + 0.75, 0); await H.built(); H.me(H.X + 4.5, H.Y + 3.02, H.Z + 4.5); return H.sim(H.ring(), 45); });
ok(up.with >= 2 && up.inWall === 0, `they climb the stairs to you on the upper floor (${up.with} of 8 reached you)`);

const past = await page.evaluate(async () => { await H.clear(); H.house(); await H.built(); H.me(H.X + 3, H.Y, H.Z + 9.5); const g = window.__game; g.player.pos.y = g.gen.height(H.X + 3, H.Z + 9.5); return H.sim(H.ring(), 25); });
ok(past.with >= 6 && past.still < 0.02, `a house between you and them: they walk round it (${past.with} of 8 reached you)`);

const strike = await page.evaluate(async () => { await H.clear(); H.house(); await H.built(); H.me(H.X + 3, H.Y, H.Z + 0.45); return H.sim(H.ring(), 30); });
ok(strike.hits === 0, `standing right behind a wall you can't be struck through it (${strike.hits} strikes)`);

const dropped = await page.evaluate(async () => { // a wall and a chest built on top of them, a door swung into one
  const g = window.__game; await H.clear(); H.me(H.X + 30, H.Y, H.Z + 30);
  const m1 = g.mobs.make('w1', 'crawler', H.X + 1.5, g.gen.height(H.X + 1.5, H.Z), H.Z), m2 = g.mobs.make('w2', 'crawler', H.X + 8, g.gen.height(H.X + 8, H.Z + 3), H.Z + 3);
  H.add('wall', H.X, H.Y - 0.3, H.Z); H.add('bench', H.X + 8, g.gen.height(H.X + 8, H.Z + 3), H.Z + 3, 0, 1); await H.wait(50);
  const r = await H.sim([m1, m2], 3); const walk = [m1, m2].map((m) => m.pos.clone()); await H.sim([m1, m2], 6); return { ...r, moved: [m1, m2].map((m, i) => m.pos.distanceTo(walk[i])) };
});
ok(dropped.inWall < 0.08 && dropped.moved.every((d) => d > 0.5), `something built on top of one pushes it out, and it walks on (${dropped.moved.map((d) => d.toFixed(1)).join(', ')} m)`);

const dawn = await page.evaluate(async () => { const g = window.__game; await H.clear(); H.house(); await H.built(); H.me(H.X + 30, H.Y, H.Z + 30); const m = g.mobs.make('in', 'crawler', H.X + 3, H.Y, H.Z + 3); await H.sim([m], 30, 60, 0); return { gone: !g.mobs.list.has('in') }; });
ok(dawn.gone, 'one shut in a house at dawn is gone soon after, instead of pushing at the wall all day');

const boar = await page.evaluate(async () => { await H.clear(); H.house((a, i, k) => (a === 'x' && i === 0 && k === 2 ? null : 'wall')); await H.built(); H.me(H.X + 3, H.Y, H.Z + 3); const g = window.__game; const ms = [0, 1, 2].map((i) => g.mobs.make('b' + i, 'boar', H.X - 2.5, g.gen.height(H.X - 2.5, H.Z + i * 2), H.Z + i * 2)); return H.sim(ms, 12, 20); });
ok(boar.inWall === 0 && boar.through === 0, `a charging boar doesn't go through walls at a low frame rate (in a wall ${pct(boar.inWall)})`);

const raid = await page.evaluate(async () => { const g = window.__game; await H.clear(); H.house(); await H.built(); H.me(H.X + 3, H.Y, H.Z + 3); const n0 = g.build.pieces.size, w = [...g.build.pieces.values()].find((p) => p.t === 'wall'), ms = H.ring(5); for (const m of ms) m.raid = { piece: w.id, player: g.net.id }; const iv = setInterval(() => g.flushPieceDamage(), 5); const r = await H.sim(ms, 45); clearInterval(iv); g.flushPieceDamage(); await H.wait(50); return { ...r, lost: n0 - g.build.pieces.size }; });
ok(raid.lost > 0 && raid.hits > 0, `raiders still smash their way in (${raid.lost} pieces broken)`);
const cost = await page.evaluate(async () => { const g = window.__game; await H.clear(); H.house(); await H.built(); H.me(H.X + 3, H.Y, H.Z + 3); const ms = H.ring(12); const t = performance.now(); for (let i = 0; i < 1200; i++) g.mobs.simulate(1 / 60, [{ id: g.net.id, pos: g.player.pos, alive: true, ride: false }], [], 1, g.net.id); void ms; return (performance.now() - t) / 1200; });
ok(cost < 3, `twelve of them round a closed house cost ${cost.toFixed(2)} ms a frame`);
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
