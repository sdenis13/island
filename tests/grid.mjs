// Building on the grid (Dec 2026), played with the real controls (look + click, wheel, R, V, middle click):
// - a 2x2 house: floors on the ground line up on one level, walls on their edges (a doorway with its door, a
//   window), an upper storey laid by aiming at the walls' tops, a roof from both sides that meets at the ridge,
//   roof ends that close it, high on the ridge's side
// - taken slots say "Already built"; the door opens with E and you can walk through the doorway but not the walls;
//   you can see (and aim) through a window
// - standing on a floor and aiming past its edge carries on outwards at the same height (on posts on a slope);
//   stairs climb away from you, R turns them; a landing goes at their top
// - a deck carried out from a wall's top stands on posts of its own (hanging floors: tests/survival.mjs); right click leaves pieces, the axe breaks them (wood drops)
// - the wheel picks the piece and the hotbar shows it; V changes the material; middle click copies a piece
// - furniture is still placed freely; pieces from the old free building still load and can be broken
// - online: the other player sees what you build, door included, and can open it
// Needs the game on :8787. Rendering is off (the test only checks the game).
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4&creative');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(() => {
  const g = window.__game;
  g.post.render = () => {}; g.renderer.render = () => {};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.H = {
    wait,
    look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
    at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(3); },
    ground(x, z) { return g.terrain.groundAt(x, g.gen.height(x, z) + 8, z, 30) ?? g.gen.height(x, z); },
    key(code) { g.input.pressedSet.add(code); window.__step(1); },
    wheel(n) { g.input.wheel = n; window.__step(1); g.input.wheel = 0; },
    async click(btn = 0) { window.__step(2); const p = g.tool.plan, r = { t: p?.t, valid: !!p?.valid, why: p?.why || '' }; g.input.mousePressed[btn] = true; g.input.mouseDown[btn] = true; window.__step(1); g.input.mouseDown[btn] = false; await wait(80); window.__step(1); return r; },
    plan() { window.__step(2); const p = g.tool.plan; return { t: p?.t, valid: !!p?.valid, why: p?.why || '', legs: p?.legs?.length || 0, level: p?.level ?? null, pos: p?.pos?.toArray().map((v) => +v.toFixed(2)) }; },
    all(t) { return [...g.build.pieces.values()].filter((p) => !t || p.t === t); },
    // a flat block of n x n squares, lined up with the grid
    flat(n = 2, minH = 2) {
      const isl = g.gen.islands[0];
      for (let r = 10; r < 140; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
        const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3, h = g.gen.height(x, z);
        if (h < minH) continue;
        let lo = 1e9, hi = -1e9; for (let i = -3; i <= n * 3 + 3; i += 1.5) for (let j = -3; j <= n * 3 + 3; j += 1.5) { const y = g.gen.height(x + i, z + j); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        if (hi - lo < 0.7 && !H.all().some((p) => p.p.distanceTo(new p.p.constructor(x, p.p.y, z)) < n * 3 + 12)) return { x, z, h: hi };
      }
    },
    // a square falling away to +x: the ground drops lo..hi over the next squares
    slope() {
      const isl = g.gen.islands[0];
      for (let r = 8; r < 140; r += 2) for (let a = 0; a < 6.28; a += 0.13) {
        const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3;
        if (g.gen.height(x, z) < 2.5) continue;
        const f1 = g.gen.height(x + 1.5, z + 1.5) - g.gen.height(x + 4.5, z + 1.5), f2 = g.gen.height(x + 4.5, z + 1.5) - g.gen.height(x + 7.5, z + 1.5);
        const side = Math.abs(g.gen.height(x + 1.5, z) - g.gen.height(x + 1.5, z + 3));
        if (f1 > 0.6 && f1 < 1.6 && f2 > 0.3 && f2 < 1.5 && side < 0.5 && !H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < 25)) return { x, z };
      }
    },
  };
});

