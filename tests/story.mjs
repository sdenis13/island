// The Rafflesia story: the six rare plants and their catches, the diary, the conch maidens' shells and songs,
// nights getting tougher with specimens, theft on death, brewing the draught and the ending (decided once per
// world, kept by the server). Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester', keep = false) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  page.on('pageerror', (e) => console.log('ERR', name, e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(2000); await page.evaluate(() => window.__step(3));
  await page.evaluate((keep) => {
    const g = window.__game, now0 = g.net.now.bind(g.net);
    window.S = {
      off: 0,
      clock(ms) { S.off = ms; g.net.now = () => now0() + S.off; },
      // every story plant in the world, by kind
      scan() {
        const out = {};
        for (let cx = -24; cx < 24; cx++) for (let cz = -24; cz < 24; cz++) for (const it of g.veg.items(cx, cz)) {
          if (['rafflesia', 'ghostorchid', 'silversword', 'brighamia', 'moonflower'].includes(it.kind)) (out[it.kind] ||= []).push(it);
        }
        return out;
      },
      goto(it) { g.player.pos.set(it.x, g.gen.height(it.x, it.z) + 0.1, it.z + 1.5); g.player.vel.set(0, 0, 0); },
      day: () => Math.floor(g.net.now() / 1000 / 1200 + 0.05),
    };
    if (!keep) for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  }, keep);
  return page;
}

// ---------- offline: the plants ----------
const A = await open('autostart=offline&time=0.3');
const found = await A.evaluate(() => { window.P = S.scan(); return Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.length])); });
ok(found.rafflesia > 0 && found.ghostorchid > 0 && found.silversword >= 3 && found.brighamia >= 2 && found.moonflower >= 4, `the story plants grow in the world ${JSON.stringify(found)}`);

const raff = await A.evaluate(() => {
  const g = window.__game, it = P.rafflesia.find((r) => !r.planted) || P.rafflesia[0];
  // find a day it is shut and a day it blooms
  let shut = null, bloom = null;
  for (let d = 0; d < 12 && (shut === null || bloom === null); d++) {
    S.clock(d * 1200 * 1000);
    if (g.storyGate(it)) shut ??= d; else bloom ??= d;
  }
  S.clock(shut * 1200 * 1000);
  const hint = g.storyGate(it)?.hint || '', look = g.veg.looks(it);
  S.clock(bloom * 1200 * 1000);
  const look2 = g.veg.looks(it);
  g.net.sendGather(it.id);
  return { shut, bloom, hint, look, look2 };
});
await A.waitForTimeout(150);
const raff2 = await A.evaluate(() => ({ spec: window.__game.inv.specRafflesia, found: window.__game.story.found }));
ok(raff.shut !== null && raff.bloom !== null && /one day in three/.test(raff.hint) && raff.look === 'rafbud' && raff.look2 === 'rafflesia', `a wild Rafflesia is a bud most days and opens one day in three (${JSON.stringify(raff)})`);
ok(raff2.spec === 1 && raff2.found[0] === 'rafflesia', `picking a blooming one gives the specimen and a diary page (${JSON.stringify(raff2)})`);

const moon = await A.evaluate(() => {
  const g = window.__game, it = P.moonflower[0];
  g.veg.setNight(0);
  const day = { look: g.veg.looks(it), hint: g.storyGate(it)?.hint };
  g.veg.setNight(1);
  const night = { look: g.veg.looks(it), gate: g.storyGate(it) };
  g.net.sendGather(it.id);
  return { day, night };
});
ok(moon.day.look === 'moonbud' && /after dark/.test(moon.day.hint) && moon.night.look === 'moonflower' && !moon.night.gate, `the moonflower is shut by day and open at night (${JSON.stringify(moon)})`);

const brig = await A.evaluate(() => {
  const g = window.__game, it = P.brighamia[0];
  const g1 = g.storyGate(it);
  g1.act();
  const pol = !!g.story.pol[it.id], g2 = g.storyGate(it)?.hint;
  S.clock(S.off + 11 * 60 * 1000);
  const g3 = g.storyGate(it);
  g.net.sendGather(it.id);
  return { first: g1.hint, pol, g2, ripe: !g3 };
});
await A.waitForTimeout(150);
const brig2 = await A.evaluate(() => ({ spec: window.__game.inv.specBrighamia, pol: Object.keys(window.__game.story.pol).length }));
ok(/pollinate/.test(brig.first) && brig.pol && /swelling/.test(brig.g2) && brig.ripe && brig2.spec === 1 && brig2.pol === 0, `the Brighamia has to be hand-pollinated, then sets a seed pod (${JSON.stringify({ ...brig, ...brig2 })})`);

await A.evaluate(() => { const g = window.__game; g.net.sendGather(P.ghostorchid[0].id); g.net.sendGather(P.silversword[0].id); });
await A.waitForTimeout(150);

