// Diving, salvage, electricity and the quest trail: washed-up boxes and sunken chests, free diving, the sunken
// tender (its dive locker and cargo), the dive set (tank air, fins, mask), the spear and speargun underwater, the
// windmill / cable / battery / compressor / lamp network, and the quest trail (offline, then shared online: a step
// one player finishes is done for both, and the server keeps it). Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(1200); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      put(t, x, y, z, yaw = 0, l = 1) { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m: 'wood', pos: new V(x, y, z), q: g.tool.orientation(), attach: ['t'] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      at(x, y, z, swim = false) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); g.player.swimming = swim; window.__step(2); },
      // the nearest item of a kind to a point (not opened / cut)
      find(kind, x0, z0, R = 220) {
        let best = null, bd = R;
        for (let cx = Math.floor((x0 - R) / 32); cx <= Math.floor((x0 + R) / 32); cx++) for (let cz = Math.floor((z0 - R) / 32); cz <= Math.floor((z0 + R) / 32); cz++)
          for (const it of g.veg.items(cx, cz)) { if (it.kind !== kind || g.veg.cut.has(it.id)) continue; const d = Math.hypot(it.x - x0, it.z - z0); if (d < bd) { bd = d; best = it; } }
        return best;
      },
      flat() {
        for (const isl of g.gen.islands.slice(0, 3)) for (let r = 10; r < isl.r; r += 3) for (let a = 0; a < 6.28; a += 0.25) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          let flat = true;
          for (let dx = -2; dx <= 7 && flat; dx += 1) if (Math.abs(g.gen.height(x + dx, z) - h) > 0.18 || Math.abs(g.gen.height(x + dx, z + 3) - h) > 0.4) flat = false;
          if (h > 3 && h < 12 && flat) { H.at(x, h, z + 3); return [x, h, z]; }
        }
      },
    };
    for (const k of Object.keys(g.inv)) g.inv[k] = 0;
    window.__toasts = []; const t = g.hud.toast.bind(g.hud); g.hud.toast = (m, s) => { window.__toasts.push(m); t(m, s); };
  });
  return page;
}
const settle = async (p) => { await p.waitForTimeout(250); await p.evaluate(() => window.__step(2)); };

const A = await open('autostart=offline&time=0.3');

// ---------- loot: a washed-up box and a sunken chest ----------
const box = await A.evaluate(() => {
  const g = window.__game, isl = g.gen.islands[0], it = H.find('lootbox', isl.x, isl.z, 260);
  if (!it) return null;
  const a = Math.atan2(it.z - isl.z, it.x - isl.x), sx = it.x - Math.cos(a) * 2, sz = it.z - Math.sin(a) * 2;
  H.at(sx, g.gen.height(sx, sz) + 0.05, sz);
  H.look(it.x, it.y + 0.15, it.z);
  const hint = g.raftHint;
  const before = Object.values(g.inv).reduce((a, b) => a + b, 0);
  H.key('KeyE');
  return { hint, id: it.id, before };
});
await settle(A);
const box2 = await A.evaluate((id) => ({ after: Object.values(window.__game.inv).reduce((a, b) => a + b, 0), cut: window.__game.veg.cut.has(id), toast: document.getElementById('toast').textContent }), box?.id);
ok(box && /open the washed-up box/.test(box.hint) && box2.after > box.before && box2.cut, `E opens a washed-up box on the beach ("${box?.hint}" -> "${box2.toast}")`);

const chest = await A.evaluate(() => {
  const g = window.__game, isl = g.gen.islands[0], it = H.find('seachest', isl.x, isl.z, 300);
  if (!it) return null;
  H.at(it.x + 1.6, it.y + 0.2, it.z, true);
  const breath0 = g.breath;
  window.__step(120); // 2 s underwater (you float up a little)
  const breath = g.breath;
  H.at(it.x + 1.6, it.y + 0.2, it.z, true);
  H.look(it.x, it.y + 0.15, it.z);
  const hint = g.raftHint, under = g.player.underwater;
  H.key('KeyE');
  return { hint, under, breath0, breath, id: it.id, y: it.y };
});
await settle(A);
const chest2 = await A.evaluate((id) => ({ cut: window.__game.veg.cut.has(id), toast: document.getElementById('toast').textContent }), chest?.id);
ok(chest && chest.under && chest.breath < chest.breath0 && /sunken chest/.test(chest.hint) && chest2.cut, `E opens a sunken chest ${(-chest?.y).toFixed(1)} m down; without a dive set your breath runs down (${chest?.breath.toFixed(2)}) ("${chest2.toast}")`);

