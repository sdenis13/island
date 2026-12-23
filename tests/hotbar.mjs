// The hotbar: 1 hand, 2 axe, 3 spear, 4 rod, 5-8 building, 9 eat, 0 drink. The hand picks things up, opens, uses and
// fills blueprints with a left click, and does the crafting; eating and drinking are apart. Also: where cloth comes
// from. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const { RECIPES } = await import(new URL('../src/crafting.js', import.meta.url));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const page = await browser.newPage({ viewport: { width: 1024, height: 600 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&time=0.35&autostart=offline');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(() => {
  const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
  window.H = {
    wait,
    async go(x, z) { g.player.pos.set(x, g.gen.height(x, z) + 0.5, z); g.player.vel.set(0, 0, 0); for (let i = 0; i < 300; i++) { window.__step(1); if (i > 3 && g.terrain.isLoaded(x, z) && !g.terrain.busyCount) break; await wait(15); } g.player.pos.y = g.terrain.groundAt(x, 60, z, 90) ?? g.player.pos.y; window.__step(2); },
    look(x, y, z) { g.player.setCamera(0); const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); g.player.setCamera(0); g.camera.updateMatrixWorld(); },
    key(c) { g.input.pressedSet.add(c); window.__step(1); },
    async click(hold = 1) { window.__step(30); g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); for (let i = 1; i < hold; i++) { window.__step(1); if (i % 10 === 0) await wait(5); } g.input.mouseDown[0] = false; await wait(40); window.__step(2); },
    slots: () => [...document.querySelectorAll('#hotbar .slot')],
    active: () => H.slots().findIndex((s) => s.classList.contains('active')),
    // the nearest item of a kind, seen from 2 m away
    async find(kind, isl = null, ok = () => true) { const I = isl || g.gen.islands[0]; let best = null; const R = Math.ceil(I.r / 32) + 1, C0 = Math.floor(I.x / 32), C1 = Math.floor(I.z / 32); for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const it of g.veg.items(C0 + a, C1 + b)) if (it.kind === kind && it.y > 0.3 && ok(it) && !g.veg.cut.has(it.id)) { const d = Math.hypot(it.x - g.player.pos.x, it.z - g.player.pos.z); if (!best || d < best.d) best = { it, d }; } return best?.it; },
    async face(it, d = 1.9, y = 0.2) { for (let k = 0; k < 8; k++) { const a = k * 0.785; await H.go(it.x + Math.cos(a) * d, it.z + Math.sin(a) * d); H.look(it.x, it.y + y, it.z); window.__step(1); const h = g.veg.pick(g.camera.position, g.player.lookDir(), 3.4); if (h?.item.id === it.id) return true; } return false; },
  };
});
const bar = await page.evaluate(() => {
  const g = window.__game, out = { start: H.active(), labels: H.slots().map((s) => s.childNodes[0].textContent + s.childNodes[1].textContent), held: [] };
  for (let i = 1; i <= 8; i++) { if (i > 1) H.key(`Digit${i}`); out.held.push([H.active() + 1, g.slotName()].join(' ')); } H.key('Digit1'); window.__step(1); out.hand = g.handMesh.visible;
  const r = document.getElementById('hotbar').getBoundingClientRect(), b = document.getElementById('bars').getBoundingClientRect(); out.clear = r.left > b.right && r.right <= innerWidth; return out;
});
ok(bar.labels.join(' ') === '1Hand 2Axe 3Spear 4Rod 5Floor 6Wall 7Stairs 8Roof 9Eat 0Drink', `the hotbar reads ${bar.labels.join(' ')}`);
ok(bar.start === 0 && bar.hand && bar.held.join() === '1 hand,2 axe,3 spear,4 rod,5 floor,6 wall,7 stairs,8 roof', `you start with your hand, and the keys pick ${bar.held.join(', ')}`);
ok(bar.clear, 'at 1024 x 600 it fits beside the bars');

