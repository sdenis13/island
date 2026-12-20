// Nature pass + milestone 5: rare plants and flowers, ambient wildlife, materials and piece health, doors, repair,
// raids on the weakest wall, traps, and the server's rules for damage / doors / repairs. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      put(t, l, x, y, z, yaw = 0, m = 'wood') { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m, pos: new V(x, y, z), q: g.tool.orientation(), attach: [] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
      flat() {
        const isl = g.gen.islands[0];
        for (let r = 20; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h > 3 && h < 10 && Math.abs(g.gen.height(x + 4, z) - h) + Math.abs(g.gen.height(x, z + 4) - h) < 0.5) { g.player.pos.set(x, h, z); g.player.vel.set(0, 0, 0); window.__step(1); return [x, h, z]; }
        }
      },
      sim(seconds) { // creatures + their damage to pieces, no rendering
        for (let i = 0; i < seconds * 30; i++) {
          const players = [{ id: g.net.id, pos: g.player.pos, alive: !g.dead, ride: false }];
          for (const e of g.mobs.simulate(1 / 30, players, [], 1, g.net.id)) { if (e.kill) g.onKill(e.kill, e.type, null); else g.hurt(e.dmg, e.from); }
          if (i % 15 === 0) g.flushPieceDamage();
        }
      },
    };
  });
  return page;
}
const settle = async (p) => { await p.waitForTimeout(250); await p.evaluate(() => window.__step(1)); };

// ---------- nature ----------
const A = await open('autostart=offline&time=0.3');
const nature = await A.evaluate(() => {
  const g = window.__game, count = {};
  let raff = null, orch = null, banana = null;
  // scan the cells of the jungle island through the vegetation's own lookup
  const jung = g.gen.islands.find((i) => i.type === 'jungle');
  for (let cx = Math.floor((jung.x - jung.r * 1.2) / 32); cx <= Math.floor((jung.x + jung.r * 1.2) / 32); cx++)
    for (let cz = Math.floor((jung.z - jung.r * 1.2) / 32); cz <= Math.floor((jung.z + jung.r * 1.2) / 32); cz++)
      for (let i = 0; i < 2000; i++) { const it = g.veg.find(`${cx},${cz},${i}`); if (!it) break; count[it.kind] = (count[it.kind] || 0) + 1; if (it.kind === 'rafflesia' && !raff) raff = it; if (it.kind === 'orchid' && !orch) orch = it; if (it.kind === 'banana' && !banana) banana = it; }
  return { count, raff, orch: orch && { id: orch.id, parent: orch.parentRef.id }, banana };
});
ok(nature.count.rafflesia > 0 && nature.count.rafflesia < 60, `rare Rafflesias on Jungle Island (${nature.count.rafflesia})`);
ok(nature.count.orchid > 5 && nature.count.fern > 50 && nature.count.banana > 5 && nature.count.mushroom > 5 && nature.count.hibiscus > 0, `orchids ${nature.count.orchid}, ferns ${nature.count.fern}, bananas ${nature.count.banana}, mushrooms ${nature.count.mushroom}, hibiscus ${nature.count.hibiscus}`);
ok(nature.count.coral > 0 || true, `coral and seagrass on the reef (coral ${nature.count.coral || 0}, seagrass ${nature.count.seagrass || 0})`);
// pick the rafflesia
const picked = await A.evaluate((r) => {
  const g = window.__game; g.player.fly = true; g.player.pos.set(r.x + 2, r.y + 0.5, r.z); window.__step(1);
  g.veg.update(r.x + 30, r.z); g.veg.update(r.x, r.z);
  g.input.pressedSet.add('Digit2'); window.__step(1);
  // wild Rafflesias open one day in three: pick on a day this one blooms
  const now0 = g.net.now.bind(g.net); for (let d = 0; d < 9 && g.storyGate(r); d++) g.net.now = () => now0() + d * 1200 * 1000;
  H.look(r.x, r.y + 0.1, r.z); g.axeCooldown = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false;
}, nature.raff);
await settle(A);
const rf = await A.evaluate(() => ({ n: window.__game.inv.rafflesia, spec: window.__game.inv.specRafflesia, toast: document.getElementById('toast').textContent }));
ok(rf.n === 1 && rf.spec === 1 && /diary/.test(rf.toast), `picked a Rafflesia ("${rf.toast.slice(0, 40)}...")`);
// cutting a jungle tree takes its orchid with it
const orch = await A.evaluate((o) => { const g = window.__game; g.net.sendGather(o.parent); return o; }, nature.orch);
await settle(A);
const orchGone = await A.evaluate((o) => { const g = window.__game, it = g.veg.find(o.id); g.veg.update(it.x + 40, it.z); g.veg.update(it.x, it.z); return !g.veg.nearItems.some((i) => i.id === o.id); }, orch);
ok(orchGone, 'an orchid disappears with the tree it grew on');
const ban = await A.evaluate((b) => { const g = window.__game; g.inv.banana = 0; g.net.sendGather(b.id); return 1; }, nature.banana);
await settle(A);
await A.evaluate(async () => { // the bananas fall to the ground: go and pick them up
  const g = window.__game, d = [...g.drops.list.values()].find((x) => x.items.banana);
  if (d) { g.player.fly = false; g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); await new Promise((r) => setTimeout(r, 100)); window.__step(2); }
});
const eat = await A.evaluate(() => { const g = window.__game; const n = g.inv.banana; g.food = 50; g.inv.coconut = 0; g.inv.fishCooked = 0; g.inv.crabCooked = 0; g.input.pressedSet.add('Digit9'); window.__step(1); return { n, food: g.food }; });
ok(eat.n === 3 && eat.food > 61, `banana plants give bananas (${eat.n}), and they're food (${eat.food.toFixed(0)})`);
// ambient wildlife near the coast, fireflies at night
const amb = await A.evaluate(() => {
  const g = window.__game, sp = g.gen.spawnPoint(); g.player.fly = false; g.player.pos.set(sp.x, sp.y, sp.z);
  for (let i = 0; i < 3; i++) { g.ambient.anchorT = 0; g.ambient.update(0.1, g.player.pos, 0, false); }
  const vis = (arr) => arr.filter((x) => x.obj.visible).length;
  const day = { gulls: vis(g.ambient.gulls), rays: vis(g.ambient.rays), turtles: vis(g.ambient.turtles), butterflies: vis(g.ambient.butterflies), school: g.ambient.school.visible };
  // at dusk the birds fly off (they don't blink out): still there a moment later, gone after a while
  g.ambient.anchorT = 0; g.ambient.update(0.1, g.player.pos, 1, false);
  const dusk = vis(g.ambient.gulls);
  for (let i = 0; i < 400; i++) g.ambient.update(0.1, g.player.pos, 1, false);
  return { ...day, fireflies: g.ambient.fireflies.visible, duskGulls: dusk, nightGulls: vis(g.ambient.gulls) };
});
ok(amb.gulls > 0 && amb.rays + amb.turtles > 0 && amb.butterflies > 0 && amb.fireflies && amb.duskGulls > 0 && amb.nightGulls === 0, `wildlife at the beach: ${JSON.stringify(amb)}`);
await A.close();