// ---------- the sunken tender: dive locker and cargo ----------
const tender = await A.evaluate(() => {
  const g = window.__game, s = g.quests.tender(), lock = H.find('locker', s.x, s.z, 30);
  H.at(lock.x + 1.8, lock.y + 0.4, lock.z, true);
  H.look(lock.x, lock.y + 0.7, lock.z);
  const hint = g.raftHint;
  H.key('KeyE');
  const got = { scuba: g.inv.scuba, tank: g.diving.tank };
  H.look(lock.x, lock.y + 0.7, lock.z);
  H.key('KeyE');
  const again = g.inv.scuba, toast = document.getElementById('toast').textContent;
  return { hint, got, again, toast, depth: -lock.y };
});
ok(tender.got.scuba === 1 && tender.got.tank === 180 && tender.again === 1 && /already have/.test(tender.toast), `the tender's dive locker (${tender.depth.toFixed(1)} m down) gives one dive set, full tank; a second try gives nothing ("${tender.hint}")`);
const cargo = await A.evaluate(() => {
  const g = window.__game, s = g.quests.tender(), it = H.find('cargo', s.x, s.z, 30);
  H.at(it.x + 1.9, it.y + 0.5, it.z, true);
  H.look(it.x, it.y + 0.3, it.z);
  const p0 = g.inv.parts, c0 = g.inv.copper;
  H.key('KeyE');
  return { p0, c0, id: it.id };
});
await settle(A);
const cargo2 = await A.evaluate(() => ({ parts: window.__game.inv.parts, copper: window.__game.inv.copper }));
ok(cargo2.parts >= cargo.p0 + 2 && cargo2.copper >= cargo.c0 + 2, `a machinery crate in the hold gives machine parts and copper wire (${cargo2.parts} parts, ${cargo2.copper} copper)`);

// ---------- scuba: air from the tank, fins, mask ----------
const scuba = await A.evaluate(() => {
  const g = window.__game, s = g.quests.tender();
  H.at(s.x + 12, -6, s.z + 12, true);
  g.diving.tank = 100; g.breath = 1;
  window.__step(300); // 5 s
  const r = { tank: g.diving.tank, breath: g.breath, far: g.scene.fog.far, mask: !document.getElementById('mask').classList.contains('hidden'), bar: !document.getElementById('bar-tank-row').classList.contains('hidden') };
  // fins: how far you swim in 2 s
  const swim = () => { H.at(s.x + 12, -6, s.z + 12, true); g.player.yaw = 0; g.player.pitch = 0; const x0 = g.player.pos.clone(); g.input.down.add('KeyW'); window.__step(120); g.input.down.delete('KeyW'); return Math.hypot(g.player.pos.x - x0.x, g.player.pos.z - x0.z); };
  r.withFins = swim(); g.inv.scuba = 0; r.without = swim(); H.at(s.x + 12, -6, s.z + 12, true); r.farNoMask = g.scene.fog.far; g.inv.scuba = 1;
  return r;
});
ok(Math.abs(scuba.tank - 95) < 0.5 && scuba.breath > 0.99 && scuba.mask && scuba.bar, `with the dive set you breathe from the tank underwater (100 s -> ${scuba.tank.toFixed(1)} s in 5 s; breath stays full; tank bar and mask showing)`);
ok(scuba.withFins > scuba.without * 1.3 && scuba.far > scuba.farNoMask * 1.6, `fins swim faster (${scuba.withFins.toFixed(1)} m vs ${scuba.without.toFixed(1)} m in 2 s) and the mask sees further (fog ${scuba.far} m vs ${scuba.farNoMask} m)`);

