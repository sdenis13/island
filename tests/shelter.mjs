// Shelter round (Dec 2026): stairs half a square wide (two side by side), cutting a window or doorway into a built
// wall, the ground cut away under floors built into a slope (no sand or grass through the floor), and walking up
// stairs without the view jumping a step at a time.
// Run: start `npx wrangler dev --port 8787`, then `node tests/shelter.mjs`.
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
      at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(3); },
      async go(x, z) { // stand there once the ground is loaded
        g.player.pos.set(x, g.gen.height(x, z) + 1, z);
        for (let k = 0; k < 80 && !g.terrain.isLoaded(x, z); k++) { await wait(100); window.__step(1); }
        await wait(300); window.__step(3);
        g.player.pos.y = g.terrain.groundAt(x, g.gen.height(x, z) + 6, z, 20) ?? g.gen.height(x, z); g.player.vel.set(0, 0, 0); window.__step(2);
      },
      ground(x, z) { return g.terrain.groundAt(x, g.gen.height(x, z) + 8, z, 30) ?? g.gen.height(x, z); },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      wheel(n) { g.input.wheel = n; window.__step(1); g.input.wheel = 0; },
      async click() { window.__step(2); const p = g.tool.plan, r = { t: p?.t, valid: !!p?.valid, why: p?.why || '', cut: p?.cut || null }; g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; await wait(120); window.__step(1); return r; },
      plan() { window.__step(2); const p = g.tool.plan; return { t: p?.t, valid: !!p?.valid, why: p?.why || '', cut: p?.cut || null, pos: p?.pos?.toArray().map((v) => +v.toFixed(2)) }; },
      all(t) { return [...g.build.pieces.values()].filter((p) => !t || p.t === t); },
      flat(n = 1, minH = 2.2) {
        for (const isl of g.gen.islands) for (let r = 10; r < 140; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
          const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3, h = g.gen.height(x, z);
          if (h < minH) continue;
          let lo = 1e9, hi = -1e9; for (let i = -3; i <= n * 3 + 3; i += 1.5) for (let j = -3; j <= n * 3 + 3; j += 1.5) { const y = g.gen.height(x + i, z + j); lo = Math.min(lo, y); hi = Math.max(hi, y); }
          if (hi - lo < 0.6 && !H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < n * 3 + 14)) return { x, z, h: hi };
        }
      },
      // a square whose ground falls away toward +x, rising toward -x (uphill next door)
      slope() {
        const isl = g.gen.islands[0];
        for (let r = 8; r < 160; r += 2) for (let a = 0; a < 6.28; a += 0.13) {
          const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3;
          if (g.gen.height(x, z) < 3) continue;
          const up = g.gen.height(x - 1.5, z + 1.5) - g.gen.height(x + 1.5, z + 1.5), up2 = g.gen.height(x - 4.5, z + 1.5) - g.gen.height(x - 1.5, z + 1.5);
          const side = Math.abs(g.gen.height(x - 1.5, z) - g.gen.height(x - 1.5, z + 3));
          if (up > 0.5 && up < 1.2 && up2 > 0.4 && up2 < 1.2 && side < 0.5 && !H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < 25)) return { x, z };
        }
      },
    };
  });
  return p;
};

const page = await open('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4&creative');

