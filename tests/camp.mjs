// Camp life: lighting a fire with the bow drill (and the skill), feeding it, torches lit at a fire, the shared
// chest, fish and bird traps, the fishing rod (cast, bite, reel), and birds (flee, fly, loot). Online: the chest,
// fires and traps are shared and kept by the server; skills are saved. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(1500); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      put(t, x, y, z) { g.tool.type = t; g.tool.len[t] = 1; g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l: 1, m: 'wood', pos: new V(x, y, z), q: g.tool.orientation(), attach: ['t'] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      flat() {
        const isl = g.gen.islands[0];
        for (let r = 20; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h > 3 && h < 10 && Math.abs(g.gen.height(x + 4, z) - h) + Math.abs(g.gen.height(x, z + 4) - h) < 0.5) { g.player.pos.set(x, h, z); g.player.vel.set(0, 0, 0); window.__step(1); return [x, h, z]; }
        }
      },
      // a beach spot looking out to sea: [standing x, y, z, sea x, z]
      shore() {
        const isl = g.gen.islands[0];
        for (let a = 0; a < 6.28; a += 0.1) for (let r = isl.r * 0.5; r < isl.r * 1.4; r += 1) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h > 0.4 && h < 1.4) {
            const sx = x + Math.cos(a) * 9, sz = z + Math.sin(a) * 9;
            if (g.gen.height(sx, sz) < -1.5 && g.gen.height(x + Math.cos(a) * 4, z + Math.sin(a) * 4) < 0) return [x, h, z, sx, sz];
          }
        }
      },
      // play the bow drill well (or badly)
      drill(good = true) {
        const f = () => g.camp.fg;
        for (let i = 0; i < 80 && f() && f().stage === 'drill'; i++) { H.key(good ? (i % 2 ? 'KeyA' : 'KeyD') : 'KeyA'); window.__step(good ? 14 : 4); }
        return f() ? f().stage : 'gone';
      },
      blow() {
        for (let i = 0; i < 900 && g.camp.fg; i++) {
          if (g.camp.fg.glow < 66) g.input.down.add('Space'); else g.input.down.delete('Space');
          window.__step(1);
        }
        g.input.down.delete('Space');
      },
    };
    for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  });
  return page;
}
const settle = async (p) => { await p.waitForTimeout(200); await p.evaluate(() => window.__step(1)); };

// ---------- fire ----------
const A = await open('autostart=offline&time=0.3');
const fire0 = await A.evaluate(() => {
  const g = window.__game, [x, h, z] = H.flat();
  Object.assign(g.inv, { fiber: 3, drift: 4, fishRaw: 1, torch: 1 });
  window.FIRE = H.put('campfire', x, h, z - 2);
  return { x, h, z };
});
await settle(A);
const unlit = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(FIRE);
  H.look(pc.p.x, pc.p.y + 0.2, pc.p.z);
  return { lit: g.camp.isLit(pc), near: g.nearFire(), flame: g.fires.get(FIRE).flame.visible, hint: g.camp.hint(), fires: g.camp.litFires().length };
});
ok(!unlit.lit && !unlit.near && !unlit.flame && unlit.fires === 0 && /light the fire/.test(unlit.hint), `a new campfire is cold: no flame, no cooking, no protection ("${unlit.hint}")`);

const bad = await A.evaluate(() => { const g = window.__game; g.camp.use(); const st = H.drill(false); const heat = g.camp.fg?.heat; g.camp.endFireGame(false); return { st, heat, fiber: g.inv.fiber }; });
ok(bad.st === 'drill' && bad.heat < 20 && bad.fiber === 3, `hammering one key only slips the cord (heat ${bad.heat?.toFixed(1)}; no tinder used)`);

const lit = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(FIRE);
  g.camp.use();
  const busy = g.player.busy, shown = !document.getElementById('firegame').classList.contains('hidden');
  const st = H.drill(true);
  H.blow();
  return { busy, shown, st, fg: !!g.camp.fg, min: pc.min, q: pc.rec.q, near: [...g.build.near(pc.p.x - 1, pc.p.z - 1, pc.p.x + 1, pc.p.z + 1)].length };
});
await settle(A);
const lit2 = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(FIRE);
  window.__step(2);
  return { lit: g.camp.isLit(pc), left: +((pc.rec.f - g.net.now()) / 60000).toFixed(1), skill: g.skills.fire, fiber: g.inv.fiber, near: g.nearFire(), flame: g.fires.get(FIRE).flame.visible, busy: g.player.busy };
});
ok(lit.busy && lit.shown && lit.st === 'blow', 'E starts the bow drill (you stand still); steady A/D strokes make an ember');
ok(lit2.lit && lit2.left >= 3 && lit2.left <= 5 && lit2.skill === 1 && lit2.fiber === 2 && lit2.near && lit2.flame && !lit2.busy, `blowing it in the band lights the fire for 5 min; skill up, one fibre used (${JSON.stringify(lit2)})`);

