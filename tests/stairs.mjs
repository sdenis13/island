// Stairs that fit the floor they lead to (a deck on posts at any height, from below and from on top of it), made of
// planks between two beams and open underneath. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
async function open(query, name) {
  const page = await browser.newPage({ viewport: { width: 400, height: 240 } });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.35&creative&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => {
    const g = window.__game, b = g.build, V = g.camera.position.constructor, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
    const id = () => Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
    window.H = {
      V, wait, lag: 20,
      async settle() { for (let i = 0; i < 300; i++) { window.__step(1); if (i > 4 && g.terrain.isLoaded(g.player.pos.x, g.player.pos.z) && !g.terrain.busyCount) break; await wait(15); } },
      gy: (x, z) => g.terrain.density(x, 60, z) > 0 ? 60 : b.groundUnder(x, 60, z, 90),
      add(t, x, y, z, extra = {}) { const k = id(); g.net.sendBuild({ op: 'add', pc: { id: k, t, m: 'wood', l: g.tool.len[t], p: [x, y, z], q: [0, 0, 0, 1], a: [], ...extra } }); return k; },
      deck: (x, z, top, n = 1) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) H.add('floor', x + i * 3, top - 0.05, z + j * 3, { s: 1 }); },
      clear() { for (const k of [...b.pieces.keys()]) b.remove(k); window.__step(1); },
      at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); g.player.waitingForGround = false; g.player.setCamera(0); g.camera.updateMatrixWorld(); },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); g.player.setCamera(0); g.camera.updateMatrixWorld(); },
      key(c) { g.input.pressedSet.add(c); window.__step(1); },
      async click() { g.tool.cooldown = 0; g.input.mousePressed[0] = true; window.__step(1); await wait(H.lag); window.__step(2); },
      stairs: () => [...b.pieces.values()].filter((p) => p.t === 'stairs'),
      // walk from where we are towards (x, z) for at most n frames
      walk(x, z, n, stop = 0.35) { g.player.pitch = 0; g.input.down.add('KeyW'); let i = 0; for (; i < n && Math.hypot(g.player.pos.x - x, g.player.pos.z - z) > stop; i++) { g.player.yaw = Math.atan2(-(x - g.player.pos.x), -(z - g.player.pos.z)); window.__step(1); } g.input.down.delete('KeyW'); return i; },
      // the flattest n x n squares on the home island
      flat(n) { const isl = g.gen.islands[0]; let best = null; for (let i = Math.floor((isl.x - isl.r) / 3); i < (isl.x + isl.r) / 3; i++) for (let j = Math.floor((isl.z - isl.r) / 3); j < (isl.z + isl.r) / 3; j++) { let lo = 1e9, hi = -1e9; for (let a = 0; a <= n; a++) for (let c = 0; c <= n; c++) { const h = g.gen.height((i + a) * 3, (j + c) * 3); lo = Math.min(lo, h); hi = Math.max(hi, h); } if (lo > 1.5 && (!best || hi - lo < best.s)) best = { x: i * 3, z: j * 3, s: hi - lo, hi }; } return best; },
    };
  });
  return page;
}
const A = await open('autostart=offline', 'Ana');