// ---------- 1) stairs: half a square wide; a second flight beside the first ----------
const st = await page.evaluate(async () => {
  const g = window.__game, out = {}, S = H.flat(1);
  window.S = S;
  await H.go(S.x - 3, S.z + 2.2);
  H.key('Digit4'); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5); out.floor = await H.click();
  const f = H.all('floor')[0]; out.top = f.max.y;
  H.key('Digit6');
  // aim at the +z half of the square: the stairs take that half, climbing away from you (+x)
  H.at(S.x - 2, f.max.y + 0.02, S.z + 2.2); H.look(S.x + 1.2, f.max.y, S.z + 2.2);
  out.p1 = H.plan(); out.s1 = await H.click();
  const a = H.all('stairs')[0];
  out.a = a && { w: +(a.max.z - a.min.z).toFixed(2), z0: +(a.min.z - S.z).toFixed(2), len: +(a.max.x - a.min.x).toFixed(2), x0: +(a.min.x - S.x).toFixed(2) };
  // aim at those stairs: the next flight goes in the other half, climbing the same way
  H.key('KeyR'); // (a turn on the tool is ignored next to stairs: they line up)
  H.look(S.x + 0.6, f.max.y + 0.4, S.z + 2.2);
  out.p2 = H.plan(); out.s2 = await H.click();
  const b = H.all('stairs').find((p) => p !== a);
  out.b = b && { w: +(b.max.z - b.min.z).toFixed(2), z0: +(b.min.z - S.z).toFixed(2), sameWay: a.q.angleTo(b.q) < 0.01 };
  // a third: both halves are taken
  H.look(S.x + 0.6, f.max.y + 0.4, S.z + 0.8); out.p3 = H.plan();
  H.look(S.x + 1.5, f.max.y + 0.05, S.z + 0.7); out.p4 = H.plan();
  // walk up the middle (the seam between the two flights): smooth, no step-by-step jumps of the view
  const walk = () => {
    H.at(S.x - 1, f.max.y + 0.05, S.z + 1.5); g.player.yaw = -Math.PI / 2; g.player.pitch = 0; g.player.stepOff = 0;
    const ys = [], feet = [];
    g.input.down.add('KeyW');
    for (let i = 0; i < 40; i++) { window.__step(1, 1 / 30); ys.push(g.camera.position.y); feet.push(g.player.pos.y); }
    g.input.down.delete('KeyW');
    const topAt = feet.indexOf(Math.max(...feet)); // (then off the top: there's no landing, so you drop back down)
    let jumps = 0, jerk = 0;
    for (let i = 1; i <= topAt; i++) { if (ys[i] - ys[i - 1] > 0.2) jumps++; if (i > 1) jerk += Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2]); }
    return { climbed: +(feet[topAt] - f.max.y).toFixed(2), jumps, jerk: +jerk.toFixed(2), trace: ys.slice(0, topAt + 1).map((y, i) => `${(feet[i] - f.max.y).toFixed(2)}/${(y - f.max.y).toFixed(2)}`).join(' ') };
  };
  out.now = walk();
  // the same walk the old way, with the steps snapping the feet up 0.3 m at a time
  const ga = g.build.groundAt.bind(g.build); g.build.groundAt = (x, y, z, d, r) => ga(x, y, z, d, r, false);
  out.old = walk();
  g.build.groundAt = ga;
  out.climbed = out.now.climbed;
  // the old way, for comparison: feet snapping up 0.3 m a step
  return out;
});
ok(st.s1.valid && st.a && st.a.w === 1.5 && st.a.z0 === 1.5 && st.a.len === 3, `stairs are half a square wide and take the half you aim at (${st.s1.why || 'ok'} ${JSON.stringify(st.a)})`);
ok(st.s2.valid && st.b && st.b.w === 1.5 && st.b.z0 === 0 && st.b.sameWay, `aiming at them puts a second flight beside them, climbing the same way (${st.s2.why || 'ok'} ${JSON.stringify(st.b)})`);
ok(!st.p3.valid && st.p3.why === 'Already built' && !st.p4.valid && st.p4.why === 'Already built', `with both halves taken: "Already built" (${st.p3.why} / ${st.p4.why})`);
ok(st.climbed > 2.8, `you walk up the double stairs (climbed ${st.climbed} m)`);
ok(st.now.jumps <= 1 && st.now.jerk < st.old.jerk / 2, `the view rises smoothly up the stairs: ${st.now.jumps} jump(s) of the view over 0.2 m and total jerk ${st.now.jerk} m, against ${st.old.jumps} and ${st.old.jerk} with the old step-by-step climb ${st.now.jumps > 1 ? st.now.trace : ''}`);

