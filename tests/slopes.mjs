// Floors on the ground (on the building grid): height levels every 0.5 m, no gap on gentle ground, legs down to the
// ground on slopes, extending a deck over a slope, and no legs for a floor on top of walls. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.35&creative');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
await page.evaluate(() => {
  const g = window.__game;
  g.post.render = () => {}; g.renderer.render = () => {};
  window.H = {
    look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
    key(code) { g.input.pressedSet.add(code); window.__step(1); },
    click() { window.__step(3); g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; },
    at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(4); },
    floorMode() { H.key('Digit4'); g.tool.type = 'floor'; g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; g.tool.len.floor = 3; g.tool.anchor.floor = 2; g.tool.material = 'wood'; },
    ground(x, z) { return g.terrain.groundAt(x, g.gen.height(x, z) + 6, z, 20) ?? g.gen.height(x, z); },
    // a spot whose 3x3 m varies by lo..hi metres, sloping down towards +x (uphill at -x)
    spot(lo, hi) {
      const isl = g.gen.islands[0];
      for (let r = 8; r < 140; r += 2) for (let a = 0; a < 6.28; a += 0.13) {
        const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
        if (g.gen.height(x, z) < 2) continue;
        let mn = 1e9, mx = -1e9;
        for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) { const y = g.gen.height(x + i, z + j); mn = Math.min(mn, y); mx = Math.max(mx, y); }
        const fall = g.gen.height(x, z + 1.5) - g.gen.height(x + 3, z + 1.5);
        if (mx - mn >= lo && mx - mn <= hi && (hi < 0.5 || fall > 0.7 * (mx - mn))) return { x, z, spread: mx - mn };
      }
      return null;
    },
    pieces() { return [...g.build.pieces.values()]; },
    clear() { for (const id of [...g.build.pieces.keys()]) g.build.remove(id); },
  };
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- gentle ground ----------
const flat = await page.evaluate(async () => {
  const g = window.__game, S = H.spot(0, 0.35);
  H.at(S.x - 2, H.ground(S.x - 2, S.z + 1.5) + 0.1, S.z + 1.5);
  H.floorMode(); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5);
  const p = g.tool.plan, info = g.tool.describe();
  H.click(); await new Promise((r) => setTimeout(r, 100)); window.__step(2);
  const f = H.pieces().find((pc) => pc.t === 'floor');
  let gap = 0, bury = 0;
  if (f) for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const gy = H.ground(f.p.x + i * 0.5, f.p.z + j * 0.5), bottom = f.p.y - 0.05;
    gap = Math.max(gap, bottom - gy); bury = Math.max(bury, gy - bottom);
  }
  return { spread: S.spread, valid: p.valid, why: p.why, level: p.level, legs: p.legs.length, top: f && +(f.p.y + 0.05).toFixed(3), gap, bury, info, n: H.pieces().length, grounded: f?.grounded };
});
ok(flat.valid && flat.level != null && Math.abs(flat.level / 0.5 - Math.round(flat.level / 0.5)) < 1e-6 && Math.abs(flat.top - flat.level) < 0.002, `on gentle ground a floor's top sits on a 0.5 m level (level ${flat.level}, top ${flat.top})`);
ok(flat.grounded && flat.bury <= 0.56 && (flat.gap < 0.13 || flat.legs > 0), `…resting on the ground: no gap left without a leg (gap ${flat.gap.toFixed(2)}, sunk ${flat.bury.toFixed(2)}, legs ${flat.legs})`);
ok(/level \d+\.\d m/.test(flat.info), `the build info shows the level ("${flat.info.split(' · ').filter((s) => /level|leg/.test(s)).join(' · ')}")`);