const fuel = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(FIRE), f0 = pc.rec.f;
  g.camp.use();
  return { drift: g.inv.drift, f0 };
});
await settle(A);
const fuel2 = await A.evaluate((f0) => { const g = window.__game, pc = g.build.pieces.get(FIRE); return Math.round((pc.rec.f - f0) / 1000); }, fuel.f0);
ok(fuel.drift === 3 && fuel2 === 180, `E with driftwood adds 3 minutes (+${fuel2} s)`);

const torch = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(FIRE), p0 = g.player.pos.clone();
  g.player.pos.set(pc.p.x + 30, g.gen.height(pc.p.x + 30, pc.p.z), pc.p.z); window.__step(1);
  g.camp.toggleTorch(); const far = g.torchOn;
  g.player.pos.copy(p0); window.__step(1);
  g.camp.toggleTorch(); const near = g.torchOn;
  g.camp.torchLeft = 50; window.__step(6); const out = g.torchOn;
  return { far, near, out };
});
ok(!torch.far && torch.near && !torch.out, 'a torch only lights at a burning fire, and burns out');
const dead = await A.evaluate(() => { const g = window.__game, pc = g.build.pieces.get(FIRE); pc.rec.f = g.net.now() - 1000; window.__step(2); return { lit: g.camp.isLit(pc), flame: g.fires.get(FIRE).flame.visible, near: g.nearFire() }; });
ok(!dead.lit && !dead.flame && !dead.near, 'when the wood runs out the fire goes out');

// ---------- chest ----------
const chest = await A.evaluate(() => {
  const g = window.__game, [x, h, z] = H.flat();
  Object.assign(g.inv, { palm: 10, stone: 4 });
  window.CHEST = H.put('chest', x + 2, h, z);
  return 1;
});
await settle(A);
await A.evaluate(() => { const g = window.__game; g.camp.openChest(CHEST); });
await A.click('#chest [data-move="put"][data-k="palm"]', { modifiers: ['Shift'] });
await settle(A);
await A.click('#chest [data-move="put"][data-k="stone"]');
await settle(A);
await A.click('#chest [data-move="take"][data-k="palm"]');
await settle(A);
const ch = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(CHEST);
  const r = { items: pc.rec.items, palm: g.inv.palm, stone: g.inv.stone, open: !document.getElementById('chest').classList.contains('hidden') };
  g.camp.closeChest();
  g.net.sendBuild({ op: 'del', id: CHEST });
  return r;
});
await settle(A);
const chestStill = await A.evaluate(() => window.__game.build.pieces.has(CHEST));
ok(ch.open && ch.items.palm === 9 && ch.items.stone === 1 && ch.palm === 1 && ch.stone === 3, `the chest panel moves things in and out (chest ${JSON.stringify(ch.items)}, pack palm ${ch.palm} stone ${ch.stone})`);
ok(chestStill, 'a chest with things in it can\'t be taken down');

