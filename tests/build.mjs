// Building test: place pieces through the real tool (aim + click), check snapping, standing on floors,
// walls blocking, breaking a piece with the axe (it drops its wood) and copying. Needs the game on :8787 (npm run preview).
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&creative&time=0.32&pos=-205,150,0');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

await page.evaluate(() => {
  const g = window.__game;
  window.T = {
    look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
    click(btn = 0) { window.__step(10); g.input.mousePressed[btn] = true; g.input.mouseDown[btn] = true; window.__step(1); g.input.mouseDown[btn] = false; },
    key(code) { g.input.pressedSet.add(code); window.__step(1); },
    last() { const a = [...g.build.pieces.values()].filter((pc) => pc.t !== 'pole'); /* not a floor's legs */ const p = a[a.length - 1]; return p && { id: p.id, t: p.t, l: p.l, p: p.p.toArray(), q: p.q.toArray() }; },
    count() { return g.build.pieces.size; },
  };
});
const r = (a) => a.map((x) => +x.toFixed(2));

// 1) a floor on the ground ahead
await page.evaluate(() => {
  const g = window.__game, p = g.player.pos;
  const x = Math.round(p.x) - 1, z = Math.round(p.z) - 5;
  T.key('Digit6'); g.tool.yaw = 0; g.tool.anchor.floor = 0; // corner anchor, no rotation
  T.look(x, g.gen.height(x, z), z); T.click();
});
const f1 = await page.evaluate(() => T.last());
ok(f1 && f1.t === 'floor', `floor placed on the ground ${f1 && JSON.stringify(r(f1.p))}`);

// 2) a second floor snapped to the first one's far edge (aim at the edge's middle)
const f2 = await page.evaluate((f1) => {
  const g = window.__game; g.tool.anchor.floor = 3; // side middle
  const [x, y, z] = f1.p; T.look(x + 3, y, z + 1.5); T.click();
}, f1).then(() => page.evaluate(() => T.last()));
ok(f2 && f2.id !== f1.id && Math.abs(f2.p[1] - f1.p[1]) < 0.01 && Math.abs(f2.p[0] - (f1.p[0] + 3)) < 0.01 && Math.abs(f2.p[2] - f1.p[2]) < 0.01,
  `second floor snapped flush beside the first ${f2 && JSON.stringify(r(f2.p))} vs ${JSON.stringify(r(f1.p))}`);

// 3) a wall standing on the first floor's front edge (bottom-middle anchor onto the edge's middle)
const w1 = await page.evaluate((f1) => {
  const g = window.__game; T.key('Digit7'); g.tool.yaw = 0; g.tool.anchor.wall = 0;
  const [x, y, z] = f1.p; T.look(x + 1.5, y, z); T.click();
}, f1).then(() => page.evaluate(() => T.last()));
ok(w1 && w1.t === 'wall' && Math.abs(w1.p[1] - f1.p[1]) < 0.01 && Math.abs(w1.p[0] - f1.p[0]) < 0.01 && Math.abs(w1.p[2] - f1.p[2]) < 0.01,
  `wall stands on the floor edge ${w1 && JSON.stringify(r(w1.p))}`);

// 4) a 3 m plank hinged from the top of the wall, tilted up 30 degrees
const pl = await page.evaluate((w1) => {
  const g = window.__game; T.key('Digit4'); g.tool.yaw = 90; g.tool.tilt = 30; g.tool.anchor.plank = 0; g.tool.len.plank = 3;
  const [x, y, z] = w1.p; T.look(x + 3, y + 3, z); T.click();
}, w1).then(() => page.evaluate(() => T.last()));
ok(pl && pl.t === 'plank' && Math.abs(pl.p[1] - (w1.p[1] + 3)) < 0.01 && Math.abs(pl.p[0] - (w1.p[0] + 3)) < 0.01, `plank joined to the wall's top corner at 30° ${pl && JSON.stringify(r(pl.p))}`);

// 5) stand on the floors
const stand = await page.evaluate((f2) => {
  const g = window.__game, p = g.player; p.pos.set(f2.p[0] + 1.5, f2.p[1] + 1.5, f2.p[2] + 1.5); p.vel.set(0, 0, 0);
  window.__step(60); return { y: p.pos.y, top: f2.p[1] + 0.05 };
}, f2);
ok(Math.abs(stand.y - stand.top) < 0.03, `player stands on the floor (feet ${stand.y.toFixed(3)}, floor top ${stand.top.toFixed(3)})`);

// 6) the wall blocks: walk from the floor towards -z into the wall (wall is along x at f1.z)
const blocked = await page.evaluate((f1) => {
  const g = window.__game, p = g.player; p.pos.set(f1.p[0] + 1.5, f1.p[1] + 0.06, f1.p[2] + 1.5); p.yaw = 0; p.vel.set(0, 0, 0);
  g.input.down.add('KeyW'); window.__step(90); g.input.down.delete('KeyW'); return p.pos.z;
}, f1);
ok(blocked > f1.p[2] + 0.3, `wall blocks walking (player z ${blocked.toFixed(2)}, wall at ${f1.p[2].toFixed(2)})`);