// ---------- hunting underwater: spear and speargun ----------
let spear = await A.evaluate(() => {
  const g = window.__game, s = g.quests.tender();
  for (const id of [...g.mobs.list.keys()]) g.mobs.remove(id);
  g.mobs.spawnAround = () => {}; // no new creatures (sharks) while we test
  H.at(s.x + 30, -5, s.z + 30, true); g.player.yaw = 0; g.player.pitch = 0; window.__step(1);
  g.inv.spear = 1; g.selectSlot(2);
  const c = g.camera.position, m = g.mobs.make('t-fish', 'fish', c.x, c.y - 0.15, c.z - 2.0); m.dk = 0.5;
  const f0 = g.inv.fishRaw;
  g.input.mouseDown[0] = true; window.__step(2); g.input.mouseDown[0] = false; window.__step(40);
  return { f0, alive: g.mobs.list.has('t-fish') };
});
await A.evaluate(async () => { // the fish is left where it was killed: swim to it
  const g = window.__game; await new Promise((r) => setTimeout(r, 100)); window.__step(1);
  for (const d of [...g.drops.list.values()]) { g.player.pos.set(d.p.x, d.p.y - 0.5, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); }
  await new Promise((r) => setTimeout(r, 200)); window.__step(2);
});
spear.fish = (await A.evaluate(() => window.__game.inv.fishRaw)) - spear.f0;
ok(spear.fish === 1 && !spear.alive, 'the spear works underwater: a reef fish 2 m ahead, stabbed, gives raw fish');
const gun = await A.evaluate(() => {
  const g = window.__game;
  Object.assign(g.inv, { hard: 4, rope: 2, iron: 4 });
  const p = g.player.pos;
  H.put('bench', p.x + 2, g.gen.height(p.x + 2, p.z), p.z); // (a bench on the sea floor still counts)
  return true;
});
await settle(A);
let gun2 = await A.evaluate(() => {
  const g = window.__game;
  g.nearBench = () => true;
  g.craft({ id: 'speargun', name: 'Speargun', needs: { hard: 2, rope: 2, iron: 2 }, gives: { speargun: 1, bolt: 2 }, bench: true, max: 1 });
  g.craft({ id: 'bolt', name: 'Spear bolts', needs: { iron: 1, hard: 1 }, gives: { bolt: 4 }, bench: true });
  delete g.nearBench;
  const label0 = document.querySelectorAll('#hotbar .slot')[2].textContent;
  H.key('Digit3');
  window.__step(1);
  const label = document.querySelectorAll('#hotbar .slot')[2].textContent, mode = g.weaponNow() === 'gun', visible = g.diving.gun.visible;
  // a grouper 7 m ahead, then shoot
  g.player.yaw = 0; g.player.pitch = 0; window.__step(1);
  const c = g.camera.position, m = g.mobs.make('t-grp', 'grouper', c.x, c.y - 0.25, c.z - 7);
  m.dk = (0 - m.pos.y) / (0 - g.gen.height(m.pos.x, m.pos.z)); // swims at the depth we put it
  const f0 = g.inv.fishRaw, b0 = g.inv.bolt;
  g.input.mousePressed[0] = true; window.__step(1);
  window.__step(60);
  const bolt = g.diving.bolts[0];
  const res = { dbg: { dead: g.dead, hp: Math.round(g.hp), gun: g.inv.speargun, slot: g.slot, placing: g.placing, toasts: window.__toasts.slice(-4) }, label0, label, mode, visible, f0, killed: !g.mobs.list.has('t-grp'), bolts: g.inv.bolt, b0, stuck: bolt?.stuck };
  // swim to the bolt to get it back
  if (bolt) { window.__step(120); H.at(bolt.mesh.position.x, bolt.mesh.position.y - 0.8, bolt.mesh.position.z, true); window.__step(3); }
  res.back = g.inv.bolt;
  return res;
});
await A.evaluate(async () => { // and the grouper's meat, where it was killed
  const g = window.__game; await new Promise((r) => setTimeout(r, 100)); window.__step(1);
  for (const d of [...g.drops.list.values()]) { g.player.pos.set(d.p.x, d.p.y - 0.5, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); }
  await new Promise((r) => setTimeout(r, 200)); window.__step(2);
});
gun2.fish = (await A.evaluate(() => window.__game.inv.fishRaw)) - gun2.f0;
ok(gun2.label0.includes('Spear') && gun2.label.includes('Speargun') && gun2.mode && gun2.visible, `3 again switches from the spear to the speargun (hotbar: "${gun2.label}")${gun2.mode ? '' : JSON.stringify(gun2.dbg)}`);
ok(gun2.killed && gun2.fish === 3 && gun2.bolts === gun2.b0 - 1, `a bolt kills a grouper 7 m away: it leaves ${gun2.fish} raw fish, one bolt used (${gun2.b0} -> ${gun2.bolts})`);
ok(gun2.back === gun2.b0, `swimming over the spent bolt gets it back (${gun2.back} bolts)`);

