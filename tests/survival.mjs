// Support, collapse, gathering, costs and the plank-on-floor fix (offline), then saving (online).
// Needs the game on :8787 (npm run preview) and Playwright.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.32&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.T = {
      put(t, l, x, y, z, yaw = 0, tilt = 0, m = 'wood') { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = tilt; g.tool.twist = 0; g.tool.material = m; g.tool.plan = { t, l, m, pos: new V(x, y, z), q: g.tool.orientation(), attach: [] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
      click(btn = 0) { window.__step(30); g.input.mousePressed[btn] = true; g.input.mouseDown[btn] = true; window.__step(1); g.input.mouseDown[btn] = false; },
    };
  });
  return page;
}

// ---------- offline ----------
const A = await open('autostart=offline&pos=-205,150,0');
// 1) cantilever: a 4 m post (an upright beam), then floors reaching out from its top. Each floor loses support.
const ids = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos, x = Math.round(p.x) + 2, z = Math.round(p.z) - 1, y = g.gen.height(x, z) - 0.1;
  const out = { pole: T.put('beam', 4, x, y, z, 0, 90), floors: [] };
  for (let i = 0; i < 3; i++) out.floors.push(T.put('floor', 3, x + i * 3, y + 4, z));
  out.x = x; out.y = y + 4; out.z = z;
  return out;
});
const sup = await A.evaluate((ids) => {
  const g = window.__game, b = g.build;
  const q = g.tool.orientation();
  return { pole: b.pieces.get(ids.pole).support, floors: ids.floors.map((id) => +b.pieces.get(id).support.toFixed(2)),
    fourth: +b.previewSupport('floor', 'wood', 3, new g.camera.position.constructor(ids.x + 9, ids.y, ids.z), q).toFixed(2) };
}, ids);
ok(sup.pole === 1 && sup.floors[0] > sup.floors[1] && sup.floors[1] > sup.floors[2] && sup.floors[2] > 0, `support drops along the overhang: post ${sup.pole}, floors ${sup.floors}`);
ok(sup.fourth <= 0, `a 4th floor further out would not hold (support ${sup.fourth})`);
// 2) remove the post -> the floors fall
await A.evaluate((ids) => window.__game.net.sendBuild({ op: 'del', id: ids.pole }), ids);
await A.waitForTimeout(300);
await A.evaluate(() => window.__step(2));
const left = await A.evaluate((ids) => ids.floors.filter((id) => window.__game.build.pieces.has(id)).length, ids);
ok(left === 0, `removing the post brings the floors down (${left} left)`);

// 3) a floor on the ground, then dig the ground out from under it -> it falls
const f = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos, x = Math.round(p.x) - 7, z = Math.round(p.z) + 2, y = g.gen.height(x + 1.5, z + 1.5) + 0.05;
  return { id: T.put('floor', 3, x, y, z), x, z };
});
await A.waitForTimeout(200);
const before = await A.evaluate((f) => window.__game.build.pieces.get(f.id).grounded, f);
await A.evaluate((f) => {
  const g = window.__game;
  for (let dx = -1; dx <= 4; dx++) for (let dz = -1; dz <= 4; dz++) {
    const x = f.x + dx, z = f.z + dz, top = Math.ceil(g.gen.height(x, z)) + 1;
    for (let y = top; y >= top - 3; y--) if (g.terrain.solid(x, y, z)) g.editCell([x, y, z], false);
  }
}, f);
await A.waitForTimeout(500); await A.evaluate(() => window.__step(2));
const gone = await A.evaluate((f) => !window.__game.build.pieces.has(f.id), f);
ok(before && gone, `floor resting on the ground falls when the ground under it is dug away (grounded before: ${before})`);

// 4) plank snapped to the middle of a floor lies on top of it (not inside)
const onTop = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos, x = Math.round(p.x) - 2, z = Math.round(p.z) - 7, y = g.gen.height(x + 1.5, z + 1.5) + 0.05;
  const id = T.put('floor', 3, x, y, z); window.__fl = { id, x, y, z };
});
await A.waitForTimeout(200);
const plank = await A.evaluate(() => {
  const g = window.__game, f = window.__fl;
  g.input.pressedSet.add('Digit4'); window.__step(1); g.tool.yaw = 0; g.tool.anchor.plank = 1;
  g.player.fly = true; g.player.pos.set(f.x + 1.5, f.y + 1.5, f.z + 5); window.__step(1);
  T.look(f.x + 1.5, f.y + 0.05, f.z + 1.5); // the floor's centre point
  const pl = g.tool.plan; g.player.fly = false;
  return { y: pl.pos.y, floorTop: f.y + 0.05, snapped: pl.snapped };
});
ok(plank.snapped && Math.abs(plank.y - (plank.floorTop + 0.05)) < 0.01, `plank on a floor's centre rests on top (plank core ${plank.y.toFixed(3)}, floor top ${plank.floorTop.toFixed(3)})`);