// ---------- 2) cutting a window and a doorway into walls that hold a roof up ----------
const cut = await page.evaluate(async () => {
  const g = window.__game, out = {}, S = H.flat(1);
  await H.go(S.x - 3, S.z + 1.5);
  H.key('Digit4'); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5); await H.click();
  const f = H.all('floor').find((p) => Math.abs(p.min.x - S.x) < 0.01 && Math.abs(p.min.z - S.z) < 0.01), top = f.max.y;
  H.key('Digit5'); while (g.tool.type !== 'wall') H.wheel(1);
  for (const [ex, ez] of [[1.5, 0.15], [1.5, 2.85], [0.15, 1.5], [2.85, 1.5]]) { H.at(S.x + 1.5, top + 0.02, S.z + 1.5); H.look(S.x + ex, top, S.z + ez); await H.click(); }
  H.key('Digit7'); while (g.tool.type !== 'roof') H.wheel(1);
  H.at(S.x + 1.5, H.ground(S.x + 1.5, S.z - 4) + 0.05, S.z - 4); H.look(S.x + 1.5, top + 2.8, S.z); out.roof = await H.click();
  const walls0 = H.all('wall').length, roof = H.all('roof')[0];
  // window: from inside, aim at the middle of the +z wall
  H.key('Digit5'); while (g.tool.type !== 'window') H.wheel(1);
  H.at(S.x + 1.5, top + 0.02, S.z + 1.2); H.look(S.x + 1.5, top + 1.4, S.z + 3);
  out.wplan = H.plan(); out.w = await H.click();
  // doorway: the -x wall
  while (g.tool.type !== 'doorway') H.wheel(1);
  H.at(S.x + 1.5, top + 0.02, S.z + 1.5); H.look(S.x, top + 1.2, S.z + 1.5);
  out.dplan = H.plan(); out.d = await H.click();
  await H.wait(150); window.__step(2);
  out.counts = { wall: H.all('wall').length, window: H.all('window').length, doorway: H.all('doorway').length, door: H.all('door').length, roof: H.all('roof').length };
  out.walls0 = walls0;
  out.roofStays = !!roof && g.build.pieces.has(roof.id) && roof.support > 0;
  const dw = H.all('doorway')[0], dr = H.all('door')[0];
  out.doorIn = !!(dw && dr && dr.a[0] === dw.id);
  // can you see through the window? a ray through its middle passes, beside it hits the wall
  const win = H.all('window')[0];
  if (win) {
    const c = win.center.clone(); const from = c.clone().add(new c.constructor(0, 0, -1.5)), dir = new c.constructor(0, 0, 1);
    out.through = !g.build.raycast(from.clone().setY(top + 1.55), dir, 3);
    out.beside = !!g.build.raycast(from.clone().setX(win.min.x + 0.4).setY(top + 1.55), dir, 3);
  }
  // the top bit of a wall still stacks the next storey's piece instead of cutting
  H.at(S.x + 1.5, top + 0.02, S.z + 1.5); H.look(S.x + 3, top + 2.85, S.z + 1.5); out.stack = H.plan();
  return out;
});
ok(cut.w.valid && cut.w.cut && cut.d.valid && cut.d.cut, `a window and a doorway cut into built walls (${cut.w.why || 'ok'} / ${cut.d.why || 'ok'}; ${JSON.stringify(cut.wplan.t)})`);
ok(cut.counts.wall === cut.walls0 - 2 && cut.counts.window === 1 && cut.counts.doorway === 1 && cut.counts.door === 1, `the walls become a window wall and a doorway with its door (${JSON.stringify(cut.counts)})`);
ok(cut.roofStays && cut.doorIn, 'the roof on those walls stays up; the door hangs in the doorway');
ok(cut.through && cut.beside, 'you can see through the window hole (no glass), not through the boards beside it');
ok(!cut.stack.cut, `aiming at a wall's top still builds on it, not into it (${cut.stack.why || cut.stack.t})`);

