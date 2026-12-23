// Standing on a raft: climb aboard from the water (Space), stand and jump on the deck while it bobs, walk off the
// edge into the sea, ride along while it moves and turns (also when a friend paddles), bump into a sail raft's mast,
// walk onto one lying on the beach, sit down with E and stand up again on the deck. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.32&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
  await page.evaluate(() => {
    const g = window.__game;
    if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
    window.R = {
      // stand on the home island's shore facing open water where a raft floats; put a raft there
      shore() {
        const home = g.gen.islands[0];
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
          let d = 0; while (d < home.r * 2 && g.gen.height(home.x + dx * d, home.z + dz * d) > 0.3) d += 1;
          const x = home.x + dx * d, z = home.z + dz * d;
          g.player.pos.set(x, Math.max(g.gen.height(x, z), -1.4), z); g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = 0; g.player.setCamera(0);
          const c = g.camera.position, y = g.player.yaw;
          for (const dd of [6, 7.5, 9]) { const fx = c.x - Math.sin(y) * dd, fz = c.z - Math.cos(y) * dd, f = g.vehicles.fit(fx, fz, y, c.y); if (!f.land && !f.why) return { p: [fx, 0, fz], yaw: y }; }
        }
        return null;
      },
      add(spot, extra = {}) { const id = 'raft' + Math.floor(Math.random() * 1e6).toString().padStart(6, '0'); g.net.sendVeh({ op: 'add', v: { id, sail: false, p: spot.p, yaw: spot.yaw, land: 0, ...extra } }); return id; },
      raft: () => [...g.vehicles.list.values()].at(-1),
      local(v) { const dx = g.player.pos.x - v.mesh.position.x, dz = g.player.pos.z - v.mesh.position.z, c = Math.cos(v.yaw), s = Math.sin(v.yaw); return { x: dx * c - dz * s, z: dx * s + dz * c }; },
      key(c) { g.input.pressedSet.add(c); window.__step(1); },
      deckY(v) { return g.vehicles.deckUnder(v.mesh.position.x, v.mesh.position.z, v.mesh.position.y + 2, 4)?.y; },
    };
  });
  return page;
}
const A = await open('autostart=offline&creative');
const spot = await A.evaluate(() => { const s = R.shore(); if (s) R.add(s); return s; });
await A.waitForTimeout(300); await A.evaluate(() => window.__step(3));
ok(!!spot, 'a raft floats off the beach');

// ---------- climb aboard from the water ----------
const climb = await A.evaluate(() => {
  const g = window.__game, p = g.player, v = R.raft(), out = {};
  // in the water, a little off the raft's side
  const side = new THREE_Vec(v, 1.6, 0);
  p.pos.set(side.x, -1.45, side.z); p.vel.set(0, 0, 0); p.swimming = true; window.__step(30);
  out.swim = p.swimming; out.dist = Math.abs(R.local(v).x);
  R.key('Space');
  out.on = p.onRaft === v; out.swimAfter = p.swimming; out.dy = p.pos.y - R.deckY(v);
  window.__step(120); // stand there while it bobs
  out.still = p.onRaft === v && !p.swimming && Math.abs(p.pos.y - (R.deckY(v) ?? 99)) < 0.03;
  return out;
  function THREE_Vec(v, sx, sz) { const c = Math.cos(v.yaw), s = Math.sin(v.yaw); return { x: v.mesh.position.x + sx * c + sz * s, z: v.mesh.position.z - sx * s + sz * c }; }
});
ok(climb.swim && climb.on && !climb.swimAfter && Math.abs(climb.dy) < 0.02, `Space in the water next to the raft climbs aboard (${climb.dist.toFixed(2)} m from its middle line; on the deck: ${climb.on})`);
ok(climb.still, 'you stand on the deck for 2 s while it bobs, without sinking into it or falling off');

