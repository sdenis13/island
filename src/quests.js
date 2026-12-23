// The quest trail: a chain of steps that walks castaways through the game, from picking up driftwood to diving with
// scuba. One trail per world, shared: when anyone finishes the current step, it's done for everyone (the server keeps
// the step number, src/net.js sendQuest). Each step says what to do and how (which keys), and where a step has a
// place to go, a marker shows the way (on screen and on the map).
//
// A step is done when its check passes on anyone's game. Checks look at the world (a lit campfire, a wired-up
// compressor), at your pack, or at counters of things you did since the step began (count()).
import * as THREE from 'three';
import { REGROW_MS } from './vegetation.js';
import { tenderSite } from './diving.js';
import { SEA } from './gen.js';
import { RECIPES, ITEMS, slotKeyName } from './crafting.js';

const key = (k) => `<kbd>${k}</kbd>`;
// Costs and keys come from the game's own recipes and hotbar, so the trail can't drift out of step with them.
export const recipeOf = (id) => { const r = RECIPES.find((x) => x.id === id); if (!r) throw new Error(`no recipe ${id}`); return r; };
const cost = (id) => Object.entries(recipeOf(id).needs).map(([k, n]) => `${n} ${ITEMS[k].toLowerCase()}`).join(' + ');
const makes = (id) => { const r = recipeOf(id), [k, n] = Object.entries(r.gives || {})[0] || []; return k && n > 1 ? ` make ${n}` : ''; };
const slot = (t) => key(slotKeyName(t));
const CELL = 32; // must match src/vegetation.js

// Helpers for checks: g is the game, c the counters for this step.
const anyPiece = (g, t, ok = () => true) => { for (const pc of g.build.pieces.values()) if (pc.t === t && !pc.rec.bp && ok(pc)) return pc; return null; }; // (a blueprint doesn't count until it's finished)
const litFire = (g) => anyPiece(g, 'campfire', (pc) => g.camp.isLit(pc));
const has = (g, k, n = 1) => (g.inv[k] || 0) >= n;
const n = (c, k) => c[k] || 0;
const kills = (c) => n(c, 'kill');

