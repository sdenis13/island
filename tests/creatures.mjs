// Milestone 4: night crawlers, combat, campfire and wall safety, dawn retreat, food, bandages, drowning,
// death and bed respawn, crab hunting and cooking, and creatures shared between players.
// Needs the game on :8787 (npm run preview) and Playwright.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message, (e.stack || '').split('\n').slice(0, 5).join(' | ')));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      // run the creature simulation (and its bites) without rendering
      sim(seconds, night = g.sky.state.night) {
        for (let i = 0; i < seconds * 30; i++) {
          const players = [{ id: g.net.id, pos: g.player.pos, alive: !g.dead, ride: false }];
          for (const e of g.mobs.simulate(1 / 30, players, g.camp.litFires().map((f) => f.pos), night, g.net.id)) g.hurt(e.dmg, e.from);
        }
      },
      crawlerAt(dx, dz) { const p = g.player.pos, x = p.x + dx, z = p.z + dz; return g.mobs.make('test-' + Math.random(), 'crawler', x, g.gen.height(x, z), z); },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(1); },
      put(t, l, x, y, z, yaw = 0) { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m: 'wood', pos: new V(x, y, z), q: g.tool.orientation(), attach: [] }; g.net.sendBuild({ op: 'add', pc: g.tool.newRecord() }); },
      flat() { // move to a flat grassy spot on the home island
        const isl = g.gen.islands[0];
        for (let r = 20; r < 120; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          const slope = Math.abs(g.gen.height(x + 3, z) - h) + Math.abs(g.gen.height(x, z + 3) - h);
          if (h > 3 && h < 10 && slope < 0.6) { g.player.pos.set(x, h, z); g.player.vel.set(0, 0, 0); window.__step(1); return [x, h, z]; }
        }
      },
    };
  });
  return page;
}

// what a kill leaves lies on the ground: walk over it
async function collect(page) {
  await page.waitForTimeout(250);
  await page.evaluate(async () => {
    const g = window.__game;
    window.__step(1);
    for (const d of [...g.drops.list.values()]) { g.player.pos.set(d.p.x, d.p.y + 0.3, d.p.z); g.player.vel.set(0, 0, 0); window.__step(2); }
    await new Promise((r) => setTimeout(r, 300)); window.__step(2);
  });
}
const A = await open('autostart=offline&time=0.86');
// 1) crawlers come out at night and hunt you
const spawned = await A.evaluate(() => { const g = window.__game; g.mobs.clear(); const sp = g.gen.spawnPoint(); g.player.pos.set(sp.x, sp.y, sp.z); let n = 0; for (let k = 0; k < 10 && !n; k++) { H.sim(3); n = [...g.mobs.list.values()].filter((m) => m.type === 'crawler').length; } return n; });
ok(spawned > 0, `crawlers appear at night (${spawned})`);
const bitten = await A.evaluate(() => { const g = window.__game; g.hp = 100; H.sim(30); return { hp: g.hp, dead: g.dead }; });
ok(bitten.hp < 100 || bitten.dead, `they reach you and bite (health ${bitten.hp.toFixed(0)})`);

// 2) a spear kills a maiden (hits while she sings), and you get its fibre
await A.evaluate(() => { const g = window.__game; g.dead = false; g.hp = 100; g.hud.showDeath(null); g.mobs.clear(); H.flat(); });
const kill = await A.evaluate(() => {
  const g = window.__game; g.inv.spear = 1; g.inv.fiber = 0;
  g.input.pressedSet.add('Digit3'); window.__step(1);
  const c = H.crawlerAt(0, -2.2);
  for (let i = 0; i < 4 && g.mobs.list.has(c.id); i++) { c.closed = 0; c.wind = 1; c.cool = 999; H.look(c.pos.x, c.pos.y + 0.5, c.pos.z); g.attackCool = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; }
  return { alive: g.mobs.list.has(c.id) };
});
await collect(A);
kill.fiber = await A.evaluate(() => window.__game.inv.fiber);
ok(!kill.alive && kill.fiber === 1, `spear hits while she sings kill a conch maiden (+1 fibre: ${kill.fiber})`);

// 3) a campfire keeps them away
await A.evaluate(() => { const g = window.__game, p = g.player.pos; H.put('campfire', 1, p.x + 1.2, p.y, p.z); });
await A.waitForTimeout(200); await A.evaluate(() => { const g = window.__game; for (const pc of g.build.pieces.values()) if (pc.t === 'campfire') pc.rec.f = g.net.now() + 600000; window.__step(1); }); // lit
const fire = await A.evaluate(() => {
  const g = window.__game; g.hp = 100; g.mobs.clear();
  const c = H.crawlerAt(14, 0); H.sim(20);
  return { hp: g.hp, fires: g.fires.size, dist: c.pos.distanceTo(g.player.pos) };
});
ok(fire.fires === 1 && fire.hp === 100 && fire.dist > 5, `next to a campfire crawlers keep their distance (${fire.dist.toFixed(1)} m, health ${fire.hp})`);

