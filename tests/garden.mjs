// Gardening and the survival guide: garden beds, the seed picker, planting rules, growing, harvesting,
// digging up, beds taking their plants with them, picking wild flowers, the guide book, and the server's rules
// for plants (stored, synced, ripe-only harvests, beds and ground). Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message)); page.on('console', (m) => { if (m.text().startsWith('TARGET')) console.log(m.text()); });
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      put(t, l, x, y, z, yaw = 0, m = 'wood') { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m, pos: new V(x, y, z), q: g.tool.orientation(), attach: [] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
      key(code, shift) { if (shift) g.input.down.add('ShiftLeft'); g.input.pressedSet.add(code); window.__step(1); g.input.down.delete('ShiftLeft'); },
      flat() {
        const isl = g.gen.islands[0];
        for (let r = 20; r < 130; r += 3) for (let a = 0; a < 6.28; a += 0.25) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h > 3 && h < 10 && Math.abs(g.gen.height(x + 5, z) - h) + Math.abs(g.gen.height(x, z + 5) - h) + Math.abs(g.gen.height(x - 5, z) - h) < 1.2) { g.player.pos.set(x, h, z); g.player.vel.set(0, 0, 0); window.__step(1); return [x, h, z]; }
        }
      },
      bed() { return [...g.build.pieces.values()].find((p) => p.t === 'garden'); },
      plants() { return [...g.garden.plants.values()].map((p) => ({ id: p.id, k: p.k, b: p.b, s: p.s, at: p.at })); },
    };
  });
  return page;
}
const settle = async (p) => { await p.waitForTimeout(250); await p.evaluate(() => window.__step(1)); };

// ---------- offline ----------
const A = await open('autostart=offline&time=0.3');
const base = await A.evaluate(() => { const g = window.__game, [x, y, z] = H.flat(); H.put('garden', 1, x + 2.2, g.gen.height(x + 2.2, z), z); g.selectSlot(0); return { x, y, z }; });
await settle(A);
const pick1 = await A.evaluate(() => {
  const g = window.__game, inv = g.inv; Object.assign(inv, { coconut: 2, hibiscus: 1, sucker: 1, rafflesia: 1, propagule: 1, wildflower: 1 });
  const bed = H.bed(), sp = g.garden.slotPos(bed, 0);
  H.look(sp.x, sp.y, sp.z); window.__step(1);
  const hint = document.getElementById('target-hint').textContent;
  H.key('KeyE');
  const rows = [...document.querySelectorAll('#seeds .sp-row')].map((r) => r.textContent);
  return { hint, open: g.seedPicker.open, opts: g.seedPicker.options.map((o) => ({ k: o.k, why: o.why })), rows: rows.length };
});
ok(pick1.hint.includes('E: plant') && pick1.open && pick1.opts.find((o) => o.k === 'hibiscus' && !o.why) && pick1.opts.find((o) => o.k === 'mangrove' && o.why.includes('shore')),
  `E on a free spot opens the seed picker (${pick1.rows} rows; mangrove refused in a bed)`);
const planted = await A.evaluate((opts) => {
  const g = window.__game, i = opts.findIndex((o) => o.k === 'hibiscus');
  H.key(`Digit${i + 1}`);
  return { open: g.seedPicker.open, plants: H.plants(), inv: g.inv.hibiscus };
}, pick1.opts);
await settle(A);
const pl1 = await A.evaluate(() => H.plants());
ok(!planted.open && planted.inv === 0 && pl1.length === 1 && pl1[0].k === 'hibiscus' && pl1[0].s === 0 && pl1[0].b, 'number key plants a hibiscus in spot 1 and uses the cutting');
const grow = await A.evaluate(() => {
  const g = window.__game, pl = [...g.garden.plants.values()][0];
  const young = g.garden.scaleOf(pl);
  H.look(pl.p.x, pl.p.y + 0.15, pl.p.z);
  const hint = document.getElementById('target-hint').textContent;
  H.key('KeyE'); // not ripe: nothing happens
  return { young, hint, still: g.garden.plants.has(pl.id), id: pl.id };
});
ok(grow.young < 0.3 && grow.hint.includes('% grown') && grow.still, `a new plant is small and shows how far it has grown ("${grow.hint.slice(0, 40)}…")`);
await A.evaluate((id) => { const g = window.__game, pl = g.garden.plants.get(id); pl.at = g.net.now() - 7 * 60000; g.garden.dirty = true; window.__step(1); }, grow.id);
const harvest = await A.evaluate((id) => {
  const g = window.__game, pl = g.garden.plants.get(id);
  const big = g.garden.scaleOf(pl);
  H.look(pl.p.x, pl.p.y + 0.4, pl.p.z);
  const hint = document.getElementById('target-hint').textContent;
  H.key('KeyE');
  return { big, hint };
}, grow.id);
await settle(A);
const after1 = await A.evaluate((id) => { const g = window.__game, pl = g.garden.plants.get(id); return { inv: g.inv.hibiscus, still: !!pl, frac: pl && g.garden.frac(pl) }; }, grow.id);
ok(harvest.big > 0.99 && harvest.hint.includes('harvest') && after1.inv === 2 && after1.still && Math.abs(after1.frac - 0.5) < 0.05, `ripe hibiscus harvests 2 flowers and stays, half-grown again (${after1.frac?.toFixed(2)})`);