export const QUESTS = [
  { id: 'drift', title: 'Gather branches',
    how: () => `Driftwood washes up along the beaches. With your hand (${slot('hand')}), look at a log and left click to pick it up. Pick up 3.`,
    progress: (g, c) => `${Math.min(3, n(c, 'gather:drift'))}/3`, done: (g, c) => n(c, 'gather:drift') >= 3, target: (q) => q.nearestItem(['drift']) },
  { id: 'fibre', title: 'Pick bushes for fibre',
    how: () => `Fibre is tinder for a fire, and it makes rope. With your hand (${slot('hand')}) or the axe, left click a bush. Pick 2 bushes.`,
    progress: (g, c) => `${Math.min(2, n(c, 'gather:bush'))}/2`, done: (g, c) => n(c, 'gather:bush') >= 2, target: (q) => q.nearestItem(['bush']) },
  { id: 'stone', title: 'Break rocks for stone',
    how: () => `Press ${slot('axe')} for the axe. Grey rocks take 5 hits and give 3 stone each. A campfire needs ${recipeOf('campfire').needs.stone} stone.`,
    progress: (g) => `${Math.min(recipeOf('campfire').needs.stone, g.inv.stone || 0)}/${recipeOf('campfire').needs.stone} stone`, done: (g) => has(g, 'stone', recipeOf('campfire').needs.stone), target: (q) => q.nearestItem(['rock']) },
  { id: 'campfire', title: 'Build a campfire',
    how: () => `Press ${key('Tab')} to open crafting. Under <b>Camp</b>, choose <b>Campfire</b> (${cost('campfire')}), then left click on flat ground to place it. ${key('Esc')} cancels.`,
    done: (g) => !!anyPiece(g, 'campfire') },
  { id: 'light', title: 'Light the fire',
    how: () => `Look at the campfire and press ${key('E')} (you need fibre for tinder). Tap ${key('A')} and ${key('D')} in turn, with long steady strokes, to spin the bow drill. When the ember glows, hold ${key('Space')} to blow gently and let go to rest, keeping the glow in the green band.`,
    done: (g) => !!litFire(g), target: (q) => q.nearestPiece('campfire') },
  { id: 'spear', title: 'Make a spear',
    how: () => `${key('Tab')} → <b>Spear</b> (${cost('spear')}). Palm wood comes from palm trees: 4 hits with the axe, and pick up what falls.`,
    done: (g) => has(g, 'spear') || has(g, 'spearObs'), target: (q, g) => ((g.inv.palm || 0) < recipeOf('spear').needs.palm ? q.nearestItem(['palm']) : null) },
  { id: 'hunt', title: 'Catch something to eat',
    how: () => `Press ${slot('spear')} for the spear. Crabs scuttle along the beaches; fish swim in the shallows (wade in). Left click to strike: get close first. What you catch drops at your feet: walk over it.`,
    done: (g, c) => kills(c) >= 1 || n(c, 'fish') >= 1, target: (q) => q.nearestMob(['crab', 'fish', 'fowl']) },
  { id: 'cook', title: 'Cook it over the fire',
    how: () => `Stand next to the <b>burning</b> fire, press ${key('Tab')} and pick a recipe under <b>Cooking</b>. Then press ${key('9')} to eat. (Relight the fire with ${key('E')} if it has gone out; ${key('E')} with wood keeps it going.)`,
    done: (g, c) => n(c, 'cook') >= 1, target: (q) => q.nearestPiece('campfire') },
  { id: 'shelter', title: 'Build a shelter',
    how: () => `Keys ${slot('floor')} to ${slot('roof')} build on a grid of 3 m squares: ${slot('floor')} floor, ${slot('wall')} wall (the mouse wheel picks a doorway, window or half wall), ${slot('stairs')} stairs, ${slot('roof')} roof. Look where it should go and left click: a floor fills a square, a wall stands on a floor's edge, and aiming at a wall's top puts the roof on. To take one down, break it with the axe: it drops what it was made of. Place 6 pieces.`,
    progress: (g, c) => `${Math.min(6, n(c, 'build'))}/6`, done: (g, c) => n(c, 'build') >= 6 },
  { id: 'bed', title: 'Make a bed',
    how: () => `${key('Tab')} → <b>Bed</b> (${cost('bed')}). Place it in your shelter, then look at it and press ${key('E')}: after dying, you wake up there.`,
    done: (g, c) => n(c, 'bed') >= 1, target: (q) => q.nearestPiece('bed') },
  { id: 'rod', title: 'Go fishing',
    how: () => `${key('Tab')} → <b>Fishing rod</b> (${cost('rod')}). Press ${slot('rod')}, aim at open water and left click to cast. When the float goes right under, click; then hold to reel in and let go when the line gets tight.`,
    done: (g, c) => n(c, 'fish') >= 1 },
  { id: 'compost', title: 'Start a compost heap',
    how: () => `Palms, trees, bushes and ferns give <b>leaves</b> when you gather them. ${key('Tab')} → <b>Compost heap</b> (${cost('compost')}), place it, then look at it and press ${key('E')} to put your leaves in. 3 leaves rot into 1 compost every 2 minutes.`,
    done: (g, c) => n(c, 'compost') >= 1, target: (q) => q.nearestPiece('compost') },
  { id: 'garden', title: 'Plant a garden',
    how: () => `When there's compost, ${key('E')} on the heap takes it out. ${key('Tab')} → <b>Garden bed</b> (${cost('garden')}). Look at a spot on the bed, press ${key('E')} and choose what to plant (a coconut grows a palm; bushes give cuttings).`,
    done: (g, c) => n(c, 'plant') >= 1, target: (q) => q.nearestPiece('garden') || q.nearestPiece('compost') },
  { id: 'bench', title: 'Build a workbench',
    how: () => `${key('Tab')} → <b>Workbench</b> (${cost('bench')}). Building materials (cable, bolts) and iron tools are made next to it.`,
    done: (g) => !!anyPiece(g, 'bench') },
  { id: 'raft', title: 'Build a raft',
    how: () => `${key('Tab')} → <b>Raft</b> puts down a see-through blueprint: click on the beach or the water. Look at it and hold ${key('E')} to add ${cost('raft')} (rope is ${cost('rope')}). ${key('Shift')}+${key('E')} picks a raft up, a click puts it down. You can walk and jump about on it (from the water, ${key('Space')} next to it climbs aboard); ${key('E')} sits you down in the paddling seat: ${key('W')}/${key('S')} paddle, ${key('A')}/${key('D')} steer, ${key('E')} stands you up again.`,
    done: (g, c) => n(c, 'raft') >= 1 || !!g.ride || [...g.vehicles.list.values()].some((v) => !v.rec.bp), target: (q, g) => { const v = [...g.vehicles.list.values()].find((x) => x.rec.bp); return v ? { x: v.pos.x, y: v.pos.y + 1, z: v.pos.z } : null; } },
  { id: 'island', title: 'Sail to another island',
    how: () => `Paddle to <b>Jungle Island</b> (hardwood) or <b>Rocky Isle</b> (iron ore), or any other island. ${key('M')} opens the map.`,
    done: (g) => { const isl = g.gen.islandAt(g.player.pos.x, g.player.pos.z); return !!isl && isl.type !== 'home' && isl.type !== 'sandbar' && g.player.pos.y > SEA + 0.3; },
    target: (q, g) => { const i = g.gen.islands.find((x) => x.type === 'jungle'); return { x: i.x, y: 6, z: i.z, far: true }; } },
  { id: 'bow', title: 'Make a bow and arrows',
    how: () => `${key('Tab')} → <b>Bow</b> (${cost('bow')}) and <b>Arrows</b> (${cost('arrow')}${makes('arrow')}; birds give feathers). The bow goes in slot ${slot('spear')}: press ${slot('spear')} again to switch weapons. Hold left click to draw, let go to shoot; a full draw flies furthest. Walk over your arrows to get them back.`,
    done: (g) => has(g, 'bow') && has(g, 'arrow') },
  { id: 'loot', title: 'Open washed-up boxes',
    how: () => `Crates and barrels wash up on every beach. Look at one and press ${key('E')} (food, rope, cloth, sometimes copper). They wash up again after a while. Open 3.`,
    progress: (g, c) => `${Math.min(3, n(c, 'loot:lootbox'))}/3`, done: (g, c) => n(c, 'loot:lootbox') >= 3, target: (q) => q.nearestItem(['lootbox']) },
  { id: 'dive', title: 'Dive for a sunken chest',
    how: () => `Sunken chests lie on the sea floor near the islands. Swim out, hold ${key('C')} to dive and ${key('Space')} to rise. Watch the blue air bar and come up before it runs out. ${key('E')} opens a chest.`,
    done: (g, c) => n(c, 'loot:seachest') >= 1, target: (q) => q.nearestItem(['seachest']) },
  { id: 'speargun', title: 'Make a speargun',
    how: () => `At the workbench: <b>Speargun</b> (${cost('speargun')}; comes with ${recipeOf('speargun').gives.bolt} bolts) and <b>Spear bolts</b> (${cost('bolt')}${makes('bolt')}). Press ${slot('spear')} again to switch weapons until it's the speargun; left click shoots. Swim or walk over a bolt to get it back.`,
    done: (g) => has(g, 'speargun'), target: (q) => q.nearestPiece('bench') },
  { id: 'hunt2', title: 'Hunt underwater',
    how: () => `Dive and spear or shoot a fish. <b>Groupers</b> are big and slow, <b>snappers</b> quick and shy. Move slowly (don't sprint) and they let you come closer. Mind the sharks.`,
    done: (g, c) => n(c, 'killwater') >= 1, target: (q) => q.nearestMob(['grouper', 'snapper', 'fish']) },
  { id: 'tender', title: 'Find the sunken tender',
    how: () => `Mara's tender sank off the Wreck Islets with the expedition's diving gear (see her diary, ${key('H')}). Follow the marker, dive down to the wreck (about 10 m) and press ${key('E')} on the dive locker. Every castaway can take one dive set.`,
    done: (g) => has(g, 'scuba'), target: (q) => q.tender() },
  { id: 'salvage', title: 'Salvage the hold',
    how: () => `The tender's hold has machinery crates: ${key('E')} opens them for <b>machine parts</b> and <b>copper wire</b>. Sunken chests have some too. The windmill, battery and compressor need ${['windmill', 'battery', 'compressor'].reduce((a, id) => a + (recipeOf(id).needs.parts || 0), 0)} machine parts and ${['windmill', 'battery', 'compressor'].reduce((a, id) => a + (recipeOf(id).needs.copper || 0), 0)} copper wire.`,
    progress: (g, c) => `${Math.min(2, n(c, 'loot:cargo'))}/2 crates`, done: (g, c) => n(c, 'loot:cargo') >= 2 || (has(g, 'parts', 5) && has(g, 'copper', 5)), target: (q) => q.nearestItem(['cargo']) || q.tender() },
  { id: 'windmill', title: 'Build a windmill',
    how: () => `${key('Tab')} → <b>Windmill</b>, in <b>Electricity</b>: put the blueprint where it should stand, then hold ${key('E')} on it to add ${cost('windmill')}. It only makes power when the wind blows, and more up high: a hilltop is best.`,
    done: (g) => !!anyPiece(g, 'windmill'), target: (q) => q.nearestPiece('windmill') },
  { id: 'compressor', title: 'Wire up an air compressor',
    how: () => `Put down the blueprint of an <b>Air compressor</b> and add ${cost('compressor')} to it (hold ${key('E')}). Make <b>cable</b> at the workbench (${cost('cable')}${makes('cable')}), then ${key('Tab')} → <b>Lay cable</b>: snap a cable end onto the windmill's copper terminal (at its foot), and keep laying lengths until one touches the compressor's terminal. ${key('Shift')}+wheel sets each length.`,
    done: (g) => !!anyPiece(g, 'compressor', (pc) => { const net = g.power.netFor(pc.id); return !!net && net.sources.length > 0; }), target: (q) => q.nearestPiece('compressor') || q.nearestPiece('windmill') },
  { id: 'fill', title: 'Fill your dive tank',
    how: () => `With the dive set in your pack, look at the compressor and press ${key('E')}. It fills while the wind blows (a <b>battery</b> on the same cables stores power for calm spells). A full tank is 3 minutes of air.`,
    done: (g, c) => n(c, 'fill') >= 1, target: (q) => q.nearestPiece('compressor') },
  { id: 'scuba', title: 'Dive with scuba',
    how: () => `Underwater you breathe from the <b>tank</b> (the yellow bar shows what's left) and hover at your depth; the fins make you faster and the mask lets you see further. Hold ${key('C')} and dive below 10 m.`,
    done: (g) => g.diving.scubaOn && g.player.pos.y < SEA - 10 },
  { id: 'lamp', title: 'Light up the night',
    how: () => `Blueprints again: a <b>Battery</b> (${cost('battery')}; stores 200 units) and <b>Electric lamps</b> (${cost('lamp')}). Wire them to the windmill with cable. Lamps come on at dusk when there's power.`,
    done: (g) => !!anyPiece(g, 'lamp', (pc) => { const net = g.power.netFor(pc.id); return !!net && net.sources.length > 0 && net.stores.length > 0; }) },
  { id: 'story', title: "Mara's six plants",
    how: () => `Read Mara's diary (${key('H')}). Find the six rare plants she wrote about, one on each kind of island, then brew her draught over a fire. What you do with it decides the world's ending.`,
    progress: (g) => `${(g.story?.found || []).length}/6 found`, done: (g) => !!g.ending },
];

