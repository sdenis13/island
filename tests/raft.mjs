// Crafting, workbench, rafts on the water (drive, run aground, passengers, saved), torch, new islands.
// (Building a raft from its blueprint and carrying it: tests/blueprint.mjs.)
// Needs the game on :8787 (npm run preview) and Playwright.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.32&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
  // Helper: stand on the home island's shore facing open water, where a raft can be launched.
  await page.evaluate(() => {
    window.toShore = () => {
      const g = window.__game, home = g.gen.islands[0];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
        let d = 0; while (d < home.r * 2 && g.gen.height(home.x + dx * d, home.z + dz * d) > 0.3) d += 1;
        const x = home.x + dx * d, z = home.z + dz * d;
        g.player.pos.set(x, Math.max(g.gen.height(x, z), -1.4), z); g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = 0;
        g.player.setCamera(0); g.camera.updateMatrixWorld();
        if (window.floats()) { window.__step(1); return true; }
      }
      return false;
    };
    // a spot in front of us where a raft floats, and putting a finished one there
    window.floats = () => { const g = window.__game, c = g.camera.position, y = g.player.yaw; for (const d of [3.5, 5, 6.5]) { const x = c.x - Math.sin(y) * d, z = c.z - Math.cos(y) * d, f = g.vehicles.fit(x, z, y, c.y); if (!f.land && !f.why) return [x, 0, z]; } return null; };
    window.launch = () => { const p = window.floats(); if (p) window.__game.net.sendVeh({ op: 'add', v: { id: 'raft' + Math.floor(Math.random() * 1e6).toString().padStart(6, '0'), sail: false, p, yaw: window.__game.player.yaw, land: 0 } }); return !!p; };
  });
  return page;
}
const settle = async (page, ms = 300) => { await page.waitForTimeout(ms); await page.evaluate(() => window.__step(2)); };
const key = (page, code, shift) => page.evaluate(([c, s]) => { const g = window.__game; if (s) g.input.down.add('ShiftLeft'); g.input.pressedSet.add(c); window.__step(1); g.input.down.delete('ShiftLeft'); }, [code, shift]);

// ---------- offline: crafting ----------
const A = await open('autostart=offline');
await A.evaluate(() => { Object.assign(window.__game.inv, { fiber: 14, palm: 30, stone: 5, drift: 12 }); });
// craft through the menu's own buttons
const step1 = await A.evaluate(() => {
  const g = window.__game;
  g.toggleCraft(true);
  const btn = (id) => document.querySelector(`#craft [data-recipe="${id}"]`);
  for (let i = 0; i < 4; i++) btn('rope').click();
  const axeDisabledNoBench = btn('ironAxe').disabled, raftFree = !btn('raft').disabled;
  btn('torch').click();
  return { rope: g.inv.rope, fiber: g.inv.fiber, torch: g.inv.torch, axeDisabledNoBench, raftFree };
});
ok(step1.rope === 4 && step1.torch === 1 && step1.fiber === 0, `crafted 4 rope and a torch (rope ${step1.rope}, torch ${step1.torch}, fibre left ${step1.fiber})`);
ok(step1.axeDisabledNoBench && step1.raftFree, 'iron tools need a workbench nearby; a raft (a blueprint) doesn\'t');
// place a workbench
await A.evaluate(() => {
  const g = window.__game; document.querySelector('#craft [data-recipe="bench"]').click();
  const p = g.player.pos, x = p.x, z = p.z - 3;
  const c = g.camera.position; g.player.yaw = Math.atan2(-(x - c.x), -(z - c.z)); g.player.pitch = Math.atan2(g.gen.height(x, z) - c.y, Math.hypot(x - c.x, z - c.z));
  window.__step(2); g.input.mousePressed[0] = true; window.__step(1);
});
await settle(A);
const bench = await A.evaluate(() => { const g = window.__game; return { benches: [...g.build.pieces.values()].filter((p) => p.t === 'bench').length, near: g.nearBench(), palm: g.inv.palm, stone: g.inv.stone }; });
ok(bench.benches === 1 && bench.near && bench.palm === 28 && bench.stone === 2, `workbench placed and paid for (${JSON.stringify(bench)})`);
const tools = await A.evaluate(() => { const g = window.__game; Object.assign(g.inv, { iron: 4, hard: 2 }); g.toggleCraft(true); document.querySelector('#craft [data-recipe="ironAxe"]').click(); const o = { axe: g.inv.ironAxe, iron: g.inv.iron }; g.toggleCraft(false); return o; });
ok(tools.axe === 1 && tools.iron === 0, `an iron axe is made at the workbench (${JSON.stringify(tools)})`);