// ground: P to plant a coconut; rules for the other seeds
const ground = await A.evaluate((b) => {
  const g = window.__game, x = b.x - 2.5, z = b.z, y = g.gen.height(x, z);
  H.look(x, y, z);
  H.key('KeyP');
  const opts = g.seedPicker.options.map((o) => ({ k: o.k, why: o.why }));
  return { open: g.seedPicker.open, title: document.querySelector('#seeds .sp-title')?.textContent, opts };
}, base);
const why = (k) => ground.opts.find((o) => o.k === k)?.why || '';
ok(ground.open && ground.title.includes('ground') && !why('palm') && !why('banana') && why('hibiscus').includes('garden bed') && why('rafflesia').includes('hardwood') && why('mangrove').includes('shore'),
  `P on the ground: palm and banana OK; hibiscus needs a bed, Rafflesia a hardwood tree, mangrove the shore`);
await A.evaluate((opts) => { H.key(`Digit${opts.findIndex((o) => o.k === 'palm') + 1}`); }, ground.opts);
await settle(A);
const palm = await A.evaluate(() => { const g = window.__game, pl = [...g.garden.plants.values()].find((p) => p.k === 'palm'); return pl && { id: pl.id, b: pl.b, coconut: g.inv.coconut }; });
ok(palm && !palm.b && palm.coconut === 1, 'a coconut planted in the ground becomes a palm sapling');
const near = await A.evaluate((b) => { const g = window.__game, x = b.x - 3.5, z = b.z; return g.garden.canPlant('palm', { ground: true, pos: new g.camera.position.constructor(x, g.gen.height(x, z), z), normalY: 1 }); }, base);
ok(near && near.includes('Too close'), `plants in the ground need room ("${near}")`);
// Rafflesia next to a grown hardwood tree (a garden one)
const raff = await A.evaluate((b) => {
  const g = window.__game, x = b.x - 1, z = b.z + 5, y = g.gen.height(x, z);
  g.garden.add({ id: 'treetest01', k: 'jungle', p: [x, y, z], at: g.net.now() - 31 * 60000 });
  return g.garden.canPlant('rafflesia', { ground: true, pos: new g.camera.position.constructor(x + 1.5, y, z), normalY: 1 }, g.hostTrees());
}, base);
ok(raff === '', 'a Rafflesia can go right next to a hardwood tree');
// fell the ripe palm
await A.evaluate((id) => { const g = window.__game, pl = g.garden.plants.get(id); pl.at = g.net.now() - 21 * 60000; g.garden.dirty = true; window.__step(1); }, palm.id);
const fell = await A.evaluate((id) => {
  const g = window.__game, pl = g.garden.plants.get(id), before = { palm: g.inv.palm, coconut: g.inv.coconut };
  H.look(pl.p.x, pl.p.y + 1.1, pl.p.z); window.__step(1);
  const hint = document.getElementById('target-hint').textContent;
  H.key('KeyE');
  return { hint, before };
}, palm.id);
await settle(A);
const felled = await A.evaluate((id) => { const g = window.__game; return { gone: !g.garden.plants.has(id), palm: g.inv.palm, coconut: g.inv.coconut, debris: g.debris.length }; }, palm.id);
ok(fell.hint.includes('fell') && felled.gone && felled.palm === fell.before.palm + 8 && felled.coconut === fell.before.coconut + 3, `a grown palm is felled for 8 palm wood and 3 coconuts`);
// dig up a young banana: the sucker comes back
const dig = await A.evaluate(() => {
  const g = window.__game, bed = H.bed();
  g.plant('banana', { bed, s: 1, pos: g.garden.slotPos(bed, 1) });
  return g.inv.sucker;
});
await settle(A);
await A.evaluate(() => { const g = window.__game, pl = [...g.garden.plants.values()].find((p) => p.k === 'banana'); H.look(pl.p.x, pl.p.y + 0.2, pl.p.z); H.key('KeyE', true); });
await settle(A);
const dug = await A.evaluate(() => { const g = window.__game; return { banana: [...g.garden.plants.values()].some((p) => p.k === 'banana'), sucker: g.inv.sucker }; });
ok(dig === 0 && !dug.banana && dug.sucker === 1, 'Shift+E digs a plant up and gives the sucker back');
// remove the bed: its plants go with it
await A.evaluate(() => { const g = window.__game; g.plant('wildflower', { bed: H.bed(), s: 2, pos: g.garden.slotPos(H.bed(), 2) }); });
await settle(A);
const onBed = await A.evaluate(() => window.__game.garden.onBed(H.bed().id).length);
await A.evaluate(() => { const g = window.__game; g.net.sendBuild({ op: 'del', id: H.bed().id }); });
await settle(A);
const bedGone = await A.evaluate(() => ({ bed: !!H.bed(), plants: window.__game.garden.plants.size }));
ok(onBed === 2 && !bedGone.bed && bedGone.plants === 1, `removing the bed removes its ${onBed} plants (the tree in the ground stays)`);
// picking wild flowers gives you something to plant
const wild = await A.evaluate(() => {
  const g = window.__game, out = {};
  for (const kind of ['wildflower', 'fern', 'hibiscus', 'mushroom']) {
    const it = g.veg.nearItems.find((i) => i.kind === kind);
    if (!it) continue;
    g.player.pos.set(it.x + 1.6, g.gen.height(it.x + 1.6, it.z), it.z); g.player.vel.set(0, 0, 0); window.__step(1);
    H.look(it.x, it.y + 0.15, it.z);
    const hit = g.veg.pick(g.camera.position, g.player.lookDir(), 3.4);
    out[kind] = { aimed: hit?.item.id === it.id, id: it.id, before: g.inv[kind] };
    g.net.sendGather(it.id);
  }
  return out;
});
await settle(A);
const wild2 = await A.evaluate((w) => { const g = window.__game; return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, { ...v, after: g.inv[k] }])); }, wild);
const kinds = Object.keys(wild2);
ok(kinds.length >= 2 && kinds.every((k) => wild2[k].aimed && wild2[k].after === wild2[k].before + 2), `picking wild ${kinds.join(', ')} with the axe works and gives 2 each`);
const seeds = await A.evaluate(() => { const g = window.__game, inv0 = { ...g.inv }; const it = g.veg.nearItems.find((i) => i.kind === 'bush'); g.net.sendGather(it.id); return inv0.cutting; });
await settle(A);
await A.evaluate(async () => { // a cut bush drops its fibre and cutting: walk over them
  const g = window.__game;
  for (const d of [...g.drops.list.values()]) { g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); }
  await new Promise((r) => setTimeout(r, 200)); window.__step(2);
});
ok(await A.evaluate((c) => window.__game.inv.cutting === c + 1, seeds), 'cutting a wild bush gives a bush cutting');
// food and healing from the garden
const heal = await A.evaluate(() => {
  const g = window.__game; Object.keys(g.inv).forEach((k) => { if (['tea', 'salve', 'coconut', 'banana', 'berries', 'fishCooked', 'crabCooked'].includes(k)) g.inv[k] = 0; });
  g.inv.tea = 1; g.hp = 50; g.food = 50; g.drink(); const tea = { hp: g.hp, food: g.food };
  g.inv.salve = 1; g.inv.bandage = 1; g.hp = 30; g.bandage(); const salve = { hp: g.hp, bandage: g.inv.bandage, salve: g.inv.salve };
  return { tea, salve };
});
ok(heal.tea.hp === 60 && heal.tea.food === 64 && heal.salve.hp === 90 && heal.salve.salve === 0 && heal.salve.bandage === 1, `hibiscus tea fills 14 and heals 10; F uses a salve (+60) before bandages (${JSON.stringify(heal)})`);