export class Quests {
  constructor(game) {
    this.game = game;
    this.s = 0;            // the world's current step
    this.c = {};           // counters for this step (on this game)
    this.pending = null;   // a step we told the server is done (waiting for the echo)
    this.hidden = false;
    this.el = document.getElementById('quest');
    this.marker = document.getElementById('quest-marker');
    this.checkT = 0; this.targetT = 0; this.target = null;
  }
  get step() { return QUESTS[this.s] || null; }
  set(s) { this.s = Math.max(0, Math.min(QUESTS.length, s | 0)); this.c = {}; this.pending = null; this.target = null; this.targetT = 0; this.render(); }
  // Something happened on this game (gathered a palm, killed a crab...).
  count(evt, kind) {
    this.c[evt] = (this.c[evt] || 0) + 1;
    if (kind) this.c[`${evt}:${kind}`] = (this.c[`${evt}:${kind}`] || 0) + 1;
    this.checkT = 0;
  }
  // The server says the trail moved on (someone finished step `done`).
  onQuest(q, done, from) {
    if (!q || !Number.isInteger(q.s)) return;
    const g = this.game, was = QUESTS[done];
    this.set(q.s);
    if (was) {
      const who = from === g.net.id ? '' : ` (${q.by})`;
      g.hud.toast(`Quest done${who}: ${was.title}${this.step ? `  ·  Next: ${this.step.title}` : '  ·  You have walked the whole trail!'}`, 5);
      g.audio.play('page');
    }
  }
  toggle() { this.hidden = !this.hidden; this.render(); }