// ---------- the hand ----------
const hand = await page.evaluate(async () => {
  const g = window.__game, out = {}; H.key('Digit2'); H.key('Digit1'); for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  const d = await H.find('drift'); out.sawDrift = await H.face(d, 1.8, 0.1); window.__step(1); out.driftHint = document.getElementById('target-hint').textContent; await H.click(); out.drift = g.inv.drift;
  const b = await H.find('bush'); await H.face(b, 2.1, 0.5); await H.click(); for (const x of [...g.drops.list.values()]) { g.player.pos.set(x.p.x, x.p.y + 0.2, x.p.z); window.__step(2); } await H.wait(60); window.__step(2); out.fiber = g.inv.fiber;
  const p = await H.find('palm', null, (it) => !g.veg.nutsOn(it).length); await H.face(p, 1.9, 1.2); window.__step(1); out.palmHint = document.getElementById('target-hint').textContent; await H.click(40); out.palmStands = !g.veg.cut.has(p.id); out.palmToast = document.getElementById('toast').textContent;
  const n = await H.find('palm', null, (it) => g.veg.nutsOn(it).length > 0); if (n) { await H.face(n, 1.9, 1.2); window.__step(1); out.nutHint = document.getElementById('target-hint').textContent; const k = g.veg.nutsOn(n).length; await H.click(); out.nuts = k - g.veg.nutsOn(n).length; }
  return out;
});
ok(hand.sawDrift && hand.drift === 2 && /pick up driftwood/.test(hand.driftHint), `the hand picks up driftwood ("${hand.driftHint}", +${hand.drift})`);
ok(hand.fiber === 2, `…and fibre from a bush (+${hand.fiber})`);
ok(hand.palmStands && /axe \(2\)/.test(hand.palmHint), `a palm needs the axe, and it says so ("${hand.palmHint}" / "${hand.palmToast}")`);
ok(hand.nuts > 0 && /Left click or E: shake/.test(hand.nutHint), `a click shakes coconuts down ("${hand.nutHint}")`);

const craft = await page.evaluate(async () => {
  const g = window.__game, out = {}; Object.assign(g.inv, { palm: 20, stone: 20, rope: 6, fiber: 20 }); await H.go(g.player.pos.x, g.player.pos.z);
  H.key('Digit1'); out.open = g.craftMenu.open; if (g.craftMenu.open) g.toggleCraft(false); // 1 again: crafting
  H.key('Digit3'); g.toggleCraft(true); document.querySelector('#craft [data-recipe="chest"]').click(); window.__step(2); out.slot = H.active(); out.placing = g.placing;
  const f = g.player.lookDir(), x = g.player.pos.x + 2.2, z = g.player.pos.z; void f; H.look(x, g.gen.height(x, z), z); await H.click(); const c = [...g.build.pieces.values()].find((p) => p.t === 'chest'); out.chest = !!c; out.after = [H.active(), g.slotName()].join();
  if (c) { H.look(c.center.x, c.center.y, c.center.z); window.__step(1); await H.click(); out.opened = g.camp.chestId === c.id; g.camp.closeChest(); }
  // a raft blueprint: hold the button to add materials
  g.toggleCraft(true); document.querySelector('#craft [data-recipe="raft"]').click(); window.__step(15); const x2 = g.player.pos.x - 4, z2 = g.player.pos.z; H.look(x2, g.gen.height(x2, z2), z2); await H.click(); const v = [...g.vehicles.list.values()][0]; out.raft = !!v;
  if (v) { H.look(v.pos.x, v.pos.y, v.pos.z); window.__step(1); await H.click(120); const w = [...g.vehicles.list.values()][0]; out.done = !w.rec.bp; }
  return out;
});
ok(craft.open, '1 again opens crafting');
ok(craft.slot === 0 && craft.placing === 'chest' && craft.chest && craft.after === '0,hand', 'something you craft and place goes down by hand, whatever you held');
ok(craft.opened, 'a click opens the chest');
ok(craft.raft && craft.done, 'holding the button fills a blueprint');