// ---------- 1) a house ----------
const house = await page.evaluate(async () => {
  const g = window.__game, out = { steps: [] }, S = H.flat(2);
  window.S = S;
  H.at(S.x - 2, S.h + 1, S.z + 1.5); await H.wait(600); window.__step(5);
  H.key('Digit5');
  for (const [cx, cz] of [[1.5, 1.5], [4.5, 1.5], [1.5, 4.5], [4.5, 4.5]]) {
    H.at(S.x + cx - 3.2, H.ground(S.x + cx - 3.2, S.z + cz) + 0.05, S.z + cz); H.look(S.x + cx, H.ground(S.x + cx, S.z + cz), S.z + cz);
    out.steps.push({ what: 'floor', ...(await H.click()) });
  }
  const floors = H.all('floor');
  out.tops = floors.map((p) => +p.max.y.toFixed(2));
  out.aligned = floors.every((p) => Math.abs(p.min.x / 3 - Math.round(p.min.x / 3)) < 0.01 && Math.abs(p.min.z / 3 - Math.round(p.min.z / 3)) < 0.01);
  const top = Math.max(...out.tops); window.TOP = top;
  H.key('Digit6');
  out.slotLabel0 = document.querySelectorAll('#hotbar .slot')[5].textContent;
  const edges = [[1.5, 0.15], [4.5, 0.15], [1.5, 5.85], [4.5, 5.85], [0.15, 1.5], [0.15, 4.5], [5.85, 1.5], [5.85, 4.5]];
  for (const [k, [ex, ez]] of edges.entries()) {
    if (k === 1) { H.wheel(1); out.slotLabel1 = document.querySelectorAll('#hotbar .slot')[5].textContent; out.info1 = document.getElementById('build-info').textContent; }
    if (k === 2) H.wheel(1);
    if (k === 3) { H.wheel(-1); H.wheel(-1); }
    const inner = [Math.min(Math.max(ex, 1.5), 4.5), Math.min(Math.max(ez, 1.5), 4.5)];
    H.at(S.x + inner[0], top + 0.02, S.z + inner[1]); H.look(S.x + ex, top, S.z + ez);
    out.steps.push({ what: g.tool.type, ...(await H.click()) });
  }
  // the same edge again
  H.at(S.x + 1.5, top + 0.02, S.z + 1.5); H.look(S.x + 1.5, top, S.z + 0.15); out.again = H.plan();
  H.key('Digit5');
  H.at(S.x + 4.5, top + 0.02, S.z + 4.5); H.look(S.x + 1.5, top, S.z + 1.5); out.floorAgain = H.plan();
  for (const [cx, cz, wx, wz] of [[1.5, 1.5, 1.5, 0.05], [4.5, 1.5, 5.95, 1.5], [1.5, 4.5, 0.05, 4.5], [4.5, 4.5, 4.5, 5.95]]) {
    H.at(S.x + cx, top + 0.02, S.z + cz); H.look(S.x + wx, top + 2.6, S.z + wz);
    out.steps.push({ what: 'upper floor', ...(await H.click()) });
  }
  H.key('Digit8');
  for (const [px, pz, wx, wz] of [[1.5, -4, 1.5, 0], [4.5, -4, 4.5, 0], [1.5, 10, 1.5, 6], [4.5, 10, 4.5, 6]]) {
    H.at(S.x + px, H.ground(S.x + px, S.z + pz) + 0.05, S.z + pz); H.look(S.x + wx, top + 2.8, S.z + wz);
    out.steps.push({ what: 'roof', ...(await H.click()) });
  }
  H.wheel(1);
  for (const [px, pz, wx, wz] of [[-4, 1.5, 0, 1.5], [-4, 4.5, 0, 4.5], [10, 1.5, 6, 1.5], [10, 4.5, 6, 4.5]]) {
    H.at(S.x + px, H.ground(S.x + px, S.z + pz) + 0.05, S.z + pz); H.look(S.x + wx, top + 2.8, S.z + wz);
    out.steps.push({ what: 'roof end', ...(await H.click()) });
  }
  const count = (t) => H.all(t).length;
  out.counts = Object.fromEntries(['floor', 'wall', 'doorway', 'window', 'door', 'roof', 'triangle'].map((t) => [t, count(t)]));
  out.upper = H.all('floor').filter((p) => p.max.y > top + 1).map((p) => +(p.max.y - top).toFixed(2));
  out.roofs = H.all('roof').map((p) => ({ bottom: +(p.min.y - top).toFixed(2), top: +(p.max.y - top).toFixed(2), zc: +(((p.min.z + p.max.z) / 2) - S.z).toFixed(2) }));
  // the highest corner of every roof end is over the ridge line (z = S.z + 3)
  out.gables = H.all('triangle').map((p) => { const peak = new p.p.constructor(0, 3, 0).applyMatrix4(p.world); return { peakZ: +(peak.z - S.z).toFixed(2), peakY: +(peak.y - top).toFixed(2) }; });
  out.supported = H.all().every((p) => p.support > 0);
  return out;
});
const bad = house.steps.filter((s) => !s.valid);
ok(!bad.length && house.steps.length === 24, `a 2x2 house goes up with 24 clicks, every one valid (${bad.map((b) => `${b.what}: ${b.why}`).join('; ') || 'all ok'})`);
ok(house.aligned && new Set(house.tops).size === 1, `floors on the ground fill grid squares and share one level (${house.tops.join(', ')})`);
ok(house.counts.wall === 6 && house.counts.doorway === 1 && house.counts.window === 1 && house.counts.door === 1, `walls on all eight edges: 6 walls, a doorway with its door, a window (${JSON.stringify(house.counts)})`);
ok(house.slotLabel0.includes('Wall') && house.slotLabel1.includes('Doorway') && /\[Doorway\]/.test(house.info1), `the wheel picks the piece; the hotbar and build info show it ("${house.slotLabel1}", "${house.info1.slice(0, 60)}")`);
ok(!house.again.valid && house.again.why === 'Already built' && !house.floorAgain.valid && house.floorAgain.why === 'Already built', `a taken edge or square says "Already built" (${house.again.why} / ${house.floorAgain.why})`);
ok(house.upper.length === 4 && house.upper.every((d) => d === 3), `aiming at a wall's top half lays the upper floor on the walls (${house.upper.join(', ')} m up)`);
ok(house.roofs.length === 4 && house.roofs.every((r) => r.bottom === 3 && Math.abs(r.top - 6.08) < 0.1) && house.roofs.filter((r) => r.zc < 3).length === 2, `roofs from both sides sit on the walls and meet at the ridge (${JSON.stringify(house.roofs)})`);
ok(house.gables.length === 4 && house.gables.every((gb) => Math.abs(gb.peakZ - 3) < 0.05 && Math.abs(gb.peakY - 6) < 0.05), `roof ends close both gables, peaking under the ridge (${JSON.stringify(house.gables)})`);
ok(house.supported, 'everything in the house is supported');