// ---------- every height, every side, from the ground ----------
const fit = await A.evaluate(async () => {
  const g = window.__game, S = H.flat(9), X = S.x + 12, Z = S.z + 12, rows = [], bad = [];
  g.veg.colliders.length = 0; H.at(X - 4, S.hi + 1, Z + 1.5); await H.settle();
  for (const up of [0.5, 0.9, 1.5, 2.2, 3, 3.7, 5, 6.5]) for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    H.clear(); H.key('Digit7'); g.tool.turn = 0;
    const base = H.gy(X + 1.5 + ox * 3, Z + 1.5 + oz * 3), top = +(base + up).toFixed(2); H.deck(X, Z, top); await H.wait(10); window.__step(2);
    // stand out in front of the deck's side, look at the ground between
    const half = ox + oz > 0 ? 0.75 : -0.75, sx = X + 1.5 + ox * (1.5 + up + 2) + (oz ? half : 0), sz = Z + 1.5 + oz * (1.5 + up + 2) + (ox ? half : 0);
    H.at(sx, H.gy(sx, sz) + 0.02, sz); const tx = X + 1.5 + ox * (1.5 + Math.min(2, up)) + (oz ? half : 0), tz = Z + 1.5 + oz * (1.5 + Math.min(2, up)) + (ox ? half : 0);
    H.look(tx, H.gy(tx, tz), tz); window.__step(1);
    const p = g.tool.plan, row = { up, ox, oz, valid: p.valid, why: p.why, link: p.link };
    await H.click(); const st = H.stairs()[0];
    if (st) {
      row.top = +(st.max.y - top).toFixed(3); row.r = +st.r.toFixed(2);
      row.edge = +(ox ? (ox > 0 ? st.min.x - X - 3 : st.max.x - X) : (oz > 0 ? st.min.z - Z - 3 : st.max.z - Z)).toFixed(3);
      const fx = ox ? (ox > 0 ? st.max.x : st.min.x) : st.center.x, fz = oz ? (oz > 0 ? st.max.z : st.min.z) : st.center.z; row.foot = +(st.min.y - H.gy(fx - ox * 0.1, fz - oz * 0.1)).toFixed(2);
      // up them and onto the deck, then down again
      H.at(sx, H.gy(sx, sz) + 0.02, sz); window.__step(5);
      H.walk(st.center.x + ox * st.r / 2, st.center.z + oz * st.r / 2, 200); H.walk(X + 1.5, Z + 1.5 + 0, 400, 0.7); row.up1 = +(g.player.pos.y - top).toFixed(2);
      H.walk(st.center.x - ox * (st.r / 2 + 0.2), st.center.z - oz * (st.r / 2 + 0.2), 200, 0.2); H.walk(sx, sz, 400); row.down = +(g.player.pos.y - H.gy(g.player.pos.x, g.player.pos.z)).toFixed(2); row.hp = g.hp; g.hp = 100; g.body.energy = 100; g.body.heat = 0;
    }
    rows.push(row); if (!st || !row.link || Math.abs(row.top) > 0.01 || Math.abs(row.edge) > 0.01 || row.foot > 0.05 || row.foot < -0.45 || Math.abs(row.up1) > 0.05 || Math.abs(row.down) > 0.3 || row.hp < 99) bad.push(row);
  }
  window.P = { X, Z, S }; return { n: rows.length, bad, feet: [Math.min(...rows.map((r) => r.foot)), Math.max(...rows.map((r) => r.foot))], rs: [...new Set(rows.filter((r) => r.ox === 1).map((r) => r.r))] };
});
ok(!fit.bad.length, `decks 0.5 to 6.5 m up, from all four sides: the stairs reach from the ground exactly to the floor's edge, and you walk up and down them (${fit.n - fit.bad.length} of ${fit.n}; heights ${fit.rs.join(', ')} m; feet ${fit.feet.join(' to ')} m) ${JSON.stringify(fit.bad.slice(0, 4))}`);