// 4) walls keep them out: a closed box of walls around you
await A.evaluate(() => {
  const g = window.__game; for (const f of [...g.fires.keys()]) g.net.sendBuild({ op: 'del', id: f });
  const [x, y, z] = H.flat();
  const y0 = y - 0.3;
  H.put('wall', 4, x - 2, y0, z - 2, 0); H.put('wall', 4, x - 2, y0, z + 2, 0); H.put('wall', 4, x - 2, y0, z + 2, 90); H.put('wall', 4, x + 2, y0, z + 2, 90);
});
await A.waitForTimeout(300); await A.evaluate(() => window.__step(1));
const walled = await A.evaluate(() => { const g = window.__game; g.hp = 100; g.mobs.clear(); const c = H.crawlerAt(9, 3); H.sim(25); return { hp: g.hp, dist: c.pos.distanceTo(g.player.pos), fires: g.fires.size }; });
ok(walled.hp === 100 && walled.dist > 1.8, `inside four walls you're safe (crawler ${walled.dist.toFixed(1)} m away, health ${walled.hp})`);

// 5) at dawn they go back into the sea and disappear
const dawn = await A.evaluate(() => { const g = window.__game; g.mobs.clear(); const sp = g.gen.spawnPoint(); g.player.pos.set(sp.x, sp.y, sp.z); for (let i = 0; i < 3; i++) H.crawlerAt(6 + i, 4); const n0 = [...g.mobs.list.values()].filter((m) => m.type === 'crawler').length; H.sim(60, 0); return { n0, n1: [...g.mobs.list.values()].filter((m) => m.type === 'crawler').length }; });
ok(dawn.n0 === 3 && dawn.n1 < dawn.n0, `at dawn crawlers retreat into the sea (${dawn.n0} -> ${dawn.n1})`);

// 6) food, bandage, drowning
const food = await A.evaluate(() => { const g = window.__game; g.food = 10; g.body.water = 100; g.inv.banana = 1; g.input.pressedSet.add('Digit9'); window.__step(1); return g.food; });
ok(food > 21 && food < 23, `eating a banana fills 12 hunger (food ${food.toFixed(1)})`);
const band = await A.evaluate(() => { const g = window.__game; g.hp = 40; g.inv.bandage = 1; g.input.pressedSet.add('KeyF'); window.__step(1); return g.hp; });
ok(band >= 75, `a bandage heals 35 (health ${band.toFixed(0)})`);
const drown = await A.evaluate(() => { const g = window.__game; g.hp = 100; g.breath = 0.001; g.player.fly = true; g.player.pos.set(0, -6, 100); for (let i = 0; i < 60; i++) { g.player.setCamera(0); g.updateSurvival(1 / 30); } g.player.fly = false; return g.hp; });
ok(drown < 100, `out of air underwater you take damage (health ${drown.toFixed(0)})`);

// 7) death: wake up at your bed with half your resources
await A.evaluate(() => { const g = window.__game; const [x, y, z] = H.flat(); H.put('bed', 1, x + 1.5, y, z); });
await A.waitForTimeout(300); await A.evaluate(() => window.__step(1));
const bed = await A.evaluate(() => { const g = window.__game; g.input.pressedSet.add('KeyE'); window.__step(1); return g.spawnPos && g.spawnPos.toArray(); });
ok(!!bed, 'E on a bed sets where you wake up');
const death = await A.evaluate(() => {
  const g = window.__game; g.inv.palm = 10; g.inv.stone = 7; g.inv.spear = 1;
  g.player.pos.set(g.player.pos.x + 30, g.player.pos.y + 5, g.player.pos.z); g.hp = 5; g.hurt(20, null);
  const dead = g.dead; for (let i = 0; i < 5 * 30; i++) g.updateSurvival(1 / 30);
  return { dead, alive: !g.dead, palm: g.inv.palm, stone: g.inv.stone, spear: g.inv.spear, d: Math.hypot(g.player.pos.x - g.spawnPos.x, g.player.pos.z - g.spawnPos.z) };
});
ok(death.dead && death.alive && death.palm === 5 && death.stone === 3 && death.spear === 1 && death.d < 3, `you die, wake up at your bed, keep tools, lose half your resources (${JSON.stringify(death)})`);