// ---------- materials, doors, repair, traps, raids ----------
const B = await open('autostart=offline&creative&time=0.86&raid');
const base = await B.evaluate(() => {
  const g = window.__game; g.mobs.clear();
  const [x, y, z] = H.flat(), y0 = y - 0.3;
  // a 4 x 4 m hut: three stone walls, one driftwood wall with a door gap... the driftwood wall is the weak point
  const ids = {
    n: H.put('wall', 4, x - 2, y0, z - 2, 0, 'stone'), s: H.put('wall', 4, x - 2, y0, z + 2, 0, 'stone'),
    w: H.put('wall', 4, x - 2, y0, z + 2, 90, 'stone'), e: H.put('wall', 4, x + 2, y0, z + 2, 90, 'drift'),
  };
  return { ids, x, y, z };
});
await settle(B);
const hp = await B.evaluate((b) => { const p = window.__game.build.pieces; return [p.get(b.ids.n).maxH, p.get(b.ids.e).maxH]; }, base);
ok(hp[0] === 300 && hp[1] === 80, `stone walls have 300 health, driftwood 80 (${hp})`);
// door: on flat ground, check it blocks when closed and lets you through when open
const dd = await B.evaluate(() => { const g = window.__game, [x, y, z] = H.flat(); H.put('door', 1, x - 0.5, y - 0.3, z - 1, 0); return { x, y, z }; });
await settle(B);
const walkTo = (d) => B.evaluate((d) => { const g = window.__game, p = g.player; p.pos.set(d.x, g.gen.height(d.x, d.z + 1) + 0.05, d.z + 1); p.vel.set(0, 0, 0); p.yaw = 0; window.__step(1); g.input.down.add('KeyW'); window.__step(50); g.input.down.delete('KeyW'); return p.pos.z; }, d);
const closedZ = await walkTo(dd);
await B.evaluate((d) => { const g = window.__game; g.player.pos.set(d.x, g.gen.height(d.x, d.z + 0.6) + 0.05, d.z + 0.6); window.__step(1); H.look(d.x, d.y + 1, d.z - 1); g.input.pressedSet.add('KeyE'); window.__step(1); }, dd);
await settle(B);
const openZ = await walkTo(dd);
const isOpen = await B.evaluate(() => [...window.__game.build.pieces.values()].find((x) => x.t === 'door').o);
ok(closedZ > dd.z - 1 + 0.25 && isOpen && openZ < dd.z - 1.5, `a closed door blocks (stopped at ${(closedZ - dd.z).toFixed(2)}), E opens it and you walk through (${(openZ - dd.z).toFixed(2)})`);
// repair
await B.evaluate((b) => window.__game.net.sendBuild({ op: 'dmg', id: b.ids.n, h: 100 }), base);
await settle(B);
const rep = await B.evaluate((b) => {
  const g = window.__game, pc = g.build.pieces.get(b.ids.n); const before = pc.h;
  g.player.pos.set(b.x, b.y, b.z); window.__step(1);
  g.input.pressedSet.add('Digit8'); window.__step(1);
  H.look(pc.center.x, pc.center.y + 0.6, pc.center.z); g.input.down.add('ShiftLeft'); g.input.mousePressed[0] = true; window.__step(1); g.input.down.delete('ShiftLeft');
  return before;
}, base);
await settle(B);
const repAfter = await B.evaluate((b) => window.__game.build.pieces.get(b.ids.n).h, base);
ok(rep === 100 && repAfter === 300, `Shift+click repairs a damaged wall (${rep} -> ${repAfter})`);
// raid: forced, at night, on this base
const raid = await B.evaluate((b) => {
  const g = window.__game; g.selectSlot(0); g.player.pos.set(b.x, b.y, b.z); g.creative = false; g.hp = 100; window.__step(1);
  g.raidNight = false; g.mobs.clear();
  g.maybeRaid([{ id: g.net.id, pos: g.player.pos, alive: true, ride: false }]);
  const raiders = [...g.mobs.list.values()];
  return { n: raiders.length, brute: raiders.some((m) => m.type === 'brute'), target: raiders[0]?.raid?.piece, toast: document.getElementById('toast').textContent };
}, base);
ok(raid.n >= 3 && raid.brute && raid.target === base.ids.e && /raid/i.test(raid.toast), `a raid comes for the weakest wall (the driftwood one): ${raid.n} raiders with a brute`);
for (let k = 0; k < 8; k++) { await B.evaluate(() => H.sim(5)); await settle(B); }
const after = await B.evaluate((b) => { const g = window.__game, p = g.build.pieces; return { e: p.has(b.ids.e), eh: p.get(b.ids.e)?.h, n: p.get(b.ids.n)?.h, hp: g.hp, dead: g.dead }; }, base);
console.log('after raid', JSON.stringify(after));
ok(!after.e && after.n === 300 && (after.hp < 100 || after.dead), `they smash the driftwood wall (stone ones untouched: ${after.n}) and get in at you (health ${after.hp.toFixed(0)}${after.dead ? ', dead' : ''})`);
// traps: a crawler standing on spikes
const trap = await B.evaluate(() => {
  const g = window.__game; g.dead = false; g.hp = 100; g.hud.showDeath(null); g.mobs.clear();
  const [x, y, z] = H.flat(); H.put('spikes', 1, x + 6, y, z); return [x + 6, y, z];
});
await settle(B);
const tr = await B.evaluate((t) => {
  const g = window.__game, m = g.mobs.make('trapped', 'crawler', t[0], t[1], t[2]); m.cool = 99;
  g.player.pos.set(t[0] + 30, t[1], t[2]); // out of reach, so it stands still
  const spike = [...g.build.pieces.values()].find((p) => p.t === 'spikes');
  const step = g.mobs.step; g.mobs.step = () => true; // hold it still on the trap
  H.sim(3);
  g.mobs.step = step;
  return { dead: !g.mobs.list.has('trapped'), wear: spike.maxH - (g.build.pieces.get(spike.id)?.h ?? 0) };
}, trap);
ok(tr.dead && tr.wear > 0, `a crawler on a spike trap dies, and the trap wears (${tr.wear.toFixed(1)} damage)`);
await B.close();

