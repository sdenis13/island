// The garden from scratch, the way a player gets there, paying real costs (no pieces put down for free): chop palms
// for wood and leaves, craft and place a compost heap, put the leaves in, wait, take the compost out, craft and
// place a garden bed, plant a bush cutting in it. Also: everything you craft and place costs what the menu says.
// (The garden bed once still charged 4 soil when placed, which nobody can get since digging went.) Game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const { RECIPES } = await import(new URL('../src/crafting.js', import.meta.url));
const { PIECES } = await import(new URL('../src/pieces.js', import.meta.url));

// 1) the crafting menu shows what placing it will charge, for everything you craft and place
const placeable = RECIPES.filter((r) => r.place);
const differ = placeable.filter((r) => JSON.stringify(r.needs) !== JSON.stringify(PIECES[r.place].craft || r.needs)).map((r) => r.id);
const unobtainable = placeable.filter((r) => 'soil' in r.needs || 'soil' in (PIECES[r.place].craft || {})).map((r) => r.id);
ok(!differ.length && !unobtainable.length, `all ${placeable.length} things you craft and place cost what the menu says, and none needs soil (differ: ${differ.join(', ') || '-'}; soil: ${unobtainable.join(', ') || '-'})`);

const errors = [];
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.3');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(() => {
  const g = window.__game;
  g.post.render = () => {}; g.renderer.render = () => {};
  window.H = {
    look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
    at(x, z) { g.player.pos.set(x, g.gen.height(x, z) + 0.05, z); g.player.vel.set(0, 0, 0); window.__step(4); },
    click() { window.__step(4); g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; window.__step(1); },
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    flat() {
      const isl = g.gen.islands[0];
      for (let r = 20; r < 130; r += 3) for (let a = 0; a < 6.28; a += 0.25) {
        const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
        if (h > 3 && h < 10 && Math.abs(g.gen.height(x + 5, z) - h) + Math.abs(g.gen.height(x, z + 5) - h) + Math.abs(g.gen.height(x - 5, z) - h) < 1.2) return [x, h, z];
      }
    },
    async place(id, x, z) { // Tab, "Craft & place", aim at the ground, left click; returns the new piece
      const before = new Set(g.build.pieces.keys());
      H.at(x - 3, z); g.toggleCraft(true);
      const btn = document.querySelector(`[data-recipe="${id}"]`), why = btn?.disabled ? btn.title : '';
      btn?.click(); H.look(x, g.gen.height(x, z), z);
      if (why) return { plan: { why }, pc: null };
      const plan = { valid: g.tool.plan?.valid, why: g.tool.plan?.why };
      H.click(); await H.wait(200); window.__step(2);
      return { plan, pc: [...g.build.pieces.values()].find((p) => !before.has(p.id) && p.t === id) };
    },
  };
});
// 2) the whole loop with an empty pack
const loop = await page.evaluate(async () => {
  const g = window.__game, out = {};
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  // chop two palms (the axe) and pick up what falls
  const [fx, , fz] = H.flat();
  H.at(fx, fz); window.__step(10);
  const palms = g.veg.nearItems.filter((i) => i.kind === 'palm').sort((a, b) => Math.hypot(a.x - fx, a.z - fz) - Math.hypot(b.x - fx, b.z - fz)).slice(0, 2);
  const bush = g.veg.nearItems.filter((i) => i.kind === 'bush').sort((a, b) => Math.hypot(a.x - fx, a.z - fz) - Math.hypot(b.x - fx, b.z - fz))[0];
  for (const p of [...palms, bush].filter(Boolean)) { g.net.sendGather(p.id); await H.wait(200); window.__step(2); }
  for (let k = 0; k < 3 && g.drops.list.size; k++) {
    for (const d of [...g.drops.list.values()]) { H.at(d.mesh.position.x, d.mesh.position.z); window.__step(6); await H.wait(100); }
  }
  out.gathered = { palm: g.inv.palm, leaves: g.inv.leaves, coconut: g.inv.coconut, cutting: g.inv.cutting };
  // compost heap
  const heapAt = [fx + 1, fz + 4];
  const heap = await H.place('compost', ...heapAt);
  out.heap = { plan: heap.plan, built: !!heap.pc, palm: g.inv.palm };
  await H.wait(150); window.__step(2);
  const pc = heap.pc;
  if (!pc) { out.debug = { placing: g.placing, tool: g.tool.type, active: g.tool.active, menu: g.craftMenu.open, inv: { palm: g.inv.palm } }; return out; }
  H.at(pc.p.x, pc.p.z + 1.7); H.look(pc.p.x, pc.p.y + 0.3, pc.p.z); H.look(pc.p.x, pc.p.y + 0.3, pc.p.z);
  out.hintFill = g.camp.hint();
  g.camp.use(); await H.wait(150); window.__step(2);       // leaves in
  out.afterFill = { leaves: g.inv.leaves, inHeap: pc.rec.lv };
  pc.rec.c -= 10 * 60000;                                   // ten minutes later
  out.hintTake = g.camp.hint();
  g.camp.use(); await H.wait(150); window.__step(2);       // compost out
  out.compost = g.inv.compost;
  // garden bed: the menu says what it costs and that's what it takes
  g.toggleCraft(true);
  out.menu = (document.querySelector('[data-recipe="garden"]')?.closest('.recipe')?.textContent || '').replace(/\s+/g, ' ').slice(0, 160);
  g.toggleCraft(false);
  const palm0 = g.inv.palm, compost0 = g.inv.compost;
  const bed = await H.place('garden', fx + 5, fz + 4);
  out.bed = { plan: bed.plan, built: !!bed.pc, paid: { palm: palm0 - g.inv.palm, compost: compost0 - g.inv.compost } };
  await H.wait(150); window.__step(2);
  // plant a coconut in it
  if (bed.pc) {
    const sp = g.garden.slotPos(bed.pc, 0);
    H.at(bed.pc.p.x, bed.pc.p.z + 2.2); H.look(sp.x, sp.y, sp.z);
    g.input.pressedSet.add('KeyE'); window.__step(1);
    const i = g.seedPicker.options.findIndex((o) => o.k === 'bush' && !o.why);
    out.picker = { open: g.seedPicker.open, bush: i, opts: g.seedPicker.options.filter((o) => !o.why).map((o) => o.k) };
    if (i >= 0) { g.input.pressedSet.add(`Digit${i + 1}`); window.__step(1); }
    await H.wait(150); window.__step(2);
    out.planted = [...g.garden.plants.values()].filter((p) => p.b === bed.pc.id).map((p) => p.k);
  }
  return out;
});
ok(loop.gathered.palm >= 3 && loop.gathered.leaves >= 6 && loop.gathered.cutting >= 1, `chopping two palms and a bush gives wood, leaves and a bush cutting (${JSON.stringify(loop.gathered)})`);
ok(loop.heap.built, `a compost heap can be crafted and placed (${JSON.stringify(loop.heap)} ${JSON.stringify(loop.debug || '')})`);
if (!loop.heap.built) { await browser.close(); process.exit(1); }
ok(/put in \d+ leaves/.test(loop.hintFill) && loop.afterFill.leaves === 0 && loop.afterFill.inHeap >= 6, `E puts the leaves in ("${loop.hintFill}")`);
ok(/take \d+ compost/.test(loop.hintTake) && loop.compost >= 2, `after a while E takes compost out ("${loop.hintTake}", got ${loop.compost})`);
const gardenCost = RECIPES.find((r) => r.id === 'garden').needs;
ok(/compost/i.test(loop.menu) && !/soil/i.test(loop.menu), `the menu lists the garden bed with compost, no soil ("${loop.menu}")`);
ok(loop.bed.built && loop.bed.paid.palm === gardenCost.palm && loop.bed.paid.compost === gardenCost.compost, `with that compost a garden bed can be placed, and it takes what the menu says (${JSON.stringify(loop.bed)})`);
ok(loop.picker?.open && loop.planted?.includes('bush'), `the bush cutting can be planted in it (${JSON.stringify({ picker: loop.picker, planted: loop.planted })})`);
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