// ---------- a slope ----------
const slope = await page.evaluate(async () => {
  const g = window.__game; H.clear();
  const S = H.spot(1.0, 2.2);
  H.at(S.x - 2, H.ground(S.x - 2, S.z + 1.5) + 0.1, S.z + 1.5);
  H.floorMode(); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5);
  const p = g.tool.plan, info = g.tool.describe();
  const wood0 = g.inv.wood;
  H.click(); await new Promise((r) => setTimeout(r, 150)); window.__step(3);
  const ps = H.pieces(), f = ps.find((pc) => pc.t === 'floor'), legs = ps.filter((pc) => pc.t === 'pole');
  // every corner either touches the ground or stands on a leg
  const corners = [];
  if (f) for (const [cx, cz] of [[0, 0], [3, 0], [0, 3], [3, 3]]) {
    const v = new f.p.constructor(cx, -0.05, cz).applyQuaternion(f.q).add(f.p), gy = H.ground(v.x, v.z);
    const leg = legs.find((b) => Math.hypot(b.p.x - v.x, b.p.z - v.z) < 0.2);
    corners.push({ gap: +(v.y - gy).toFixed(2), leg: !!leg, legBottom: leg ? +(leg.p.y - gy).toFixed(2) : null, legTop: leg ? +(leg.max.y - v.y).toFixed(3) : null });
  }
  return { S, valid: p.valid, why: p.why, planLegs: p.legs.length, info, n: ps.length, floors: ps.filter((pc) => pc.t === 'floor').length, legs: legs.length, support: f?.support,
    legsUp: legs.every((b) => b.max.y - b.min.y > b.max.x - b.min.x), legsGrounded: legs.every((b) => b.grounded), corners, top: f && +(f.p.y + 0.05).toFixed(3) };
});
const bare = slope.corners.filter((c) => c.gap >= 0.13 && !c.leg);
ok(slope.valid && slope.floors === 1 && slope.legs === slope.planLegs && slope.legs >= 1, `on a slope (${slope.S.spread.toFixed(1)} m drop) the floor is built level with ${slope.legs} leg(s) under it (${slope.why || 'valid'})`);
ok(!bare.length && slope.legsUp && slope.legsGrounded && slope.corners.every((c) => !c.leg || (c.legBottom < -0.05 && Math.abs(c.legTop) < 0.01)), `every corner over a drop stands on a leg reaching from the floor into the ground (${JSON.stringify(slope.corners)})`);
ok(slope.support > 0.5, `the floor is well supported (${slope.support?.toFixed(2)})`);
ok(/\+\d legs?/.test(slope.info), `the build info says how many legs come with it ("${slope.info.split(' · ').filter((s) => /leg/.test(s)).join('')}")`);

// ---------- extending the deck downhill ----------
const ext = await page.evaluate(async (top) => {
  const g = window.__game, f = H.pieces().find((pc) => pc.t === 'floor');
  H.at(f.p.x + 1.5, top + 0.05, f.p.z + 1.5);
  H.floorMode(); g.tool.anchor.floor = 3; // side middle
  H.look(f.p.x + 3, top - 0.02, f.p.z + 1.5); // the downhill edge's middle
  const p = g.tool.plan;
  H.click(); await new Promise((r) => setTimeout(r, 150)); window.__step(3);
  const fl = H.pieces().filter((pc) => pc.t === 'floor');
  return { valid: p.valid, why: p.why, snapped: p.snapped, legs: p.legs.length, floors: fl.length, tops: fl.map((x) => +(x.p.y + 0.05).toFixed(3)), beams: H.pieces().filter((pc) => pc.t === 'pole').length };
}, slope.top);
ok(ext.valid && ext.floors === 2 && ext.tops[0] === ext.tops[1], `a second floor snapped to its downhill edge stays at the same height (${ext.tops.join(' / ')}, ${ext.why || 'valid'})`);
ok(ext.legs >= 1, `…and gets legs of its own where the ground keeps falling (${ext.legs})`);

// ---------- a floor on top of walls: no legs ----------
const upper = await page.evaluate(async () => {
  const g = window.__game; H.clear();
  const S = H.spot(0, 0.35), y = H.ground(S.x + 1.5, S.z + 1.5) + 0.05;
  const put = (t, x, yy, z, yaw, tilt, anchor = 0) => { g.tool.type = t; g.tool.len[t] = 3; g.tool.yaw = yaw; g.tool.tilt = tilt; g.tool.twist = 0; g.tool.plan = { t, l: 3, m: 'wood', pos: new g.camera.position.constructor(x, yy, z), q: g.tool.orientation(), attach: ['t'], legs: [] }; g.net.sendBuild({ op: 'add', pc: g.tool.newRecord() }); };
  put('wall', S.x, y, S.z, 0, 0); put('wall', S.x, y, S.z + 3, 0, 0);
  await new Promise((r) => setTimeout(r, 100)); window.__step(2);
  H.at(S.x + 1.5, y + 3.2, S.z - 2);
  H.floorMode(); g.tool.anchor.floor = 0;
  H.look(S.x, y + 3, S.z); // a wall's top corner
  const p = g.tool.plan;
  return { valid: p.valid, why: p.why, legs: p.legs.length, level: p.level, top: +(p.pos.y + 0.05).toFixed(3), wallTop: +(y + 3).toFixed(3) };
});
ok(upper.valid && upper.legs === 0 && upper.level == null && Math.abs(upper.top - upper.wallTop) < 0.01, `a floor laid on top of walls gets no legs and keeps the walls' height (${JSON.stringify(upper)})`);

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