// ---------- eating and drinking ----------
const meal = await page.evaluate(() => {
  const g = window.__game, b = g.body, out = {}; for (const k of Object.keys(g.inv)) g.inv[k] = 0; Object.assign(g.inv, { banana: 2, coconut: 2, freshwater: 1 }); g.hp = 100; window.__step(1);
  out.labels = [8, 9].map((i) => H.slots()[i].querySelector('em').textContent);
  g.food = 50; b.water = 50; H.key('Digit9'); out.ate = [g.inv.banana, g.inv.coconut, g.inv.freshwater, Math.round(g.food), Math.round(b.water)];
  H.key('Digit0'); out.drank = [g.inv.banana, g.inv.coconut, g.inv.freshwater, Math.round(g.food), Math.round(b.water)];
  out.slot = H.active(); const n = g.inv.banana + g.inv.coconut; H.key('KeyF'); out.f = n === g.inv.banana + g.inv.coconut;
  g.food = 100; b.water = 100; H.key('Digit9'); out.full = document.getElementById('toast').textContent; H.key('Digit0'); out.notThirsty = document.getElementById('toast').textContent;
  g.food = 30; b.water = 40; g.inv.banana = 0; g.inv.coconut = 0; H.key('Digit9'); out.noFood = document.getElementById('toast').textContent; H.key('Digit0'); out.noDrink = document.getElementById('toast').textContent; window.__step(1); out.empty = [8, 9].map((i) => H.slots()[i].querySelector('em').textContent);
  g.inv.tea = 1; g.poison = { t: 9, dps: 1 }; b.water = 100; H.key('Digit0'); out.cured = !g.poison && g.inv.tea === 0; return out;
});
ok(meal.ate.join() === '1,2,1,62,50', `9 eats a banana and touches nothing you drink (${meal.ate})`);
ok(meal.drank[0] === 1 && meal.drank[4] > 75 && meal.slot === 0 && meal.f, `0 drinks, and you keep holding what you held; F doesn't eat (it heals now) (${meal.drank})`);
ok(/Banana 2/.test(meal.labels[0]) && /2|1/.test(meal.labels[1]) && meal.empty.join() === 'nothing,nothing', `the slots show what you'd have (${meal.labels.join(' / ')}; then ${meal.empty.join(' / ')})`);
ok(/full/.test(meal.full) && /not thirsty/.test(meal.notThirsty) && /No food/.test(meal.noFood) && /Nothing to drink/.test(meal.noDrink), `and say why when you can't ("${meal.noFood}" / "${meal.noDrink}")`);
ok(meal.cured, 'tea on 0 cures venom');

// ---------- cloth ----------
const cloth = await page.evaluate(async () => {
  const g = window.__game, w = g.gen.islands.filter((i) => i.type === 'wreck'), out = {}; g.inv.cloth = 0; g.inv.iron = 0; let c = null; for (const i of w) c ||= await H.find('crate', i); if (!c) return out;
  H.key('Digit1'); out.saw = await H.face(c, 1.8, 0.3); await H.click(40); out.byHand = g.veg.cut.has(c.id); H.key('Digit2'); H.look(c.x, c.y + 0.3, c.z); await H.click(60); out.broken = g.veg.cut.has(c.id);
  for (const x of [...g.drops.list.values()]) { g.player.pos.set(x.p.x, x.p.y + 0.2, x.p.z); window.__step(2); } await H.wait(60); window.__step(2); out.cloth = g.inv.cloth; out.iron = g.inv.iron; return out;
});
ok(!RECIPES.some((r) => r.gives?.cloth), 'cloth has no recipe');
ok(cloth.saw && !cloth.byHand && cloth.broken && cloth.cloth === 2 && cloth.iron === 1, `a salvage crate on the Wreck Islets, broken with the axe, gives it (${JSON.stringify(cloth)})`);
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