// ---------- on slopes ----------
const slope = await A.evaluate(async () => {
  const g = window.__game, isl = g.gen.islands[0], bad = []; let n = 0, refused = 0, seed = 9; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < 400 && n < 14; t++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * isl.r * 0.9, X = Math.floor((isl.x + Math.cos(a) * d) / 3) * 3, Z = Math.floor((isl.z + Math.sin(a) * d) / 3) * 3, hs = [0, 3].flatMap((i) => [0, 3].map((j) => g.gen.height(X + i, Z + j))), drop = Math.max(...hs) - Math.min(...hs);
    if (Math.min(...hs) < 2 || drop < 0.8 || drop > 2.2) continue;
    H.clear(); H.at(X - 2, g.gen.height(X - 2, Z) + 1, Z); await H.settle();
    const top = Math.round((Math.max(...hs) + 0.1) * 2) / 2; H.deck(X, Z, top); await H.wait(10); await H.settle(); H.key('Digit7'); g.tool.turn = 0;
    // the side the ground falls away on, from on top of the deck: aim past the edge
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([ox, oz]) => ({ ox, oz, h: g.gen.height(X + 1.5 + ox * 2.5, Z + 1.5 + oz * 2.5) })).sort((p, q) => p.h - q.h)[0], { ox, oz } = sides;
    H.at(X + 1.5, top + 0.02, Z + 1.5); window.__step(3); H.look(X + 1.5 + ox * 2.6 + (oz ? 0.7 : 0), top, Z + 1.5 + oz * 2.6 + (ox ? 0.7 : 0)); window.__step(1);
    const p = g.tool.plan; n++; if (p.why) { refused++; if (!/floor half way|step/.test(p.why)) bad.push({ why: p.why, drop }); continue; }
    await H.click(); await H.settle(); const st = H.stairs()[0]; if (!st) { bad.push({ none: 1, drop }); continue; }
    const fx = st.center.x + ox * (st.r / 2 + 0.6), fz = st.center.z + oz * (st.r / 2 + 0.6);
    H.at(X + 1.5, top + 0.02, Z + 1.5); window.__step(3); H.walk(st.center.x - ox * (st.r / 2 + 0.3), st.center.z - oz * (st.r / 2 + 0.3), 150, 0.15); H.walk(fx, fz, 300, 0.2); const low = g.player.pos.y;
    H.walk(st.center.x + ox * st.r / 2, st.center.z + oz * st.r / 2, 100, 0.2); H.walk(X + 1.5, Z + 1.5, 400, 0.6); const high = g.player.pos.y;
    if (Math.abs(st.max.y - top) > 0.01 || top - low < st.r * 0.6 || Math.abs(high - top) > 0.05) bad.push({ r: st.r, top, low, high, link: p.link }); g.hp = 100; g.body.energy = 100;
  }
  return { n, refused, bad };
});
ok(slope.n >= 12 && !slope.bad.length, `standing on a deck on a slope and aiming past its edge: stairs down to the ground and back up (${slope.n - slope.bad.length} of ${slope.n}) ${JSON.stringify(slope.bad.slice(0, 3))}`);