  // ---------- targets ----------
  nearestItem(kinds, R = 100) {
    const g = this.game, p = g.player.pos, veg = g.veg, now = g.net.now();
    let best = null, bd = R;
    for (let cx = Math.floor((p.x - R) / CELL); cx <= Math.floor((p.x + R) / CELL); cx++) for (let cz = Math.floor((p.z - R) / CELL); cz <= Math.floor((p.z + R) / CELL); cz++) {
      for (const it of veg.items(cx, cz)) {
        if (!kinds.includes(it.kind)) continue;
        const at = veg.cut.get(it.id);
        if (at !== undefined && now - at < REGROW_MS) continue;
        const d = Math.hypot(it.x - p.x, it.z - p.z);
        if (d < bd) { bd = d; best = it; }
      }
    }
    return best ? { x: best.x, y: best.y + 0.8, z: best.z } : null;
  }
  nearestPiece(t) {
    const p = this.game.player.pos;
    let best = null, bd = Infinity;
    for (const pc of this.game.build.pieces.values()) if (pc.t === t) { const d = pc.p.distanceTo(p); if (d < bd) { bd = d; best = pc; } }
    return best ? { x: best.p.x, y: best.p.y + 1, z: best.p.z } : null;
  }
  nearestMob(types) {
    const p = this.game.player.pos;
    let best = null, bd = 80;
    for (const m of this.game.mobs.list.values()) if (types.includes(m.type)) { const d = m.pos.distanceTo(p); if (d < bd) { bd = d; best = m; } }
    return best ? { x: best.pos.x, y: best.pos.y + 0.5, z: best.pos.z } : null;
  }
  tender() { if (!this.site) this.site = tenderSite(this.game.gen); return { x: this.site.x, y: this.site.y + 1.5, z: this.site.z, far: true }; }