// ---------- 2) doors, walls, windows ----------
const door = await page.evaluate(async () => {
  const g = window.__game, S = window.S, top = window.TOP, out = {};
  const dw = H.all('doorway')[0], d = H.all('door')[0];
  out.doorInHole = Math.abs((d.min.x + d.max.x) / 2 - (dw.min.x + dw.max.x) / 2) < 0.05 && Math.abs(d.min.y - dw.min.y) < 0.05;
  const mid = new d.p.constructor((dw.min.x + dw.max.x) / 2, top + 1, (dw.min.z + dw.max.z) / 2);
  out.closedBlocks = g.build.pointInside(mid.x, mid.y, mid.z);
  H.key('Digit2');
  H.at(mid.x, top + 0.02, mid.z + 1.3); H.look(mid.x, top + 1.2, mid.z);
  out.hint = document.getElementById('target-hint').textContent;
  H.key('KeyE'); await H.wait(100); window.__step(2);
  out.open = !!H.all('door')[0].o;
  out.openBlocks = g.build.pointInside(mid.x, mid.y, mid.z);
  // walk out through the doorway
  H.at(mid.x, top + 0.05, mid.z + 1.0); g.player.yaw = 0; // facing -z
  for (let i = 0; i < 40; i++) { g.input.down.add('KeyW'); window.__step(1, 1 / 30); }
  g.input.down.delete('KeyW');
  out.walkedOut = g.player.pos.z < mid.z - 0.3;
  // a wall stops you: walk at the west wall from inside
  H.at(S.x + 1.5, top + 0.05, S.z + 1.5); g.player.yaw = Math.PI / 2; // facing -x
  for (let i = 0; i < 60; i++) { g.input.down.add('KeyW'); window.__step(1, 1 / 30); }
  g.input.down.delete('KeyW');
  out.stoppedAt = +(g.player.pos.x - S.x).toFixed(2);
  // the window: open in the middle, solid around it; you can aim through it
  const win = H.all('window')[0], wc = new d.p.constructor((win.min.x + win.max.x) / 2, top + 1.55, (win.min.z + win.max.z) / 2);
  out.windowHole = !g.build.pointInside(wc.x, wc.y, wc.z) && g.build.pointInside(wc.x, top + 0.5, wc.z) && g.build.pointInside(wc.x - 1.2, top + 1.55, wc.z);
  const hit = g.build.raycast(new d.p.constructor(wc.x, wc.y, wc.z + 2), new d.p.constructor(0, 0, -1), 6);
  out.seeThrough = !hit || hit.piece.id !== win.id;
  return out;
});
ok(door.doorInHole && door.closedBlocks, 'the door hangs in the doorway and a closed door blocks it');
ok(door.open && !door.openBlocks && door.walkedOut, `E opens the door and you can walk out through the doorway ("${door.hint}")`);
ok(door.stoppedAt > 0.2 && door.stoppedAt < 0.7, `a wall stops you (stopped ${door.stoppedAt} m from the wall line)`);
ok(door.windowHole && door.seeThrough, 'a window wall is open in the middle and solid around it; you can see and aim through it');

