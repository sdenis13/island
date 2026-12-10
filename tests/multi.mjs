// Multiplayer test: two players join the same world, A digs and places soil, B must see the edits and A's avatar.
// Then everyone leaves, a third player joins later and must receive the saved edits.
// Needs the game on :8787 (npm run preview) and Playwright (PW env = path to its index.mjs if not installed locally).
const { chromium } = await import(process.env.PW || 'playwright');
const code = 'T' + Math.floor(Math.random() * 1e5);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
async function join(name) {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.3&autostart=${code}&name=${name}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  return page;
}
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

const A = await join('Alice');
const B = await join('Bob');
// A digs a 2x2x2 pit and builds a soil pillar a few metres away
const dug = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos;
  const bx = Math.round(p.x) + 4, bz = Math.round(p.z), h = Math.floor(g.gen.height(bx, bz));
  for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) g.editCell([bx + dx, h - dy, bz + dz], false);
  const sh = Math.round(g.gen.height(bx, bz + 4));
  for (let i = 1; i <= 3; i++) g.editCell([bx, sh + i, bz + 4], true);
  return { bx, bz, h, sh };
});
// A builds a floor, a wall and a plank, then removes the plank
const built = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos, x = Math.round(p.x) - 3, z = Math.round(p.z) + 3, y = g.gen.height(x, z) + 0.05;
  const ids = [];
  const add = (t, l, px, py, pz, yaw) => { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m: 'wood', pos: new p.constructor(px, py, pz), q: g.tool.orientation(), attach: [] }; const rec = g.tool.newRecord(); ids.push(rec.id); g.net.sendBuild({ op: 'add', pc: rec }); };
  add('floor', 2, x, y, z, 0); add('wall', 2, x, y, z, 0); add('plank', 3, x, y + 2, z, 0);
  return ids;
});
await A.waitForTimeout(800);
await A.evaluate((ids) => window.__game.net.sendBuild({ op: 'del', id: ids[2] }), built);
await A.evaluate(() => window.__step(15));
await B.waitForTimeout(1500);
await B.evaluate(() => window.__step(15));
await A.evaluate(() => window.__step(5));
await B.waitForTimeout(500);
await B.evaluate(() => window.__step(5));
const seen = await B.evaluate((d) => {
  const t = window.__game.terrain;
  return { pit: t.sample(d.bx, d.h, d.bz), pillar: t.sample(d.bx, d.sh + 3, d.bz + 4), edits: t.edits.size, avatars: [...window.__game.avatars.list.values()].map((a) => [a.name, a.root.visible]) };
}, dug);
ok(seen.pit === -127, `B sees A's dug cell (density ${seen.pit})`);
ok(seen.pillar === 127, `B sees A's soil pillar (density ${seen.pillar})`);
ok(seen.avatars.some(([n, v]) => n === 'Alice' && v), `B sees Alice's avatar ${JSON.stringify(seen.avatars)}`);
const piecesB = await B.evaluate((ids) => ids.map((id) => window.__game.build.pieces.has(id)), built);
ok(piecesB[0] && piecesB[1] && !piecesB[2], `B sees A's floor and wall, and the removed plank is gone (${piecesB})`);
const editsA = await A.evaluate(() => window.__game.terrain.edits.size);
ok(editsA === seen.edits, `same number of edits on both (${editsA} / ${seen.edits})`);
await B.evaluate(() => { const g = window.__game; g.player.yaw = Math.PI / 2; g.player.pitch = -0.25; window.__step(3); });
await B.screenshot({ path: 'tests/out/multi-b.png' });
await A.close(); await B.close();

// Persistence: a new player joins after everyone left
await new Promise((r) => setTimeout(r, 1000));
const C = await join('Cara');
const saved = await C.evaluate((d) => { const t = window.__game.terrain; return { pit: t.sample(d.bx, d.h - 1, d.bz + 1), pillar: t.sample(d.bx, d.sh + 2, d.bz + 4), edits: t.edits.size }; }, dug);
ok(saved.pit === -127 && saved.pillar === 127, `edits were saved and loaded by a later player (${saved.edits} samples)`);
ok(saved.edits === editsA, `saved world matches (${saved.edits} / ${editsA})`);
const piecesC = await C.evaluate((ids) => ids.map((id) => window.__game.build.pieces.has(id)), built);
ok(piecesC[0] && piecesC[1] && !piecesC[2], `building was saved: later player gets the floor and wall, not the removed plank (${piecesC})`);
if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
await browser.close();
