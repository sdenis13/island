// Sleep moves the clock on 7 hours (Dec 25, 2026). Alone: a few seconds after you lie down. Online: when everyone in the
// world is asleep, for everyone at once, on the server's clock, so plants, fires and traps agree; saved with the world.
// Needs the game on :8787 (and :8787's worker: npm run preview).
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const open = async (q) => {
  const p = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:8787/?debug&noloop&${q}`);
  await p.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await p.evaluate(async () => {
    const g = window.__game; g.renderer.render = () => {}; if (g.post) g.post.render = () => {};
    g.mobs.spawnAround = () => {};
    window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.sim = async (s) => { for (let i = 0; i < s * 10; i++) { window.__step(1, 0.1); if (i % 10 === 0) await wait(0); } };
    window.clock = () => document.getElementById('clock').textContent;
    window.mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    window.toast = () => document.getElementById('toast').textContent;
    window.sleepText = () => document.getElementById('sleep-text').textContent;
    window.key = (k) => { g.input.pressedSet.add(k); window.__step(1, 0.1); };
    // somewhere dry and flat to lie down
    const I = g.gen.islands[0]; for (let r = 10; r < 120; r += 4) { const x = I.x + r, z = I.z + r * 0.3, h = g.gen.height(x, z); if (h > 2 && Math.abs(g.gen.height(x + 1, z) - h) < 0.2) { g.player.pos.set(x, h + 0.1, z); break; } }
    for (let i = 0; i < 60; i++) { window.__step(1); await wait(20); }
  });
  return p;
};
const gone = (a, b) => ((b - a) % 1440 + 1440) % 1440;

// ---------- 1) alone ----------
const solo = await open('autostart=offline&time=0.72');
const s = await solo.evaluate(async () => {
  const g = window.__game, b = g.body, out = {};
  window.__step(2, 0.05); b.energy = 60; b.water = 80; g.food = 80; g.hp = 40; b.heat = 30;
  // things that take time: a fire, a planted crop, a trap, and something dropped
  const p = g.player.pos, put = (t, dx, extra) => { const id = Math.random().toString(36).slice(2, 11).padEnd(9, 'a'); g.net.sendBuild({ op: 'add', pc: { id, t, m: 'wood', l: 1, p: [p.x + dx, p.y, p.z + 2], q: [0, 0, 0, 1], a: [], ...extra } }); return id; };
  const trap = put('birdtrap', 3), t0 = g.net.now(); await wait(50); window.__step(2, 0.05);
  g.drops.spawn({ stone: 2 }, p.clone().add({ x: 6, y: 1, z: 0 })); await wait(50); const d = [...g.drops.list.values()][0], left0 = d.at - g.net.now();
  const c0 = clock(); key('KeyZ'); out.asleep = !!b.sleeping; await sim(2); out.early = clock(); await sim(1.5); out.passing = sleepText();
  out.c0 = c0; out.c1 = clock(); out.jump = g.net.now() - t0; out.energy = b.energy; out.water = b.water; out.food = g.food; out.hp = g.hp; out.heat = b.heat;
  await sim(2.5); out.up = !b.sleeping; out.toast = toast(); out.trap = !!g.build.pieces.get(trap); out.drop = Math.abs((d.at - g.net.now()) - left0) < 15000;
  // from the afternoon: day hours are longer than night hours, still 7 on the clock
  g.timeSkip = 0.5 - 0.72; window.__step(1, 0.05); b.energy = 95; key('KeyZ'); out.notTired = !b.sleeping && /not tired/.test(toast());
  b.energy = 50; out.d0 = clock(); key('KeyZ'); await sim(3.6); out.d1 = clock(); await sim(3);
  // over midnight and out into the morning, in a bed: fully rested
  g.timeSkip = 0.99 - 0.72; window.__step(1, 0.05); b.energy = 99; b.water = 9; g.food = 12; out.n0 = clock(); b.sleep(true); out.atNight = !!b.sleeping; await sim(3.6); out.n1 = clock(); out.bed = b.energy; out.low = [b.water, g.food]; await sim(3);
  // W gets you up before anything happens
  b.energy = 40; b.water = 80; g.food = 80; const w0 = clock(); key('KeyZ'); await sim(1.2); key('KeyW'); out.early2 = !b.sleeping; await sim(4); out.w = [w0, clock()];
  // a conch maiden close by in the open: no; behind a wall, or by a burning fire: yes
  const m = g.mobs.make('t1', 'crawler', p.x + 6, p.y, p.z), hold = () => { m.pos.set(p.x + 6, p.y, p.z); m.vel?.set?.(0, 0, 0); };
  g.mobs.simulate = () => []; b.energy = 40; hold(); key('KeyZ'); const t1 = clock(); for (let i = 0; i < 6; i++) { hold(); await sim(1); } out.near = [!!b.sleeping, sleepText(), t1, clock()];
  const nf = g.nearFire; g.nearFire = () => true; out.byFire = g.sleepThreat(); g.nearFire = nf;
  key('KeyW'); await sim(0.2);
  const w = put('wall', 0, { l: 3 }); await wait(50); window.__step(2, 0.05); const wp = g.build.pieces.get(w), far = wp.center.clone().sub(p).setY(0).normalize().multiplyScalar(6); m.pos.set(p.x + far.x, p.y, p.z + far.z); out.behindWall = g.sleepThreat(); g.net.sendBuild({ op: 'del', id: w }); await wait(50); window.__step(2, 0.05); m.pos.set(p.x + far.x, p.y, p.z + far.z); out.noWall = g.sleepThreat();
  g.mobs.clear(); g.raidT = g.time + 50; out.raid = g.sleepThreat(); g.raidT = 0;
  return out;
});
ok(s.asleep && gone(0, await solo.evaluate(([a, b]) => mins(b) - mins(a), [s.c0, s.early])) < 8, `alone: you lie down and drop off first (${s.c0} -> ${s.early})`);
const d = async (a, b) => solo.evaluate(([x, y]) => mins(y) - mins(x), [a, b]).then((v) => gone(0, v));
const near7 = (v) => v >= 419 && v <= 430;
ok(near7(await d(s.c0, s.c1)) && /7 hours/.test(s.passing), `then 7 hours pass (${s.c0} -> ${s.c1}, "${s.passing}")`);
ok(s.up && /You slept 7 hours: it's \d\d:\d\d/.test(s.toast), `you wake up and see the time ("${s.toast}")`);
ok(s.energy === 100 && s.hp > 85 && s.heat <= 10, `rested, healed and cool (energy ${s.energy}, health ${s.hp.toFixed(0)}, heat ${s.heat.toFixed(0)})`);
ok(s.water < 72 && s.water > 55 && s.food < 76 && s.food > 65 && s.water < s.food, `hungrier and thirstier for it (water 80 -> ${s.water.toFixed(0)}, food 80 -> ${s.food.toFixed(0)})`);
ok(s.jump > 240000 && s.jump < 430000 && s.trap && s.drop, `the world's clock went on with it: ${(s.jump / 60000).toFixed(1)} minutes of growing, burning and catching; what lies on the ground keeps its time`);
ok(s.notTired && near7(await d(s.d0, s.d1)), `by day only when tired; then 7 hours too (${s.d0} -> ${s.d1})`);
ok(s.atNight && near7(await d(s.n0, s.n1)) && s.bed === 100, `at night any time, over sunrise (${s.n0} -> ${s.n1}); a bed rests you fully`);
ok(s.low[0] >= 7 && s.low[1] >= 7, `you never wake up dying of thirst or hunger (water ${s.low[0].toFixed(0)}, food ${s.low[1].toFixed(0)} left)`);
ok(s.early2 && (await d(...s.w)) < 20, `W gets you up before that (${s.w.join(' -> ')})`);
ok(s.near[0] && /prowling/.test(s.near[1]) && (await d(s.near[2], s.near[3])) < 20, `with a conch maiden near you in the open the hours don't pass ("${s.near[1]}")`);
ok(s.byFire === '' && s.behindWall === '' && s.noWall !== '', `behind a wall or by a burning fire they do (${JSON.stringify([s.byFire, s.behindWall, s.noWall])})`);
ok(/raid/.test(s.raid), `nobody sleeps through a raid ("${s.raid}")`);
await solo.close();

// ---------- 2) online ----------
const code = 'Z' + Math.random().toString(36).slice(2, 7).toUpperCase();
const A = await open(`autostart=${code}&name=Ana`), B = await open(`autostart=${code}&name=Ben`);
const both = (f) => Promise.all([A.evaluate(f), B.evaluate(f)]);
const run = async (s) => { for (let i = 0; i < s; i++) { await both(() => sim(1)); await A.waitForTimeout(120); } };
await run(2);
const c0 = await both(() => [window.__game.net.now(), clock()]);
ok(Math.abs(c0[0][0] - c0[1][0]) < 1500, 'online: both see the same clock');
// Ana plants something; Ben isn't tired and stays up
await A.evaluate(async () => { const g = window.__game; g.body.energy = 40; g.body.water = 80; g.food = 80; key('KeyZ'); });
await run(6);
const one = { a: await A.evaluate(() => [!!window.__game.body.sleeping, sleepText(), window.__game.net.now()]), b: await B.evaluate(() => [toast(), window.__game.net.now(), window.__game.body.canSleep()]) };
ok(one.a[0] && /once Ben sleeps/.test(one.a[1]) && one.a[2] - c0[0][0] < 60000, `Ana sleeps, Ben doesn't: no time jump, and she's told why ("${one.a[1]}")`);
ok(/Ana is asleep \(1 of 2\)/.test(one.b[0]), `Ben is told ("${one.b[0]}")`);
await A.evaluate(async () => { window.__game.body.energy = 99.9; }); await run(3);
ok(await A.evaluate(() => !!window.__game.body.sleeping && /^Rested/.test(sleepText())), 'rested, she stays in bed and waits');
await A.evaluate(() => key('KeyW')); await run(2);
ok(await B.evaluate(() => window.__game.body.others.ids.length === 0) && await A.evaluate(() => !window.__game.body.sleeping), 'she can get up again, and Ben knows');
// now both
await A.evaluate(() => { window.__game.body.energy = 40; key('KeyZ'); }); await run(5);
const t0 = await both(() => window.__game.net.now());
await B.evaluate(() => { const g = window.__game; g.body.energy = 96; g.body.water = 80; g.food = 80; key('KeyZ'); }); // not tired, but Ana is waiting
await run(4);
const two = await both(() => [window.__game.net.now(), clock(), window.__game.body.energy, window.__game.body.water, sleepText(), toast()]);
const jumped = two.map((x, i) => (x[0] - t0[i]) / 60000);
ok(jumped.every((j) => j > 3.9 && j < 7.6) && Math.abs(two[0][0] - two[1][0]) < 1500 && Math.abs(await A.evaluate(([a, b]) => mins(a) - mins(b), [two[0][1], two[1][1]])) <= 2, `Ben sleeps too: 7 hours pass for both at once (${jumped.map((j) => j.toFixed(1))} world minutes, now ${two[0][1]} and ${two[1][1]})`);
ok(two.every((x) => x[3] < 75), `both pay for it in water (${two.map((x) => x[3].toFixed(0))})`);
await run(3);
ok((await both(() => !window.__game.body.sleeping)).every(Boolean), 'and both are up');
// the server's own clock moved: a fire lit "now" is accepted, a trap's catch counts the hours, a joiner sees the same time
const srv = await A.evaluate(async () => {
  const g = window.__game, p = g.player.pos, id = 'f' + Math.random().toString(36).slice(2, 10).padEnd(8, 'a');
  g.net.sendBuild({ op: 'add', pc: { id, t: 'campfire', m: 'wood', l: 1, p: [p.x + 3, p.y, p.z], q: [0, 0, 0, 1], a: [] } }); await wait(400); window.__step(2, 0.05);
  const f = Math.round(g.net.now() + 5 * 60000); g.net.sendBuild({ op: 'fire', id, f }); await wait(400); window.__step(2, 0.05);
  const tid = 't' + id.slice(1); g.net.sendBuild({ op: 'add', pc: { id: tid, t: 'fishtrap', m: 'wood', l: 1, p: [p.x + 6, p.y, p.z], q: [0, 0, 0, 1], a: [] } }); await wait(400); window.__step(2, 0.05);
  return { lit: g.build.pieces.get(id)?.rec.f === f || g.build.pieces.get(id)?.f === f, id, tid, inv: g.inv.fishRaw || 0 };
});
ok(srv.lit, 'a fire lit after sleeping burns by the new clock (the server agrees)');
// a tab in the background (no frames, nothing sent) doesn't hold everyone up
await A.waitForTimeout(500); const h0 = await A.evaluate(() => window.__game.net.now());
await A.evaluate(() => { window.__game.body.energy = 40; key('KeyZ'); });
for (let i = 0; i < 6; i++) { await A.evaluate(() => sim(1)); await A.waitForTimeout(150); }
const waitJump = await A.evaluate(() => window.__game.net.now()) - h0;
for (let i = 0; i < 24; i++) { await A.evaluate(() => sim(0.3)); await A.waitForTimeout(1000); }
const awayJump = await A.evaluate(() => window.__game.net.now()) - h0;
await B.evaluate(() => window.__step(2, 0.05)); await B.waitForTimeout(300);
const back = await B.evaluate(() => [window.__game.net.now(), toast()]);
ok(waitJump < 60000 && awayJump > 220000, `Ben's tab goes to the background: after 20 s Ana's sleep no longer waits for him (${(waitJump / 1000).toFixed(0)} s, then ${(awayJump / 60000).toFixed(1)} min)`);
ok(Math.abs(back[0] - await A.evaluate(() => window.__game.net.now())) < 1500 && /slept/.test(back[1]), `back in the game he has the new time ("${back[1]}")`);
const fish = await A.evaluate(async (id) => { const g = window.__game, n = g.inv.fishRaw || 0; g.net.sendBuild({ op: 'collect', id }); await wait(400); window.__step(2, 0.05); return (g.inv.fishRaw || 0) - n; }, srv.tid);
ok(fish >= 1, `the fish trap caught something in those hours (${fish})`);
// someone who's awake leaves: the sleeper isn't kept waiting
await run(1); await A.evaluate(() => { window.__game.body.energy = 40; if (!window.__game.body.sleeping) key('KeyZ'); }); await run(5);
const l0 = await A.evaluate(() => window.__game.net.now()); await B.close(); await A.waitForTimeout(600); await A.evaluate(() => sim(0.5));
ok(await A.evaluate(() => window.__game.net.now()) - l0 > 220000, 'the last one awake leaves: the hours pass for the sleeper');
const end = await A.evaluate(() => window.__game.net.now()), endAt = Date.now(); await A.close(); await new Promise((r) => setTimeout(r, 800));
const C = await open(`autostart=${code}&name=Cid`), now = await C.evaluate(() => window.__game.net.now());
ok(Math.abs((now - end) - (Date.now() - endAt)) < 3000 && now - Date.now() > 700000, `the world keeps its clock when everyone has left (${((now - Date.now()) / 60000).toFixed(1)} min ahead of real time)`);
ok(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
