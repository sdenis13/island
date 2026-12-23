// The inventory (I) and the Helper (H): the resource list is gone from the top left of the screen; I opens a panel
// with everything you carry, grouped, with what each thing is for, and a click uses food, drinks and medicine; what
// you pick up shows for a moment above the hotbar; H opens the book (Mara's diary, field notes, quest log), F heals.
// The panels close each other, and the texts all name the new keys. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const { INV_GROUPS } = await import(new URL('../src/inventory.js', import.meta.url));
const { ITEMS } = await import(new URL('../src/crafting.js', import.meta.url));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];

// every item in exactly one group
const all = INV_GROUPS.flatMap(([, keys]) => keys);
const missing = Object.keys(ITEMS).filter((k) => !all.includes(k)), twice = all.filter((k, i) => all.indexOf(k) !== i), unknown = all.filter((k) => !ITEMS[k]);
ok(!missing.length && !twice.length && !unknown.length, `every one of the ${Object.keys(ITEMS).length} items is in exactly one of the ${INV_GROUPS.length} groups (missing ${missing}, twice ${twice}, unknown ${unknown})`);

const page = await browser.newPage({ viewport: { width: 1024, height: 600 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&time=0.35&autostart=offline');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(() => {
  const g = window.__game;
  if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
  window.H = {
    key(c) { g.input.pressedSet.add(c); window.__step(1); },
    vis: (id) => !document.getElementById(id).classList.contains('hidden'),
    tiles: () => Object.fromEntries([...document.querySelectorAll('#inv .inv-item')].map((b) => [b.dataset.item, b.querySelector('b').textContent])),
    info: () => document.querySelector('#inv .inv-info').textContent,
    picks: () => [...document.querySelectorAll('#pickups .pick')].map((p) => p.textContent),
    async go(x, z) { g.player.pos.set(x, g.gen.height(x, z) + 0.5, z); g.player.vel.set(0, 0, 0); for (let i = 0; i < 300; i++) { window.__step(1); if (i > 3 && g.terrain.isLoaded(x, z) && !g.terrain.busyCount) break; await new Promise((r) => setTimeout(r, 15)); } },
  };
});

// ---------- nothing at the top left any more ----------
const corner = await page.evaluate(() => {
  window.__step(5);
  const hits = [...document.querySelectorAll('#hud *')].filter((e) => {
    const r = e.getBoundingClientRect(), st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.opacity !== '0' && e.textContent.trim() && r.left < innerWidth * 0.3 && r.top < innerHeight * 0.4;
  }).map((e) => e.id || e.className);
  return { gone: !document.getElementById('inventory'), hits };
});
ok(corner.gone && !corner.hits.length, `the top-left resource list is gone and nothing else sits there (${corner.hits.join(', ') || 'empty'})`);

// ---------- I opens the inventory ----------
const inv = await page.evaluate(() => {
  const g = window.__game;
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  Object.assign(g.inv, { drift: 12, palm: 3, rope: 2, fishCooked: 1, banana: 2, coconut: 1, freshwater: 1, bandage: 1, salve: 1, torch: 1, seedTree: 2, specGhost: 1 });
  window.__step(2);
  H.key('KeyI');
  const r = document.querySelector('#inv .inv-panel').getBoundingClientRect();
  const sel = document.querySelector('#inv .inv-item.sel')?.dataset.item;
  return { sel, open: g.inventory.open && H.vis('inv'), heads: [...document.querySelectorAll('#inv h3')].map((h) => h.textContent), tiles: H.tiles(), fits: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, title: document.querySelector('#inv .inv-head .muted').textContent };
});
ok(inv.open && inv.sel === 'palm', `I opens the inventory, with the first thing you have picked out (${inv.sel})`);
ok(inv.heads.join() === "Building materials,Crafting materials,Food,Drinks,Medicine,Tools and weapons,Seeds and plants,Mara's six plants", `groups with something in them, in order (${inv.heads.join(', ')})`);
ok(inv.tiles.drift === '12' && inv.tiles.palm === '3' && inv.tiles.hard === '0' && inv.tiles.stone === '0' && inv.tiles.rope === '2' && !('iron' in inv.tiles) && !('cloth' in inv.tiles) && inv.tiles.specGhost === '1',
  `counts match what you carry; the four building materials show even at 0, other empty things don't (${JSON.stringify(inv.tiles)})`);
ok(inv.fits && inv.title === '12 kinds of things', `the panel fits a 1024 x 600 window ("${inv.title}")`);
await page.screenshot({ path: '/tmp/qa/inv-1024.png' });

// ---------- what things are for ----------
const info = await page.evaluate(() => {
  const at = (k) => { document.querySelector(`#inv [data-item="${k}"]`).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return H.info(); };
  return { drift: at('drift'), banana: at('banana'), coconut: at('coconut'), salve: at('salve'), seed: at('seedTree'), spec: at('specGhost'), torch: at('torch') };
});
ok(/Driftwood × 12/.test(info.drift) && /building pieces \(V: driftwood\)/.test(info.drift) && /Torch/.test(info.drift) && /Campfire/.test(info.drift), `materials say what they make: "${info.drift}"`);
ok(/Eat: \+12 food/.test(info.banana) && /Drink: \+30 water, \+6 food.*keep the shell/.test(info.coconut) && /\+60 health, cures venom/.test(info.salve), `food, drinks and medicine say what they do: "${info.banana}" / "${info.coconut}" / "${info.salve}"`);
ok(/Plant it .*hardwood tree/.test(info.seed) && /Mara's six plants/.test(info.spec) && /campfire \(L\)/.test(info.torch), `seeds, Mara's plants and tools too: "${info.seed}" / "${info.spec}"`);

// ---------- a click uses food, drinks and medicine ----------
const use = await page.evaluate(() => {
  const g = window.__game, click = (k) => { document.querySelector(`#inv [data-item="${k}"]`).click(); window.__step(1); };
  const out = {};
  g.food = 50; click('banana'); out.banana = [g.inv.banana, g.inv.fishCooked, Math.round(g.food), H.info()];
  g.body.water = 50; click('coconut'); out.coconut = [g.inv.coconut, g.inv.freshwater, g.inv.cocoShell, H.tiles().cocoShell];
  g.hp = 100; g.poison = null; click('salve'); out.full = [g.inv.salve, H.info()];
  g.hp = 40; click('bandage'); out.bandage = [g.inv.bandage, g.inv.salve, Math.round(g.hp)];
  click('rope'); out.rope = g.inv.rope;
  out.useTags = [...document.querySelectorAll('#inv .inv-item.use')].map((b) => b.dataset.item);
  return out;
});
ok(use.banana[0] === 1 && use.banana[1] === 1 && use.banana[2] === 62 && /Ate banana/.test(use.banana[3]), `clicking the banana eats the banana, not the best food (cooked fish) (${use.banana.join(' | ')})`);
ok(use.coconut[0] === 0 && use.coconut[1] === 1 && use.coconut[2] === 1 && use.coconut[3] === '1', `clicking the coconut drinks it, and the shell shows up (${use.coconut.join(', ')})`);
ok(use.full[0] === 1 && /not hurt/.test(use.full[1]), `the salve isn't wasted at full health (${use.full[1].split('Herbal')[0]})`);
ok(use.bandage[0] === 0 && use.bandage[1] === 1 && use.bandage[2] === 75, `clicking the bandage uses the bandage, not the salve (${use.bandage.join(', ')})`);
ok(use.rope === 2 && use.useTags.join() === 'fishCooked,banana,freshwater,salve', `rope can't be "used"; the use tags are on food, drink and medicine only (${use.useTags.join(', ')})`);