// ---------- compost ----------
const comp = await A.evaluate(() => {
  const g = window.__game, [x, h, z] = H.flat();
  g.inv.leaves = 10; g.inv.compost = 0;
  window.CP = H.put('compost', x - 2, h, z + 1);
  return 1;
});
await settle(A);
const comp2 = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(CP);
  g.player.pos.set(pc.p.x, g.gen.height(pc.p.x, pc.p.z + 1.7) + 0.05, pc.p.z + 1.7); g.player.vel.set(0, 0, 0); window.__step(10); H.look(pc.p.x, pc.p.y + 0.3, pc.p.z); H.look(pc.p.x, pc.p.y + 0.3, pc.p.z);
  const hint0 = g.camp.hint();
  const dbg = { hit: g.build.raycast(g.camera.position, g.player.lookDir(), 3.2)?.piece?.t, cam: g.camera.position.toArray().map((v) => +v.toFixed(1)), pc: pc.p.toArray().map((v) => +v.toFixed(1)), fg: !!g.camp.fg, min: pc.min, q: pc.rec.q, near: [...g.build.near(pc.p.x - 1, pc.p.z - 1, pc.p.x + 1, pc.p.z + 1)].length };
  g.camp.use(); // leaves in
  return { hint0, dbg };
});
await settle(A);
const comp3 = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(CP);
  const r = { leaves: g.inv.leaves, q: pc.rec.lv };
  pc.rec.c -= 5 * 60000; // five minutes later
  r.hint = g.camp.hint();
  g.camp.use(); // take the compost
  return r;
});
await settle(A);
const comp4 = await A.evaluate(() => ({ compost: window.__game.inv.compost, q: window.__game.build.pieces.get(CP).rec.lv }));
ok(/put in 10 leaves/.test(comp2.hint0) && comp3.leaves === 0 && comp3.q === 10, `E puts leaves in the compost heap ("${comp2.hint0}" ${JSON.stringify(comp2.dbg)})`);
ok(/take 2 compost/.test(comp3.hint) && comp4.compost === 2 && comp4.q === 4, `they rot down: 2 compost after 5 minutes (3 leaves each), 4 leaves still rotting ("${comp3.hint}")`);

// ---------- traps ----------
const traps = await A.evaluate(() => {
  const g = window.__game, s = H.shore(), V = g.camera.position.constructor;
  const [x, h, z, sx, sz] = s;
  // fish trap: refused on land, fine in shallow water
  const land = g.tool.placeCheck('fishtrap', new V(x, h, z));
  let wx = x, wz = z;
  for (let k = 0; k < 40; k++) { const t = k / 40; wx = x + (sx - x) * t; wz = z + (sz - z) * t; const d = -g.gen.height(wx, wz); if (d > 0.6 && d < 2.5) break; }
  const sea = g.tool.placeCheck('fishtrap', new V(wx, g.gen.height(wx, wz), wz));
  const birdSea = g.tool.placeCheck('birdtrap', new V(wx, g.gen.height(wx, wz), wz));
  window.FT = H.put('fishtrap', wx, g.gen.height(wx, wz), wz);
  window.BT = H.put('birdtrap', x, h, z);
  g.player.pos.set(x, h, z); g.player.vel.set(0, 0, 0);
  return { land, sea, birdSea };
});
await settle(A);
const tr = await A.evaluate(() => {
  const g = window.__game, ft = g.build.pieces.get(FT), bt = g.build.pieces.get(BT), now = g.net.now();
  const fresh = g.camp.catchCount(ft);
  ft.rec.c = now - 9 * 60000; bt.rec.c = now - 25 * 60000;
  g.camp.catchT = 0; window.__step(2); // (the catch meshes refresh twice a second)
  const n = { fish: g.camp.catchCount(ft), bird: g.camp.catchCount(bt), meshes: g.camp.catchMeshes.size };
  g.net.sendBuild({ op: 'collect', id: FT }); g.net.sendBuild({ op: 'collect', id: BT });
  return { fresh, ...n };
});
await settle(A);
const tr2 = await A.evaluate(() => { const g = window.__game; g.net.sendBuild({ op: 'collect', id: FT }); return { fish: g.inv.fishRaw, bird: g.inv.birdRaw, left: g.camp.catchCount(g.build.pieces.get(FT)) }; });
await settle(A);
const tr3 = await A.evaluate(() => window.__game.inv.fishRaw);
ok(/sea/.test(traps.land) && !traps.sea && /land/.test(traps.birdSea), `fish traps go in shallow water, bird traps on land ("${traps.land}" / "${traps.birdSea}")`);
ok(tr.fresh === 0 && tr.fish === 2 && tr.bird === 1 && tr.meshes === 2, `traps fill up over time: 2 fish after 9 min, 1 bird (holds 1), and you can see them inside (${JSON.stringify(tr)})`);
ok(tr2.fish === 2 + 1 && tr2.bird === 1 && tr2.left === 0 && tr3 === 3, `E empties them (+2 raw fish, +1 raw bird); an empty trap gives nothing (${JSON.stringify(tr2)})`);