// ---------- electricity ----------
const elec = await A.evaluate(() => {
  const g = window.__game;
  for (const id of [...g.mobs.list.keys()]) g.mobs.remove(id);
  const [x, h, z] = H.flat();
  window.E = { x, h, z };
  // windmill at x; a 3 m cable from its terminal (+x side, 0.12 up); the compressor's -x face on the cable's end
  window.E.wm = H.put('windmill', x, h, z);
  window.E.cab = H.put('cable', x + 0.55, h + 0.12, z, 0, 3);
  window.E.cmp = H.put('compressor', x + 0.55 + 3 + 0.6, h, z);
  window.E.lone = H.put('compressor', x, h, z + 4); // not wired
  return [x, h, z];
});
await settle(A);
const net1 = await A.evaluate(() => {
  const g = window.__game, P = g.power;
  window.__step(1);
  const net = P.netFor(E.cmp), lone = P.netFor(E.lone);
  // pick a time with a good wind
  let best = 0, bw = 0;
  for (let k = 0; k < 2000; k++) { const t = g.net.now() + k * 7000, w = P.production(net, t); if (w > bw) { bw = w; best = k * 7000; } if (w > 0.9) break; }
  g.net.clockOffset += best;
  const pc = g.build.pieces.get(E.lone);
  H.at(pc.p.x - 2, pc.p.y, pc.p.z); H.look(pc.p.x, pc.p.y + 0.4, pc.p.z);
  const loneHint = g.raftHint;
  const wm = g.build.pieces.get(E.wm);
  H.at(wm.p.x - 2.5, wm.p.y, wm.p.z); H.look(wm.p.x, wm.p.y + 1.5, wm.p.z);
  return { sources: net.sources.length, users: net.users.length, cables: net.cables, lone: lone.sources.length, loneHint, wmHint: g.raftHint, prod: P.production(net, g.net.now()) };
});
ok(net1.sources === 1 && net1.users === 1 && net1.cables === 1 && net1.lone === 0 && /not wired/.test(net1.loneHint), `a cable from the windmill's terminal to the compressor wires them together; one with no cable isn't ("${net1.loneHint}")`);
ok(net1.prod > 0.5 && /Windmill: .*making/.test(net1.wmHint), `the windmill makes power when the wind blows ("${net1.wmHint}")`);
const fill = await A.evaluate(() => {
  const g = window.__game, pc = g.build.pieces.get(E.cmp);
  g.diving.tank = 60;
  H.at(pc.p.x, pc.p.y, pc.p.z + 2); H.look(pc.p.x, pc.p.y + 0.4, pc.p.z);
  const hint = g.raftHint;
  H.key('KeyE');
  const filling = !!g.power.fill;
  window.__step(300); // 5 s
  return { hint, filling, tank: g.diving.tank, hint2: g.raftHint };
});
ok(fill.filling && fill.tank > 64 && fill.tank < 90, `E at the compressor fills the tank from the wind (60 s -> ${fill.tank.toFixed(1)} s of air in 5 s) ("${fill.hint2}")`);
// a battery on the same cable: it charges from the windmill, and in a calm the compressor runs off it
const bat = await A.evaluate(() => {
  const g = window.__game, E = window.E;
  g.power.stopFill();
  E.bat = H.put('battery', E.x + 2, E.h, E.z + 0.33); // its -z face touching the cable
  return true;
});
await settle(A);
const bat2 = await A.evaluate(() => {
  const g = window.__game, P = g.power, pc = g.build.pieces.get(E.bat), net = P.netFor(E.bat);
  const linked = net === P.netFor(E.cmp);
  pc.rec.c = g.net.now() - 120000; pc.rec.e = 0; P.cache.clear(); // as if it had stood there for 2 minutes
  const charged = P.charge(pc);
  // now a calm: find a time with no wind
  let calm = null;
  for (let k = 0; k < 4000; k++) { const t = g.net.now() + k * 5000; if (P.production(net, t) === 0) { calm = k * 5000; break; } }
  const keep = charged;
  pc.rec.e = keep; g.net.clockOffset += calm; pc.rec.c = g.net.now(); P.cache.clear();
  const cmp = g.build.pieces.get(E.cmp);
  g.diving.tank = 30;
  H.at(cmp.p.x, cmp.p.y, cmp.p.z + 2); H.look(cmp.p.x, cmp.p.y + 0.4, cmp.p.z);
  const hint = g.raftHint;
  H.key('KeyE');
  window.__step(300);
  const tank = g.diving.tank;
  P.stopFill();
  return { linked, charged, calm, hint, tank, after: P.charge(pc), recE: pc.rec.e };
});
await settle(A);
ok(bat2.linked && bat2.charged > 40 && bat2.charged <= 200, `a battery touching the cable joins the network and charges from the wind (${bat2.charged.toFixed(0)} units in 2 minutes)`);
ok(bat2.calm !== null && bat2.tank > 45 && bat2.after < bat2.charged - 5 && Math.abs(bat2.recE - bat2.after) < 0.5, `in a calm the compressor runs off the battery (tank 30 -> ${bat2.tank.toFixed(0)} s; battery ${bat2.charged.toFixed(0)} -> ${bat2.after.toFixed(0)}, written back)`);
// a lamp: lit at night when there's power
const lamp = await A.evaluate(() => {
  const g = window.__game, E = window.E;
  E.lamp = H.put('lamp', E.x + 3.4, E.h, E.z - 0.18); // its +z face against the cable
  return true;
});
await settle(A);
const lamp2 = await A.evaluate(() => {
  const g = window.__game, P = g.power;
  window.__step(2);
  const day = P.bulbs.get(E.lamp)?.material.color.r;
  g.params.set('time', '0.85');
  g.build.pieces.get(E.bat).rec.e = 150; P.cache.clear();
  window.__step(30);
  const night = P.bulbs.get(E.lamp)?.material.color.r, light = P.lights.some((l) => l.intensity > 0);
  g.params.set('time', '0.3');
  return { day, night, light, net: P.netFor(E.lamp) === P.netFor(E.cmp) };
});
ok(lamp2.net && lamp2.day < 1 && lamp2.night > 2 && lamp2.light, 'an electric lamp on the network stays dark by day and lights up at night');