// ---------- 3) a deck over a slope, stairs and a landing ----------
const deck = await page.evaluate(async () => {
  const g = window.__game, out = {}, D = H.slope();
  out.found = !!D;
  if (!D) return out;
  H.key('Digit5');
  H.at(D.x - 2, H.ground(D.x - 2, D.z + 1.5) + 0.05, D.z + 1.5); await H.wait(400); window.__step(3);
  H.look(D.x + 1.5, H.ground(D.x + 1.5, D.z + 1.5), D.z + 1.5);
  out.first = await H.click();
  const f1 = H.all('floor').find((p) => Math.abs(p.min.x - D.x) < 0.01 && Math.abs(p.min.z - D.z) < 0.01);
  out.f1 = !!f1;
  if (!f1) return out;
  // stand on it near the downhill edge and aim past the edge
  H.at(D.x + 2.4, f1.max.y + 0.02, D.z + 1.5); window.__step(3);
  H.look(D.x + 4.5, f1.max.y, D.z + 1.5);
  out.plan2 = H.plan();
  out.second = await H.click();
  const f2 = H.all('floor').find((p) => Math.abs(p.min.x - (D.x + 3)) < 0.01 && Math.abs(p.min.z - D.z) < 0.01);
  out.sameHeight = f2 && Math.abs(f2.max.y - f1.max.y) < 0.01;
  window.__step(2); out.legs = window.__game.build.props.filter((p) => p.x > D.x + 2.9 && p.x < D.x + 6.1 && Math.abs(p.z - D.z - 1.5) < 1.6).length;
  // carry on a third and a fourth square out over the drop: the support runs out eventually or the legs hold it
  H.at(D.x + 5.4, f1.max.y + 0.02, D.z + 1.5); window.__step(3); H.look(D.x + 7.5, f1.max.y, D.z + 1.5); out.third = await H.click();
  // stairs on the first square, built from the second: they climb away from you (toward -x); R turns them
  H.key('Digit7');
  H.at(D.x + 4.6, f1.max.y + 0.02, D.z + 1.5); window.__step(2);
  H.look(D.x + 1.5, f1.max.y, D.z + 1.5);
  const st0 = g.tool.plan, up0 = new st0.pos.constructor(1, 0, 0).applyQuaternion(st0.q);
  H.key('KeyR'); window.__step(2);
  const up1 = new st0.pos.constructor(1, 0, 0).applyQuaternion(g.tool.plan.q);
  out.stairsAway = up0.x < -0.9; out.turned = Math.abs(up1.x) < 0.1;
  H.key('KeyR'); H.key('KeyR'); H.key('KeyR'); window.__step(2); // back to the first way
  out.stairs = await H.click();
  const st = H.all('stairs')[0];
  out.stairsOnFloor = st && Math.abs(st.min.y - f1.max.y) < 0.01;
  if (st) {
    // walk up them (toward -x)
    H.at(D.x + 3.4, f1.max.y + 0.05, D.z + 1.5); g.player.yaw = Math.PI / 2;
    let top = -1e9;
    for (let i = 0; i < 70; i++) { g.input.down.add('KeyW'); window.__step(1, 1 / 30); top = Math.max(top, g.player.pos.y); }
    g.input.down.delete('KeyW');
    out.climbed = +(top - f1.max.y).toFixed(2); // (then off the top: there's no landing yet)
    // a landing at the top: aim at the upper half of the stairs with a floor
    H.key('Digit5');
    H.at(D.x + 4.6, f1.max.y + 0.05, D.z + 1.5); H.look(D.x + 0.6, f1.max.y + 2.5, D.z + 1.5);
    out.landingPlan = H.plan();
    out.landing = await H.click();
    out.landingHeight = H.all('floor').some((p) => Math.abs(p.max.y - (f1.max.y + 3)) < 0.01 && Math.abs(p.min.x - (D.x - 3)) < 0.01);
  }
  return out;
});
if (!deck.found) ok(false, 'found a slope to test on');
else {
  ok(deck.first?.valid && deck.f1, `a floor on a slope goes on its square (${deck.first?.why || 'valid'})`);
  ok(deck.second?.valid && deck.sameHeight, `standing on it and aiming past its edge carries the deck on at the same height (${deck.second?.why || 'valid'})`);
  ok(deck.legs >= 1, `the new square gets posts where the ground falls away (${deck.legs})`);
  ok(deck.stairsAway && deck.turned, 'stairs climb away from you; R turns them a quarter');
  ok(deck.stairs?.valid && deck.stairsOnFloor && deck.climbed > 2.5, `stairs stand on the floor and you can walk up them (${deck.stairs?.why || ''} climbed ${deck.climbed} m)`);
  ok(deck.landing?.valid && deck.landingHeight, `aiming at the top of the stairs lays a landing floor there (${deck.landing?.why || ''} ${JSON.stringify(deck.landingPlan)})`);
}