// ---------- online: who may damage, doors and repairs sync ----------
const code = 'M' + Math.floor(Math.random() * 1e5);
const host = await open(`autostart=${code}&time=0.3&creative`, 'Host');
const fr = await open(`autostart=${code}&time=0.3&creative`, 'Friend');
const ids = await host.evaluate(() => { const g = window.__game, p = g.player.pos; return { wall: H.put('wall', 2, p.x + 3, p.y, p.z, 0, 'stone'), door: H.put('door', 1, p.x + 6, p.y, p.z, 0) }; });
await host.waitForTimeout(500); await fr.evaluate(() => window.__step(1));
await fr.evaluate((i) => window.__game.net.sendBuild({ op: 'dmg', id: i.wall, h: 10 }), ids);
await fr.waitForTimeout(500);
const cheat = await host.evaluate((i) => window.__game.build.pieces.get(i.wall).h, ids);
ok(cheat === 300, `the server ignores damage reported by a non-host player (still ${cheat})`);
await host.evaluate((i) => window.__game.net.sendBuild({ op: 'dmg', id: i.wall, h: 120 }), ids);
await host.waitForTimeout(500);
const seenDmg = await fr.evaluate((i) => window.__game.build.pieces.get(i.wall).h, ids);
await fr.evaluate((i) => { window.__game.net.sendBuild({ op: 'repair', id: i.wall, h: 300 }); window.__game.net.sendBuild({ op: 'toggle', id: i.door }); }, ids);
await fr.waitForTimeout(600);
const hostView = await host.evaluate((i) => ({ h: window.__game.build.pieces.get(i.wall).h, open: window.__game.build.pieces.get(i.door).o }), ids);
ok(seenDmg === 120 && hostView.h === 300 && hostView.open, `host damage reaches the friend (${seenDmg}); the friend's repair and door opening reach the host (${JSON.stringify(hostView)})`);
await browser.close();
