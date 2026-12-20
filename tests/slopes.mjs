// Floors on the ground (on the building grid): height levels every 0.5 m, anchored to the highest ground under them,
// posts down to the ground wherever the rim would hang in the air (corners and outer edges, any depth), which follow the
// deck as it grows or the ground is cut, and no posts for a floor on top of walls. Needs the game on :8787.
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
    floorMode() { H.key('Digit5'); g.tool.type = 'floor'; g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; g.tool.len.floor = 3; g.tool.anchor.floor = 2; g.tool.material = 'wood'; },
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
    // the rim of some floors: at each corner and outer edge middle, how far the ground is below and whether a post stands there
    rim(fl) {
      const out = [], has = (x, z) => fl.some((f) => Math.abs((f.min.x + f.max.x) / 2 - x) < 0.1 && Math.abs((f.min.z + f.max.z) / 2 - z) < 0.1);
      for (const f of fl) { const cx = (f.min.x + f.max.x) / 2, cz = (f.min.z + f.max.z) / 2;
        for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]) { if (!(u && v) && has(cx + u * 3, cz + v * 3)) continue; const x = cx + u * 1.4, z = cz + v * 1.4; out.push({ gap: +(f.min.y - H.ground(x, z)).toFixed(2), post: g.build.props.some((b) => Math.hypot(b.x - x, b.z - z) < 0.35 && Math.abs(b.y1 - f.min.y) < 0.05) }); } }
      return out;
    },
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
  const f = H.pieces().find((pc) => pc.t === 'floor'); window.__step(2);
  let gap = 0, bury = 0;
  if (f) for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const gy = H.ground(f.p.x + i * 0.5, f.p.z + j * 0.5), bottom = f.p.y - 0.05;
    gap = Math.max(gap, bottom - gy); bury = Math.max(bury, gy - bottom);
  }
  return { spread: S.spread, valid: p.valid, why: p.why, level: p.level, legs: p.legs.length, posts: g.build.props.length, high: Math.max(...[0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => g.gen.height(f.p.x + i, f.p.z + j)))), top: f && +(f.p.y + 0.05).toFixed(3), gap, bury, info, n: H.pieces().length, grounded: f?.grounded };
});
ok(flat.valid && flat.level != null && Math.abs(flat.level / 0.5 - Math.round(flat.level / 0.5)) < 1e-6 && Math.abs(flat.top - flat.level) < 0.002, `on gentle ground a floor's top sits on a 0.5 m level (level ${flat.level}, top ${flat.top})`);
ok(flat.grounded && flat.bury <= 0.56 && (flat.gap < 0.13 || flat.posts > 0), `…resting on the ground: no gap left without a post (gap ${flat.gap.toFixed(2)}, sunk ${flat.bury.toFixed(2)}, posts ${flat.posts})`);
ok(flat.top - 0.1 <= flat.high + 0.06, `…anchored to the highest ground under it (its underside ${(flat.high - flat.top + 0.1).toFixed(2)} m into it)`);
ok(/level \d+\.\d m/.test(flat.info), `the build info shows the level ("${flat.info.split(' · ').filter((s) => /level|leg/.test(s)).join(' · ')}")`);

// walking onto it from each side, through corners and edge middles: the posts under a low floor don't trip you
const on = await page.evaluate(async () => {
  const g = window.__game, f = H.pieces().find((pc) => pc.t === 'floor'), cx = f.p.x + 1.5, cz = f.p.z + 1.5; let n = 0, ok = 0; const stuck = [];
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, x = cx + Math.cos(a) * 3.6, z = cz + Math.sin(a) * 3.6; H.at(x, H.ground(x, z) + 0.05, z);
    if (f.max.y - H.ground(cx + Math.cos(a) * 1.7, cz + Math.sin(a) * 1.7) > 0.55) continue; // too high a step
    g.player.yaw = Math.atan2(-(cx - x), -(cz - z)); n++;
    g.input.down.add('KeyW'); let t = 0; while (t++ < 90 && Math.hypot(g.player.pos.x - cx, g.player.pos.z - cz) > 0.5) window.__step(1); g.input.down.delete('KeyW');
    if (Math.hypot(g.player.pos.x - cx, g.player.pos.z - cz) < 0.6 && Math.abs(g.player.pos.y - f.max.y) < 0.1) ok++; else stuck.push(k);
  }
  return { n, ok, stuck };
});
ok(on.n >= 4 && on.ok === on.n, `you can walk onto it from every side, corners included (${on.ok} of ${on.n}; ${on.stuck.join(',')})`);