// ---------- 4) support and breaking ----------
const sup = await page.evaluate(async () => {
  const g = window.__game, out = {}, S = H.flat(1, 1.5);
  // a floor on the ground, then floors out over nothing: lay them one storey up on a wall... simplest: a floor on
  // top of a single wall, then keep extending at that height until support runs out
  H.key('Digit6'); while (g.tool.type !== 'wall') H.wheel(1);
  H.at(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5) + 0.05, S.z + 1.5); await H.wait(300); window.__step(3);
  H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 0.1), S.z + 0.1);
  out.wall = await H.click();
  const w = H.all('wall').sort((a, b) => Math.hypot(a.p.x - S.x, a.p.z - S.z) - Math.hypot(b.p.x - S.x, b.p.z - S.z))[0];
  H.key('Digit5');
  H.at(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5) + 0.05, S.z + 1.5); H.look(S.x + 1.5, w.max.y - 0.3, S.z);
  out.onWall = await H.click();
  const results = [];
  for (let k = 1; k <= 6; k++) {
    H.at(S.x + 1.5, w.max.y + 0.02, S.z + 1.5 + (k - 1) * 3 + 1.2); window.__step(2);
    H.look(S.x + 1.5, w.max.y, S.z + 1.5 + k * 3);
    const p = H.plan(); results.push(p.valid ? 'ok' : p.why.split(':')[0]);
    if (!p.valid) break;
    await H.click();
  }
  out.results = results;
  window.__step(3);
  const out3 = H.all('floor').filter((p) => Math.abs(p.max.y - w.max.y) < 0.05 && p.min.z > S.z + 2); // the ones past the wall
  out.posts = g.build.props.filter((q) => Math.abs(q.y1 - (w.max.y - 0.1)) < 0.05).length; out.out3 = out3.length;
  // break the floor on the wall with the axe: its wood drops, and the floors that hung off it fall
  const base = H.all('floor').find((p) => Math.abs(p.min.y - (w.max.y - 0.1)) < 0.05 && Math.abs(p.min.z - S.z) < 0.05);
  const n0 = H.all('floor').length, d0 = g.drops.list.size;
  g.net.sendBuild({ op: 'del', id: base.id, broke: 1 });
  for (let i = 0; i < 40; i++) { await H.wait(60); window.__step(1, 0.05); }
  out.floorsLeft = H.all('floor').filter((p) => Math.abs(p.max.y - w.max.y) < 0.05).length;
  out.fell = n0 - H.all('floor').length;
  return out;
});
ok(sup.wall?.valid && sup.onWall?.valid, `a wall on the ground and a floor on top of it (${sup.wall?.why} ${sup.onWall?.why})`);
ok(sup.results.every((r) => r === 'ok') && sup.out3 >= 5 && sup.posts >= sup.out3 * 2, `floors carried out from it don't hang in the air: ${sup.out3} of them on ${sup.posts} posts down to the ground (${sup.results.join(', ')})`);
ok(sup.fell === 1 && sup.floorsLeft >= 5, `take away the one on the wall and the others stay up on their posts (${sup.fell} gone, ${sup.floorsLeft} left)`);