// ---------- the guide ----------
await A.evaluate(() => H.key('KeyH'));
const g1 = await A.evaluate(() => ({ open: window.__game.guide.open, vis: !document.getElementById('guide').classList.contains('hidden'), tabs: [...document.querySelectorAll('.book-tabs button')].map((b) => b.textContent), title: document.querySelector('.book-head h2').textContent }));
ok(g1.open && g1.vis && g1.tabs.includes('Building') && g1.tabs.includes('Gardening') && g1.title === 'The wreck' && g1.tabs.includes('Washed ashore'), `H opens the Helper (Mara's diary (${g1.tabs.length} pages: ${g1.tabs.join(', ')}))`);
await A.click('.book-tabs button:has-text("Gardening")');
const g2 = await A.evaluate(() => ({ title: document.querySelector('.book-head h2').textContent, rows: document.querySelectorAll('.book-body tbody tr').length, raff: document.querySelector('.book-body').textContent.includes('Rafflesia') }));
ok(g2.title === 'Gardening' && g2.rows === 13 && g2.raff, `the Gardening page lists all ${g2.rows} plants`);
await A.keyboard.press('ArrowRight');
const g3 = await A.evaluate(() => document.querySelector('.book-head h2').textContent);
const pages = [];
for (let i = 0; i < 23; i++) { pages.push(await A.evaluate(() => [document.querySelector('.book-head h2').textContent, document.querySelector('.book-body').textContent.length])); await A.keyboard.press('ArrowRight'); }
ok(g3 === 'Food & health' && pages.length === 23 && pages.every(([, n]) => n > 200), `arrow keys turn pages; every page has content (${pages.map(([t, n]) => `${t} ${n}`).join(', ')})`);
await A.screenshot({ path: '/tmp/guide.png' });
await A.evaluate(() => H.key('KeyH'));
ok(await A.evaluate(() => !window.__game.guide.open && document.getElementById('guide').classList.contains('hidden')), 'H closes it again');
await A.close();