// ---------- a slope ----------
const slope = await page.evaluate(async () => {
  const g = window.__game; H.clear();
  const S = H.spot(1.0, 2.2);
  H.at(S.x - 2, H.ground(S.x - 2, S.z + 1.5) + 0.1, S.z + 1.5);
  H.floorMode(); H.look(S.x + 1.5, H.ground(S.x + 1.5, S.z + 1.5), S.z + 1.5);
  const p = g.tool.plan, info = g.tool.describe();
  const wood0 = g.inv.wood;
  H.click(); await new Promise((r) => setTimeout(r, 150)); window.__step(3);
  window.__step(3);
  const ps = H.pieces(), f = ps.find((pc) => pc.t === 'floor'), posts = g.build.props.filter((b) => !b.stub);
  const rim = f ? H.rim([f]) : [];
  return { S, valid: p.valid, why: p.why, planPosts: p.legs.length, info, n: ps.length, floors: ps.filter((pc) => pc.t === 'floor').length, posts: posts.length, support: f?.support, rim, cost: p.costs,
    grounded: posts.every((b) => b.y0 < H.ground(b.x, b.z) - 0.1 && Math.abs(b.y1 - f.min.y) < 0.01), top: f && +(f.p.y + 0.05).toFixed(3) };
});
const bare = slope.rim.filter((c) => c.gap >= 0.13 && !c.post);
ok(slope.valid && slope.floors === 1 && slope.n === 1 && Math.abs(slope.posts - slope.planPosts) <= 2 && slope.posts >= 2, `on a slope (${slope.S.spread.toFixed(1)} m drop) the floor is level, on ${slope.posts} posts, as the preview showed (${slope.planPosts}; ${slope.why || 'valid'})`);
ok(!bare.length && slope.grounded, `every corner and edge over a drop stands on a post reaching from the floor into the ground (${slope.rim.map((c) => `${c.gap}${c.post ? '|' : ''}`).join(' ')})`);
ok(slope.support > 0.5 && slope.cost.length === 1 && slope.cost[0].n === 1, `the floor is well supported (${slope.support?.toFixed(2)}) and the posts cost nothing`);
ok(/on \d+ posts?/.test(slope.info), `the build info says how many posts it stands on ("${slope.info.split(' · ').filter((s) => /post/.test(s)).join('')}")`);

// ---------- extending the deck downhill ----------
const ext = await page.evaluate(async (top) => {
  const g = window.__game, f = H.pieces().find((pc) => pc.t === 'floor');
  H.at(f.p.x + 1.5, top + 0.05, f.p.z + 1.5);
  H.floorMode(); g.tool.anchor.floor = 3; // side middle
  H.look(f.p.x + 3, top - 0.02, f.p.z + 1.5); // the downhill edge's middle
  const p = g.tool.plan;
  H.click(); await new Promise((r) => setTimeout(r, 150)); window.__step(3);
  // ...and on out over the drop, five squares in all
  for (let k = 2; k < 5; k++) { H.at(f.p.x + (k - 1) * 3 + 1.5, top + 0.05, f.p.z + 1.5); H.floorMode(); H.look(f.p.x + k * 3 + 0.4, top - 0.02, f.p.z + 1.5); H.click(); await new Promise((r) => setTimeout(r, 120)); }
  for (let i = 0; i < 60; i++) { window.__step(1); await new Promise((r) => setTimeout(r, 25)); if (i > 5 && !g.terrain.busyCount) break; }
  const fl = H.pieces().filter((pc) => pc.t === 'floor'), rim = H.rim(fl);
  // an old deck, built before posts: the middle floor taken out of the records of who stands on what
  const n0 = g.build.props.length; g.build.remove(fl[fl.length - 1].id); window.__step(2); const n1 = g.build.props.length;
  return { valid: p.valid, why: p.why, posts: p.legs.length, floors: fl.length, tops: fl.map((x) => +(x.p.y + 0.05).toFixed(3)), bare: rim.filter((c) => c.gap >= 0.13 && !c.post).length, which: rim.filter((c) => c.gap >= 0.13 && !c.post), deepest: Math.max(...rim.map((c) => c.gap)), fewer: n1 < n0 };
}, slope.top);
ok(ext.valid && ext.floors >= 4 && new Set(ext.tops).size === 1, `the deck carries on downhill at the same height (${ext.floors} floors at ${ext.tops[0]}, ${ext.why || 'valid'})`);
ok(ext.bare === 0 && ext.posts >= 1, `…nothing floats: every corner and outer edge has a post where there's a gap, up to ${ext.deepest.toFixed(1)} m down (${JSON.stringify(ext.which)})`);
ok(ext.fewer, '…and a floor\'s posts go when the floor goes');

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