// 8) hunt a crab and cook it
let crab = await A.evaluate(() => {
  const g = window.__game; g.mobs.clear(); g.inv.crabRaw = 0; g.inv.crabCooked = 0;
  const sp = g.gen.spawnPoint(); g.player.pos.set(sp.x, sp.y, sp.z); window.__step(1);
  const c = g.mobs.make('test-crab', 'crab', sp.x, g.gen.height(sp.x, sp.z - 2), sp.z - 2);
  g.input.pressedSet.add('Digit3'); window.__step(1); H.look(c.pos.x, c.pos.y + 0.15, c.pos.z); g.attackCool = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false;
  H.put('campfire', 1, sp.x + 1, sp.y, sp.z + 1);
  return 0;
});
await collect(A);
crab = await A.evaluate(() => window.__game.inv.crabRaw);
await A.waitForTimeout(300); await A.evaluate(() => { const g = window.__game; for (const pc of g.build.pieces.values()) if (pc.t === 'campfire') pc.rec.f = g.net.now() + 600000; window.__step(1); }); // lit
const cooked = await A.evaluate(() => { const g = window.__game; g.toggleCraft(true); g.craftMenu.render(); document.querySelector('#craft [data-recipe="crabCooked"]').click(); g.toggleCraft(false); return { raw: g.inv.crabRaw, cooked: g.inv.crabCooked }; });
ok(crab === 1 && cooked.raw === 0 && cooked.cooked === 1, `speared a crab and cooked it at the campfire (${JSON.stringify(cooked)})`);
await A.close();

// ---------- online: the host runs creatures; a friend's hits and the creature's bites cross over ----------
const code = 'C' + Math.floor(Math.random() * 1e5);
const host = await open(`autostart=${code}&time=0.86`, 'Host');
const fr = await open(`autostart=${code}&time=0.86`, 'Friend');
const roles = [await host.evaluate(() => window.__game.net.isHost), await fr.evaluate(() => window.__game.net.isHost)];
ok(roles[0] && !roles[1], `the first player runs the creatures (${roles})`);
// put the friend on flat ground, give a spear, and place a crawler right in front of them (on the host)
const fpos = await fr.evaluate(() => { const g = window.__game; g.inv.spear = 1; g.input.pressedSet.add('Digit3'); window.__step(1); const p = H.flat(); g.sendState(); return p; });
const pump = async (n) => { for (let i = 0; i < n; i++) { await host.evaluate(() => window.__step(3)); await fr.evaluate(() => window.__step(3)); await host.waitForTimeout(60); } };
await pump(8); // let the host see where the friend now is
await host.evaluate((p) => { const g = window.__game; g.mobs.clear(); g.mobs.make('test-c1', 'crawler', p[0], p[1], p[2] - 2.2); g.mobs.list.get('test-c1').cool = 999; }, fpos);
await pump(6);
const seen = await fr.evaluate(() => window.__game.mobs.list.has('test-c1'));
ok(seen, 'the friend sees the host\'s crawler');
for (let k = 0; k < 4; k++) {
  await host.evaluate(() => { const m = window.__game.mobs.list.get('test-c1'); if (m) { m.closed = 0; m.wind = 5; } });
  await fr.evaluate(() => { const g = window.__game, m = g.mobs.list.get('test-c1'); if (!m) return; const c = g.camera.position; g.player.yaw = Math.atan2(-(m.pos.x - c.x), -(m.pos.z - c.z)); g.player.pitch = Math.atan2(m.pos.y + 0.5 - c.y, Math.hypot(m.pos.x - c.x, m.pos.z - c.z)); g.attackCool = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; });
  await pump(3);
}
await pump(4); await collect(fr);
const res = await Promise.all([host.evaluate(() => window.__game.mobs.list.has('test-c1')), fr.evaluate(() => ({ has: window.__game.mobs.list.has('test-c1'), fiber: window.__game.inv.fiber }))]);
ok(!res[0] && !res[1].has && res[1].fiber >= 1, `the friend's spear kills the host's crawler and the friend gets the loot (${JSON.stringify(res)})`);
// a bite on the friend
await host.evaluate((p) => { const g = window.__game; g.mobs.make('test-c2', 'crawler', p[0], p[1], p[2] - 1.0); }, fpos);
await fr.evaluate(() => { window.__game.hp = 100; });
let fhp = 100;
for (let k = 0; k < 24 && fhp >= 100; k++) { await pump(5); fhp = await fr.evaluate(() => window.__game.hp); } // (it may sing or hide in its shell first)
ok(fhp < 100, `the host's crawler bites the friend (friend health ${fhp.toFixed(0)})`);
await browser.close();