// ---------- fishing ----------
const fish = await A.evaluate(() => {
  const g = window.__game, [x, h, z, sx, sz] = H.shore();
  g.player.pos.set(x, h + 0.05, z); g.player.vel.set(0, 0, 0); window.__step(2);
  g.inv.rod = 1; g.inv.spear = 1; g.inv.fishRaw = 0;
  g.selectSlot(0); const first = 'spear', hand = g.inv.rod > 0 ? 'rod' : '';
  const label = document.querySelectorAll('#hotbar .slot')[0].textContent;
  H.look(sx, -0.2, sz); window.__step(1);
  // too soon
  g.input.mousePressed[0] = true; window.__step(1);
  window.__step(50);
  const waiting = g.fishing.state;
  g.input.mousePressed[0] = true; window.__step(1);
  const scared = g.fishing.state;
  // properly: cast, wait for the bite, strike, reel
  g.input.mousePressed[0] = true; window.__step(1); window.__step(50);
  g.fishing.biteAt = g.time; g.fishing.nibbles = []; window.__step(2);
  const bite = g.fishing.state;
  g.input.mousePressed[0] = true; window.__step(1);
  const reel = g.fishing.state;
  let maxT = 0;
  for (let i = 0; i < 2400 && g.fishing.state === 'reel'; i++) { g.input.mouseDown[0] = g.fishing.tension < 65; maxT = Math.max(maxT, g.fishing.tension); window.__step(1); }
  g.input.mouseDown[0] = false;
  return { first, hand, label, waiting, scared, bite, reel, end: g.fishing.state, fish: g.inv.fishRaw, skill: g.skills.fish, maxT: Math.round(maxT) };
});
ok(fish.first === 'spear' && fish.hand === 'rod' && /Rod/.test(fish.label), `the rod is in slot 1 ("${fish.label}")`);
ok(fish.waiting === 'waiting' && fish.scared === 'idle', 'cast onto water; striking before the bite scares the fish off');
ok(fish.bite === 'bite' && fish.reel === 'reel' && fish.end === 'idle' && fish.fish >= 1 && fish.skill > 0, `strike on the bite, reel with care: caught ${fish.fish} fish (line peaked at ${fish.maxT}%, skill ${fish.skill})`);
const snap = await A.evaluate(() => {
  const g = window.__game, [x, h, z, sx, sz] = H.shore();
  H.look(sx, -0.2, sz);
  g.input.mousePressed[0] = true; window.__step(1); window.__step(50);
  g.fishing.biteAt = g.time; g.fishing.nibbles = []; window.__step(2);
  g.input.mousePressed[0] = true; window.__step(1);
  g.fishing.big = true;
  for (let i = 0; i < 2400 && g.fishing.state === 'reel'; i++) { g.input.mouseDown[0] = true; window.__step(1); }
  g.input.mouseDown[0] = false;
  return { state: g.fishing.state, toast: document.getElementById('toast').textContent };
});
ok(snap.state === 'idle' && /Snap|snapped/.test(snap.toast), `reeling a big one without letting up snaps the line ("${snap.toast}")`);

// ---------- birds ----------
const birds = await A.evaluate(() => {
  const g = window.__game, m = g.mobs, [x, h, z] = H.flat(), p = g.player.pos;
  m.clear();
  const players = [{ id: g.net.id, pos: p, alive: true, ride: false }];
  for (let i = 0; i < 40; i++) m.spawnAround(players, 0, g.net.id);
  const kinds = [...new Set([...m.list.values()].filter((b) => b.type === 'fowl' || b.type === 'pigeon' || b.type === 'piper').map((b) => b.type))];
  m.clear();
  // a pigeon 2 m away flies off; a junglefowl runs
  m.make('pg', 'pigeon', x + 2, g.gen.height(x + 2, z), z); m.make('jf', 'fowl', x - 2, g.gen.height(x - 2, z), z);
  for (let i = 0; i < 30; i++) m.simulate(1 / 30, players, [], 0, g.net.id);
  const pg = m.list.get('pg'), jf = m.list.get('jf');
  const r = { flying: pg.fly, high: +(pg.pos.y - h).toFixed(1), fowlAway: +(Math.hypot(jf.pos.x - x, jf.pos.z - z)).toFixed(1) };
  const away = [{ id: g.net.id, pos: p.clone().set(x + 60, h, z), alive: true, ride: false }]; // walk off, let it land
  for (let i = 0; i < 400 && pg.fly; i++) m.simulate(1 / 30, away, [], 0, g.net.id);
  r.landed = !pg.fly && m.list.has('pg');
  p.set(x, h, z);
  // a spear hit kills a bird: meat and feathers
  g.inv.birdRaw = 0; g.inv.feather = 0;
  g.onKill('jf', 'fowl', g.net.id);
  m.clear();
  return { kinds, ...r };
});
await A.evaluate(async () => { // the bird drops where it fell: walk over it
  const g = window.__game;
  await new Promise((res) => setTimeout(res, 100)); window.__step(1);
  for (const d of [...g.drops.list.values()]) { g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); }
  await new Promise((res) => setTimeout(res, 200)); window.__step(2);
});
Object.assign(birds, await A.evaluate(() => ({ meat: window.__game.inv.birdRaw, feather: window.__game.inv.feather })));
ok(birds.kinds.length >= 1, `birds come out by day (${birds.kinds.join(', ')})`);
ok(birds.flying && birds.high > 1 && birds.fowlAway > 2.5 && birds.landed, `come too close and a pigeon flies off (${birds.high} m up) and lands again; a junglefowl runs (${birds.fowlAway} m)`);
ok(birds.meat === 1 && birds.feather === 2, 'a junglefowl gives meat and feathers');
await A.close();

