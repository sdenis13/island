// Body round (Dec 2026): the air temperature and a heat bar (the midday sun heats you, shade and the sea cool you),
// a water bar (coconuts on some palms, boiled water, tea), an energy bar with sleep (a bed or the ground), and saving
// them with the player.
// Run: start `npx wrangler dev --port 8787`, then `node tests/body.mjs`.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const open = async (url) => {
  const p = await (await browser.newContext({ viewport: { width: 900, height: 560 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await p.evaluate(() => {
    const g = window.__game;
    g.post.render = () => {}; g.renderer.render = () => {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.H = {
      wait,
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
      async go(x, z) {
        g.player.pos.set(x, g.gen.height(x, z) + 1, z);
        for (let k = 0; k < 80 && !g.terrain.isLoaded(x, z); k++) { await wait(100); window.__step(1); }
        await wait(300); window.__step(3);
        g.player.pos.y = g.terrain.groundAt(x, g.gen.height(x, z) + 6, z, 20) ?? g.gen.height(x, z); g.player.vel.set(0, 0, 0); window.__step(3);
      },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      sim(secs) { const n = Math.round(secs / 0.1); for (let i = 0; i < n; i++) window.__step(1, 0.1); },
      put(t, x, y, z) { const V = g.player.pos.constructor; g.tool.type = t; g.tool.plan = { t, l: g.tool.len[t], m: 'wood', pos: new V(x, y, z), q: new g.player.camera.quaternion.constructor(), attach: ['t'] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      // an open spot on the home island, high enough to be dry and away from trees
      openSpot() {
        const isl = g.gen.islands[0];
        for (let r = 6; r < 120; r += 2) for (let a = 0; a < 6.28; a += 0.25) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h < 3 || h > 12) continue;
          let flat = true; for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (Math.abs(g.gen.height(x + dx, z + dz) - h) > 0.8) flat = false;
          if (!flat) continue;
          let clear = true; for (const cx of [-1, 0, 1]) for (const cz of [-1, 0, 1]) for (const it of g.veg.items(Math.floor(x / 32) + cx, Math.floor(z / 32) + cz)) if (['palm', 'jungle', 'mangrove', 'banana', 'bush', 'rock'].includes(it.kind) && Math.hypot(it.x - x, it.z - z) < 9) clear = false;
          if (clear) return { x, z };
        }
      },
    };
  });
  return p;
};

const page = await open('http://localhost:8787/?debug&noloop&autostart=offline&time=0.35'); // time 0.35: midday

// ---------- 1) heat: sun, shade, the sea ----------
const heat = await page.evaluate(async () => {
  const g = window.__game, b = g.body, out = {}, O = H.openSpot();
  out.found = !!O;
  await H.go(O.x, O.z);
  b.heat = 0; H.sim(0.5);
  out.where0 = b.where; out.temp0 = document.getElementById('temp').textContent; out.air = +b.air.toFixed(1);
  H.sim(30); out.sun30 = +b.heat.toFixed(1);
  H.sim(90); out.sun120 = +b.heat.toFixed(1);
  // overheated: health drops, no running
  b.heat = 100; g.hp = 100; H.sim(4); out.hpHot = +g.hp.toFixed(1); out.tiredHot = g.player.tired;
  out.overheatRow = document.getElementById('bar-heat-row').className;
  // a floor over your head (a roof would do the same): shade
  const p = g.player.pos; H.put('floor', Math.floor(p.x / 3) * 3, p.y + 3.2, Math.floor(p.z / 3) * 3);
  await H.wait(150); window.__step(2);
  // (a 9 m roof: three squares, so the sun's slant still falls on it)
  for (const [dx, dz] of [[0, -3], [0, 3], [-3, 0], [3, 0], [3, 3], [-3, -3], [3, -3], [-3, 3]]) H.put('floor', Math.floor(p.x / 3) * 3 + dx, p.y + 3.2, Math.floor(p.z / 3) * 3 + dz);
  await H.wait(150); window.__step(2);
  b.heat = 80; H.sim(1); out.whereRoof = b.where; out.roofN = g.build.pieces.size; out.eyeY = +(g.camera.position.y - p.y).toFixed(2); H.sim(20); out.shade20 = +b.heat.toFixed(1);
  // the sea
  for (const id of [...g.build.pieces.keys()]) g.build.remove(id);
  b.heat = 80; g.player.pos.set(g.player.pos.x, -1.2, g.player.pos.z); g.player.swimming = true;
  // find water: walk the spot out to sea
  const isl = g.gen.islands[0];
  for (let r = 10; r < 400; r += 5) { const x = isl.x + r, z = isl.z; if (g.gen.height(x, z) < -3) { await H.go(x, z); g.player.pos.y = -1.3; break; } }
  H.sim(1); out.whereSea = b.where; out.seaY = +g.player.pos.y.toFixed(2); out.swim = g.player.swimming; H.sim(5); out.sea6 = +b.heat.toFixed(1);
  // night
  return out;
});
ok(heat.found && heat.where0 === 'sun' && /°C in the sun/.test(heat.temp0), `out in the open at midday: "${heat.temp0}" (air ${heat.air} °C)`);
ok(heat.sun30 > 5 && heat.sun120 > heat.sun30 && heat.sun120 < 95, `the midday sun heats you up (heat ${heat.sun30} after 30 s, ${heat.sun120} after 2 minutes)`);
ok(heat.hpHot < 96 && heat.tiredHot && /hot/.test(heat.overheatRow), `overheated you lose health and can't run (health ${heat.hpHot} after 4 s)`);
ok(heat.whereRoof === 'shade' && heat.shade20 < 60, `under a roof you're in the shade and cool off (heat 80 → ${heat.shade20} in 20 s)`);
ok(heat.whereSea === 'water' && heat.sea6 < 40, `a swim cools you right down (heat 80 → ${heat.sea6} in 6 s)`);

const night = await page.evaluate(async () => {
  const g = window.__game, b = g.body;
  const t0 = g.params.get('time'); g.timeSkip = 0.5; // 0.35 + 0.5: night
  const O = H.openSpot(); await H.go(O.x, O.z);
  b.heat = 50; H.sim(10);
  const out = { where: b.where, heat: +b.heat.toFixed(1), air: +b.air.toFixed(1), temp: document.getElementById('temp').textContent };
  g.timeSkip = 0; return out;
});
ok(night.where === 'night' && night.heat < 20 && night.air < 26, `at night it's cooler (${night.temp}, heat 50 → ${night.heat})`);

// ---------- 2) water: thirst, coconuts, boiled water, tea; 0 drinks, 9 eats ----------
const water = await page.evaluate(async () => {
  const g = window.__game, b = g.body, out = {};
  const O = H.openSpot(); await H.go(O.x, O.z);
  b.heat = 0; b.water = 100; g.food = 100;
  H.sim(60); out.drain60 = +(100 - b.water).toFixed(2); out.food60 = +(100 - g.food).toFixed(2); // a minute (some of it in the sun)
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  b.water = 50; g.food = 90; g.inv.coconut = 2; g.inv.fishCooked = 1;
  H.key('Digit0'); out.afterCoco = { water: +b.water.toFixed(1), shell: g.inv.cocoShell, coco: g.inv.coconut, fish: g.inv.fishCooked };
  // 9 eats, 0 drinks
  b.water = 95; g.food = 40; H.key('Digit9'); out.ate = { fish: g.inv.fishCooked, food: +g.food.toFixed(0), coco: g.inv.coconut };
  // boil water in the shell at a fire, then drink it
  g.nearFire = () => true;
  g.toggleCraft(true); g.craftMenu.render();
  const btn = document.querySelector('#craft [data-recipe="freshwater"]'); out.recipe = !!btn; btn?.click();
  g.toggleCraft(false); delete g.nearFire;
  out.boiled = { fresh: g.inv.freshwater, shell: g.inv.cocoShell };
  b.water = 30; g.food = 100; H.key('Digit0'); out.drankFresh = { water: +b.water.toFixed(1), fresh: g.inv.freshwater, shell: g.inv.cocoShell };
  // nothing to drink, not hungry
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  b.water = 50; H.key('Digit0'); out.noneToast = document.getElementById('toast').textContent;
  // dying of thirst
  b.water = 0; g.hp = 100; H.sim(5); out.hpThirst = +g.hp.toFixed(1);
  b.water = 100; g.hp = 100;
  return out;
});
ok(water.drain60 > 4.5 && water.drain60 < 10, `water runs down (−${water.drain60} in a minute)`);
ok(water.drain60 > water.food60 * 2, `water runs out well before food (−${water.drain60} water, −${water.food60} food in the same minute)`);
ok(water.afterCoco.water === 80 && water.afterCoco.shell === 1 && water.afterCoco.coco === 1 && water.afterCoco.fish === 1, `0 drinks a coconut (+30) and keeps the shell (${JSON.stringify(water.afterCoco)})`);
ok(water.ate.fish === 0 && water.ate.coco === 1, `9 eats (${JSON.stringify(water.ate)})`);
ok(water.recipe && water.boiled.fresh === 1 && water.boiled.shell === 0, `the shell boils seawater at a fire into fresh water (${JSON.stringify(water.boiled)})`);
ok(water.drankFresh.water === 70 && water.drankFresh.shell === 1, `fresh water gives +40 and the shell back (${JSON.stringify(water.drankFresh)})`);
ok(/coconut/i.test(water.noneToast), `with nothing to drink 0 says where to find some ("${water.noneToast}")`);
ok(water.hpThirst < 97, `with no water at all you lose health (${water.hpThirst})`);

// ---------- 3) coconuts on palms: E shakes them down ----------
const nuts = await page.evaluate(async () => {
  const g = window.__game, out = {};
  // a palm with coconuts on the home island
  const isl = g.gen.islands[0]; let palm = null;
  for (let r = 0; r < 6 && !palm; r++) for (let cx = Math.floor(isl.x / 32) - r; cx <= Math.floor(isl.x / 32) + r && !palm; cx++) for (let cz = Math.floor(isl.z / 32) - r; cz <= Math.floor(isl.z / 32) + r && !palm; cz++) {
    palm = g.veg.items(cx, cz).find((it) => it.kind === 'palm' && it.nuts?.length && it.y > 1.2);
  }
  out.found = !!palm;
  if (!palm) return out;
  let palms = 0, withNuts = 0;
  for (let cx = -3; cx <= 3; cx++) for (let cz = -3; cz <= 3; cz++) for (const it of g.veg.items(Math.floor(isl.x / 32) + cx, Math.floor(isl.z / 32) + cz)) if (it.kind === 'palm') { palms++; if (it.nuts) withNuts++; }
  out.share = +(withNuts / Math.max(1, palms)).toFixed(2);
  out.n = palm.nuts.length;
  // stand 2.2 m from the trunk, look at it
  const a = 2.2; await H.go(palm.x + a, palm.z);
  H.look(palm.x, palm.y + 1.2, palm.z); H.sim(0.3);
  out.hint = g.raftHint;
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  const d0 = g.drops.list.size;
  H.key('KeyE'); await H.wait(200);
  for (let i = 0; i < 30; i++) { window.__step(1, 0.1); await H.wait(40); }
  out.left = g.veg.nutsOn(palm).length;
  const fresh = [...g.drops.list.values()].slice(d0);
  out.dropped = fresh.reduce((s, d) => s + (d.items.coconut || 0), 0);
  out.near = fresh.every((d) => Math.hypot(d.p.x - palm.x, d.p.z - palm.z) < 3);
  // walk over them: they go in the pack
  for (const d of fresh) { g.player.pos.set(d.p.x, d.p.y, d.p.z); for (let i = 0; i < 5; i++) { window.__step(1, 0.1); await H.wait(30); } }
  out.picked = g.inv.coconut;
  out.hintAfter = (H.look(palm.x, palm.y + 1.2, palm.z), H.sim(0.3), g.raftHint);
  // the coconut model is hidden once shaken down
  return out;
});
if (!nuts.found) ok(false, 'found a palm with coconuts');
else {
  ok(nuts.share > 0.2 && nuts.share < 0.5, `about a third of the palms have coconuts (${Math.round(nuts.share * 100)}%)`);
  ok(/shake the palm/.test(nuts.hint), `looking at one says so ("${nuts.hint}")`);
  ok(nuts.left === 0 && nuts.dropped === nuts.n && nuts.near, `E shakes all ${nuts.n} down; they land under its crown (${nuts.dropped} fell, ${nuts.left} left up)`);
  ok(nuts.picked === nuts.n && !/shake/.test(nuts.hintAfter), `walk over them to pick them up (${nuts.picked} in the pack)`);
}

// ---------- 4) sleep: the ground (Z) and a bed (E); passing out ----------
const sleep = await page.evaluate(async () => {
  const g = window.__game, b = g.body, out = {};
  const O = H.openSpot(); await H.go(O.x, O.z);
  g.sleepThreat = () => 'A test'; // the hours don't pass: tests/sleep.mjs does that part
  b.energy = 95; H.key('KeyZ'); out.notTired = !b.sleeping;
  b.energy = 40; H.key('KeyZ'); out.asleep = !!b.sleeping && !b.sleeping.bed; out.overlay = !document.getElementById('sleep').classList.contains('hidden');
  const x0 = g.player.pos.x; g.input.down.add('KeyW'); H.sim(1); g.input.down.delete('KeyW'); out.stays = Math.abs(g.player.pos.x - x0) < 0.01; out.eye = +(g.camera.position.y - g.player.pos.y).toFixed(2);
  const e0 = b.energy; H.sim(10); out.groundRate = +((b.energy - e0) / 10).toFixed(2);
  H.key('KeyW'); out.woke = !b.sleeping && document.getElementById('sleep').classList.contains('hidden');
  // a bed: E sleeps in it, faster, and sets where you wake after dying
  const p = g.player.pos; H.put('bed', p.x + 1.4, p.y, p.z); await H.wait(150); window.__step(2);
  b.energy = 40; H.sim(0.2); out.bedHint = g.raftHint;
  H.key('KeyE'); out.bed = !!b.sleeping?.bed; out.spawn = !!g.spawnPos;
  const e1 = b.energy; H.sim(10); out.bedRate = +((b.energy - e1) / 10).toFixed(2);
  H.sim(30); out.rested = !b.sleeping && b.energy >= 98;
  // something hitting you wakes you up
  b.energy = 40; H.key('KeyZ'); g.hurt(5, null, 'animal:boar'); out.hitWakes = !b.sleeping;
  // asleep in the midday sun you wake up too hot, before it does you real harm
  b.energy = 20; b.heat = 85; g.hp = 100; H.key('KeyZ'); let t = 0; while (b.sleeping && t < 60) { H.sim(1); t++; }
  out.hotWake = !b.sleeping && g.hp > 90 && /too hot/.test(document.getElementById('toast').textContent);
  b.heat = 0;
  // exhausted: no running; at empty you pass out
  b.energy = 10; H.sim(0.2); out.tired = g.player.tired;
  b.energy = 0.01; H.sim(0.3); out.passedOut = !!b.sleeping;
  H.sim(80); out.passedRested = !b.sleeping;
  return out;
});
ok(sleep.notTired && sleep.asleep && sleep.overlay, 'Z sleeps on the ground when you are tired (not when rested); the screen goes dark');
ok(sleep.stays && sleep.eye < 0.6, `asleep you lie still (eyes ${sleep.eye} m up)`);
ok(sleep.groundRate > 1 && sleep.woke, `energy comes back while you sleep (+${sleep.groundRate}/s on the ground); W gets you up`);
ok(/E: sleep/.test(sleep.bedHint) && sleep.bed && sleep.spawn && sleep.bedRate > sleep.groundRate * 1.8, `E on a bed: sleep there, about twice as fast (+${sleep.bedRate}/s), and wake there after dying`);
ok(sleep.rested, 'you wake up by yourself when rested');
ok(sleep.hitWakes, 'being attacked wakes you');
ok(sleep.hotWake, 'asleep in the midday sun you wake up too hot, not dead');
ok(sleep.tired && sleep.passedOut && sleep.passedRested, 'exhausted you can\'t run; at empty you pass out, and come round later');

// ---------- 5) online: water, energy and heat are saved with the player ----------
await page.close();
const code = 'B' + Math.random().toString(36).slice(2, 7).toUpperCase();
const A = await open(`http://localhost:8787/?debug&noloop&name=Ana&autostart=${code}&time=0.35`);
await A.evaluate(async () => { const g = window.__game; g.body.water = 37; g.body.energy = 52; g.body.heat = 12; g.saveNow(true); await new Promise((r) => setTimeout(r, 500)); });
await A.close();
await new Promise((r) => setTimeout(r, 800));
const A2 = await open(`http://localhost:8787/?debug&noloop&name=Ana&autostart=${code}&time=0.35`);
const back = await A2.evaluate(async () => { await new Promise((r) => setTimeout(r, 300)); const b = window.__game.body; return { water: Math.round(b.water), energy: Math.round(b.energy), heat: Math.round(b.heat) }; });
ok(Math.abs(back.water - 37) <= 1 && Math.abs(back.energy - 52) <= 1 && Math.abs(back.heat - 12) <= 2, `water, energy and heat come back when you rejoin (${JSON.stringify(back)})`);

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