// ---------- 3) floors built into a slope: the ground over them is cut away ----------
const carve = await page.evaluate(async () => {
  const g = window.__game, out = {}, D = H.slope();
  out.found = !!D;
  if (!D) return out;
  await H.go(D.x + 4.5, D.z + 1.5);
  for (let k = 0; k < 60 && g.terrain.busyCount; k++) { await H.wait(100); window.__step(1); }
  // the plants around, before: how high each sits over the drawn ground
  const M0 = new g.camera.matrix.constructor(), P0 = g.camera.position.clone(), vb = new Map();
  const plants = (fn) => { for (const [kind, k] of Object.entries(g.veg.kinds)) for (const mesh of [k.mesh, k.near]) { if (!mesh || kind === 'coconut') continue; for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, M0); P0.setFromMatrixPosition(M0); if (Math.abs(P0.x - D.x) > 7 || P0.z < D.z - 3 || P0.z > D.z + 6) continue; const gy = g.terrain.groundAt(P0.x, P0.y + 3, P0.z, 8); if (gy != null) fn(`${kind}|${P0.x.toFixed(2)},${P0.z.toFixed(2)}`, P0.y - gy); } } };
  plants((key, v) => vb.set(key, v));
  H.key('Digit4'); H.look(D.x + 1.5, H.ground(D.x + 1.5, D.z + 1.5), D.z + 1.5); out.first = await H.click();
  const f1 = H.all('floor').find((p) => Math.abs(p.min.x - D.x) < 0.01 && Math.abs(p.min.z - D.z) < 0.01);
  if (!f1) return out;
  // stand on it, aim past its uphill edge: the deck carries on into the hill at the same height
  H.at(D.x + 0.6, f1.max.y + 0.02, D.z + 1.5); window.__step(3); H.look(D.x - 1.5, f1.max.y, D.z + 1.5);
  out.second = await H.click();
  const f2 = H.all('floor').find((p) => Math.abs(p.min.x - (D.x - 3)) < 0.01 && Math.abs(p.min.z - D.z) < 0.01);
  if (!f2) return out;
  const top = f2.max.y;
  // how far the natural hill came up through the floors
  let nat = -1e9; for (let x = D.x - 3; x <= D.x + 3; x += 0.5) for (let z = D.z; z <= D.z + 3; z += 0.5) nat = Math.max(nat, g.gen.height(x, z));
  out.hillOver = +(nat - top).toFixed(2);
  // wait for the chunks to be meshed again
  for (let k = 0; k < 60 && g.terrain.busyCount; k++) { await H.wait(100); window.__step(1); }
  await H.wait(300); window.__step(2);
  // plants beside the cut sit on the cut ground, not in the air where the hill was
  out.floating = []; plants((key, v) => { const was = vb.get(key); if (was !== undefined && v - was > 0.1) out.floating.push(`${key.split('|')[0]} +${(v - was).toFixed(2)}`); });
  // the ground inside the floors, from the mesh (what you see and walk on): under the floor's top everywhere
  let worst = -1e9, solidAbove = 0;
  for (let x = D.x - 2.9; x <= D.x + 2.9; x += 0.4) for (let z = D.z + 0.1; z <= D.z + 2.9; z += 0.4) {
    const gy = g.terrain.groundAt(x, top + 4, z, 8);
    if (gy != null) worst = Math.max(worst, gy - top);
    for (const dy of [0.05, 0.5, 1.5]) if (g.terrain.density(x, top + dy, z) > 0) solidAbove++;
  }
  out.worst = +worst.toFixed(3); out.solidAbove = solidAbove;
  // 2.5 m outside the floors the hill is still there (the cut reaches a metre past the floor, then a bank: not a crater)
  const ox = D.x - 5.5, oz = D.z + 1.5;
  out.outsideHill = +(g.terrain.groundAt(ox, top + 4, oz, 8) - top).toFixed(2);
  out.natOutside = +(g.gen.height(ox, oz) - top).toFixed(2);
  // grass and small plants: none inside the floors
  const inside = (x, z) => x > D.x - 3 && x < D.x + 3 && z > D.z && z < D.z + 3;
  let tufts = 0; const m4 = new f2.p.constructor(), M = new f2.world.constructor();
  for (const kind of ['grass', 'weed', 'pebble', 'wildflower', 'fern', 'dunegrass']) {
    const k = g.veg.kinds[kind]; if (!k?.mesh) continue;
    for (const mesh of [k.mesh, k.near]) { if (!mesh) continue; for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, M); m4.setFromMatrixPosition(M); if (inside(m4.x, m4.z)) tufts++; } }
  }
  out.tufts = tufts;
  // take the uphill floor away: the hill comes back
  g.net.sendBuild({ op: 'del', id: f2.id }); await H.wait(150); window.__step(2);
  for (let k = 0; k < 60 && g.terrain.pendingCount; k++) { await H.wait(100); window.__step(1); }
  await H.wait(300); window.__step(2);
  out.back = +(g.terrain.groundAt(D.x - 1.5, top + 4, D.z + 1.5, 8) - g.gen.height(D.x - 1.5, D.z + 1.5)).toFixed(2);
  // you can walk across the dug-in deck without bumping into the hill
  return out;
});
if (!carve.found) ok(false, 'found a slope to build into');
else {
  ok(carve.first?.valid && carve.second?.valid, `a deck carried on into a hill (${carve.first?.why || 'ok'} / ${carve.second?.why || 'ok'}); the hill rose ${carve.hillOver} m above its floor`);
  ok(carve.hillOver > 0.3 && carve.worst <= 0 && carve.solidAbove === 0, `no ground shows through the floors: highest ground inside is ${carve.worst} m from the top, ${carve.solidAbove} solid points above`);
  ok(carve.natOutside > 0.3 && Math.abs(carve.outsideHill - carve.natOutside) < 0.35, `2.5 m outside the floor the hill is untouched: the cut stays close to the floor (${carve.outsideHill} m up there, naturally ${carve.natOutside})`);
  ok(carve.tufts === 0, `no grass or plants poke through the floors (${carve.tufts})`);
  ok(carve.floating.length === 0, `plants beside the cut sit on the cut ground, none left in the air (${carve.floating.slice(0, 4).join(', ') || 'none'})`);
  ok(Math.abs(carve.back) < 0.3, `take the floor away and the hill is back (${carve.back} m off)`);
}