// ---------- jump, walk, walk off ----------
const jump = await A.evaluate(() => {
  const g = window.__game, p = g.player, v = R.raft();
  R.key('Space'); window.__step(8); const up = p.pos.y - R.deckY(v); window.__step(60);
  const back = p.onRaft === v && p.onGround;
  // walk along the deck to its other end and off it
  p.yaw = v.yaw; p.pitch = 0; const l0 = R.local(v);
  g.input.down.add('KeyW'); let maxOn = 0;
  for (let i = 0; i < 200 && !p.swimming; i++) { window.__step(1); if (p.onRaft === v) maxOn = Math.max(maxOn, -R.local(v).z); }
  g.input.down.delete('KeyW'); window.__step(30);
  return { up, back, walked: maxOn - (-l0.z), off: p.swimming && !p.onRaft };
});
ok(jump.up > 0.5 && jump.back, `you can jump on the deck (${jump.up.toFixed(2)} m up) and land back on it`);
ok(jump.walked > 1.2 && jump.off, `you walk along the deck (${jump.walked.toFixed(1)} m) and off its end into the sea`);

// ---------- ride along while it moves and turns ----------
const ride = await A.evaluate(() => {
  const g = window.__game, p = g.player, v = R.raft(), c = Math.cos(v.yaw), sn = Math.sin(v.yaw);
  p.pos.set(v.mesh.position.x - 1.6 * c, -1.45, v.mesh.position.z + 1.6 * sn); p.vel.set(0, 0, 0); window.__step(10); // back in the water by its other side
  R.key('Space'); window.__step(5);
  const on = p.onRaft === v, l0 = R.local(v), yaw0 = p.yaw - v.yaw, x0 = v.pos.x;
  for (let i = 0; i < 180; i++) { v.pos.x += 0.03; v.yaw += 0.006; window.__step(1); } // as if someone paddled and steered
  const l1 = R.local(v);
  return { on, still: p.onRaft === v, slide: Math.hypot(l1.x - l0.x, l1.z - l0.z), turned: Math.abs((p.yaw - v.yaw) - yaw0), moved: v.pos.x - x0 };
});
ok(ride.on && ride.still && ride.slide < 0.05 && ride.turned < 1e-3, `standing on it as it moves ${ride.moved.toFixed(1)} m and turns 62°, you move and turn with it (slid ${ride.slide.toFixed(3)} m)`);

// ---------- E sits down, E stands up on the deck ----------
await A.evaluate(() => R.key('KeyE')); await A.waitForTimeout(300); await A.evaluate(() => window.__step(2));
const sit = await A.evaluate(() => ({ ride: !!window.__game.ride, seat: window.__game.ride?.seat }));
await A.evaluate(() => R.key('KeyE')); await A.waitForTimeout(300); await A.evaluate(() => window.__step(20));
const stand = await A.evaluate(() => { const g = window.__game, v = R.raft(); return { ride: !!g.ride, on: g.player.onRaft === v, swim: g.player.swimming, dy: g.player.pos.y - R.deckY(v) }; });
ok(sit.ride && sit.seat === 0, `standing on it, E sits down (seat ${sit.seat})`);
ok(!stand.ride && stand.on && !stand.swim && Math.abs(stand.dy) < 0.03, 'E again stands you up on the deck, not in the sea');

// ---------- a sail raft's mast is solid ----------
const mast = await A.evaluate(async () => {
  const g = window.__game, p = g.player, v = R.raft();
  g.net.sendVeh({ op: 'add', v: { ...v.rec, id: 'raft' + Math.floor(Math.random() * 1e6).toString().padStart(6, '0'), p: [v.pos.x + 6, 0, v.pos.z + 6], sail: true } });
  await new Promise((r) => setTimeout(r, 200)); window.__step(3);
  const s = R.raft(); if (!s.sail) return null;
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), at = (lx, lz) => ({ x: s.mesh.position.x + lx * c + lz * sn, z: s.mesh.position.z - lx * sn + lz * c });
  const st = at(0, 0.8); p.pos.set(st.x, R.deckY(s) + 0.05, st.z); p.vel.set(0, 0, 0); p.yaw = s.yaw; window.__step(10);
  g.input.down.add('KeyW'); let min = 9; const m = at(0, -0.75);
  for (let i = 0; i < 60; i++) { window.__step(1); min = Math.min(min, Math.hypot(p.pos.x - m.x, p.pos.z - m.z)); }
  g.input.down.delete('KeyW');
  return { min, on: p.onRaft === s };
});
ok(mast && mast.min > 0.3 && mast.on, `you can't walk through a sail raft's mast (closest ${mast?.min.toFixed(2)} m)`);