// 5) costs: no palm wood -> can't build in palm wood; chop a palm -> 16 palm wood fall to the ground; pick them up and you can
const cost1 = await A.evaluate(() => {
  const g = window.__game; g.inv.palm = 0; g.inv.drift = 0;
  g.input.pressedSet.add('Digit6'); window.__step(1); g.tool.material = 'wood';
  T.look(g.player.pos.x, g.player.pos.y, g.player.pos.z - 3);
  return { valid: g.tool.plan.valid, why: g.tool.plan.why };
});
ok(!cost1.valid && /Needs (1 palm wood \(you|\d+ palm wood \((a leg|\d legs) included\))/.test(cost1.why), `building needs wood ("${cost1.why}")`);
const palm = await A.evaluate(() => {
  const g = window.__game, p = g.player.pos;
  g.veg.update(p.x + 50, p.z); g.veg.update(p.x, p.z); // force a rebuild of the nearby list
  const palms = g.veg.nearItems.filter((it) => it.kind === 'palm').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  const it = palms[0];
  g.input.pressedSet.add('Digit2'); window.__step(1);
  g.player.fly = true; g.player.pos.set(it.x + 2, it.y, it.z); window.__step(1);
  for (let i = 0; i < 4; i++) { T.look(it.x, it.y + 1.2, it.z); T.click(0); }
  return { id: it.id };
});
await A.waitForTimeout(300); await A.evaluate(() => window.__step(2));
const after = await A.evaluate(async (palm) => {
  const g = window.__game, d = [...g.drops.list.values()].pop(), r = { held: g.inv.palm, drop: d?.items, cut: g.veg.cut.has(palm.id), visible: g.veg.nearItems.some((i) => i.id === palm.id) };
  if (d) { g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); window.__step(2); await new Promise((res) => setTimeout(res, 100)); window.__step(2); }
  r.palm = g.inv.palm;
  return r;
}, palm);
ok(after.held === 0 && after.drop?.palm === 16 && after.palm === 16 && after.cut && !after.visible, `chopping a palm drops 16 palm wood (picked up by walking over them) and the palm disappears (${JSON.stringify(after)})`);
const cost2 = await A.evaluate(() => { const g = window.__game; g.player.fly = false; g.input.pressedSet.add('Digit6'); window.__step(1); T.look(g.player.pos.x, g.player.pos.y - 1, g.player.pos.z - 4); return { valid: g.tool.plan.valid, why: g.tool.plan.why }; });
ok(cost2.valid || !/Needs \d/.test(cost2.why), `with 16 palm wood a floor can be built (${cost2.why || 'valid'})`);
await A.close();

// ---------- online: saving ----------
const code = 'S' + Math.floor(Math.random() * 1e5);
let B = await open(`autostart=${code}&name=Saver`);
const savedState = await B.evaluate(() => {
  const g = window.__game; g.player.pos.x += 7; g.player.pos.z -= 3; window.__step(30);
  g.inv.palm = 17; g.inv.stone = 5; g.saveNow(true);
  return { x: g.player.pos.x, z: g.player.pos.z };
});
await B.waitForTimeout(600); await B.close(); await new Promise((r) => setTimeout(r, 800));
B = await open(`autostart=${code}&name=saver`);
const restored = await B.evaluate(() => ({ x: window.__game.player.pos.x, z: window.__game.player.pos.z, inv: window.__game.inv }));
ok(Math.abs(restored.x - savedState.x) < 0.1 && Math.abs(restored.z - savedState.z) < 0.1 && restored.inv.palm === 17 && restored.inv.stone === 5,
  `position and inventory are restored when you come back (${restored.x.toFixed(1)},${restored.z.toFixed(1)} palm ${restored.inv.palm})`);
// a palm cut in this world stays cut for others
const cutId = await B.evaluate(() => { const g = window.__game, it = g.veg.nearItems.find((i) => i.kind === 'palm'); g.net.sendGather(it.id); return it.id; });
await B.waitForTimeout(500);
const C = await open(`autostart=${code}&name=Other`);
const seen = await C.evaluate((id) => window.__game.veg.cut.has(id), cutId);
ok(seen, 'a tree cut by one player is gone for a player who joins later');
await browser.close();