// ---------- online: plants are stored by the server and shared ----------
const code = 'G' + Math.random().toString(36).slice(2, 7).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
const host = await open(`autostart=${code}&time=0.3&creative`, 'Host');
const fr = await open(`autostart=${code}&time=0.3&creative`, 'Friend');
const ob = await host.evaluate(() => { const g = window.__game, [x, y, z] = H.flat(); H.put('garden', 1, x + 2.2, g.gen.height(x + 2.2, z), z); return { x, y, z }; });
await host.waitForTimeout(600); await host.evaluate(() => window.__step(1));
await host.evaluate((b) => {
  const g = window.__game, bed = H.bed();
  g.plant('hibiscus', { bed, s: 0, pos: g.garden.slotPos(bed, 0) });
  g.plant('fern', { bed, s: 3, pos: g.garden.slotPos(bed, 3) });
  const x = b.x - 3, z = b.z; g.plant('palm', { ground: true, pos: new g.camera.position.constructor(x, g.gen.height(x, z), z) });
  // things the server must refuse
  g.plant('mangrove', { bed, s: 1, pos: g.garden.slotPos(bed, 1) });   // mangrove in a bed
  g.plant('wildflower', { ground: true, pos: new g.camera.position.constructor(x + 3, g.gen.height(x + 3, z + 3), z + 3) }); // flowers in the ground
  g.plant('fern', { bed, s: 0, pos: g.garden.slotPos(bed, 0) });       // spot already taken
}, ob);
await host.waitForTimeout(800);
const seen = await fr.evaluate(() => { window.__step(1); return H.plants().map((p) => p.k).sort(); });
const hostSeen = await host.evaluate(() => H.plants().map((p) => p.k).sort());
ok(JSON.stringify(seen) === '["fern","hibiscus","palm"]' && JSON.stringify(hostSeen) === JSON.stringify(seen), `the friend sees the same plants (${seen.join(', ')}); the server refused a mangrove in a bed, flowers in the ground and a taken spot`);
const at = await fr.evaluate(() => { const g = window.__game, pl = [...g.garden.plants.values()].find((p) => p.k === 'hibiscus'); return { frac: g.garden.frac(pl), id: pl.id }; });
await fr.evaluate((id) => window.__game.net.sendPlant({ op: 'reap', id }), at.id);
await fr.waitForTimeout(600);
const unripe = await host.evaluate((id) => { const g = window.__game, pl = g.garden.plants.get(id); return { still: !!pl, hib: g.inv.hibiscus }; }, at.id);
ok(at.frac < 0.05 && unripe.still, `harvesting an unripe plant is refused by the server (it's ${(at.frac * 100).toFixed(1)}% grown)`);
await fr.evaluate(() => { const g = window.__game, pl = [...g.garden.plants.values()].find((p) => p.k === 'fern'); g.net.sendPlant({ op: 'del', id: pl.id, r: 1 }); });
await fr.waitForTimeout(600);
ok(await host.evaluate(() => !H.plants().some((p) => p.k === 'fern')), 'digging up syncs to everyone');
// a newcomer gets the stored plants; removing the bed removes its plants for good
const late = await open(`autostart=${code}&time=0.3&creative`, 'Late');
const lateSeen = await late.evaluate(() => H.plants().map((p) => p.k).sort());
await host.evaluate(() => window.__game.net.sendBuild({ op: 'del', id: H.bed().id }));
await host.waitForTimeout(600);
await late.close();
const late2 = await open(`autostart=${code}&time=0.3&creative`, 'Late2');
const late2Seen = await late2.evaluate(() => H.plants().map((p) => p.k).sort());
const frAfter = await fr.evaluate(() => H.plants().map((p) => p.k).sort());
ok(JSON.stringify(lateSeen) === '["hibiscus","palm"]' && JSON.stringify(late2Seen) === '["palm"]' && JSON.stringify(frAfter) === '["palm"]', `a newcomer gets the stored plants (${lateSeen}); after the bed is removed only the palm is left for everyone (${late2Seen})`);
await browser.close();