// ---------- one lying on the beach: just walk onto it ----------
const land = await A.evaluate(async () => {
  const g = window.__game, p = g.player, home = g.gen.islands[0];
  let at = null;
  for (let r = 6; r < home.r * 0.6 && !at; r += 3) for (let a = 0; a < 6.28 && !at; a += 0.4) { const x = home.x + Math.cos(a) * r, z = home.z + Math.sin(a) * r, f = g.vehicles.fit(x, z, 0, g.gen.height(x, z) + 1.6); if (f.land && !f.why && !f.tilt) at = { x, z, y: f.y }; else if (f.land && !f.why && Math.abs(f.tilt.x) < 0.05 && Math.abs(f.tilt.z) < 0.05) at = { x, z, y: f.y }; }
  if (!at) return null;
  g.net.sendVeh({ op: 'add', v: { id: 'raft' + Math.floor(Math.random() * 1e6).toString().padStart(6, '0'), sail: false, p: [at.x, at.y, at.z], yaw: 0, land: 1 } });
  await new Promise((r) => setTimeout(r, 200)); window.__step(3);
  const v = R.raft();
  p.pos.set(at.x + 3, g.gen.height(at.x + 3, at.z) + 0.3, at.z); p.vel.set(0, 0, 0); p.yaw = Math.PI / 2; window.__step(30); // facing the raft (-x)
  g.input.down.add('KeyW'); for (let i = 0; i < 120 && p.onRaft !== v; i++) window.__step(1); g.input.down.delete('KeyW');
  window.__step(5);
  return { on: p.onRaft === v, h: R.deckY(v) - g.gen.height(at.x, at.z) };
});
ok(land && land.on, `a raft on the beach is walked onto, like a low step (${land?.h.toFixed(2)} m)`);

// ---------- online: a friend paddles while you stand on the raft ----------
const code = 'D' + Math.floor(Math.random() * 1e5);
const D = await open(`autostart=${code}&creative`, 'Driver');
const S = await open(`autostart=${code}&creative`, 'Stander');
await D.evaluate(() => { const s = R.shore(); R.add(s); });
await D.waitForTimeout(1200); await D.evaluate(() => window.__step(2)); await S.evaluate(() => window.__step(2));
await D.evaluate(() => { const g = window.__game, v = R.raft(); g.player.pos.set(v.pos.x + 1.2, -1.4, v.pos.z); window.__step(1); R.key('KeyE'); });
await D.waitForTimeout(400); await D.evaluate(() => window.__step(1));
const s0 = await S.evaluate(() => { const g = window.__game, v = R.raft(); g.player.pos.set(v.mesh.position.x, R.deckY(v) + 0.05, v.mesh.position.z - 0.9); g.player.vel.set(0, 0, 0); window.__step(10); return { on: g.player.onRaft === v, p: g.player.pos.toArray(), l: R.local(v) }; });
await D.evaluate(async () => { const g = window.__game; g.input.down.add('KeyW'); g.input.down.add('KeyA'); for (let i = 0; i < 30; i++) { window.__step(10); await new Promise((r) => setTimeout(r, 30)); } g.input.down.delete('KeyW'); g.input.down.delete('KeyA'); });
for (let i = 0; i < 20; i++) { await S.evaluate(() => window.__step(3)); await S.waitForTimeout(40); }
const s1 = await S.evaluate(() => { const g = window.__game, v = R.raft(); return { on: g.player.onRaft === v, p: g.player.pos.toArray(), l: R.local(v), swim: g.player.swimming }; });
const went = Math.hypot(s1.p[0] - s0.p[0], s1.p[2] - s0.p[2]), slid = Math.hypot(s1.l.x - s0.l.x, s1.l.z - s0.l.z);
ok(s0.on && s1.on && !s1.swim && went > 5 && slid < 0.3, `standing on a raft your friend paddles and steers, you travel with it (${went.toFixed(1)} m; slid ${slid.toFixed(2)} m on the deck)`);

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