// a raft on the water
const launched = await A.evaluate(() => { window.toShore(); return window.launch(); });
await settle(A);
const vcount = await A.evaluate(() => ({ n: window.__game.vehicles.list.size }));
ok(launched && vcount.n === 1, `a raft on the water (${JSON.stringify(vcount)})`);

// board and paddle
await A.evaluate(() => { const g = window.__game, v = [...g.vehicles.list.values()][0]; g.player.pos.set(v.pos.x + 1.5, Math.max(-1.4, g.player.pos.y), v.pos.z); window.__step(1); });
await key(A, 'KeyE'); await settle(A);
const boarded = await A.evaluate(() => ({ ride: !!window.__game.ride, seat: window.__game.ride?.seat }));
ok(boarded.ride && boarded.seat === 0, `boarded the raft as the driver (${JSON.stringify(boarded)})`);
const drive = await A.evaluate(() => {
  const g = window.__game, v = g.ride.v, x0 = v.pos.x, z0 = v.pos.z;
  // (240 frames in one go: don't draw them, or the software renderer's backlog can run the test tab out of memory)
  const draw = g.renderer.render, post = g.post?.render; g.renderer.render = () => {}; if (g.post) g.post.render = () => {};
  g.input.down.add('KeyW'); window.__step(120); const top = v.speed; window.__step(120); g.input.down.delete('KeyW');
  g.renderer.render = draw; if (g.post) g.post.render = post;
  const moved = Math.hypot(v.pos.x - x0, v.pos.z - z0);
  const eye = g.camera.position, seat = g.vehicles.seatWorld(v, 0);
  return { moved, top, eyeOnRaft: Math.hypot(eye.x - seat.x, eye.z - seat.z) < 0.3 };
});
ok(drive.top > 3.5 && drive.moved > 5 && drive.eyeOnRaft, `paddled up to ${drive.top.toFixed(1)} m/s (${drive.moved.toFixed(1)} m) and the camera rides along`);
// run aground: steer straight at the home island and paddle for a long time
const aground = await A.evaluate(() => {
  const g = window.__game, v = g.ride.v, home = g.gen.islands[0];
  v.yaw = Math.atan2(-(home.x - v.pos.x), -(home.z - v.pos.z));
  for (let i = 0; i < 60 * 90; i++) g.vehicles.drive(v, 1 / 60, 1, 0); // 90 s of paddling, physics only
  window.__step(2);
  return { h: g.gen.height(v.pos.x, v.pos.z), d: Math.hypot(v.pos.x - home.x, v.pos.z - home.z) };
});
ok(aground.h < 0, `the raft stops at the shore instead of driving onto land (ground under it ${aground.h.toFixed(2)} m)`);
// (software-rendered test tabs get unstable after many frames, so continue in a fresh page)
await A.close();
const A2 = await open('autostart=offline&creative');
await A2.evaluate(() => {
  const g = window.__game;
  window.toShore();
  window.launch();
});
await settle(A2);
await A2.evaluate(() => { const g = window.__game, v = [...g.vehicles.list.values()][0]; g.player.pos.set(v.pos.x + 1.2, -1.4, v.pos.z); window.__step(1); });
await key(A2, 'KeyE'); await settle(A2);
await key(A2, 'KeyE'); await settle(A2);
const off = await A2.evaluate(() => ({ ride: !!window.__game.ride, seated: window.__game.player.seated }));
ok(!off.ride && !off.seated, 'got off the raft');
// torch
const torch = await A2.evaluate(() => { const g = window.__game; g.camp.torchLeft = 60000; /* lit at a fire earlier */ g.input.pressedSet.add('KeyL'); window.__step(2); return { on: g.torchOn, light: g.lights[0].intensity }; });
ok(torch.on && torch.light > 0, `torch lights up (${torch.light.toFixed(1)})`);
// pick the raft up and take it apart
await A2.evaluate(() => { const g = window.__game, v = [...g.vehicles.list.values()][0]; g.player.pos.set(v.pos.x + 1.5, g.player.pos.y, v.pos.z); window.__step(1); });
await key(A2, 'KeyE', true); await settle(A2);
const held = await A2.evaluate(() => { window.__step(12); return !!window.__game.bp.carry?.v; });
await key(A2, 'KeyX'); await settle(A2);
const picked = await A2.evaluate(() => ({ n: window.__game.vehicles.list.size, carry: !!window.__game.bp.carry }));
ok(held && picked.n === 0 && !picked.carry, `Shift+E picks the raft up, X takes it apart (${JSON.stringify(picked)})`);
// new islands exist with their resources
const isl = await A2.evaluate(() => {
  const g = window.__game, names = g.gen.islands.map((i) => i.name);
  const kindsAt = (name) => { const i = g.gen.islands.find((x) => x.name === name); g.veg.update(i.x, i.z); g.veg.update(i.x + 0.1, i.z + 20); return [...new Set(g.veg.nearItems.map((n) => n.kind))]; };
  return { names: [...new Set(names)], volcano: kindsAt('Volcano Island'), swamp: kindsAt('Mangrove Swamp'), wreck: kindsAt('Wreck Islets'), rocky: kindsAt('Rocky Isle') };
});
ok(['Mangrove Swamp', 'Coral Atoll', 'Volcano Island', 'Wreck Islets'].every((n) => isl.names.includes(n)), `new islands: ${isl.names.join(', ')}`);
ok(isl.volcano.includes('obsidian') && isl.swamp.includes('mangrove') && isl.wreck.includes('crate') && isl.rocky.includes('ore'),
  `resources: volcano ${isl.volcano}, swamp ${isl.swamp}, wreck ${isl.wreck}, rocky ${isl.rocky}`);