// ---------- 5) material, copy, costs, furniture, old pieces ----------
const misc = await page.evaluate(async () => {
  const g = window.__game, out = {}, S = window.S, top = window.TOP;
  H.key('Digit5'); const m0 = g.tool.material; H.key('KeyV'); out.material = [m0, g.tool.material]; while (g.tool.material !== 'wood') H.key('KeyV');
  // middle click on the doorway: the wall slot, set to doorway
  H.key('Digit7');
  const dw = H.all('doorway')[0];
  H.at((dw.min.x + dw.max.x) / 2 + 0.8, top + 0.02, dw.max.z + 2); H.look((dw.min.x + dw.max.x) / 2 + 1.2, top + 2.7, dw.min.z);
  await H.click(1); window.__step(2);
  out.copied = { type: g.tool.type, slot: g.slot };
  // costs in survival: a palm-wood floor is 1 palm wood (its posts are free), a doorway 1 + its door 1
  g.creative = false; for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  H.key('Digit6'); while (g.tool.type !== 'doorway') H.wheel(1);
  const F = H.flat(1, 1.5);
  H.at(F.x + 1.5, H.ground(F.x + 1.5, F.z + 1.5) + 0.05, F.z + 1.5); await H.wait(300); window.__step(2);
  H.look(F.x + 1.5, H.ground(F.x + 1.5, F.z + 0.1), F.z + 0.1);
  out.noWood = H.plan();
  g.inv.palm = 10; window.__step(2);
  out.doorwayCost = g.tool.plan.costs;
  out.built = await H.click();
  out.palmLeft = g.inv.palm;
  g.creative = true;
  // furniture: a campfire from the crafting menu, placed freely
  g.inv.stone = 5; g.inv.drift = 3;
  const before = H.all('campfire').length;
  g.toggleCraft(true); document.querySelector('[data-recipe="campfire"]')?.click();
  H.at(F.x - 4, H.ground(F.x - 4, F.z + 6) + 0.05, F.z + 6); H.look(F.x - 2, H.ground(F.x - 2, F.z + 6), F.z + 6);
  out.fire = await H.click();
  out.fireBuilt = H.all('campfire').length === before + 1;
  out.fireOffGrid = (() => { const c = H.all('campfire').at(-1); return c && Math.abs(c.p.x / 3 - Math.round(c.p.x / 3)) > 0.01; })();
  // a plank from the old free building still loads, shows and breaks
  const id = 'oldplank01';
  g.build.add({ id, t: 'plank', m: 'wood', l: 3, p: [F.x - 6, H.ground(F.x - 6, F.z) + 0.05, F.z], q: [0, 0, 0, 1], a: ['t'] });
  out.oldLoaded = !!g.build.pieces.get(id);
  g.net.sendBuild({ op: 'del', id, broke: 1 }); await H.wait(100); window.__step(2);
  out.oldGone = !g.build.pieces.get(id);
  return out;
});
ok(misc.material[0] !== misc.material[1], `V changes the material (${misc.material.join(' -> ')})`);
ok(misc.copied.type === 'doorway' && misc.copied.slot === 5, `middle click on a doorway picks the doorway on the wall slot (${JSON.stringify(misc.copied)})`);
ok(!misc.noWood.valid && /Needs/.test(misc.noWood.why), `without wood it says what's needed ("${misc.noWood.why}")`);
ok(misc.built.valid && misc.doorwayCost.find((c) => c.res === 'palm')?.n === 2 && misc.palmLeft === 8, `a palm-wood doorway costs 2 palm wood with its door (${JSON.stringify(misc.doorwayCost)}, ${misc.palmLeft} left)`);
ok(misc.fire.valid && misc.fireBuilt && misc.fireOffGrid, `furniture is still placed freely (${misc.fire.why || 'campfire placed off the grid'})`);
ok(misc.oldLoaded && misc.oldGone, 'a plank from the old free building still loads and can be broken');

