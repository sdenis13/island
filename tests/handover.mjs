// Robustness: the host leaves with a bird in the air and a maiden about, and the guest takes over the creatures
// cleanly (a flying bird used to crash the new host). Then the server is fed bad messages and must ignore them.
// Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
async function open(q, name) {
  const page = await browser.newPage({ viewport: { width: 500, height: 300 } });
  page.on('pageerror', (e) => errs.push(name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text().slice(0, 160)); });
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${q}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(1200);
  return page;
}
const code = 'HO' + Math.floor(Math.random() * 1e5);
const A = await open(`autostart=${code}&time=0.3`, 'Host');
const B = await open(`autostart=${code}&time=0.3`, 'Guest');
await A.evaluate(() => {
  const g = window.__game, p = g.player.pos;
  g.mobs.make('hb1', 'pigeon', p.x + 3, g.gen.height(p.x + 3, p.z), p.z); g.mobs.make('hc1', 'crawler', p.x + 12, g.gen.height(p.x + 12, p.z), p.z);
  for (let i = 0; i < 20; i++) window.__step(1);
});
for (let i = 0; i < 6; i++) { await A.evaluate(() => window.__step(4)); await B.evaluate(() => window.__step(4)); await A.waitForTimeout(100); }
const before = await B.evaluate(() => ({ host: window.__game.net.isHost, mobs: [...window.__game.mobs.list.values()].map((m) => m.type + (m.fly ? '*' : '')).join(',') }));
await A.close();
await B.waitForTimeout(2500);
for (let i = 0; i < 30; i++) await B.evaluate(() => window.__step(3));
const after = await B.evaluate(() => ({ host: window.__game.net.isHost, mobs: [...window.__game.mobs.list.values()].map((m) => m.type + (m.fly ? '*' : '')).join(',') }));
ok(!before.host && after.host && /pigeon/.test(after.mobs) && !errs.length, `the guest becomes host and runs the creatures, flying bird included (${before.mobs} → ${after.mobs})`);

// fuzz: bad messages straight down the socket; the server must ignore them and stay up
const fuzz = await B.evaluate(async () => {
  const g = window.__game, ws = g.net.ws, send = (o) => ws.send(typeof o === 'string' ? o : JSON.stringify(o));
  const p = g.player.pos;
  g.inv.palm = 20; g.inv.rope = 2;
  const V = g.camera.position.constructor, t = 'chest';
  g.tool.type = t; g.tool.len[t] = 1; g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0;
  g.tool.plan = { t, l: 1, m: 'wood', pos: new V(p.x + 2, g.gen.height(p.x + 2, p.z), p.z), q: g.tool.orientation(), attach: ['t'] };
  const rec = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: rec });
  await new Promise((r) => setTimeout(r, 600));
  const id = rec.id;
  const placed = g.build.pieces.has(id);
  const bad = [
    'not json', '{"t":"build"}', { t: 'build', op: 'chest', id, k: 'palm', n: 1.5 }, { t: 'build', op: 'chest', id, k: 'palm', n: -1 },
    { t: 'build', op: 'chest', id, k: '__proto__', n: 5 }, { t: 'build', op: 'chest', id, k: 'palm', n: 1e9 }, { t: 'build', op: 'chest', id: 'nope', k: 'palm', n: 1 },
    { t: 'build', op: 'chest', id, k: 'constructor', n: 2 }, { t: 'build', op: 'fire', id, f: Date.now() + 1000 }, { t: 'build', op: 'fire', id, f: 'x' },
    { t: 'build', op: 'collect', id }, { t: 'build', op: 'collect' }, { t: 'build', op: 'del', id: { x: 1 } },
    { t: 'brew', ending: 'evil' }, { t: 'save', inv: { palm: -5, __proto__: 3, spearObs: 1e12 }, p: [NaN, 1, 2], story: { found: ['x'.repeat(5000)], pol: { a: 'b' } }, skills: { fire: 1e9, fish: 'x' } },
    { t: 'gather', id: 'zz' }, { t: 'plant', op: 'add' }, { t: 'p', p: [1e30, 0, 0] },
  ];
  for (const b of bad) send(b);
  await new Promise((r) => setTimeout(r, 1200));
  // still alive? a good put still works
  g.net.sendBuild({ op: 'chest', id, k: 'palm', n: 3 });
  await new Promise((r) => setTimeout(r, 800));
  return { placed, open: ws.readyState, items: g.build.pieces.get(id)?.rec.items, palm: g.inv.palm };
});
ok(fuzz.placed && fuzz.open === 1 && fuzz.items?.palm === 3 && fuzz.palm === 17, `bad messages are ignored and the connection stays up (${JSON.stringify(fuzz)})`);
// does a fresh join still work, and what got saved for Guest?
const C = await open(`autostart=${code}&time=0.3`, 'Guest');
const rj = await C.evaluate(() => ({ hp: window.__game.hp, skills: window.__game.skills, pos: window.__game.player.pos.toArray() }));
ok(rj.hp > 0 && rj.hp <= 100 && rj.skills.fire <= 10 && rj.pos.every(Number.isFinite), `a garbage save is cleaned up by the server (${JSON.stringify(rj.skills)}, hp ${rj.hp})`);
ok(!errs.length, `no page errors ${[...new Set(errs)].join(' | ')}`);
await browser.close();