// ---------- the quest trail (offline) ----------
const q = await A.evaluate(async () => {
  const g = window.__game, Q = g.quests;
  Q.set(0);
  const t0 = Q.step.title, panel = document.getElementById('quest').innerText;
  for (let i = 0; i < 3; i++) Q.count('gather', 'drift');
  window.__step(40); await new Promise((r) => setTimeout(r, 50)); window.__step(2);
  const s1 = Q.s, t1 = Q.step.title;
  Q.set(3); // 'Build a campfire': already done in this world? place one
  const p = g.player.pos;
  H.put('campfire', p.x + 6, g.gen.height(p.x + 6, p.z), p.z);
  await new Promise((r) => setTimeout(r, 100));
  window.__step(40); await new Promise((r) => setTimeout(r, 50)); window.__step(2);
  const marker = !document.getElementById('quest-marker').classList.contains('hidden');
  H.key('KeyJ');
  const folded = document.getElementById('quest').classList.contains('small');
  H.key('KeyJ');
  return { t0, panel, s1, t1, s2: Q.s, t2: Q.step.title, marker, folded };
});
ok(/Gather branches/.test(q.t0) && /Press 2 for the axe/.test(q.panel), `the trail starts with "${q.t0}" and says how ("${q.panel.split('\n').pop().slice(0, 60)}…")`);
ok(q.s1 === 1 && q.t1 === 'Cut bushes for fibre', `picking up 3 driftwood finishes the step: next "${q.t1}"`);
ok(q.s2 === 4 && q.t2 === 'Light the fire' && q.marker && q.folded, `a campfire finishes "Build a campfire"; "${q.t2}" shows a marker over the fire; J folds the panel (${JSON.stringify(q)})`);
const all = await A.evaluate(() => {
  const g = window.__game, Q = g.quests, errs = [], titles = [];
  const { QUESTS } = { QUESTS: Array.from({ length: 40 }, (_, i) => { Q.set(i); return Q.step; }).filter(Boolean) };
  QUESTS.forEach((st, i) => {
    titles.push(st.title);
    try { st.how(); st.done(g, {}); st.progress?.(g, {}); st.target?.(Q, g); } catch (e) { errs.push(`${st.id}: ${e.message}`); }
    if (!/<kbd>|<b>/.test(st.how())) errs.push(`${st.id}: no how-to`);
  });
  return { n: QUESTS.length, errs, last: titles[titles.length - 1] };
});
ok(all.n === 29 && !all.errs.length && all.last === "Mara's six plants", `all ${all.n} steps say how (keys, recipes) and their checks and markers run (${all.errs.join('; ') || 'no errors'})`);
await A.close();