// ---------- other ways to aim, R, a second flight, a landing, between floors, too high ----------
const ways = await A.evaluate(async () => {
  const g = window.__game, { X, Z } = P, out = {}; H.clear(); H.at(X - 4, P.S.hi + 1, Z + 1.5); await H.settle();
  const base = H.gy(X + 4.5, Z + 1.5), top = +(base + 1.7).toFixed(2); H.deck(X, Z, top); await H.wait(20); window.__step(2); H.key('Digit7'); g.tool.turn = 0;
  const stand = () => { H.at(X + 7, H.gy(X + 7, Z + 0.7) + 0.02, Z + 0.7); };
  stand(); H.look(X + 3, top - 0.05, Z + 0.7); window.__step(1); out.side = { link: g.tool.plan.link, valid: g.tool.plan.valid, why: g.tool.plan.why, info: g.tool.describe() }; // at the floor's side
  const kinds = new Set(); for (let i = 0; i < 6; i++) { kinds.add(`${g.tool.plan.link ? 'fit' : 'storey'} ${g.tool.plan.q.y.toFixed(1)}`); H.key('KeyR'); } out.kinds = [...kinds]; g.tool.turn = 0;
  stand(); H.look(X + 3.9, H.gy(X + 3.9, Z + 0.7), Z + 0.7); window.__step(1); await H.click(); const a = H.stairs()[0];
  H.look(a.center.x, a.center.y, a.center.z); window.__step(1); await H.click(); const b = H.stairs().find((s) => s !== a); // a second flight beside it
  out.beside = !!b && Math.abs(b.r - a.r) < 1e-3 && Math.abs(b.max.y - top) < 0.01 && Math.abs(Math.abs(b.center.z - a.center.z) - 1.5) < 0.01;
  // under them: room to stand beneath the high end of a tall flight, and solid treads
  const c = new H.V(a.max.x - 0.15, 0, a.center.z);
  out.tread = [0.2, 0.5, 0.8].every((k) => { const h = g.build.groundAt(a.min.x + a.r * k, top + 1, a.center.z, 4, 0); return h > a.min.y + a.r * (1 - k) - 0.02 && h < a.min.y + a.r * (1 - k) + 0.35; }); out.under = !g.build.pointInside(a.min.x + 0.3, a.min.y + 0.3, a.center.z); out.dbg = [a.r, a.center.toArray(), a.min.toArray(), a.max.toArray(), a.q.toArray()]; void c;
  // between two floors 2.4 m apart
  H.clear(); H.deck(X, Z, top + 2.4); H.deck(X + 3, Z, top); await H.wait(20); window.__step(2); H.at(X + 5.85, top + 0.02, Z + 0.7); window.__step(2); H.look(X + 4, top, Z + 0.7); window.__step(1); const p = g.tool.plan;
  out.between = { link: p.link, r: p.r, valid: p.valid, why: p.why };
  // no higher floor near: a storey, away from you
  H.clear(); H.deck(X, Z, top, 2); await H.wait(20); window.__step(2); H.at(X + 0.6, top + 0.02, Z + 0.7); window.__step(2); H.look(X + 3.4, top, Z + 0.7); window.__step(1); out.plain = { link: g.tool.plan.link, r: g.tool.plan.r };
  // a floor far too high up
  H.clear(); H.deck(X, Z, base + 11); await H.wait(20); window.__step(2); H.at(X + 1.5, base + 11.02, Z + 1.5); window.__step(3); H.look(X + 4.4, base + 11, Z + 1.5); window.__step(1); out.high = g.tool.plan.why;
  return out;
});
ok(ways.side.link && ways.side.valid && /fitted to the floor, 1\.\d m high/.test(ways.side.info), `aiming at the floor's side works too, and says so ("${ways.side.info}" ${ways.side.why})`);
ok(ways.kinds.filter((k) => k.startsWith('storey')).length === 4 && ways.kinds.some((k) => k.startsWith('fit')), `R goes on to the four plain directions (${ways.kinds.join(', ')})`);
ok(ways.beside, 'a second flight beside it is just as high');
ok(ways.tread && ways.under, `there are treads to stand on and open space under them (${ways.tread}, ${ways.under}, ${JSON.stringify(ways.dbg)})`);
ok(ways.between.link && ways.between.valid && Math.abs(ways.between.r - 2.4) < 0.01, `between two floors 2.4 m apart they climb 2.4 m (${JSON.stringify(ways.between)})`);
ok(!ways.plain.link && ways.plain.r === 3, 'with no higher floor near they climb a storey, as before');
ok(/floor half way/.test(ways.high), `11 m up: it says what to do ("${ways.high}")`);