// ---------- online: shared chest, fire, traps; skills saved ----------
const code = 'CP' + Math.floor(Math.random() * 1e5);
const P1 = await open(`autostart=${code}&time=0.3`, 'Ana');
const P2 = await open(`autostart=${code}&time=0.3`, 'Ben');
const ids = await P1.evaluate(() => {
  const g = window.__game, [x, h, z] = H.flat();
  Object.assign(g.inv, { palm: 20, rope: 2, stone: 10, drift: 5, iron: 3 });
  return { chest: H.put('chest', x + 2, h, z), fire: H.put('campfire', x - 2, h, z), trap: H.put('birdtrap', x, h, z + 2) };
});
await P1.waitForTimeout(600);
await P1.evaluate((i) => { const g = window.__game; g.net.sendBuild({ op: 'chest', id: i.chest, k: 'iron', n: 3 }); g.net.sendBuild({ op: 'fire', id: i.fire, f: g.net.now() + 300000 }); }, ids);
await P1.waitForTimeout(600);
const seen = await P2.evaluate((i) => {
  const g = window.__game; window.__step(1);
  return { items: g.build.pieces.get(i.chest)?.rec.items, lit: g.camp.isLit(g.build.pieces.get(i.fire)) };
}, ids);
await P2.evaluate((i) => { const g = window.__game; g.inv.iron = 0; g.net.sendBuild({ op: 'chest', id: i.chest, k: 'iron', n: -2 }); g.net.sendBuild({ op: 'chest', id: i.chest, k: 'iron', n: -5 }); }, ids);
await P2.waitForTimeout(600);
const after = await Promise.all([P1.evaluate((i) => ({ items: window.__game.build.pieces.get(i.chest).rec.items, iron: window.__game.inv.iron }), ids), P2.evaluate(() => window.__game.inv.iron)]);
ok(seen.items?.iron === 3 && seen.lit, `the other player sees what's in the chest and that the fire is burning (${JSON.stringify(seen)})`);
ok(after[0].items.iron === 1 && after[1] === 2 && after[0].iron === 0, `they take 2 iron out; taking more than is there is refused (chest ${JSON.stringify(after[0].items)}, Ben ${after[1]})`);
// a trap can't be emptied before it caught anything (the server keeps the clock)
await P2.evaluate((i) => { const g = window.__game; g.inv.birdRaw = 0; g.net.sendBuild({ op: 'collect', id: i.trap }); }, ids);
await P2.waitForTimeout(500);
const cheat = await P2.evaluate(() => window.__game.inv.birdRaw);
ok(cheat === 0, 'the server won\'t let a trap be emptied before it caught anything');
await P1.evaluate(() => { const g = window.__game; g.skills.fire = 4.5; g.skills.fish = 2; g.saveNow(true); });
await P1.waitForTimeout(600);
await P1.close();
const P3 = await open(`autostart=${code}&time=0.3`, 'Ana');
const sk = await P3.evaluate(() => window.__game.skills);
ok(sk.fire === 4.5 && sk.fish === 2, `skills are saved (${JSON.stringify(sk)})`);
await browser.close();