// ---------- 6) taking pieces down: right click leaves them, the axe breaks them and they drop their wood ----------
const axe = await page.evaluate(async () => {
  const g = window.__game, out = {}, F = H.flat(1, 1.5);
  g.creative = true;
  H.key('Digit6'); while (g.tool.type !== 'wall') H.wheel(1);
  H.at(F.x + 1.5, H.ground(F.x + 1.5, F.z + 1.5) + 0.05, F.z + 1.5);
  for (let k = 0; k < 40 && !g.terrain.isLoaded(F.x + 1.5, F.z + 1.5); k++) { await H.wait(100); window.__step(1); }
  H.at(F.x + 1.5, H.ground(F.x + 1.5, F.z + 1.5) + 0.05, F.z + 1.5); window.__step(2);
  H.look(F.x + 1.5, H.ground(F.x + 1.5, F.z + 2.9), F.z + 2.9);
  const before = new Set(g.build.pieces.keys());
  out.place = await H.click();
  const w = H.all('wall').find((p) => !before.has(p.id));
  if (!w) return out;
  H.look(w.center.x, w.center.y, w.center.z);
  await H.click(2); // right click
  out.afterRight = !!g.build.pieces.get(w.id);
  H.key('Digit2'); H.look(w.center.x, w.center.y, w.center.z);
  out.outline = !!g.axeBox?.visible && g.axePiece?.id === w.id;
  out.dbg = { axePiece: g.axePiece?.t, slot: g.slot, hint: document.getElementById('target-hint').textContent.slice(0, 80), cam: g.camera.position.toArray().map((v) => +v.toFixed(1)), wc: w.center.toArray().map((v) => +v.toFixed(1)) };
  const d0 = g.drops.list.size;
  let hits = 0;
  while (g.build.pieces.get(w.id) && hits < 20) { g.axeCooldown = 0; await H.click(); hits++; await H.wait(60); window.__step(2); }
  out.hits = hits; out.gone = !g.build.pieces.get(w.id);
  await H.wait(150); window.__step(2);
  out.drops = [...g.drops.list.values()].slice(d0).map((d) => d.items);
  return out;
});
ok(axe.afterRight && axe.outline, `right click leaves a piece alone; the axe outlines it ${axe.outline ? '' : JSON.stringify({ place: axe.place, dbg: axe.dbg })}`);
ok(axe.gone && axe.drops?.some((d) => d.palm === 1), `${axe.hits} axe hits break a palm-wood wall and its wood drops (${JSON.stringify(axe.drops)})`);

