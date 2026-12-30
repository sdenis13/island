// Round 5 (Dec 24, 2026): fuller forests, living fossils and boulders, the music, the arm with an oval end.
// The trees and rocks that were already there keep their ids (cut trees saved on the server still point at the
// right tree); the new plants are on the right islands; boulders stop you and the creatures and keep clear of where
// you wash up; the new trees can be chopped for the right things; the music plays phrases, steps aside for danger and
// has its own saved volume; the arm has no fingers. Needs the game on :8787.
import fs from 'fs';
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
const before = JSON.parse(fs.readFileSync(new URL('./world-ids.json', import.meta.url)));

// ---------- the world ----------
const w = await page.evaluate((before) => {
  const g = window.__game; if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
  const h = (s) => { let v = 2166136261; for (let i = 0; i < s.length; i++) v = Math.imul(v ^ s.charCodeAt(i), 16777619) >>> 0; return v.toString(36); };
  const out = { seed: g.gen.seed, same: 0, changed: [], grew: 0, per: {} };
  for (const [k, [n, hash]] of Object.entries(before.cells)) {
    const [cx, cz] = k.split(',').map(Number), L = g.veg.items(cx, cz);
    if (L.length > n) out.grew++;
    if (h(L.slice(0, n).map((it) => `${it.id}|${it.kind}|${it.x.toFixed(2)}|${it.z.toFixed(2)}`).join(';')) === hash) out.same++; else out.changed.push(k);
  }
  const kinds = ['araucaria', 'treefern', 'cycad', 'boulder', 'jungle', 'bush', 'fern'];
  for (const I of g.gen.islands) {
    const c = Object.fromEntries(kinds.map((k) => [k, 0])), R = Math.ceil(I.r / 32) + 1, C0 = Math.floor(I.x / 32), C1 = Math.floor(I.z / 32);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const it of g.veg.items(C0 + a, C1 + b)) if (it.kind in c && Math.hypot(it.x - I.x, it.z - I.z) < I.r * 1.15) c[it.kind]++;
    out.per[I.name] = c;
  }
  const sp = g.gen.spawnPoint(); let near = 1e9;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const it of g.veg.items(Math.floor(sp.x / 32) + a, Math.floor(sp.z / 32) + b)) if (it.kind === 'boulder') near = Math.min(near, Math.hypot(it.x - sp.x, it.z - sp.z));
  out.spawnGap = +near.toFixed(1);
  return out;
}, before);
ok(w.seed === before.seed, `the same world seed as the recorded ids (${w.seed})`);
ok(w.same === Object.keys(before.cells).length, `every older tree, rock and log keeps its id and place in all ${Object.keys(before.cells).length} sampled cells (${w.changed.length} changed${w.changed.length ? ': ' + w.changed.slice(0, 5).join(' ') : ''})`);
ok(w.grew > 40, `the new plants come after them, in their own pass (${w.grew} cells got more)`);
const P = w.per, J = P['Jungle Island'], Hm = P['Home Island'], Rk = P['Rocky Isle'], Vo = P['Volcano Island'];
ok(J.treefern > 60 && J.araucaria > 4 && J.cycad > 8 && J.jungle > 250 && J.fern > 150, `Jungle Island is thick: ${JSON.stringify(J)}`);
ok(Hm.cycad > 4 && Hm.treefern > 3 && Hm.boulder > 1, `Home Island has cycads, tree ferns and a few boulders: ${JSON.stringify(Hm)}`);
ok(Rk.boulder > 5 && Rk.araucaria > 1, `Rocky Isle has boulders and Cook pines: ${JSON.stringify(Rk)}`);
ok(Vo.boulder > 3 && Vo.araucaria === 0 && Vo.cycad === 0, `Volcano Island has dark boulders and no pines or cycads: ${JSON.stringify(Vo)}`);
ok(P['Coral Atoll'].araucaria === 0 && P['Wreck Islets'].treefern === 0, 'no Cook pines on the atoll, no tree ferns on the wreck islets');
ok(w.spawnGap >= 18, `no boulder within 18 m of where you wash up (nearest ${w.spawnGap} m)`);