  // ---------- each frame ----------
  update(dt) {
    const g = this.game, st = this.step;
    if (!st) { this.el.classList.add('hidden'); this.marker.classList.add('hidden'); return; }
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.5;
      if (this.pending !== this.s && !g.dead) {
        let ok = false;
        try { ok = st.done(g, this.c); } catch { ok = false; }
        if (ok) { this.pending = this.s; g.net.sendQuest(this.s); }
      }
      this.render();
    }
    this.targetT -= dt;
    if (this.targetT <= 0) { this.targetT = 1; try { this.target = st.target ? st.target(this, g) : null; } catch { this.target = null; } }
    this.drawMarker();
  }
  render() {
    const st = this.step;
    if (!st) { this.el.classList.add('hidden'); return; }
    this.el.classList.remove('hidden');
    const g = this.game;
    let prog = '';
    try { prog = st.progress ? st.progress(g, this.c) : ''; } catch { prog = ''; }
    const html = `<div class="q-head"><span class="q-num">Quest ${this.s + 1}/${QUESTS.length}</span><b>${st.title}</b>${prog ? `<span class="q-prog">${prog}</span>` : ''}<span class="q-key">${key('J')}</span></div>${this.hidden ? '' : `<div class="q-how">${st.how()}</div><div class="q-log">${key('H')} → Quest log: every step, done and to come</div>`}`;
    if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
    this.el.classList.toggle('small', this.hidden);
  }
  // The marker: a diamond over the place to go, with the distance; at the edge of the screen when it's off it.
  drawMarker() {
    const g = this.game, t = this.target, m = this.marker;
    if (!t || this.hidden || g.dead || !g.running) { m.classList.add('hidden'); return; }
    const v = new THREE.Vector3(t.x, t.y, t.z), d = v.distanceTo(g.player.pos);
    if (d < 2.5 && !t.far) { m.classList.add('hidden'); return; }
    v.project(g.camera);
    const W = innerWidth, H = innerHeight;
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const behind = v.z > 1;
    if (behind) { x = W - x; y = H - y; }
    const off = behind || x < 30 || x > W - 30 || y < 60 || y > H - 110;
    if (off) { // pin to the edge, pointing the way
      const cx = W / 2, cy = H / 2, dx = x - cx, dy = y - cy, s = Math.min((W / 2 - 40) / Math.max(1e-3, Math.abs(dx)), (H / 2 - 120) / Math.max(1e-3, Math.abs(dy)));
      x = cx + dx * s; y = cy + dy * s;
    }
    m.classList.remove('hidden');
    m.classList.toggle('edge', off);
    m.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
    const txt = `${d < 1000 ? Math.round(d) : (d / 1000).toFixed(1) + 'k'} m`;
    if (m.dataset.t !== txt) { m.dataset.t = txt; m.querySelector('span').textContent = txt; }
  }
  mapMarker() { const t = this.target; return t && !this.hidden ? { x: t.x, z: t.z, name: 'Quest', color: '#ffd24a' } : null; }
}