// ---------- the Wardian case ----------
const wc = await A.evaluate(() => {
  const g = window.__game, w = g.landmarks.wardian;
  g.player.pos.set(w.pos.x + 1.5, g.gen.height(w.pos.x + 1.5, w.pos.z) + 0.1, w.pos.z); g.player.vel.set(0, 0, 0);
  const before = { hint: g.caseHint(), open: g.openCase(), covered: !w.uncovered(g.terrain) };
  // dig out the sand above the lid
  const y0 = Math.round(w.pos.y + 0.9);
  for (let y = y0 + 4; y >= y0; y--) for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
    const c = [Math.round(w.pos.x) + dx, y, Math.round(w.pos.z) + dz];
    if (g.terrain.solid(c[0], c[1], c[2])) g.editCell(c, false);
  }
  return { before, after: { uncovered: w.uncovered(g.terrain), hint: g.caseHint() } };
});
await A.waitForTimeout(200);
const wc2 = await A.evaluate(() => { const g = window.__game, r = g.openCase(); return { r, spec: g.inv.specCamellia, n: g.specimenCount(), found: g.story.found }; });
ok(/Dig/.test(wc.before.hint) && !wc.before.open && wc.before.covered, `the Wardian case is buried by the wreck: the hint says to dig (${wc.before.hint})`);
ok(wc.after.uncovered && /E: open/.test(wc.after.hint) && wc2.r && wc2.spec === 1, `dug out, E takes the Middlemist's Red cutting (${wc.after.hint})`);
ok(wc2.n === 6 && wc2.found.length === 6, `all six found (${wc2.found.join(', ')})`);

// ---------- the diary ----------
await A.evaluate(() => { window.__game.toggleGuide(true); });
const diary = await A.evaluate(() => {
  const g = window.__game, tabs = [...document.querySelectorAll('.book-tabs button')];
  const ticks = tabs.filter((b) => b.textContent.includes('✓')).length;
  tabs.find((b) => b.textContent.startsWith('Ghost orchid')).click();
  const body = document.querySelector('.book-body');
  return { title: document.querySelector('.book-head h2').textContent, ticks, latin: body.querySelector('.latin')?.textContent, faded: !!body.querySelector('.sketch.faded'), read: g.story.read, n: tabs.length };
});
await A.screenshot({ path: '/tmp/diary.png' });
ok(diary.ticks === 6 && diary.latin && !diary.faded && diary.read && diary.n === 17, `the diary ticks all six; a found plant's page has Mara's notes (${JSON.stringify(diary)})`);
await A.evaluate(() => window.__game.toggleGuide(false));

// ---------- the maidens: shells and songs ----------
const shell = await A.evaluate(() => {
  const g = window.__game, m = g.mobs, p = g.player.pos;
  m.clear(); m.mode = 'normal';
  m.make('t1', 'crawler', p.x + 4, p.y, p.z);
  const c = m.list.get('t1'), hp0 = c.hp;
  m.damage('t1', 10); const walking = hp0 - c.hp;
  const closed = c.closed > 0;
  let h = c.hp; m.damage('t1', 10); const shut = h - c.hp;
  c.closed = 0; c.wind = 0.5; h = c.hp; m.damage('t1', 10); const singing = h - c.hp;
  c.closed = 0.5; h = c.hp; m.damage('t1', 10, true); const trap = h - c.hp;
  return { walking, closed, shut, singing, trap, name: g.mobHint({ ...c, closed: 0, wind: 0 }) };
});
ok(Math.abs(shell.walking - 6) < 0.01 && shell.closed && Math.abs(shell.shut - 1.5) < 0.01 && Math.abs(shell.singing - 16) < 0.01 && shell.trap === 10, `a maiden shuts her shell when hit; blows land at 60% walking, 15% shut, 160% singing, traps full (${JSON.stringify(shell)})`);

// ---------- tougher nights with specimens ----------
const tough = await A.evaluate(() => {
  const g = window.__game, m = g.mobs, p = g.player.pos, sp = g.gen.spawnPoint();
  const run = (spec) => {
    m.clear(); p.set(sp.x, sp.y, sp.z);
    const players = [{ id: g.net.id, pos: p, alive: true, ride: false, spec }];
    for (let i = 0; i < 80; i++) m.spawnAround(players, 1, g.net.id);
    return [...m.list.values()].filter((x) => x.type === 'crawler').length;
  };
  const r = { none: run(0), six: run(6) };
  m.clear();
  // and they go for whoever carries the most
  m.make('t2', 'crawler', sp.x + 30, sp.y, sp.z);
  const a = { id: 'a', pos: p.clone().set(sp.x + 22, sp.y, sp.z), alive: true, spec: 0 }, b = { id: 'b', pos: p.clone().set(sp.x + 50, sp.y, sp.z), alive: true, spec: 3 };
  const ev = []; for (let i = 0; i < 120; i++) ev.push(...m.simulate(1 / 30, [a, b], [], 1, g.net.id));
  const t = m.list.get('t2');
  r.toward = t ? Math.round(t.pos.x - (sp.x + 30)) : null;
  m.clear();
  return r;
});
ok(tough.none <= 3 && tough.six > tough.none * 2, `carrying specimens brings more of them (${tough.none} with none, ${tough.six} with all six)`);
ok(tough.toward > 0, `a maiden heads for the player carrying plants, not the nearer one (moved ${tough.toward} m)`);

