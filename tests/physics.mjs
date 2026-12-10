// Physics test: walk uphill, get blocked by a placed soil wall, jump up a 1 m step. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.3&pos=-200,150,0');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const walk = (frames, key = 'KeyW') => page.evaluate(([n, k]) => { const g = window.__game; g.input.down.add(k); window.__step(n); g.input.down.delete(k); const p = g.player.pos; return { x: p.x, y: p.y, z: p.z, ground: g.gen.height(p.x, p.z), onGround: g.player.onGround }; }, [frames, key]);

// 1) walk on natural ground: feet should follow the terrain
let s = await walk(120);
ok(Math.abs(s.y - s.ground) < 0.35 && s.onGround, `feet follow the ground while walking (y ${s.y.toFixed(2)}, terrain ${s.ground.toFixed(2)})`);

// 2) build a 3-high soil wall 2 m ahead, walk into it
const wall = await page.evaluate(() => {
  const g = window.__game, p = g.player; p.yaw = 0; // facing -Z
  const z = Math.round(p.pos.z) - 3, x0 = Math.round(p.pos.x);
  const out = [];
  for (let dx = -2; dx <= 2; dx++) { const x = x0 + dx, h = Math.round(g.gen.height(x, z)); for (let i = 0; i < 3; i++) g.editCell([x, h + i, z], true); out.push(h); }
  return { z, top: Math.max(...out) + 2 };
});
await page.waitForTimeout(1500); await page.evaluate(() => window.__step(2));
s = await walk(150);
ok(s.z > wall.z + 0.5, `soil wall blocks the player (player z ${s.z.toFixed(2)}, wall at ${wall.z})`);

// 3) dig the wall down to a 1 m step and jump onto it
await page.evaluate((w) => {
  const g = window.__game, x0 = Math.round(g.player.pos.x);
  for (let dx = -2; dx <= 2; dx++) for (let y = w.top; y >= w.top - 1; y--) if (g.terrain.solid(x0 + dx, y, w.z)) g.editCell([x0 + dx, y, w.z], false);
}, wall);
await page.waitForTimeout(1500); await page.evaluate(() => window.__step(2));
const jumped = await page.evaluate(() => {
  const g = window.__game; g.input.down.add('KeyW');
  for (let i = 0; i < 90; i++) { if (i % 30 === 0) g.input.pressedSet.add('Space'); window.__step(1); }
  g.input.down.delete('KeyW'); return { y: g.player.pos.y, z: g.player.pos.z };
});
ok(jumped.z < wall.z - 0.3, `jumped over the 1 m step (player z ${jumped.z.toFixed(2)}, step at ${wall.z})`);
await browser.close();