// ---------- online: shared quest trail, shared loot, tank saved ----------
const code = 'Q' + Math.random().toString(36).slice(2, 7).toUpperCase();
const P1 = await open(`autostart=${code}&time=0.3`, 'Ana');
const P2 = await open(`autostart=${code}&time=0.3`, 'Ben');
const sh = await P1.evaluate(async () => {
  const g = window.__game, Q = g.quests, s0 = Q.s;
  for (let i = 0; i < 3; i++) Q.count('gather', 'drift');
  window.__step(40);
  await new Promise((r) => setTimeout(r, 600)); window.__step(2);
  return { s0, s: Q.s };
});
await P2.waitForTimeout(300);
const sh2 = await P2.evaluate(() => { window.__step(2); return { s: window.__game.quests.s, toast: window.__toasts.find((t) => /Quest done/.test(t)) || '' }; });
ok(sh.s0 === 0 && sh.s === 1 && sh2.s === 1 && /Quest done \(Ana\)/.test(sh2.toast), `Ana finishes a quest step and it's done for Ben too ("${sh2.toast}" ${JSON.stringify([sh, sh2.s])})`);
// loot: Ana opens a box, Ben can't open the same one
const lb = await P1.evaluate(async () => {
  const g = window.__game, isl = g.gen.islands[0], it = H.find('lootbox', isl.x, isl.z, 260);
  const a = Math.atan2(it.z - isl.z, it.x - isl.x), sx = it.x - Math.cos(a) * 2, sz = it.z - Math.sin(a) * 2;
  H.at(sx, g.gen.height(sx, sz) + 0.05, sz); H.look(it.x, it.y + 0.15, it.z);
  H.key('KeyE');
  await new Promise((r) => setTimeout(r, 600)); window.__step(2);
  return { id: it.id, x: it.x, y: it.y, z: it.z, cut: g.veg.cut.has(it.id) };
});
const lb2 = await P2.evaluate((b) => { window.__step(2); return window.__game.veg.cut.has(b.id); }, lb);
ok(lb.cut && lb2, 'a box Ana opens is gone for Ben too (the server remembers it)');
// tank saved under your name
await P1.evaluate(() => { const g = window.__game; g.inv.scuba = 1; g.diving.tank = 77; g.saveNow(true); });
await P1.waitForTimeout(500);
await P1.close();
const P3 = await open(`autostart=${code}&time=0.3`, 'Ana');
const back = await P3.evaluate(() => { const g = window.__game; return { s: g.quests.s, tank: g.diving.tank }; });
ok(back.s === 1 && back.tank === 77, `coming back: the world's quest step (${back.s + 1}) and your tank (${back.tank} s) are kept`);

await browser.close();
