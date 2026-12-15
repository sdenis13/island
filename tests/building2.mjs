// Building and feedback round (Dec 2026): 3 m walls and 3x3 floors, solid boards, planks as thick as floors that
// snap side by side with no gap, thin beams that carry on from a plank's end, the new turning keys (Q flips onto
// the side, E stands up, Z/X tilt), stairs you can walk up, no walking through walls or floors, the bow, the
// compass and the quest log; online: dropped materials are shared (first to walk over them gets them), and coming
// back after a dropped connection doesn't leave a ghost of you behind. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function open(query, name = 'Tester', ctx) { // ctx: open in the same browser profile as another page
  const page = await (ctx || await browser.newContext({ viewport: { width: 900, height: 560 } })).newPage();
  page.on('pageerror', (e) => console.log('ERR', name, e.message));
  await page.goto(`http://localhost:8787/?debug&noloop&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => window.__step(3)); await page.waitForTimeout(1200); await page.evaluate(() => window.__step(3));
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    window.H = {
      put(t, x, y, z, yaw = 0, tilt = 0, l) { g.tool.type = t; l = l ?? g.tool.len[t]; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = tilt; g.tool.twist = 0; g.tool.plan = { t, l, m: 'wood', pos: new V(x, y, z), q: g.tool.orientation(), attach: ['t'] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      click() { window.__step(10); g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; },
      at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(2); },
      // a big, flat-enough spot on the home island
      flat(size = 10) {
        const isl = g.gen.islands[0];
        let best = null;
        for (let r = 10; r < 150; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h < 3) continue;
          let lo = h, hi = h;
          for (let dx = -1; dx <= size; dx += 2) for (let dz = -1; dz <= size; dz += 2) { const y = g.gen.height(x + dx, z + dz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
          if (!best || hi - lo < best.d) best = { x, z, h: hi + 0.05, d: hi - lo };
          if (hi - lo < 0.8) return best;
        }
        return best;
      },
      last() { const a = [...g.build.pieces.values()]; const p = a[a.length - 1]; return p && { id: p.id, t: p.t, p: p.p.toArray(), q: p.q.toArray(), box: [p.min.toArray(), p.max.toArray()] }; },
    };
    for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  });
  return page;
}
const settle = async (p, ms = 250) => { await p.waitForTimeout(ms); await p.evaluate(() => window.__step(2)); };
const A = await open('autostart=offline&time=0.3');

// ---------- sizes ----------
const size = await A.evaluate(() => {
  const g = window.__game, P = window.__PIECES || null, S = H.flat(12);
  window.S = S;
  H.put('floor', S.x, S.h, S.z, 0, 0, 3); H.put('wall', S.x, S.h, S.z, 0, 0, 3); H.put('plank', S.x, S.h + 5, S.z + 6, 0, 0, 3); H.put('beam', S.x, S.h + 5, S.z + 8, 0, 0, 3);
  return true;
});
await settle(A);
const dims = await A.evaluate(() => {
  const g = window.__game, out = {};
  for (const pc of g.build.pieces.values()) out[pc.t] = [+(pc.max.x - pc.min.x).toFixed(3), +(pc.max.y - pc.min.y).toFixed(3), +(pc.max.z - pc.min.z).toFixed(3)];
  const slots = [...document.querySelectorAll('#hotbar .slot')].map((s) => s.textContent.replace(/^\d/, ''));
  return { out, slots, pole: slots.includes('Pole') };
});
ok(dims.out.floor[0] === 3 && dims.out.floor[2] === 3 && dims.out.wall[1] === 3, `walls are 3 m tall and floors 3 × 3 m (${JSON.stringify(dims.out)})`);
ok(dims.out.plank[1] === dims.out.floor[1] && Math.abs(dims.out.beam[1] - dims.out.plank[1]) < 1e-6 && dims.out.beam[2] === dims.out.beam[1], 'planks are as thick as floors; a beam is square, as thick as a plank');
ok(!dims.pole && dims.slots.includes('Stairs'), `no more poles on the hotbar; stairs instead (${dims.slots.join(' ')})`);

// ---------- snapping: planks side by side, a beam carrying on from a plank's end ----------
const snap = await A.evaluate(async () => {
  const g = window.__game, S = window.S;
  for (const id of [...g.build.pieces.keys()]) g.build.remove(id);
  g.creative = true;
  await new Promise((r) => setTimeout(r, 30));
  const z = S.z + 4, y = g.gen.height(S.x + 1.5, z) + 0.02; // resting on the ground
  H.put('plank', S.x, y, z, 0, 0, 3);
  await new Promise((r) => setTimeout(r, 60)); window.__step(2);
  H.at(S.x + 1.5, S.h, S.z + 7);
  H.key('Digit4'); g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; g.tool.len.plank = 3; g.tool.anchor.plank = 0;
  H.look(S.x + 0.02, y, z + 0.25); // the snap line one board-width beside the first plank
  const p2 = g.tool.plan; H.click();
  await new Promise((r) => setTimeout(r, 60)); window.__step(2);
  H.key('Digit5'); g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; g.tool.len.beam = 2; g.tool.anchor.beam = 0;
  H.look(S.x + 3, y, z); // the first plank's far end
  const p3 = g.tool.plan; H.click();
  await new Promise((r) => setTimeout(r, 60)); window.__step(2);
  const ps = [...g.build.pieces.values()];
  if (ps.length < 3) return { fail: true, n: ps.length, p2: { why: p2.why, snapped: p2.snapped, pos: p2.pos.toArray(), t: p2.t }, p3: { why: p3.why, snapped: p3.snapped } };
  return { dz: +(ps[1].p.z - ps[0].p.z).toFixed(3), dy: +(ps[1].p.y - ps[0].p.y).toFixed(3), snapped2: p2.snapped, beam: ps[2] && { t: ps[2].t, dx: +(ps[2].p.x - ps[0].p.x).toFixed(3), dy: +(ps[2].p.y - ps[0].p.y).toFixed(3), dz: +(ps[2].p.z - ps[0].p.z).toFixed(3) }, snapped3: p3.snapped };
});
if (snap.fail) console.log('DEBUG', JSON.stringify(snap));
ok(snap.snapped2 && Math.abs(snap.dz) === 0.25 && snap.dy === 0, `a second plank snaps right alongside the first, no gap (${snap.dz} m apart, centre to centre = one board)`);
ok(!snap.fail && snap.snapped3 && snap.beam?.t === 'beam' && snap.beam.dx === 3 && snap.beam.dy === 0 && snap.beam.dz === 0, `a beam snaps onto the plank's end, carrying on in line (${JSON.stringify(snap.beam)})`);

// ---------- turning keys ----------
const keys = await A.evaluate(() => {
  const g = window.__game, t = g.tool, r = () => [t.yaw, t.tilt, t.twist];
  H.key('Digit4'); t.yaw = 0; t.tilt = 0; t.twist = 0; t.stepIdx = 0;
  const out = { step: t.step };
  g.input.wheel = 1; window.__step(1); g.input.wheel = 0; out.wheel = r();
  t.yaw = 0; H.key('KeyQ'); out.q = r(); H.key('KeyQ'); out.qq = r(); t.twist = 0;
  H.key('KeyE'); out.e = r(); H.key('KeyE'); out.ee = r();
  H.key('KeyZ'); out.z = r(); H.key('KeyX'); out.x = r();
  H.key('KeyE'); out.zE = r(); t.tilt = 0;
  return out;
});
ok(keys.step === 90 && Math.abs(keys.wheel[0]) === 90, `the wheel turns in 90° steps to start (${JSON.stringify(keys.wheel)})`);
ok(keys.q[2] === 90 && keys.q[1] === 0 && Math.abs(keys.qq[2]) === 180, `Q flips a plank onto its side in one press, keeping its direction (twist ${keys.q[2]}°, again ${keys.qq[2]}°)`);
ok(keys.e[1] === 90 && keys.ee[1] === 0 && keys.z[1] === 15 && keys.x[1] === 0, `E stands it up and lays it down; Z/X tilt it 15° (${JSON.stringify([keys.e, keys.ee, keys.z, keys.x])})`);

// ---------- stairs ----------
const stairs = await A.evaluate(async () => {
  const g = window.__game, S = window.S;
  for (const id of [...g.build.pieces.keys()]) g.build.remove(id);
  const x = S.x, z = S.z, y = S.h;
  H.put('floor', x - 3, y, z, 0, 0, 3);      // ground floor where the stairs start
  H.put('stairs', x, y, z, 0, 0, 1.5);       // climbing +x from (x, y) to (x + 3, y + 3), 1.5 m wide
  H.put('floor', x + 3, y + 3, z, 0, 0, 3);  // the upper floor at the top
  await new Promise((r) => setTimeout(r, 150)); window.__step(2);
  const st = [...g.build.pieces.values()].find((p) => p.t === 'stairs');
  H.at(x - 1, y + 0.1, z + 0.75);
  g.player.yaw = -Math.PI / 2; g.player.pitch = 0; // facing +x
  g.input.down.add('KeyW');
  const trace = [];
  for (let i = 0; i < 180; i++) { window.__step(1); if (i % 20 === 0) trace.push([+(g.player.pos.x - x).toFixed(2), +(g.player.pos.y - y).toFixed(2)]); }
  g.input.down.delete('KeyW');
  return { trace, y0: y, y: g.player.pos.y, x: g.player.pos.x - x, inside: g.build.pointInside(x + 1.5, y + 0.5, z + 0.75), above: g.build.pointInside(x + 0.5, y + 2, z + 0.75), support: st.support };
});
stairs.y = stairs.y0 + Math.max(...stairs.trace.map((t) => t[1])); stairs.x = stairs.trace.find((t) => t[1] > 2.9)?.[0] ?? 0;
ok(stairs.y > stairs.y0 + 2.9 && stairs.x > 3, `you can walk up the stairs to the floor above (climbed ${(stairs.y - stairs.y0).toFixed(2)} m)${stairs.y > stairs.y0 + 2.9 ? '' : JSON.stringify(stairs.trace)}`);
ok(stairs.inside && !stairs.above && stairs.support > 0, 'the stairs are solid under the steps and open above them');

// ---------- no walking through walls or floors ----------
const walls = await A.evaluate(async () => {
  const g = window.__game, S = window.S;
  for (const id of [...g.build.pieces.keys()]) g.build.remove(id);
  const x = S.x, z = S.z, y = S.h;
  H.put('wall', x, y, z, 0, 0, 3);
  // a floor at chest height, edge-on to you (you'd walk into its edge)
  H.put('floor', x + 5, y + 1.3, z - 1.5, 0, 0, 3);
  await new Promise((r) => setTimeout(r, 100)); window.__step(2);
  const tryWalk = (px, pz, yaw, frames, dt) => { H.at(px, y + 0.1, pz); g.player.yaw = yaw; g.input.down.add('KeyW'); g.input.down.add('ShiftLeft'); for (let i = 0; i < frames; i++) window.__step(1, dt); g.input.down.delete('KeyW'); g.input.down.delete('ShiftLeft'); return { x: g.player.pos.x, z: g.player.pos.z }; };
  const slow = tryWalk(x + 1.5, z + 1.5, 0, 40, 0.05);   // sprinting at 20 fps toward the wall (at z)
  const edge = tryWalk(x + 3, z, -Math.PI / 2, 40, 0.05);  // toward the floor's edge at x + 5
  return { wallZ: z, z: slow.z, floorX: x + 5, x: edge.x };
});
ok(walls.z > walls.wallZ + 0.3, `sprinting at a low frame rate, you still stop at a wall (${(walls.z - walls.wallZ).toFixed(2)} m from it)`);
ok(walls.x < walls.floorX - 0.3, `a floor at chest height blocks you too (stopped ${(walls.floorX - walls.x).toFixed(2)} m short)`);

// ---------- the bow ----------
const bow = await A.evaluate(async () => {
  const g = window.__game;
  for (const id of [...g.build.pieces.keys()]) g.build.remove(id);
  g.creative = false;
  Object.assign(g.inv, { hard: 2, rope: 2, palm: 1, stone: 1, feather: 1, spear: 1 });
  g.craft({ id: 'bow', name: 'Bow', needs: { hard: 2, rope: 2 }, gives: { bow: 1 }, max: 1 });
  g.craft({ id: 'arrow', name: 'Arrows', needs: { palm: 1, stone: 1, feather: 1 }, gives: { arrow: 4 } });
  const S = window.S; H.at(S.x + 2, S.h, S.z + 2);
  g.selectSlot(2); window.__step(1);
  H.key('Digit3'); window.__step(2);
  const label = document.querySelectorAll('#hotbar .slot')[2].textContent, weapon = g.weaponNow(), visible = g.bow.mesh.visible;
  for (const id of [...g.mobs.list.keys()]) g.mobs.remove(id);
  g.mobs.spawnAround = () => {};
  g.player.yaw = 0; g.player.pitch = 0; window.__step(1);
  const c = g.camera.position, m = g.mobs.make('t-boar', 'boar', c.x, g.gen.height(c.x, c.z - 8), c.z - 8);
  m.roam = 0; m.speed = 0;
  const hp0 = m.hp, a0 = g.inv.arrow;
  H.look(m.pos.x, m.pos.y + 0.45, m.pos.z);
  g.input.mouseDown[0] = true; for (let i = 0; i < 60; i++) window.__step(1); // a full draw
  const b = g.mobs.list.get('t-boar'); if (b) H.look(b.pos.x, b.pos.y + 0.45, b.pos.z); // (it may have come at you meanwhile)
  const drawn = g.bow.draw;
  g.input.mouseDown[0] = false; window.__step(1);
  for (let i = 0; i < 40; i++) window.__step(1);
  const hp1 = g.mobs.list.get('t-boar')?.hp ?? 0;
  return { label, weapon, visible, drawn, hp0, hp1, arrows: g.inv.arrow, a0 };
});
ok(bow.weapon === 'bow' && /Bow/.test(bow.label) && bow.visible, `craft a bow and arrows; 3 again switches the spear to the bow ("${bow.label}")`);
ok(bow.drawn > 0.95 && bow.hp1 < bow.hp0 - 20, `hold to draw, let go to shoot: a full-draw arrow hits a boar 8 m away (${bow.hp0} -> ${bow.hp1} health; draw ${bow.drawn.toFixed(2)}, arrows ${bow.a0} -> ${bow.arrows})`);

// ---------- compass and quest log ----------
const hud = await A.evaluate(() => {
  const g = window.__game, c = document.getElementById('compass');
  g.player.yaw = 0; window.__step(1); const k0 = g.hud.compassKey;
  g.player.yaw = -Math.PI / 2; window.__step(1); const k1 = g.hud.compassKey;
  g.toggleGuide(true);
  const tab = [...document.querySelectorAll('.book-tabs button')].find((b) => b.textContent.startsWith('Quest log'));
  tab?.click();
  const body = document.querySelector('.book-body'), steps = body.querySelectorAll('.qlog').length, now = body.querySelectorAll('.qlog.now').length, hows = body.querySelectorAll('.qlog-how').length;
  g.toggleGuide(false);
  return { has: !!c && c.width > 0, k0, k1, tab: !!tab, steps, now, hows };
});
ok(hud.has && hud.k0.startsWith('0|') && hud.k1.startsWith('90|'), `a compass under the clock follows where you look (north: "${hud.k0}", east: "${hud.k1}")`);
ok(hud.tab && hud.steps === 29 && hud.now === 1 && hud.hows >= 28, `I → Quest log lists all ${hud.steps} steps, the current one marked, with how-tos for the ones to come`);
await A.close();

// ---------- online: shared drops, and no ghost after rejoining ----------
const code = 'B' + Math.random().toString(36).slice(2, 7).toUpperCase();
const P1 = await open(`autostart=${code}&time=0.3`, 'Ana');
const P2 = await open(`autostart=${code}&time=0.3`, 'Ben');
const spot = await P1.evaluate(async () => {
  const g = window.__game, S = H.flat(6);
  H.put('wall', S.x, S.h, S.z, 0, 0, 3);
  await new Promise((r) => setTimeout(r, 400)); window.__step(2);
  const w = [...g.build.pieces.values()].find((p) => p.t === 'wall');
  H.at(S.x + 1.5, S.h, S.z + 2.2); g.selectSlot(1); H.look(S.x + 1.5, S.h + 1.5, S.z);
  for (let i = 0; i < 6 && g.build.pieces.has(w.id); i++) { g.axeCooldown = 0; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; await new Promise((r) => setTimeout(r, 120)); window.__step(1); }
  await new Promise((r) => setTimeout(r, 400)); window.__step(2);
  H.at(S.x + 6, S.h, S.z + 6); // step away so we don't pick it up
  return { S, gone: !g.build.pieces.has(w.id), drops: [...g.drops.list.values()].map((d) => ({ id: d.id, items: d.items, p: d.p.toArray() })) };
});
await P2.waitForTimeout(300);
const seen = await P2.evaluate((s) => { const g = window.__game; window.__step(2); return [...g.drops.list.values()].map((d) => d.id); }, spot);
spot.drops = spot.drops.filter((d) => d.items.palm === 1 && Object.keys(d.items).length === 1); // (a stray swing may fell a palm behind it)
ok(spot.gone && spot.drops.length === 1 && seen.includes(spot.drops[0].id), `Ana breaks a wall; its palm wood (1) drops, and Ben sees them too (${JSON.stringify(spot.drops[0]?.items)})`);
const took = await P2.evaluate(async (d) => {
  const g = window.__game, palm0 = g.inv.palm;
  g.player.pos.set(d.p[0], d.p[1] + 0.3, d.p[2]); g.player.vel.set(0, 0, 0); window.__step(2);
  await new Promise((r) => setTimeout(r, 500)); window.__step(2);
  return { palm0, palm: g.inv.palm, left: g.drops.list.size };
}, spot.drops[0]);
await P1.waitForTimeout(300);
const p1left = await P1.evaluate(() => { window.__step(2); return { n: window.__game.drops.list.size, palm: window.__game.inv.palm }; });
ok(took.palm === took.palm0 + 1 && took.left === 0 && p1left.n === 0 && p1left.palm === 0, `Ben walks over them and gets the wood; they're gone for Ana too (Ben ${took.palm0} -> ${took.palm}, Ana ${p1left.palm})`);
// rejoining (same browser, same name) while the old connection still hangs on: no ghost
const P3 = await open(`autostart=${code}&time=0.3`, 'Ana', P1.context());
await P2.waitForTimeout(800);
const names = await P2.evaluate(() => { window.__step(2); return [...window.__game.net.peers.values()]; });
ok(names.filter((n) => n.toLowerCase() === 'ana').length === 1 && names.length === 2, `Ana comes back (her old connection still open) and Ben sees her once, not twice (${names.join(', ')})`);
await browser.close();
