// Predators: who lives where (crocodiles in the mangroves, Komodo dragons on Jungle Island, boar on Rocky Isle,
// cassowaries on the volcano, coconut crabs on the wreck islets, the most sharks round the atoll, vipers anywhere),
// chasing and giving up (outrun, tired, too far from home, a burning fire), sharks only in the water, venom and its
// cures, loot and the death message. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
await page.evaluate(() => window.__step(3)); await page.waitForTimeout(1500);
await page.evaluate(() => {
  const g = window.__game, V = g.camera.position.constructor;
  window.T = {
    // a flat dry spot on an island of this type
    flat(type, minH = 2) {
      for (const isl of g.gen.islands.filter((i) => i.type === type)) for (let r = 10; r < isl.r; r += 3) for (let a = 0; a < 6.28; a += 0.3) {
        const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
        if (h > minH && h < isl.peak * 0.5 + 2) { let f = true; for (const [dx, dz] of [[8, 0], [-8, 0], [0, 8], [0, -8], [16, 0], [24, 0], [32, 0]]) f = f && Math.abs(g.gen.height(x + dx, z + dz) - h) < 1.2 && g.gen.height(x + dx, z + dz) > 0.6; if (f) return new V(x, h, z); }
      }
    },
    deep(type) {
      const isl = g.gen.islands.find((i) => i.type === type);
      for (let a = 0; a < 6.28; a += 0.2) for (let r = isl.r * 0.6; r < isl.r * 1.8; r += 3) { const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r; if (g.gen.height(x, z) < -4 && g.gen.height(x + 20, z) < -4) return new V(x, -0.8, z); }
    },
    any(type) { const isl = g.gen.islands.find((i) => i.type === type); for (let r = 5; r < isl.r; r += 2) for (let a = 0; a < 6.28; a += 0.25) { const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z); if (h > 1 && h < 12) return new V(x, h, z); } },
    sim(players, secs, each) { for (let i = 0; i < secs * 30; i++) { each?.(i / 30); const ev = g.mobs.simulate(1 / 30, players, T.fires || [], 0, g.net.id); T.events.push(...ev); } },
    events: [],
  };
});

// ---------- habitats ----------
const hab = await page.evaluate(() => {
  const g = window.__game, m = g.mobs, out = {};
  const census = (pos, water) => {
    m.clear(); m.spawnT = 1e9;
    const p = { id: g.net.id, pos, alive: true, ride: false, water };
    for (let i = 0; i < 120; i++) m.spawnAround([p], 0, g.net.id);
    const c = {}; for (const x of m.list.values()) if (m.constructor && window.__game.mobs && x.type && ['croc', 'komodo', 'boar', 'cassowary', 'hammerhead', 'tiger', 'coconut', 'viper'].includes(x.type)) c[x.type] = (c[x.type] || 0) + 1;
    m.clear(); return c;
  };
  for (const t of ['mangrove', 'jungle', 'rocky', 'volcano', 'wreck', 'home']) { const pos = T.flat(t, 0.8) || T.flat(t, 0.4) || T.any(t); out[t] = pos ? census(pos, false) : 'no spot'; }
  out.atoll = {}; // the species is a coin toss per shark, so pool a few censuses before asking for both kinds
  for (let k = 0; k < 3; k++) for (const [t, n] of Object.entries(census(T.deep('atoll'), true))) out.atoll[t] = (out.atoll[t] || 0) + n / 3;
  out.sea = census(T.deep('home'), true);
  return out;
});
const sharks = (c) => (c.hammerhead || 0) + (c.tiger || 0);
ok(hab.mangrove.croc >= 1 && hab.jungle.komodo >= 1 && hab.rocky.boar >= 1 && hab.volcano.cassowary >= 1 && hab.wreck.coconut >= 1, `each island has its predator ${JSON.stringify(hab)}`);
ok(!hab.home.croc && !hab.home.komodo && !hab.home.boar && !hab.home.cassowary && !hab.home.coconut, `Home Island: only the odd viper (${JSON.stringify(hab.home)})`);
ok(sharks(hab.atoll) >= 4 && hab.atoll.hammerhead && hab.atoll.tiger && sharks(hab.atoll) > sharks(hab.sea), `hammerheads and tiger sharks, most of all round the atoll (atoll ${sharks(hab.atoll).toFixed(1)} ${JSON.stringify(hab.atoll)}, open sea ${sharks(hab.sea)})`);

// ---------- chase and give up ----------
const chase = await page.evaluate(() => {
  const g = window.__game, m = g.mobs, start = T.flat('jungle');
  const run = (kind, speed, secs = 14) => {
    m.clear(); m.spawnT = 1e9; T.events = [];
    m.make('k', kind, start.x + 32, g.gen.height(start.x + 32, start.z), start.z);
    const p = { id: 'me', pos: start.clone().setX(start.x + 32 - 6), alive: true, ride: false, water: false };
    p.pos.y = g.gen.height(p.pos.x, p.pos.z);
    let aggroAt = null, gaveUp = null;
    T.sim([p], secs, (t) => {
      const k = m.list.get('k'); if (!k) return;
      if (k.aggro && aggroAt === null) aggroAt = t;
      if (aggroAt !== null && !k.aggro && gaveUp === null) gaveUp = t;
      if (aggroAt !== null) { p.pos.x -= speed / 30; p.pos.y = g.gen.height(p.pos.x, p.pos.z); } // run away along -x
    });
    const k = m.list.get('k');
    return { aggroAt, gaveUp, bites: T.events.filter((e) => e.to === 'me').length, venom: T.events.find((e) => e.venom)?.venom?.dps || 0, gap: k ? +(k.pos.distanceTo(p.pos)).toFixed(1) : null };
  };
  return { sprint: run('komodo', 7.2), walk: run('komodo', 4.5, 12), cass: run('cassowary', 7.2) };
});
ok(chase.sprint.aggroAt !== null && chase.sprint.gaveUp !== null && chase.sprint.bites === 0, `a Komodo comes for you; sprint and it gives up (after ${chase.sprint.gaveUp?.toFixed(1)} s, ${chase.sprint.gap} m apart)`);
ok(chase.walk.bites >= 1 && chase.walk.venom > 0, `walk away and it catches you: ${chase.walk.bites} venomous bite(s)`);
ok(chase.cass.gaveUp !== null && chase.cass.gaveUp < 9, `a cassowary is faster than you but tires and gives up (${chase.cass.gaveUp?.toFixed(1)} s, ${chase.cass.bites} kick(s))`);