// ---------- it follows changes while open ----------
const live = await page.evaluate(() => { const g = window.__game; g.inv.stone = 7; window.__step(1); return H.tiles().stone; });
ok(live === '7', 'a change while it is open shows straight away');

// ---------- the panels take turns ----------
const turns = await page.evaluate(() => {
  const g = window.__game, st = () => [g.inventory.open ? 'inv' : '', g.guide.open ? 'helper' : '', g.craftMenu.open ? 'craft' : '', g.hud.mapOpen ? 'map' : ''].filter(Boolean).join('+') || 'none';
  const out = [];
  H.key('KeyH'); out.push(st());   // inventory -> helper
  H.key('KeyI'); out.push(st());   // helper -> inventory
  H.key('Tab'); out.push(st());    // -> crafting
  H.key('KeyI'); out.push(st());   // crafting -> inventory
  H.key('KeyM'); out.push(st());   // -> map
  H.key('KeyI'); out.push(st());   // map -> inventory
  H.key('KeyI'); out.push(st());   // closes
  H.key('KeyI'); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); out.push(st());
  H.key('KeyI'); document.querySelector('#inv .inv-x').click(); out.push(st());
  H.key('KeyI'); document.getElementById('inv').dispatchEvent(new MouseEvent('click', { bubbles: true })); out.push(st());
  H.key('KeyH'); out.push(st()); H.key('KeyH'); out.push(st());
  return out;
});
ok(turns.join() === 'helper,inv,craft,inv,map,inv,none,none,none,none,helper,none', `I, H, Tab and M switch between the panels, one at a time; Esc, × and a click outside close it (${turns.join(' → ')})`);