// ---------- walking underneath, costs, breaking, creatures ----------
const misc = await A.evaluate(async () => {
  const g = window.__game, { X, Z } = P, out = {}; H.clear(); H.at(X - 4, P.S.hi + 1, Z + 1.5); await H.settle(); const base = H.gy(X + 4.5, Z + 1.5), top = +(base + 4).toFixed(2);
  H.deck(X, Z, top); await H.wait(20); window.__step(2); H.key('Digit7'); g.tool.turn = 0; H.at(X + 9, H.gy(X + 9, Z + 0.7) + 0.02, Z + 0.7); H.look(X + 4.5, H.gy(X + 4.5, Z + 0.7), Z + 0.7); window.__step(1); out.cost4 = g.tool.plan.costs[0].n; g.tool.material = 'dark'; window.__step(1); out.hard4 = g.tool.plan.costs[0].n; g.tool.material = 'wood'; window.__step(1); await H.click();
  const st = H.stairs()[0], x = X + 3.9; H.at(x, H.gy(x, Z - 2) + 0.02, Z - 2); window.__step(3); H.walk(x, Z + 4, 300); out.through = g.player.pos.z > Z + 3; // across, under the high end
  const lo = st.max.x - 1.2; H.at(lo, H.gy(lo, Z - 2) + 0.02, Z - 2); window.__step(3); H.walk(lo, Z + 4, 200); out.blocked = g.player.pos.z < Z + 0.2; // but not through the low end
  g.mobs.spawnAround = () => {}; H.at(X + 1.5, top + 0.02, Z + 1.5); window.__step(2); const m = g.mobs.make('m', 'crawler', X + 12, H.gy(X + 12, Z + 2), Z + 2); for (let i = 0; i < 60 * 25; i++) g.mobs.simulate(1 / 60, [{ id: g.net.id, pos: g.player.pos, alive: true, ride: false }], [], 1, g.net.id); out.climbs = Math.abs(m.pos.y - top) < 0.3; out.m = [m.pos.x - X, m.pos.y - top, m.pos.z - Z, m.nav && { path: m.nav.path?.length, i: m.nav.i, noWay: m.nav.noWay, n: m.nav.reached?.length, full: m.nav.full }, m.wind, m.cool]; g.mobs.clear();
  const d0 = g.debris.length; g.net.sendBuild({ op: 'del', id: st.id, c: 1 }); await H.wait(30); window.__step(1); out.debris = g.debris.length > d0; out.gone = !H.stairs().length; return out;
});
ok(misc.cost4 === 2 && misc.hard4 > 7 && misc.hard4 < 10, `a taller flight costs more: about 4 m takes ${misc.hard4} hardwood (a storey 6) or ${misc.cost4} palm wood (1)`);
ok(misc.through && misc.blocked, 'you can walk through under the high end, not through the low end');
ok(misc.climbs, `a maiden climbs fitted stairs to a deck 4 m up (${JSON.stringify(misc.m)})`);
ok(misc.debris && misc.gone, 'and they come down in one go');
await A.close();

// ---------- online: everyone sees the same flight, and it's saved ----------
const code = 'S' + Math.floor(Math.random() * 1e5), B = await open(`autostart=${code}`, 'Ben'), C = await open(`autostart=${code}`, 'Cat');
const made = await B.evaluate(async () => { const g = window.__game; H.lag = 250; const S = H.flat(6), X = S.x + 6, Z = S.z + 6; H.at(X + 7, S.hi + 1, Z + 0.7); await H.settle(); const base = H.gy(X + 4.5, Z + 1.5); H.deck(X, Z, +(base + 2.1).toFixed(2)); await H.wait(300); window.__step(2); H.key('Digit7'); H.at(X + 7, H.gy(X + 7, Z + 0.7) + 0.02, Z + 0.7); H.look(X + 4.2, H.gy(X + 4.2, Z + 0.7), Z + 0.7); window.__step(1); await H.click(); const s = H.stairs()[0]; return s && { r: s.r, p: s.p.toArray(), max: s.max.y }; });
await C.evaluate(async () => { await H.wait(400); window.__step(1); });
const seenC = await C.evaluate(() => { const s = H.stairs()[0]; return s && { r: s.r, max: s.max.y }; });
ok(made && seenC && Math.abs(made.r - seenC.r) < 0.002 && Math.abs(made.r - 2.1) < 0.4, `a friend sees the same fitted flight (${made?.r} m)`);
await B.close(); await C.close(); await new Promise((r) => setTimeout(r, 600));
const D = await open(`autostart=${code}`, 'Dan');
const saved = await D.evaluate(() => { const s = H.stairs()[0]; return s && { r: s.r, support: s.support }; });
ok(saved && Math.abs(saved.r - made.r) < 0.002 && saved.support > 0, `it's saved with its height (${saved?.r} m)`);
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