// ---------- boulders stop you and the creatures ----------
const bo = await page.evaluate(async () => {
  const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms)), I = g.gen.islands.find((i) => i.name === 'Rocky Isle');
  g.mobs.spawnAround = () => {};
  let B = null;
  for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (const it of g.veg.items(Math.floor(I.x / 32) + a, Math.floor(I.z / 32) + b)) {
    if (it.kind !== 'boulder' || it.s < 2.4) continue;
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 16; k++) { const x = it.x + Math.cos(k / 16 * 6.283) * (it.s * 1.05 + 6), z = it.z + Math.sin(k / 16 * 6.283) * (it.s * 1.05 + 6), y = g.gen.height(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (lo > 1 && (!B || hi - lo < B.flat)) B = { it, flat: hi - lo };
  }
  if (!B) return null;
  const it = B.it, r = it.s * 1.05, out = { r: +r.toFixed(2), flat: +B.flat.toFixed(2) };
  const put = (d, ang) => { const x = it.x + Math.cos(ang) * d, z = it.z + Math.sin(ang) * d; g.player.pos.set(x, g.gen.height(x, z) + 0.2, z); g.player.vel?.set(0, 0, 0); };
  put(r + 3, 0); for (let i = 0; i < 200 && !g.terrain.isLoaded(it.x, it.z); i++) { window.__step(1); await wait(30); } await wait(300); window.__step(20);
  // walk straight at it for 3 s
  put(r + 3, 0); window.__step(10); g.player.yaw = Math.atan2(-(it.x - g.player.pos.x), -(it.z - g.player.pos.z)); g.player.pitch = 0;
  let min = 1e9; g.input.down.add('KeyW'); for (let f = 0; f < 180; f++) { window.__step(1); min = Math.min(min, Math.hypot(g.player.pos.x - it.x, g.player.pos.z - it.z)); } g.input.down.delete('KeyW');
  out.you = +min.toFixed(2);
  // a conch maiden on the far side comes for you at night: round the boulder, never through it
  put(r + 2.5, 0); window.__step(5); const me = g.player.pos;
  const m = g.mobs.make('w1', 'crawler', it.x - (r + 6), g.gen.height(it.x - r - 6, it.z), it.z + 0.3);
  let mmin = 1e9, reached = 1e9;
  for (let f = 0; f < 60 * 20; f++) { g.mobs.simulate(1 / 60, [{ id: g.net.id, pos: me, alive: true, ride: false }], [], 1, g.net.id); mmin = Math.min(mmin, Math.hypot(m.pos.x - it.x, m.pos.z - it.z)); reached = Math.min(reached, m.pos.distanceTo(g.player.pos)); }
  out.mob = +mmin.toFixed(2); out.reached = +reached.toFixed(1);
  g.mobs.clear();
  return out;
});
ok(bo, 'found a big boulder on flat ground on Rocky Isle');
if (bo) {
  ok(bo.you > bo.r * 0.85, `walking straight at a boulder (radius ${bo.r} m) stops you at its side (closest ${bo.you} m from its middle)`);
  ok(bo.mob > bo.r * 0.8, `a conch maiden doesn't walk through it (closest ${bo.mob} m from its middle)`);
  ok(bo.reached < 4, `and still gets round to you (came within ${bo.reached} m)`);
}

// ---------- the new trees can be chopped ----------
const chop = await page.evaluate(async () => {
  const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
  for (const kind of ['araucaria', 'treefern', 'cycad']) {
    let it = null;
    for (const I of g.gen.islands) { const R = Math.ceil(I.r / 32), C0 = Math.floor(I.x / 32), C1 = Math.floor(I.z / 32); for (let a = -R; a <= R && !it; a++) for (let b = -R; b <= R && !it; b++) for (const x of g.veg.items(C0 + a, C1 + b)) if (x.kind === kind && !g.veg.cut.has(x.id)) { it = x; break; } if (it) break; }
    if (!it) { out[kind] = null; continue; }
    const keep = { ...g.inv }; g.net.sendGather(it.id); await wait(50); window.__step(2);
    out[kind] = Object.fromEntries(Object.keys(g.inv).filter((k) => g.inv[k] !== keep[k]).map((k) => [k, g.inv[k] - keep[k]]));
    out[kind].cut = g.veg.cut.has(it.id);
  }
  return out;
});
ok(chop.araucaria?.hard >= 18 && chop.araucaria.cut, `a Cook pine gives a big load of hardwood (${JSON.stringify(chop.araucaria)})`);
ok(chop.treefern?.fiber >= 3 && chop.treefern?.palm >= 2 && chop.treefern.cut, `a tree fern gives fibre, ferns and palm wood (${JSON.stringify(chop.treefern)})`);
ok(chop.cycad?.fiber >= 2 && chop.cycad.cut, `a cycad gives fibre and leaves (${JSON.stringify(chop.cycad)})`);
const guide = await page.evaluate(() => { const G = window.__game.guide; return G.pages.map(([n, f]) => (n === 'Gathering' || n === 'Sea & islands' ? String(f()) : '')).join(' '); });
ok(/Cook pine/.test(guide) && /tree fern/i.test(guide) && /cycad/i.test(guide) && /boulders/i.test(guide), 'the guide lists the new trees and the boulders');