// ---------- theft on death ----------
const theft = await A.evaluate(() => {
  const g = window.__game, before = { ...g.inv };
  g.hurt(500, null, 'fall');
  const fall = g.specimenCount(); g.respawn(); g.hp = 100;
  g.hurt(500, [0, 0], 'seafolk');
  const after = g.specimenCount(), gone = Object.keys(before).filter((k) => k.startsWith('spec') && before[k] && !g.inv[k]);
  g.respawn(); g.hp = 100;
  return { fall, after, gone };
});
ok(theft.fall === 6 && theft.after === 5 && theft.gone[0] === 'specCamellia', `falling to death keeps them; the sea-folk take back the last one found (${JSON.stringify(theft)})`);

// ---------- brewing: the choice ----------
const brew = await A.evaluate(() => {
  const g = window.__game; g.inv.specCamellia = 1;
  g.brew();
  const el = document.getElementById('ending');
  return { shown: !el.classList.contains('hidden'), choices: [...el.querySelectorAll('[data-end]')].map((b) => b.dataset.end) };
});
await A.screenshot({ path: '/tmp/ending.png' });
await A.click('#ending [data-end="accord"]');
await A.waitForTimeout(200);
const acc = await A.evaluate(() => {
  const g = window.__game, m = g.mobs, p = g.player.pos;
  m.make('t3', 'crawler', p.x + 3, p.y, p.z); const hp0 = m.list.get('t3').hp; m.damage('t3', 30);
  g.toggleCraft(true); const listed = [...document.querySelectorAll('#craft .recipe b')].some((b) => b.textContent === 'The draught'); g.toggleCraft(false);
  g.toggleGuide(true); [...document.querySelectorAll('.book-tabs button')].find((b) => b.textContent.startsWith('The draught')).click();
  const page = document.querySelector('.book-body').textContent; g.toggleGuide(false);
  return { ending: g.ending?.e, mode: m.mode, n: g.specimenCount(), hurt: hp0 - m.list.get('t3').hp, listed, page: page.slice(0, 60), hidden: document.getElementById('ending').classList.contains('hidden') };
});
ok(brew.shown && brew.choices.includes('accord') && brew.choices.includes('bane'), `brewing asks which ending (${brew.choices.join(', ')})`);
ok(acc.ending === 'accord' && acc.mode === 'accord' && acc.n === 0 && acc.hurt === 0 && !acc.listed && acc.hidden, `the Accord: the plants are used, maidens can't be hurt, the draught is gone from crafting (${JSON.stringify(acc)})`);

// ---------- online: the ending is the world's, and the diary is saved ----------
const code = 'ST' + Math.floor(Math.random() * 1e5);
const H1 = await open(`autostart=${code}&time=0.3`, 'Mara');
const F1 = await open(`autostart=${code}&time=0.3`, 'Finn');
await H1.evaluate(() => { const g = window.__game; g.story.found = ['ghost']; g.inv.specGhost = 1; g.invChanged = true; g.saveNow(true); });
await H1.waitForTimeout(600);
await H1.evaluate(() => window.__game.net.sendBrew('bane'));
await H1.waitForTimeout(600);
await F1.evaluate(() => window.__game.net.sendBrew('accord')); // too late: already decided
await F1.waitForTimeout(600);
const seen = await F1.evaluate(() => ({ e: window.__game.ending?.e, by: window.__game.ending?.by, mode: window.__game.mobs.mode, bane: window.__game.ambient.bane }));
const host = await H1.evaluate(() => window.__game.ending?.e);
ok(seen.e === 'bane' && seen.by === 'Mara' && seen.mode === 'bane' && seen.bane && host === 'bane', `one player's Bane reaches everyone; a second brew is refused (${JSON.stringify(seen)}, host ${host})`);
await H1.close();
const H2 = await open(`autostart=${code}&time=0.3`, 'Mara', true);
const back = await H2.evaluate(() => ({ e: window.__game.ending?.e, found: window.__game.story.found, spec: window.__game.inv.specGhost }));
ok(back.e === 'bane' && back.found.includes('ghost') && back.spec === 1, `rejoining: the ending, the diary and the specimen are still there (${JSON.stringify(back)})`);
await browser.close();