await A2.close();

// ---------- online: a friend rides along; the raft is saved ----------
const code = 'R' + Math.floor(Math.random() * 1e5);
const D = await open(`autostart=${code}&creative`, 'Driver');
const P = await open(`autostart=${code}&creative`, 'Passenger');
await D.evaluate(() => {
  const g = window.__game;
  window.toShore();
  window.launch();
});
await D.waitForTimeout(1200); await D.evaluate(() => window.__step(2)); await P.evaluate(() => window.__step(2));
const seenRaft = await P.evaluate(() => window.__game.vehicles.list.size);
ok(seenRaft === 1, 'the friend sees the launched raft');
await D.evaluate(() => { const g = window.__game, v = [...g.vehicles.list.values()][0]; g.player.pos.set(v.pos.x + 1.2, -1.4, v.pos.z); window.__step(1); });
await key(D, 'KeyE'); await D.waitForTimeout(400); await D.evaluate(() => window.__step(1));
await P.evaluate(() => { const g = window.__game, v = [...g.vehicles.list.values()][0]; g.player.pos.set(v.pos.x - 1.2, -1.4, v.pos.z); window.__step(1); });
await key(P, 'KeyE'); await P.waitForTimeout(400); await P.evaluate(() => window.__step(1));
const seats = await P.evaluate(() => ({ mine: window.__game.ride?.seat, seats: [...window.__game.vehicles.list.values()][0].seats.map((x) => !!x) }));
ok(seats.mine >= 1 && seats.seats[0], `driver in seat 0, friend boards as a passenger (seat ${seats.mine})`);
const before = await P.evaluate(() => window.__game.camera.position.toArray());
await D.evaluate(async () => { const g = window.__game; g.input.down.add('KeyW'); for (let i = 0; i < 30; i++) { window.__step(10); await new Promise((r) => setTimeout(r, 30)); } g.input.down.delete('KeyW'); });
await P.waitForTimeout(400); await P.evaluate(() => window.__step(30));
const after = await P.evaluate(() => window.__game.camera.position.toArray());
const movedP = Math.hypot(after[0] - before[0], after[2] - before[2]);
ok(movedP > 5, `the passenger travels with the raft (${movedP.toFixed(1)} m)`);
const parkPos = await D.evaluate(() => { const v = window.__game.ride.v; return [v.pos.x, v.pos.z]; });
await key(D, 'KeyE'); await key(P, 'KeyE'); await D.waitForTimeout(500);
await D.close(); await P.close(); await new Promise((r) => setTimeout(r, 800));
const L = await open(`autostart=${code}`, 'Later');
const saved = await L.evaluate(() => { const v = [...window.__game.vehicles.list.values()][0]; return v && [v.pos.x, v.pos.z]; });
ok(saved && Math.hypot(saved[0] - parkPos[0], saved[1] - parkPos[1]) < 1, `the raft is saved where it was left (${saved && saved.map((x) => x.toFixed(1))} vs ${parkPos.map((x) => x.toFixed(1))})`);
await browser.close();