// ---------- the Helper on H, healing on F ----------
const helper = await page.evaluate(() => {
  const g = window.__game;
  H.key('KeyH');
  const out = { title: document.querySelector('.book-head h2').textContent, foot: document.querySelector('.book-foot').textContent, x: document.querySelector('.book-x').title };
  [...document.querySelectorAll('.book-tabs button')].find((b) => b.textContent === 'Controls').click();
  out.controls = document.querySelector('.book-body').textContent;
  H.key('KeyH');
  g.hp = 40; g.inv.bandage = 1; g.inv.salve = 0; H.key('KeyF'); out.f = Math.round(g.hp);
  out.quest = document.getElementById('quest').textContent;
  out.pause = document.querySelector('#pause p.muted').textContent;
  out.help = document.querySelector('#menu details').textContent;
  return out;
});
ok(/H or Esc close/.test(helper.foot) && helper.x === 'Close (H)' && /Inventory.*I.*Helper: Mara's diary, field notes, quest log.*H/.test(helper.controls) && /Eat \/ drink \/ heal\s*9 · 0 · F/.test(helper.controls), `H opens the book ("${helper.title}"), which lists I inventory, H helper, F heal`);
ok(helper.f === 75, `F heals with a bandage (40 -> ${helper.f})`);
ok(/H → Quest log/.test(helper.quest) && /I inventory · H helper/.test(helper.pause) && /F heal/.test(helper.pause) && !/I survival guide|H heal/.test(helper.pause), `the quest panel and the pause screen name the new keys (${helper.quest.slice(-60)} | ${helper.pause.slice(0, 200)})`);
ok(/I Inventory/.test(helper.help) && /H Helper/.test(helper.help) && /F heals/.test(helper.help) && !/H heals/.test(helper.help), 'so does How to play on the menu');

// ---------- what you pick up shows above the hotbar ----------
const pick = await page.evaluate(async () => {
  const g = window.__game, out = {};
  window.__step(400); // old lines gone
  const before = g.inv.drift;
  g.inv.drift += 1; g.invChanged = true; window.__step(1);
  g.inv.drift += 2; window.__step(1); // (changed without invChanged: still noticed)
  g.inv.fiber += 3; window.__step(1);
  out.lines = H.picks();
  const r = document.getElementById('pickups').getBoundingClientRect(), hb = document.getElementById('hotbar').getBoundingClientRect(), bars = document.getElementById('bars').getBoundingClientRect(), hint = document.getElementById('target-hint').getBoundingClientRect();
  out.place = { above: r.bottom <= hb.top + 1, right: r.right <= innerWidth && r.right > innerWidth - 40, clearBars: r.left > bars.right, clearHint: r.left > hint.right || r.bottom <= hint.top };
  g.inv.drift -= 4; window.__step(1); out.loss = H.picks().length;
  window.__step(300, 1 / 60); out.later = H.picks().length;
  g.applySaved({ inv: { ...g.inv, palm: 40, stone: 30 } }); window.__step(3); out.loaded = H.picks().length;
  out.before = before;
  return out;
});
ok(pick.lines.length === 2 && /^\+3 Driftwood\s*\d+$/.test(pick.lines[0]) && /^\+3 Fibre\s*3$/.test(pick.lines[1]), `pickups show as lines, the same thing adding up ("${pick.lines.join('" / "')}")`);
ok(Object.values(pick.place).every(Boolean), `they sit above the right end of the hotbar, clear of the bars and the target hint (${JSON.stringify(pick.place)})`);
ok(pick.loss === 2 && pick.later === 0 && pick.loaded === 0, `spending shows nothing, the lines fade after a few seconds, and loading a save isn't a pickup (${pick.loss}, ${pick.later}, ${pick.loaded})`);

// a real pickup (driftwood, through the gather path): a line above the hotbar, and no "+1 driftwood" in the middle
const real = await page.evaluate(async () => {
  const g = window.__game, I = g.gen.islands[0], R = Math.ceil(I.r / 32) + 1, C0 = Math.floor(I.x / 32), C1 = Math.floor(I.z / 32);
  window.__step(400);
  let it = null;
  for (let a = -R; a <= R && !it; a++) for (let b = -R; b <= R && !it; b++) for (const x of g.veg.items(C0 + a, C1 + b)) if (x.kind === 'drift' && !g.veg.cut.has(x.id)) { it = x; break; }
  if (!it) return null;
  const n = g.inv.drift; g.hud.lastToast = '';
  g.net.sendGather(it.id); await new Promise((r) => setTimeout(r, 50)); window.__step(2);
  return { got: g.inv.drift - n, lines: H.picks(), toast: g.hud.lastToast };
});
ok(real && real.got >= 1 && real.lines.length === 1 && real.lines[0].startsWith(`+${real.got} Driftwood`) && !/driftwood/i.test(real.toast), `picking up driftwood: "${real?.lines[0]}" above the hotbar, no toast in the middle ("${real?.toast}")`);

// ---------- the panel with a full pack, and at 1366 x 768 ----------
const full = await page.evaluate(() => {
  const g = window.__game; for (const k of Object.keys(g.inv)) g.inv[k] = 3 + (k.length % 7); window.__step(1);
  if (g.hud.mapOpen) g.hud.toggleMap(false);
  H.key('KeyI');
  const body = document.querySelector('#inv .inv-body'), r = document.querySelector('#inv .inv-panel').getBoundingClientRect(), info = document.querySelector('#inv .inv-info').getBoundingClientRect();
  const clipped = [...document.querySelectorAll('#inv .inv-item span')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent);
  return { scrolls: body.scrollHeight > body.clientHeight, fits: r.bottom <= innerHeight && r.top >= 0, infoIn: info.bottom <= r.bottom, n: document.querySelectorAll('#inv .inv-item').length, clipped };
});
const one = await page.evaluate(() => { const g = window.__game; g.toggleInventory(false); const keep = { ...g.inv }; for (const k of Object.keys(g.inv)) g.inv[k] = 0; g.inv.drift = 4; H.key('KeyI'); const out = [document.querySelector('#inv .inv-head .muted').textContent, document.querySelector('#inv .inv-item.sel')?.dataset.item]; g.toggleInventory(false); Object.assign(g.inv, keep); H.key('KeyI'); return out; });
ok(one[0] === '1 kind of thing' && one[1] === 'drift', `with only driftwood: "${one[0]}", and driftwood is picked out, not palm wood at 0 (${one[1]})`);
ok(full.n === Object.keys(ITEMS).length && full.scrolls && full.fits && full.infoIn, `a full pack (${full.n} things) scrolls inside the panel, which still fits the window`);
ok(!full.clipped.length, `no item name is cut off (${full.clipped.join(', ') || 'none'})`);
await page.screenshot({ path: '/tmp/qa/inv-full-1024.png' });
await page.setViewportSize({ width: 1366, height: 768 }); await page.evaluate(() => window.__step(1));
await page.screenshot({ path: '/tmp/qa/inv-full-1366.png' });
await page.evaluate(() => { window.__game.toggleInventory(false); window.__game.inv.palm += 2; window.__game.inv.hard += 1; window.__step(2); });
await page.screenshot({ path: '/tmp/qa/hud-1366.png' });

const settings = await page.evaluate(() => {
  const g = window.__game, el = document.getElementById('settings');
  el.classList.remove('hidden'); H.key('KeyI'); H.key('KeyH'); H.key('Tab'); const out = [g.inventory.open, g.guide.open, g.craftMenu.open];
  el.classList.add('hidden'); H.key('KeyI'); out.push(g.inventory.open); g.toggleInventory(false); return out;
});
ok(settings.join() === 'false,false,false,true', `on the settings screen I, H and Tab open nothing (${settings})`);

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