// ---------- the music ----------
const mu = await page.evaluate(async () => {
  const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms)), M = g.music, out = {};
  g.audio.init(); window.__step(2, 0.05); out.ready = M.ready;
  // (the pieces run in real time, the game here in fast steps: when one is due, let it load, then end it)
  const run = async (secs) => { for (let i = 0; i < secs; i++) { window.__step(10, 0.1); if (M.next <= 0 && M.src) M.stop(); while (M.loading) await wait(20); } };
  await run(600); out.day = [...M.log]; out.dur = M.src?.buffer.duration;
  const skip = g.timeSkip; g.timeSkip = (skip || 0) + 0.45; const n0 = M.played; M.next = 0; M.stop(); await run(400); out.night = M.log.slice(n0); g.timeSkip = skip;
  { // a piece that fails to load keeps its turn
    const real = window.fetch, n = M.played; M.stop(); M.next = 0; M.bag = ['day-2', 'day-3']; M.last = 'day-1'; window.fetch = () => Promise.reject(new Error('offline')); await run(2); out.failed = [M.played - n, M.bag.join()]; window.fetch = real; M.next = 0; await run(2); out.retried = M.log.at(-1); }
  M.stop(); M.next = 0; await run(2); out.playing = !!M.src;
  out.level = +M.level.toFixed(2);
  // something that bites, close by: the music steps aside, then comes back when it's gone
  const pp = g.player.pos, m = g.mobs.make('w2', 'crawler', pp.x + 8, pp.y, pp.z);
  for (let i = 0; i < 30; i++) { g.hp = 100; window.__step(1, 0.1); m.pos.set(pp.x + 8, pp.y, pp.z); }
  out.danger = +M.level.toFixed(2); for (let i = 0; i < 30; i++) { g.hp = 100; window.__step(1, 0.1); m.pos.set(pp.x + 8, pp.y, pp.z); } out.stopped = !M.src; const p1 = M.played;
  for (let i = 0; i < 100; i++) { g.hp = 100; window.__step(1, 0.1); m.pos.set(pp.x + 8, pp.y, pp.z); }
  out.quiet = M.played - p1;
  g.mobs.clear(); for (let i = 0; i < 300; i++) window.__step(1, 0.1); out.back = +M.level.toFixed(2);
  // the Music slider is saved and applied
  document.querySelector('.btn-settings').click(); document.getElementById('set-music').value = '0.2'; document.getElementById('btn-settings-close').click();
  out.saved = JSON.parse(localStorage.getItem('island-settings-v1') || '{}').music; out.vol = M.volume;
  document.querySelector('.btn-settings').click(); document.getElementById('set-music').value = '0'; document.getElementById('btn-settings-close').click();
  out.silent = !M.src; const p2 = M.played; await run(200); out.off = M.played - p2;
  document.querySelector('.btn-settings').click(); document.getElementById('set-music').value = '0.5'; document.getElementById('btn-settings-close').click();
  return out;
});
ok(mu.ready, 'the music starts with the sound');
ok(mu.day.length >= 5 && mu.day.length <= 9 && mu.day.every((t) => /^day-[123]$/.test(t)) && new Set(mu.day).size === 3 && mu.day.every((t, i) => t !== mu.day[i - 1]) && mu.dur > 30, `by day the three day pieces in turn, with silences between, never one twice running (10 minutes: ${mu.day.join(' ')})`);
ok(mu.night.length >= 2 && mu.night.every((t) => t === 'night-1'), `at night the night piece (${mu.night.join(' ')})`);
ok(mu.failed[0] === 0 && mu.failed[1] === 'day-2,day-3' && mu.retried === 'day-2', `a piece that doesn't load keeps its turn (${mu.failed}; then ${mu.retried})`);
ok(mu.playing && mu.danger < 0.5 && mu.stopped && mu.quiet === 0, `it fades away while a conch maiden is close (level ${mu.danger}, ${mu.quiet} pieces started)`);
ok(mu.back > 0.6, `and comes back once it's gone (level ${mu.back})`);
ok(mu.saved === 0.2 && mu.vol === 0.2, `the Music slider is saved and applied (${mu.saved}, ${mu.vol})`);
ok(mu.off === 0 && mu.silent, `Music at 0 plays nothing (${mu.off} pieces)`);

// ---------- the arm ----------
const arm = await page.evaluate(() => {
  const g = window.__game, H = g.handMesh, meshes = []; H.traverse((m) => { if (m.isMesh) meshes.push(m.geometry.type); });
  return { n: meshes.length, spheres: meshes.filter((t) => t === 'SphereGeometry').length, boxes: meshes.filter((t) => /Box/.test(t)).length };
});
ok(arm.n <= 9 && arm.boxes === 0, `the arm is a forearm, sleeve and an oval end: no fingers, no palm block (${JSON.stringify(arm)})`);
ok(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