const fire = await page.evaluate(() => {
  const g = window.__game, m = g.mobs, s = T.flat('jungle');
  m.clear(); m.spawnT = 1e9; T.events = [];
  m.make('k', 'boar', s.x + 6, g.gen.height(s.x + 6, s.z), s.z);
  const p = { id: 'me', pos: s.clone(), alive: true, ride: false };
  T.fires = [s.clone().setX(s.x - 1)];
  T.sim([p], 5);
  T.fires = [];
  const k = m.list.get('k');
  return { aggro: !!k.aggro, bites: T.events.length, d: +k.pos.distanceTo(p.pos).toFixed(1) };
});
ok(!fire.aggro && fire.bites === 0 && fire.d > 5, `beside a burning fire they leave you alone (boar ${fire.d} m away)`);

// ---------- water ----------
const water = await page.evaluate(() => {
  const g = window.__game, m = g.mobs, sea = T.deep('atoll');
  m.clear(); m.spawnT = 1e9; T.events = [];
  m.make('sh', 'tiger', sea.x + 10, -1.1, sea.z);
  const p = { id: 'me', pos: sea.clone().setY(-0.8), alive: true, ride: false, water: false }; // e.g. on a raft or ashore
  T.sim([p], 3);
  const dry = !!m.list.get('sh').aggro;
  p.water = true;
  for (let t = 0; t < 40 && !T.events.length; t++) T.sim([p], 1); // how soon it lands a bite varies: it circles, then lunges
  const bites = T.events.length;
  p.water = false; // climbs out
  T.sim([p], 2);
  const after = !!m.list.get('sh')?.aggro;
  const sh = m.list.get('sh');
  // a crocodile: quick in the water, slow ashore
  const mg = T.flat('mangrove', 0.4);
  return { dry, bites, after, y: sh ? +sh.pos.y.toFixed(2) : null };
});
ok(!water.dry && water.bites >= 1 && !water.after, `sharks only go for swimmers: ${water.bites} bite(s) in the water, and they give up when you climb out`);

// ---------- venom, cures, loot, the death message ----------
const venom = await page.evaluate(() => {
  const g = window.__game; g.hp = 100; g.poison = null; g.dead = false;
  g.bitten(8, null, 'viper', { dps: 2.5, t: 15 });
  const hp0 = g.hp, pois = !!g.poison;
  window.__step(120); // 2 s
  const hp1 = g.hp;
  g.inv.salve = 1; g.bandage();
  const cured = !g.poison;
  g.bitten(5, null, 'komodo', { dps: 1.2, t: 10 });
  g.inv.tea = 1; g.food = 100; g.drink();
  const tea = !g.poison;
  let got = null; const spawn = g.drops.spawn.bind(g.drops); g.drops.spawn = (items, p) => { got = items; spawn(items, p); }; // (the meat drops on the ground)
  g.onKill('nope', 'croc', g.net.id); g.drops.spawn = spawn; const meat = got?.meatRaw;
  g.hp = 10; g.bitten(40, null, 'croc');
  const msg = document.getElementById('death')?.textContent || '';
  g.respawn(); g.hp = 100;
  return { hp0, pois, drop: +(hp0 - hp1).toFixed(1), cured, tea, meat, msg: msg.slice(0, 60) };
});
ok(venom.pois && venom.drop > 3, `a viper bite poisons you (−${venom.drop} health over 2 s)`);
ok(venom.cured && venom.tea, 'herbal salve and hibiscus tea cure venom');
ok(venom.meat === 4 && /saltwater crocodile/.test(venom.msg), `a crocodile leaves 4 raw meat; dying to one says so ("${venom.msg}")`);

const prov = await page.evaluate(() => {
  const g = window.__game, m = g.mobs, s = T.flat('jungle');
  m.clear(); m.spawnT = 1e9;
  m.make('c', 'coconut', s.x + 7, g.gen.height(s.x + 7, s.z), s.z); // further than it would notice you
  const p = { id: 'me', pos: s.clone(), alive: true, ride: false };
  T.sim([p], 1); const before = !!m.list.get('c').aggro;
  m.damage('c', 10); T.sim([p], 0.2);
  return { before, after: !!m.list.get('c').aggro, hp: Math.round(m.list.get('c').hp) };
});
ok(!prov.before && prov.after && prov.hp > 45, `hitting one makes it come for you (its armour took some of the blow: ${prov.hp} hp left)`);
await browser.close();