// ---------- 3b) stairs on a hillside: the ground under them follows the steps, nothing pokes through ----------
const sts = await page.evaluate(async () => {
  const g = window.__game, out = {}, isl = g.gen.islands[0]; let S = null;
  for (let r = 8; r < 200 && !S; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
    const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3;
    if (g.gen.height(x, z) < 2.5 || H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < 20)) continue;
    const rise = g.gen.height(x - 0.2, z + 0.75) - g.gen.height(x + 3, z + 0.75);
    if (rise > 1 && rise < 2.4) { S = { x, z }; break; }
  }
  if (!S) return out;
  await H.go(S.x + 5, S.z + 0.75);
  H.key('Digit6'); H.look(S.x + 1.5, g.gen.height(S.x + 1.5, S.z + 0.7), S.z + 0.7); out.r = await H.click();
  const st = H.all('stairs').find((q) => Math.hypot(q.center.x - S.x - 1.5, q.center.z - S.z - 0.75) < 2.5);
  if (!st) return out;
  for (let k = 0; k < 60 && g.terrain.busyCount; k++) { await H.wait(100); window.__step(1); }
  await H.wait(300); window.__step(2);
  let poke = 0, n = 0;
  for (let lx = 0.1; lx < 3; lx += 0.2) for (let lz = 0.1; lz < st.l; lz += 0.2) {
    const w = new st.p.constructor(lx, 0, lz).applyMatrix4(st.world), gy = g.terrain.groundAt(w.x, st.min.y + 6, w.z, 10);
    if (gy == null) continue; n++;
    if (gy > st.p.y + (Math.floor(lx / 0.3) + 1) * 0.3 - 0.02) poke++;
  }
  out.poke = poke; out.n = n;
  return out;
});
ok(sts.r?.valid && sts.n > 50 && sts.poke === 0, `stairs on a hillside: no ground pokes through the steps (${sts.poke ?? '?'} of ${sts.n ?? 0} points; ${sts.r?.why || 'ok'})`);

// ---------- 4) online: a cut window reaches the other player and is saved ----------
await page.close();
const code = 'S' + Math.random().toString(36).slice(2, 7).toUpperCase();
const A = await open(`http://localhost:8787/?debug&noloop&creative&name=Ana&autostart=${code}&time=0.4`);
const B = await open(`http://localhost:8787/?debug&noloop&creative&name=Ben&autostart=${code}&time=0.4`);
const on = await A.evaluate(async () => {
  const g = window.__game, S = H.flat(1);
  await H.go(S.x - 3, S.z + 1.5);
  H.key('Digit4'); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5); const rf = await H.click(); await H.wait(400); window.__step(2);
  const f = H.all('floor')[0];
  if (!f) return { r: rf, step: 'floor' };
  H.key('Digit5'); while (g.tool.type !== 'wall') H.wheel(1);
  H.at(S.x + 1.5, f.max.y + 0.02, S.z + 1.5); H.look(S.x + 1.5, f.max.y, S.z + 2.85); const rw = await H.click(); await H.wait(400); window.__step(2);
  const w = H.all('wall')[0];
  if (!w) return { r: rw, step: 'wall' };
  while (g.tool.type !== 'window') H.wheel(1);
  H.look(S.x + 1.5, f.max.y + 1.3, S.z + 2.9); const r = await H.click(); await H.wait(400); window.__step(2);
  return { r, id: w?.id, t: w && g.build.pieces.get(w.id)?.t };
});
await B.waitForTimeout(500);
const seenB = await B.evaluate((id) => { window.__step(2); return window.__game.build.pieces.get(id)?.t; }, on.id);
const C = await open(`http://localhost:8787/?debug&noloop&creative&name=Cid&autostart=${code}&time=0.4`);
await C.waitForTimeout(800);
const afterReload = await C.evaluate((id) => { window.__step(2); return window.__game.build.pieces.get(id)?.t; }, on.id);
ok(on.r.valid && on.t === 'window' && seenB === 'window' && afterReload === 'window', `online: the cut window shows for the other player and is saved: someone joining later gets it too (${on.step || ''} ${on.r.why || 'ok'}; ${on.t}/${seenB}/${afterReload})`);

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