// the hotbar shows the piece each slot was left on, also after a reload
const lbl = () => page.evaluate(() => document.querySelectorAll('#hotbar .slot')[5]?.textContent || '');
await page.evaluate(() => { const g = window.__game; g.tool.cooldown = 0; window.__step(1); });
await page.keyboard.press('Digit6');
await page.evaluate(() => { const g = window.__game; for (let k = 0; k < 4 && g.tool.type !== 'doorway'; k++) { g.input.wheel = 1; window.__step(1); g.input.wheel = 0; window.__step(1); } g.tool.save?.(); });
const before = await lbl();
await page.reload();
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
const after = await lbl();
ok(/Doorway/.test(before) && /Doorway/.test(after), `hotbar label keeps the chosen piece across a reload (${before} -> ${after})`);
await page.evaluate(() => { const g = window.__game; g.post.render = () => {}; g.renderer.render = () => {}; });

// ---------- 7) online: what one player builds, the other sees (door and all) ----------
await page.close();
const code = 'G' + Math.random().toString(36).slice(2, 7).toUpperCase();
const open = async (name) => {
  const p = await (await browser.newContext({ viewport: { width: 900, height: 560 } })).newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(`http://localhost:8787/?debug&noloop&creative&name=${name}&autostart=${code}&time=0.4`);
  await p.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await p.evaluate(() => { const g = window.__game; g.post.render = () => {}; g.renderer.render = () => {}; });
  return p;
};
const A = await open('Ana'), B = await open('Ben');
await A.waitForTimeout(1200);
const built = await A.evaluate(async () => {
  const g = window.__game, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const look = (x, y, z) => { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); };
  const click = async () => { window.__step(2); const ok = g.tool.plan?.valid, why = g.tool.plan?.why; g.input.mousePressed[0] = true; window.__step(1); await wait(300); window.__step(2); return ok ? 'ok' : why; };
  const isl = g.gen.islands[0]; let S;
  for (let r = 14; r < 140 && !S; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
    const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3, h = g.gen.height(x + 1.5, z + 1.5);
    if (h > 2 && Math.abs(g.gen.height(x, z) - g.gen.height(x + 3, z + 3)) < 0.4) { S = { x, z }; break; }
  }
  const gy = (x, z) => g.terrain.groundAt(x, g.gen.height(x, z) + 8, z, 30) ?? g.gen.height(x, z);
  g.player.pos.set(S.x - 2, gy(S.x - 2, S.z + 1.5) + 0.05, S.z + 1.5); g.player.vel.set(0, 0, 0);
  for (let k = 0; k < 20; k++) { await wait(80); window.__step(1); }
  g.input.pressedSet.add('Digit5'); window.__step(1);
  look(S.x + 1.5, gy(S.x + 1.5, S.z + 1.5), S.z + 1.5);
  const r1 = await click();
  const f = [...g.build.pieces.values()].find((p) => p.t === 'floor');
  g.input.pressedSet.add('Digit6'); window.__step(1);
  while (g.tool.type !== 'doorway') { g.input.wheel = 1; window.__step(1); g.input.wheel = 0; }
  g.player.pos.set(S.x + 1.5, f.max.y + 0.02, S.z + 1.5); window.__step(3);
  look(S.x + 1.5, f.max.y, S.z + 0.15);
  const r2 = await click();
  return { r1, r2, ids: [...g.build.pieces.values()].filter((p) => ['floor', 'doorway', 'door'].includes(p.t)).map((p) => p.id) };
});
await B.waitForTimeout(600);
const seen = await B.evaluate(async (ids) => {
  const g = window.__game; window.__step(2);
  const have = ids.filter((id) => g.build.pieces.has(id)), door = [...g.build.pieces.values()].find((p) => p.t === 'door');
  if (door) g.net.sendBuild({ op: 'toggle', id: door.id });
  await new Promise((r) => setTimeout(r, 400)); window.__step(2);
  return { have: have.length, types: have.map((id) => g.build.pieces.get(id).t).sort(), doorId: door?.id };
}, built.ids);
await A.waitForTimeout(300);
const openOnA = await A.evaluate((id) => { window.__step(2); return !!window.__game.build.pieces.get(id)?.o; }, seen.doorId);
ok(built.r1 === 'ok' && built.r2 === 'ok' && seen.have === 3 && seen.types.join() === 'door,doorway,floor', `online: Ben sees Ana's floor, doorway and door (${JSON.stringify(seen.types)}; ${built.r1}/${built.r2})`);
ok(openOnA, 'Ben opens the door and Ana sees it open');

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