// 7) right click no longer takes pieces down; the axe breaks the plank, and its wood drops for anyone to pick up
const before = await page.evaluate(() => T.count());
const brk = await page.evaluate(async (pl) => {
  const g = window.__game, pc = g.build.pieces.get(pl.id);
  const mid = pc.p.clone().add(new pc.p.constructor(1.5, 0, 0).applyQuaternion(pc.q)); // middle of the 3 m plank
  T.key('Digit4'); g.player.fly = true; g.player.pos.set(mid.x + 2.2, mid.y - 1.2, mid.z); window.__step(1);
  T.look(mid.x, mid.y, mid.z); T.click(2);
  const afterRight = g.build.pieces.size;
  T.key('Digit2'); T.look(mid.x, mid.y, mid.z);
  const hint = document.getElementById('target-hint').textContent;
  let hits = 0;
  for (let i = 0; i < 10 && g.build.pieces.has(pl.id); i++) { g.axeCooldown = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; hits++; await new Promise((r) => setTimeout(r, 30)); window.__step(1); }
  await new Promise((r) => setTimeout(r, 100)); window.__step(1);
  const drop = [...g.drops.list.values()].pop();
  return { afterRight, hint, hits, gone: !g.build.pieces.has(pl.id), drop: drop && { items: drop.items, y: drop.p.y } };
}, pl);
const after = await page.evaluate(() => T.count());
ok(brk.afterRight === before && brk.gone && after === before - 1 && /break the plank/.test(brk.hint), `right click leaves it; ${brk.hits} axe hits break the plank ("${brk.hint}")`);
ok(brk.drop && brk.drop.items.palm >= 1, `the broken plank drops its wood on the ground (${JSON.stringify(brk.drop)})`);
const pick = await page.evaluate(async () => {
  const g = window.__game, d = [...g.drops.list.values()].pop(), palm0 = g.inv.palm;
  g.player.fly = false; g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); g.player.vel.set(0, 0, 0); window.__step(3);
  await new Promise((r) => setTimeout(r, 100)); window.__step(2);
  return { palm0, palm: g.inv.palm, left: g.drops.list.size };
});
ok(pick.palm > pick.palm0 && pick.left === 0, `walking over it picks it up (palm ${pick.palm0} -> ${pick.palm})`);
const copied = await page.evaluate((w1) => { const g = window.__game; T.key('Digit4'); g.player.pos.set(w1.p[0] + 1.5, w1.p[1] + 0.1, w1.p[2] + 2.5); g.player.vel.set(0, 0, 0); window.__step(2); T.look(w1.p[0] + 1.5, w1.p[1] + 1.5, w1.p[2]); T.click(1); return { type: g.tool.type, slot: g.slot }; }, w1);
ok(copied.type === 'wall' && copied.slot === 6, `middle click copied the wall (${JSON.stringify(copied)})`);

// screenshot of a small hut: more walls + roof triangles
await page.evaluate((f1) => {
  const g = window.__game, [x, y, z] = f1.p;
  const add = (t, l, px, py, pz, yaw, tilt = 0) => { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = tilt; g.tool.twist = 0; const q = g.tool.orientation(); g.tool.plan = { t, l, m: g.tool.material, pos: new g.camera.position.constructor(px, py, pz), q, attach: [] }; g.net.sendBuild({ op: 'add', pc: g.tool.newRecord() }); };
  add('wall', 6, x, y, z + 3, 0); add('wall', 3, x, y, z, -90); add('beam', 3, x + 6, y, z, 0, 90); add('beam', 3, x + 6, y, z + 3, 0, 90);
  g.tool.material = 'drift'; add('triangle', 3, x, y + 3, z, -90); add('beam', 6, x, y + 3, z + 1.5, 0);
  g.tool.material = 'dark'; add('floor', 6, x, y + 3, z, 0, 30); add('plank', 3, x + 6, y, z + 3.2, 0, 15);
  add('stairs', 1.5, x + 6, y, z - 1.5, 0); add('floor', 3, x + 9, y + 3, z - 1.5, 0);
}, f1);
await page.evaluate((f1) => { const g = window.__game; g.selectSlot(0); g.player.fly = false; g.player.pos.set(f1.p[0] + 10, f1.p[1], f1.p[2] + 10); window.__step(2); T.look(f1.p[0] + 4, f1.p[1] + 1.8, f1.p[2] + 1); window.__step(3); }, f1);
await page.waitForTimeout(500); await page.evaluate(() => window.__step(2));
await page.screenshot({ path: 'tests/out/build.png' });
console.log('stats', JSON.stringify(await page.evaluate(() => window.__game.stats())));
await browser.close();
