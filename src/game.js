// The running game: renderer, world systems, the frame loop, digging/filling and multiplayer wiring.
import * as THREE from 'three';
import { createWorldGen, SEA, HARD } from './gen.js';
import { Terrain } from './terrain.js';
import { createSky, DAY_LENGTH, clockText } from './sky.js';
import { createWater } from './water.js';
import { createVegetation, REGROW_MS } from './vegetation.js';
import { Body, DRINK } from './survival.js';
import { Player, RADIUS, HEIGHT } from './player.js';
import { Avatars } from './avatars.js';
import { Hud } from './hud.js';
import { createPost } from './post.js';
import { shared } from './shaders.js';
import { settings, quality } from './settings.js';
import { hashString } from './noise.js';
import { BuildWorld, BuildTool } from './building.js';
import { PIECES, MATERIALS, pieceCosts, groupOf } from './pieces.js';
import { ITEMS, FOOD, newInventory, canCraft, CraftMenu, SLOTS, RECIPES, EAT_KEY, DRINK_KEY } from './crafting.js';
import { Mobs, MOB } from './mobs.js';
import { Ambient } from './ambient.js';
import { Vehicles } from './vehicles.js';
import { createLandmarks } from './landmarks.js';
import { Garden, SeedPicker, CROPS, CROP_KEYS, growMs } from './garden.js';
import { Guide } from './guide.js';
import { Inventory } from './inventory.js';
import { solids } from './nav.js';
import { Music } from './music.js';
import { SLEEP_HOURS, phaseAhead } from './clock.js';
import { Camp, TRAPS } from './camp.js';
import { Fishing } from './fishing.js';
import { SPECIES, SPECIES_BY_KIND, SPECIMEN_ITEMS, ENDINGS, rafflesiaBlooming } from './story.js';
import { Diving, LOOT_KINDS, TANK_MAX } from './diving.js';
import { Power } from './power.js';
import { Quests } from './quests.js';
import { Drops } from './drops.js';
import { Bow } from './bow.js';
import { makeFire, fireTick } from './fire.js';
import { Blueprints } from './blueprint.js';

export { SLOTS };
const slotKey = (i) => `Digit${i + 1}`;
const HAND = SLOTS.indexOf('hand'), AXE = SLOTS.indexOf('axe');
// Resources you lose half of when you die (tools and crafted gear are kept).
const LOSE_ON_DEATH = ['tinned', 'palm', 'hard', 'drift', 'stone', 'soil', 'leaves', 'compost', 'fiber', 'rope', 'iron', 'cloth', 'resin', 'obsidian', 'coconut', 'fishRaw', 'fishCooked', 'crabRaw', 'crabCooked', 'banana', 'berries', 'mushroom'];
const _dirTmp = new THREE.Vector3();
const HUNGER_MINUTES = 45; // full to empty
// What gathering gives: hits needed (halved with the iron axe) and the reward.
export const GATHER = {
  palm: { hits: 4, give: { palm: 16, leaves: 3 }, name: 'palm' } /* and its coconuts, if it has any */, jungle: { hits: 5, give: { hard: 10, seedTree: 1, leaves: 3 }, name: 'tree' },
  rock: { hits: 5, give: { stone: 3 }, name: 'rock' }, drift: { hits: 1, give: { drift: 2 }, name: 'driftwood', verb: 'pick up' },
  bush: { hits: 1, give: { fiber: 2, cutting: 1, leaves: 2 }, name: 'bush (fibre)', verb: 'cut' }, ore: { hits: 6, give: { iron: 2 }, name: 'iron ore', verb: 'break' },
  obsidian: { hits: 6, give: { obsidian: 2 }, name: 'obsidian', verb: 'break' }, mangrove: { hits: 5, give: { resin: 2, hard: 4, propagule: 1, leaves: 2 }, name: 'mangrove' },
  crate: { hits: 2, give: { cloth: 2, iron: 1 }, name: 'salvage crate', verb: 'break open' },
  araucaria: { hits: 8, give: { hard: 18, leaves: 3 }, name: 'Cook pine' }, treefern: { hits: 3, give: { fiber: 3, fern: 2, palm: 2 }, name: 'tree fern' },
  cycad: { hits: 2, give: { fiber: 2, leaves: 2 }, name: 'cycad' },
  banana: { hits: 2, give: { banana: 3, fiber: 1, sucker: 1, leaves: 2 }, name: 'banana plant' },
  hibiscus: { hits: 1, give: { hibiscus: 2 }, name: 'hibiscus', verb: 'pick the' },
  frangipani: { hits: 1, give: { frangipani: 2 }, name: 'frangipani', verb: 'pick the' },
  wildflower: { hits: 1, give: { wildflower: 2 }, name: 'wildflowers', verb: 'pick the' },
  morningglory: { hits: 1, give: { morningglory: 2 }, name: 'morning glory', verb: 'pick the' },
  fern: { hits: 1, give: { fern: 2, leaves: 1 }, name: 'fern', verb: 'cut the' },
  mushroom: { hits: 1, give: { mushroom: 2 }, name: 'glowing mushrooms', verb: 'pick the' },
  rafflesia: { hits: 1, give: { rafflesia: 1 }, name: 'Rafflesia', verb: 'pick the' },
  orchid: { hits: 1, give: { orchid: 1 }, name: 'orchid', verb: 'pick the' },
  // the story's rare plants: each gives its specimen (see src/story.js)
  ghostorchid: { hits: 1, give: { specGhost: 1 }, name: 'ghost orchid', verb: 'pick the' },
  silversword: { hits: 1, give: { specSilver: 1 }, name: 'silversword', verb: 'take a rosette of the' },
  brighamia: { hits: 1, give: { specBrighamia: 1 }, name: 'Brighamia', verb: 'collect the seed pod of the' },
  moonflower: { hits: 1, give: { specMoon: 1 }, name: 'moonflower', verb: 'pick the' },
  camellia: { hits: 1, give: { specCamellia: 1 }, name: "Middlemist's Red", verb: 'take a cutting of' },
  // loot (src/diving.js rolls what's inside); E opens them too
  lootbox: { hits: 1, give: {}, name: 'washed-up box', verb: 'open the', loot: true },
  seachest: { hits: 1, give: {}, name: 'sunken chest', verb: 'open the', loot: true },
  cargo: { hits: 1, give: {}, name: 'machinery crate', verb: 'open the', loot: true },
};
const PRED_SOUND = { croc: 'hiss', komodo: 'hiss', viper: 'hiss', boar: 'grunt', cassowary: 'boom', coconut: 'click', hammerhead: 'danger', tiger: 'danger' };
const PRED_TIP = {
  croc: 'Get away from the water: it is slow on land and gives up once you are well clear.',
  komodo: 'Sprint (Shift): it is quicker than walking, and its bite is venomous.',
  boar: 'It charges in bursts and soon gives up. Sprint away or stand behind something.',
  cassowary: 'Faster than you, but it tires quickly. Keep running, or get behind a wall.',
  hammerhead: 'Get out of the water!', tiger: 'Get out of the water, now!',
  coconut: 'Slow, but that claw hurts. Just walk away.',
  viper: 'Venomous! Step back: it won\'t follow far.',
};
const POLLINATE_MS = DAY_LENGTH * 1000 / 2; // a hand-pollinated Brighamia sets its seed pod in half a day
const RARE = {
  rafflesia: 'A Rafflesia! The biggest flower in the world, and it smells of rotting meat.',
  orchid: 'An orchid, growing high on a jungle tree.',
};
const VERTICAL = { wall: true, door: true, triangle: true, pole: true, doorway: true, window: true, halfwall: true };
const TREES = { palm: true, jungle: true, mangrove: true };
// Gathering these knocks things to the ground (picked up by walking over them); flowers, driftwood and the like go
// straight into your pack.
const FELLED = { palm: true, jungle: true, mangrove: true, rock: true, ore: true, obsidian: true, bush: true, banana: true, crate: true };

const REACH = 5.5;
const SHIRT_CSS = ['#e0663a', '#3a8fe0', '#e0c43a', '#6bc04a', '#b35ad6', '#3ac2b8', '#e05a8a', '#f0f0f0'];

export class Game {
  constructor({ canvas, input, audio, net, code, debug }) {
    this.canvas = canvas; this.input = input; this.audio = audio; this.net = net; this.code = code;
    this.music = new Music(audio); // ambient music (src/music.js); main.js sets its volume
    this.debug = debug;
    this.params = new URLSearchParams(location.search);
    this.q = quality();
    this.running = false; this.time = 0; this.digCooldown = 0; this.sendTimer = 0; this.swing = 0;
    this.lastIsland = undefined;
    this.creative = this.debug && this.params.has('creative');
    this.inv = newInventory(); this.inv.drift = 12;
    if (this.creative) for (const k of Object.keys(this.inv)) this.inv[k] = 9999;
    this.hits = new Map(); this.debris = []; this.collapsing = new Set();
    this.saveTimer = 0; this.savedKey = '';
    this.hp = 100; this.food = 100; this.breath = 1; this.dead = false; this.spawnPos = null;
    this.body = new Body(this); // water, energy, heat
    this.attackCool = 0; this.thrust = 0; this.mobSendT = 0;
  }

  init() {
    const q = this.q;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !q.post, powerPreference: 'high-performance' });
    r.setPixelRatio(q.pixelRatio);
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.info.autoReset = false;
    r.shadowMap.enabled = q.shadows > 0; r.shadowMap.type = THREE.PCFShadowMap;

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x9fc4dd, 80, 900);
    const camera = this.camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 3000);
    scene.add(camera);

    this.gen = createWorldGen(this.code);
    this.terrain = new Terrain(scene, this.gen, this.code, q);
    this.sky = createSky(scene);
    const d = this.sky.dir;
    if (q.shadows) {
      d.castShadow = true;
      d.shadow.mapSize.set(q.shadows, q.shadows);
      const c = d.shadow.camera; c.left = -55; c.right = 55; c.top = 55; c.bottom = -55; c.near = 1; c.far = 400;
      d.shadow.bias = -0.0004; d.shadow.normalBias = 0.05;
      d.shadow.radius = 2.5; d.shadow.intensity = 0.8; // soft-edged shadows that let a little sky light in, not black cut-outs
    }
    this.water = createWater(scene, this.terrain.heightTex, this.terrain.grid.half);
    this.veg = createVegetation(scene, this.gen, this.terrain, q, () => this.net.now());
    this.player = new Player(camera, this.terrain, this.input);
    this.player.debug = this.debug;
    this.player.onStep = () => this.audio.play('step', null, { sand: this.player.pos.y < 2.4 });
    this.player.onLand = (v) => { this.audio.play('land'); if (v < -13) this.hurt((-v - 12) * 7, null, 'fall'); };
    this.build = new BuildWorld(scene);
    this.tool = new BuildTool(scene, this.build);
    this.player.build = this.build;
    solids.near = (x, z, r) => this.veg.solidsNear(x, z, r); // big boulders: creatures walk round them
    this.player.decks = (x, z, fromY, reach, r) => this.vehicles.deckUnder(x, z, fromY, reach, r); // rafts you can stand on
    this.player.boardSpot = (x, z, feetY) => this.vehicles.boardFrom(x, z, feetY);
    this.player.onClimb = () => this.audio.play('splash', this.player.pos);
    this.build.terrain = this.terrain;
    this.vehicles = new Vehicles(scene, this.terrain, this.build);
    this.vehicles.carrier = (id) => { const a = this.avatars.list.get(id); return a?.root.visible ? a : null; };
    this.bp = new Blueprints(this); // see-through plans you add materials to, and carrying rafts
    this.ride = null; // { v, seat } while aboard a raft
    this.landmarks = createLandmarks(scene, this.gen);
    this.mobs = new Mobs(scene, this.gen, this.terrain, this.build);
    this.fires = new Map(); // campfire piece id -> { pos, flame }
    this.ambient = new Ambient(scene, this.gen, this.terrain, q);
    this.spotted = new Set(); this.spotT = 0;
    this.pieceDmg = new Map(); this.pieceDmgT = 0; this.raidNight = false;
    this.mobs.onPieceDamage = (pc, dmg) => this.damagePiece(pc, dmg);
    this.craftMenu = new CraftMenu(this);
    this.garden = new Garden(scene, this.veg, this.build, () => this.net.now());
    this.seedPicker = new SeedPicker(document.getElementById('seeds'));
    this.guide = new Guide(document.getElementById('guide'), this, { gather: GATHER });
    this.inventory = new Inventory(this);
    this.story = { found: [], pol: {}, read: false }; // the diary: species found (in order), hand-pollinated plants
    this.skills = { fire: 0, fish: 0 };                // get better with practice (0..10)
    this.ending = null;                                 // the world's ending once someone brews the draught
    document.addEventListener('keydown', (e) => { // Esc closes the brewing choice ("not yet")
      if (e.code !== 'Escape' || !this.endingOpen) return;
      document.getElementById('ending').classList.add('hidden'); this.endingOpen = false;
    });
    this.veg.setDayIndex(() => Math.floor(this.net.now() / 1000 / DAY_LENGTH + 0.05));
    this.camp = new Camp(this);
    this.fishing = new Fishing(this);
    this.diving = new Diving(this);   // dive set, speargun, loot boxes
    this.power = new Power(this);     // windmills, cables, batteries, the compressor, lamps
    this.quests = new Quests(this);   // the shared quest trail
    this.drops = new Drops(this);     // things lying on the ground
    this.weapon = 'spear';            // what slot 3 holds: 'spear', 'bow' or 'gun' (3 again cycles)
    this.bow = new Bow(this);
    this.net.offlineBuild = (op) => this.camp.offline(op);
    this.net.offlineVeh = (m) => this.bp.offlineVeh(m);
    this.mobs.onFlush = (m) => { if (m.pos.distanceTo(this.player.pos) < 30) this.audio.play('flush', m.pos.clone()); };
    // traps go where they work: fish traps on the sea floor in shallow water, bird traps on land
    this.tool.placeCheck = (t, pos) => {
      if (t === 'fishtrap') { const d = SEA - pos.y; return d < 0.3 ? 'Set it in the sea, on the bottom in shallow water' : d > 3.5 ? 'Too deep: shallow water only' : ''; }
      if (t === 'birdtrap' && pos.y < SEA + 0.2) return 'Bird traps go on dry land';
      return '';
    };
    this.mobs.onSing = (m, friend) => { if (m.pos.distanceTo(this.player.pos) < 45) this.audio.play('sing', m.pos.clone(), { friend }); };
    this.placing = null;
    // torch lights: [0] is ours, the rest follow friends carrying lit torches
    this.torchOn = false;
    this.lights = [];
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff8a3c, 0, 18, 1.6); scene.add(l); this.lights.push(l); }
    this.slot = HAND;
    this.avatars = new Avatars(scene);
    this.hud = new Hud(this.terrain, this.gen);
    for (const [grp, t] of Object.entries(this.tool.pick)) if (SLOTS.includes(grp)) { (this.slotLabels ||= {})[grp] = t; this.hud.setSlotLabel(SLOTS.indexOf(grp), PIECES[t].name); } // the piece each slot was left on
    this.post = createPost(r, scene, camera, q);

    this.buildHammer();
    this.buildAxe();
    this.buildHand();
    this.buildTorch();
    this.buildSpear();

    // spawn
    const sp = this.gen.spawnPoint();
    const ov = this.debug && this.params.get('pos');
    if (ov) { const [x, z, yaw] = ov.split(',').map(Number); sp.x = x; sp.z = z; sp.y = this.gen.height(x, z); if (!isNaN(yaw)) sp.yaw = yaw; }
    if (!ov) { // spread friends out a little along the beach
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3;
      const x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r;
      if (this.gen.height(x, z) > 0.8) { sp.x = x; sp.z = z; sp.y = this.gen.height(x, z); }
    }
    this.player.spawn(sp);
    this.player.setCamera(0);

    this.onResize = () => {
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      r.setSize(innerWidth, innerHeight);
    };
    addEventListener('resize', this.onResize);
    this.wireNet();
  }

  wireNet() {
    const net = this.net;
    net.on('edits', (flat, initial, from) => {
      const changed = this.terrain.applyEdits(flat);
      if (changed && !initial && this.build.pieces.size) {
        const comp = this.build.regroundNear(flat);
        if (from === net.id) this.collapse(comp); // we dug it: we tell everyone what falls down
      }
      if (changed && !initial && from !== net.id && flat.length) {
        const p = new THREE.Vector3(flat[0], flat[1], flat[2]);
        if (p.distanceTo(this.camera.position) < 40) this.audio.play(flat[3] > 0 ? 'place' : 'dig', p);
      }
    });
    net.on('build', (op, initial, from) => {
      let pc = null;
      if (op.op === 'fire' || op.op === 'collect' || op.op === 'chest' || op.op === 'compost') { this.camp.onBuild(op, from); return; }
      if (op.op === 'power') { this.power.onBuild(op); return; }
      if (op.op === 'feed') { this.bp.onFeed(op, from); return; }
      if (op.op === 'hp') { this.build.setHp(op.id, op.h); return; }
      if (op.op === 'swap') { const sw = this.build.swapType(op.id, op.to); if (sw && !initial && sw.p.distanceTo(this.camera.position) < 40) this.audio.play('unbuild', sw.center.clone()); return; }
      if (op.op === 'toggle') { // server sends the new state; offline we flip it here
        const cur = this.build.pieces.get(op.id);
        if (cur) { this.build.setOpen(op.id, op.o !== undefined ? !!op.o : !cur.o); this.audio.play('door', cur.p.clone()); }
        return;
      }
      if ((op.op === 'dmg' || op.op === 'repair') && net.offline) { // offline there's no server to apply these
        if (op.h <= 0) op = { op: 'del', id: op.id, c: 1 };
        else { this.build.setHp(op.id, op.h); return; }
      }
      if (op.op === 'add' && op.pc) { pc = this.build.add(op.pc, initial); if (pc && pc.t === 'campfire') this.addFire(pc); }
      else if (op.op === 'del') {
        pc = this.build.remove(op.id);
        if (pc && pc.t === 'campfire') this.removeFire(pc.id);
        if (pc && pc.t === 'garden') for (const pl of this.garden.onBed(pc.id)) this.garden.remove(pl.id); // the server forgets them too
        if (pc && op.c) this.spawnPieceDebris(pc);
        if (pc && from === net.id && (op.broke || this.collapsing.has(op.id))) { // broken with the axe: all of it; fell down: half
          const k = op.broke ? 1 : 0.5, items = {};
          const made = pc.rec.bp ? Object.entries(pc.rec.bp).map(([res, n]) => ({ res, n: n / k })) : pieceCosts(pc.t, pc.l, pc.m, pc.r); // a blueprint gives back what was put in
          for (const c of made) items[c.res] = (items[c.res] || 0) + c.n * k; // halves add up over a collapse
          if (!made.length) { /* an empty blueprint */ } else if (op.broke) this.drops.spawn(items, pc.center ? pc.center.clone() : pc.p.clone());
          else { // a collapse: one pile for the lot (not a drop per piece), where the first piece came down
            this.bag ||= { items: {}, p: (pc.center || pc.p).clone(), t: 0.4 };
            for (const [kk, n] of Object.entries(items)) this.bag.items[kk] = (this.bag.items[kk] || 0) + n;
          }
        }
        if (pc && from === net.id) this.collapse(pc.affected);
        if (pc && from === net.id && pc.t === 'doorway') { // its door comes down with it (it would stand on the floor on its own)
          for (const d of this.build.pieces.values()) if (d.t === 'door' && d.a[0] === pc.id && !this.collapsing.has(d.id)) { this.collapsing.add(d.id); (this.delQueue ||= []).push(d.id); }
          this.flushCollapse(0);
        }
        this.collapsing.delete(op.id);
      }
      if (pc && !initial && pc.p.distanceTo(this.camera.position) < 40) this.audio.play(op.op === 'add' ? 'build' : op.c ? 'collapse' : 'unbuild', pc.p.clone());
    });
    net.on('veh', (m, from) => {
      if (m.op !== 'move') this.bp.onVeh(m, from);
      else if (!this.ride || this.ride.v.id !== m.id || this.ride.seat !== 0) this.vehicles.push(m.id, m.p, m.yaw);
    });
    net.on('seats', (seats) => this.onSeats(seats));
    net.on('gather', (id, at, from) => {
      this.veg.setCut(id, at);
      const it = this.veg.find(id);
      if (!it) return;
      if (it.kind === 'coconut') { // shaken down from its palm: it falls, and lands at the foot of the tree for whoever shook it
        const palm = it.parentRef, gy = this.gen.height(palm.x, palm.z), fall = Math.sqrt(Math.max(0.5, 2 * (it.y - gy) / 14));
        if (Math.hypot(it.x - this.player.pos.x, it.z - this.player.pos.z) < 120) {
          const k = this.veg.kinds.coconut, mesh = new THREE.Mesh(k.geo, k.mat); mesh.scale.setScalar(it.s); mesh.position.set(it.x, it.y - 0.15, it.z);
          this.scene.add(mesh);
          this.debris.push({ obj: mesh, fall: true, vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8), spin: new THREE.Vector3(Math.random() * 6, 0, Math.random() * 6), life: fall });
        }
        if (from === net.id) setTimeout(() => this.drops.spawn({ coconut: 1 }, new THREE.Vector3(it.x + (Math.random() - 0.5) * 0.6, gy + 0.3, it.z + (Math.random() - 0.5) * 0.6)), fall * 1000);
        return;
      }
      if (Math.hypot(it.x - this.player.pos.x, it.z - this.player.pos.z) < 120) this.spawnGatherDebris(it);
      if (from === net.id) {
        this.quests.count('gather', it.kind);
        if (LOOT_KINDS[it.kind]) { this.diving.onLoot(it); return; }
        const g = GATHER[it.kind];
        const first = RARE[it.kind] && !this.inv[it.kind];
        // a blooming wild Rafflesia also gives the specimen for the draught; the other story plants give theirs
        const sp = SPECIES_BY_KIND[it.kind];
        if (!sp && FELLED[it.kind]) { // what a felled tree, broken rock or cut bush gives falls to the ground, to be picked up
          const nuts = it.kind === 'palm' ? (it.nuts || []).filter((n) => !this.veg.cut.has(n.id) || this.net.now() - this.veg.cut.get(n.id) >= REGROW_MS).length : 0;
          this.drops.spawn(nuts ? { ...g.give, coconut: nuts } : g.give, new THREE.Vector3(it.x, it.y + (TREES[it.kind] ? 0.5 : 0.2), it.z));
          if (first) { this.hud.toast(`Rare find: ${RARE[it.kind]}`, 5); this.audio.play('join'); }
          return;
        }
        for (const [k, n] of Object.entries(g.give)) this.inv[k] += n;
        this.invChanged = true;
        let gave = sp && it.kind !== 'rafflesia';
        if (sp && it.kind === 'rafflesia' && !this.inv[sp.item]) { this.inv[sp.item] = 1; gave = true; }
        if (it.kind === 'brighamia') delete this.story.pol[it.id];
        if (gave) { this.onFound(sp); return; }
        if (first) { this.hud.toast(`Rare find: ${RARE[it.kind]}`, 5); this.audio.play('join'); return; }
      }
    });
    net.on('drop', (msg) => this.drops.onDrop(msg));
    net.on('plant', (m, initial, from) => this.onPlant(m, initial, from));
    net.on('ending', (e, from) => this.setEnding(e, true, from));
    net.on('quest', (q, done, from) => this.quests.onQuest(q, done, from));
    net.on('sleepers', (m) => this.onSleepers(m));
    net.on('time', (m) => this.onTimePassed(m));
    net.on('notice', (text) => this.hud.toast(text, 4));
    net.on('msg', (msg, from) => {
      if (msg.t === 'p' && Array.isArray(msg.p) && msg.p.length === 3) this.avatars.push(from, net.peers.get(from), msg);
      else if (msg.t === 'mobs' && from === net.hostId && !net.isHost && Array.isArray(msg.m)) this.mobs.applyState(msg.m);
      else if (msg.t === 'hurt' && from === net.hostId && typeof msg.dmg === 'number') this.bitten(Math.min(50, msg.dmg), msg.from, msg.by, msg.venom);
      else if (msg.t === 'hit' && net.isHost && typeof msg.id === 'string' && typeof msg.dmg === 'number') this.hostHit(msg.id, Math.min(40, msg.dmg), from);
      else if (msg.t === 'kill' && from === net.hostId) this.onKill(msg.id, msg.type, msg.by);
      else if (msg.t === 'raid' && from === net.hostId) this.announceRaid(msg.name);
      else if (msg.t === 'bolt') this.diving.remoteBolt(msg);
    });
    net.on('becameHost', () => this.mobs.adopt());
    net.on('join', (id, name) => { this.hud.toast(`${name} joined the island`); this.audio.play('join'); this.sendState(); });
    net.on('leave', (id, name) => { this.avatars.remove(id); if (name) this.hud.toast(`${name} left`); });
    net.on('disconnect', () => this.onDisconnect?.());
  }

  // Materials for the tools in our hands: wood with a little grain, metal with a highlight (Phong: no env map needed).
  toolMats() {
    if (this._toolMats) return this._toolMats;
    const grain = (c) => {
      const cv = document.createElement('canvas'); cv.width = 16; cv.height = 128;
      const x = cv.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 16, 128);
      for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,20,5' : '255,230,190'},${0.05 + Math.random() * 0.1})`; x.fillRect(Math.random() * 16, Math.random() * 128, 1 + Math.random() * 2, 6 + Math.random() * 40); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    this._toolMats = {
      wood: new THREE.MeshPhongMaterial({ color: 0xffffff, map: grain('#8f5e34'), shininess: 12, specular: 0x221a10 }),
      darkWood: new THREE.MeshPhongMaterial({ color: 0xffffff, map: grain('#6a4426'), shininess: 10, specular: 0x1a120a }),
      metal: new THREE.MeshPhongMaterial({ color: 0x9ea6ad, shininess: 70, specular: 0x9a9a9a }),
      edge: new THREE.MeshPhongMaterial({ color: 0xd8dde2, shininess: 110, specular: 0xffffff }),
      wrap: new THREE.MeshLambertMaterial({ color: 0x5a4632 }),
    };
    return this._toolMats;
  }
  // A thin plate from a 2-D outline, optionally dished (bent towards -z away from the middle).
  plate(pts, thick, dish = 0) {
    const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.4, bevelSize: thick * 0.6, bevelSegments: 1, curveSegments: 6 });
    geo.translate(0, 0, -thick / 2);
    if (dish) { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - p.getX(i) * p.getX(i) * dish); geo.computeVertexNormals(); }
    return geo;
  }

  buildHammer() {
    const g = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x9a6a3a }), metal = new THREE.MeshLambertMaterial({ color: 0x70767c });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.45, 6), wood);
    g.add(handle);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.06, 0.06), metal); head.position.y = 0.22; g.add(head);
    const claw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.05), metal); claw.position.set(-0.1, 0.24, 0); claw.rotation.z = 0.5; g.add(claw);
    g.position.set(0.36, -0.36, -0.7); g.rotation.set(-0.35, 0.2, -0.25); g.scale.setScalar(0.8);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.hammer = g; this.camera.add(g);
  }
  buildAxe() {
    const g = new THREE.Group();
    const M = this.toolMats();
    // a slightly curved haft, thicker at the end
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.027, 0.62, 8, 6), M.wood);
    { const p = haft.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) - (y * y) * 0.12); } haft.geometry.computeVertexNormals(); }
    g.add(haft);
    const wrapM = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.12, 8), M.wrap); wrapM.position.y = -0.22; g.add(wrapM); // leather grip
    // the head: a flared blade profile with a poll at the back
    const head = new THREE.Mesh(this.plate([[-0.05, 0.03], [0.02, 0.035], [0.1, 0.09], [0.125, 0.04], [0.13, -0.04], [0.11, -0.09], [0.02, -0.035], [-0.05, -0.03]], 0.026), M.metal);
    head.position.set(0, 0.25, 0); g.add(head);
    const edge = new THREE.Mesh(this.plate([[0.105, 0.085], [0.125, 0.04], [0.13, -0.04], [0.11, -0.085], [0.118, -0.04], [0.113, 0.04]], 0.028), M.edge);
    edge.position.set(0, 0.25, 0); g.add(edge);
    g.position.set(0.36, -0.38, -0.68); g.rotation.set(-0.3, 0.3, -0.2); g.scale.setScalar(0.9);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.axe = g; this.camera.add(g);
  }
  // Your own hand (bare, or reaching for something): a blob-style fist on a forearm, like the other castaways'.
  // The hand (slot 1): a plain forearm that ends in a smooth oval, the way many games draw hands, going out of the
  // bottom right of the view into a rolled-up sleeve.
  buildHand() {
    const g = new THREE.Group(), V = (x, y, z) => new THREE.Vector3(x, y, z);
    const skin = new THREE.MeshStandardMaterial({ color: 0xc58a64, roughness: 0.6, metalness: 0 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0xd2623b, roughness: 0.92, metalness: 0 });
    const seg = (a, b, r0, r1, mat, sides = 20) => { // a tapered limb between two points, with round ends
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), sides, 1), mat);
      m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); g.add(m);
      for (const [p, r] of [[a, r0], [b, r1]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, sides, 14), mat); s.position.copy(p); g.add(s); }
    };
    const wrist = V(0.01, -0.02, 0.06), elbow = V(0.062, -0.078, 0.22), arm = elbow.clone().sub(wrist).normalize();
    // the hand: an egg-shaped ball, a little flattened, its long axis along the arm
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.046, 28, 20).scale(0.95, 0.82, 1.08), skin);
    ball.quaternion.setFromUnitVectors(V(0, 0, 1), arm); g.add(ball);
    seg(wrist, elbow, 0.026, 0.035, skin);
    seg(elbow.clone().addScaledVector(arm, -0.02), elbow.clone().addScaledVector(arm, 0.6), 0.047, 0.064, cloth);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 10, 24), cloth);
    cuff.position.copy(elbow).addScaledVector(arm, -0.02); cuff.quaternion.setFromUnitVectors(V(0, 0, 1), arm); g.add(cuff);
    g.position.set(0.19, -0.165, -0.34); g.rotation.set(0.25, 0.3, -0.2);
    g.traverse((m) => { if (m.isMesh) m.renderOrder = 5; });
    g.visible = false;
    this.handMesh = g; this.camera.add(g);
  }
  buildTorch() {
    const g = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.42, 6), new THREE.MeshLambertMaterial({ color: 0x6a4a2a }));
    g.add(stick);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 6), new THREE.MeshLambertMaterial({ color: 0x3a2a1a })); wrap.position.y = 0.2; g.add(wrap);
    this.flame = makeFire({ smoke: false, sparks: 4, tongues: 3 });
    this.flame.scale.setScalar(0.16); this.flame.position.y = 0.23; g.add(this.flame);
    for (const m of this.flame.children) m.renderOrder = 6;
    g.position.set(-0.36, -0.38, -0.72); g.rotation.set(0.15, 0, 0.25); g.scale.setScalar(0.85);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.torch = g; this.camera.add(g);
  }
  buildSpear() {
    const g = new THREE.Group();
    const M = this.toolMats();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.5, 8), M.wood);
    shaft.rotation.x = Math.PI / 2; g.add(shaft);
    for (const z of [-0.7, -0.66, -0.62]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 4, 10), M.wrap); w.position.z = z; g.add(w); } // lashing
    this.spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 4).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: 0x8a8d90, flatShading: true, shininess: 60, specular: 0x777777 }));
    this.spearTip.position.z = -0.82; g.add(this.spearTip);
    g.position.set(0.28, -0.3, -0.55); g.rotation.set(0.05, 0.08, 0);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.spear = g; this.camera.add(g);
  }
  // ----- survival -----
  // A creature hit us: the sea-folk (who take back a rare plant if they kill you) or a predator (some are venomous).
  bitten(dmg, from, by, venom) {
    const pred = MOB[by]?.predator;
    if (pred && venom && Number.isFinite(venom.dps)) {
      const was = this.poison;
      this.poison = { dps: Math.min(4, venom.dps), t: Math.min(20, venom.t), by };
      if (!was) this.hud.toast(`Venom! You're poisoned. Herbal salve or hibiscus tea will cure it (H / F)`, 4);
    }
    this.hurt(dmg, from, pred ? `animal:${by}` : by ? 'seafolk' : undefined);
  }
  hurt(dmg, from, why) {
    if (this.dead || this.creative || dmg <= 0) return;
    this.hp -= dmg;
    if (this.body.sleeping && why !== 'hunger' && why !== 'thirst' && why !== 'heat') this.body.wake('Something woke you!');
    this.hud.flashHurt(Math.min(1, dmg / 25));
    this.audio.play('hurt');
    if (from) { // knocked back away from the creature
      const d = new THREE.Vector3(this.player.pos.x - from[0], 0, this.player.pos.z - from[1]).normalize();
      if (!this.ride) { this.player.vel.addScaledVector(d, 5); this.player.vel.y = Math.max(this.player.vel.y, 2.5); }
    }
    const beast = why?.startsWith('animal:') ? MOB[why.slice(7)]?.name : null;
    if (this.hp <= 0) this.die(why === 'fall' ? 'You fell too far' : why === 'drown' ? 'You drowned' : why === 'hunger' ? 'You starved' : why === 'thirst' ? 'You died of thirst' : why === 'heat' ? 'You collapsed in the heat' : why === 'venom' ? 'The venom got you' : beast ? `${/^[aeiou]/i.test(beast) ? 'An' : 'A'} ${beast} got you` : 'The conch maidens got you', why);
  }
  die(reason, why) {
    this.hp = 0; this.dead = true; this.deathT = 4;
    // They came for the plants: the sea-folk take back the specimen you found last.
    this.stolen = null;
    if (why === 'seafolk' && !this.ending) {
      const sp = [...this.story.found].reverse().map((id) => SPECIES.find((s) => s.id === id)).find((s) => s && this.inv[s.item] > 0);
      if (sp) { this.inv[sp.item]--; this.invChanged = true; this.stolen = sp; reason += `, and took your ${sp.name} back to the sea`; }
    }
    if (this.ride) this.leaveRaft(true);
    this.body.wake();
    this.torchOn = false;
    this.hud.showDeath(reason);
    this.sendState();
  }
  respawn() {
    for (const k of LOSE_ON_DEATH) this.inv[k] = Math.floor(this.inv[k] / 2);
    this.invChanged = true;
    let sp = null;
    if (this.spawnPos) { // only if the bed is still there
      for (const id of this.build.near(this.spawnPos.x - 1.5, this.spawnPos.z - 1.5, this.spawnPos.x + 1.5, this.spawnPos.z + 1.5)) { const pc = this.build.pieces.get(id); if (pc.t === 'bed') { sp = { x: pc.p.x + 1.2, y: pc.p.y + 0.1, z: pc.p.z, yaw: this.player.yaw }; break; } }
      if (!sp) { this.spawnPos = null; this.hud.toast('Your bed is gone: back to the beach', 3); }
    }
    if (!sp) sp = this.gen.spawnPoint();
    this.player.spawn(sp); this.player.swimming = false;
    this.hp = 100; this.food = Math.max(this.food, 60); this.breath = 1; this.dead = false; this.body.respawn();
    this.hud.showDeath(null);
    this.hud.toast(this.stolen ? `You lost half of your resources, and the ${this.stolen.name}. Find another: it grows where you found it.` : 'You lost half of your resources', this.stolen ? 6 : 3);
    this.saveNow(true);
  }
  // 9: eat the best food you have.
  bestFood() { return Object.keys(FOOD).find((k) => this.inv[k] > 0) || null; }
  eat(k = null) { // 9 (the best food you have), or a click on one in the inventory
    const best = k && this.inv[k] > 0 && FOOD[k] ? k : this.bestFood();
    this.hud.flashSlot(8);
    if (this.food >= 98) { this.hud.toast('You are full', 1.5); return; }
    if (!best) { this.hud.toast(this.inv.coconut > 0 || this.inv.tea > 0 ? `No food. ${this.inv.tea > 0 ? 'Tea' : 'A coconut'} fills you a little too: 0 drinks` : 'No food: fish and crabs with a spear or rod, bananas, berries', 2.5); return; }
    this.inv[best]--; this.invChanged = true;
    this.food = Math.min(100, this.food + FOOD[best]);
    this.audio.play('eat');
    this.hud.toast(`Ate ${ITEMS[best].toLowerCase()}`, 1.2);
  }
  // 0: drink. Tea first when you're poisoned (it cures).
  drink(k = null) { // 0, or a click on a drink in the inventory
    const b = this.body, what = k && this.inv[k] > 0 && DRINK[k] ? k : this.poison && this.inv.tea > 0 ? 'tea' : b.bestDrink();
    this.hud.flashSlot(9);
    if (!what) { this.hud.toast(this.inv.cocoShell > 0 ? 'Nothing to drink: boil seawater in your coconut shell at a fire (Tab), or shake down coconuts' : 'Nothing to drink: shake coconuts down from a palm, or boil water in a coconut shell', 2.5); return; }
    const cures = this.poison && what === 'tea';
    if (b.water >= 97 && !cures && !(this.food < 90 && DRINK[what].food) && !(this.hp < 90 && DRINK[what].hp)) { this.hud.toast('You are not thirsty', 1.5); return; }
    b.drink(what); this.audio.play('eat');
    if (cures) { this.poison = null; this.hud.toast('Hibiscus tea: the venom is gone', 2); return; }
    const shell = DRINK[what].shell;
    this.hud.toast(`Drank ${what === 'coconut' ? 'a coconut' : ITEMS[what].toLowerCase()}${shell ? ' (you keep the shell: boil seawater in it at a fire)' : ''}`, shell && !this.shellTold ? 3 : 1.2);
    if (shell) this.shellTold = true;
  }
  // F: first aid. The salve first when you're hurt or poisoned (it cures venom), otherwise a bandage. From the
  // inventory, k picks which.
  bandage(k = null) {
    const hurt = this.hp < 100 || !!this.poison;
    const use = k === 'salve' || k === 'bandage' ? k : this.inv.salve > 0 && hurt ? 'salve' : 'bandage';
    if (!(this.inv[use] > 0)) { this.hud.toast(use === 'salve' ? 'No herbal salve' : this.inv.salve > 0 && !hurt ? 'You are not hurt' : 'Nothing to heal with: craft bandages (Tab): fibre + resin', 2); return; }
    if (use === 'salve' ? !hurt : this.hp >= 100) { this.hud.toast(this.poison ? 'A bandage doesn\'t cure venom: herbal salve or hibiscus tea does' : 'You are not hurt', 1.5); return; }
    this.inv[use]--; this.invChanged = true;
    if (use === 'salve') {
      this.hp = Math.min(100, this.hp + 60);
      this.hud.toast(this.poison ? 'Herbal salve: +60 health, and the venom is gone' : 'Herbal salve: +60 health', 1.5);
      this.poison = null;
      return;
    }
    this.hp = Math.min(100, this.hp + 35);
    this.hud.toast('Bandaged: +35 health', 1.2);
  }
  updateSurvival(dt) {
    if (this.dead) {
      this.deathT -= dt;
      if (this.deathT <= 0) this.respawn();
      this.poison = null;
      return;
    }
    if (this.poison) { // venom: a little damage every moment until it wears off or you cure it
      this.poison.t -= dt;
      this.hp -= this.poison.dps * dt;
      if (this.hp <= 0) this.hurt(1, null, 'venom');
      if (this.poison && this.poison.t <= 0) { this.poison = null; this.hud.toast('The venom has worn off', 1.5); }
    }
    this.hud.setPoison?.(!!this.poison);
    this.food = Math.max(0, this.food - dt * (100 / (HUNGER_MINUTES * 60)));
    if (this.food <= 0) this.hurt(dt * 1.2, null, 'hunger');
    else if (this.food > 50 && this.body.water > 30 && this.hp < 100) this.hp = Math.min(100, this.hp + dt * (this.body.sleeping ? 1.5 : 0.5)); // sleep heals faster
    if (!this.dead) this.body.update(dt, this.dayPhase());
    if (this.diving.breathe(dt)) this.breath = Math.min(1, this.breath + dt / 3); // breathing from the tank
    else if (this.player.underwater) {
      this.breath = Math.max(0, this.breath - dt / 25);
      if (this.breath <= 0) this.hurt(dt * 12, null, 'drown');
    } else this.breath = Math.min(1, this.breath + dt / 3);
    this.hud.setBars(this.hp, this.food, this.breath, this.body);
  }
  // ----- creatures -----
  hostHit(id, dmg, by) {
    const m = this.mobs.list.get(id);
    if (!m) return;
    const type = m.type;
    if (this.mobs.damage(id, dmg)) {
      this.net.send({ t: 'kill', id, type, by });
      this.onKill(id, type, by);
    }
  }
  onKill(id, type, by) {
    const m = this.mobs.list.get(id);
    if (m) this.mobs.kill(id);
    if (by === this.net.id) {
      const loot = type === 'crab' ? { crabRaw: 1 } : MOB[type]?.fish ? { fishRaw: MOB[type].loot } : type === 'crawler' ? { fiber: 1 } : type === 'brute' ? { iron: 2, fiber: 2 } : MOB[type]?.bird ? { birdRaw: 1, feather: type === 'fowl' ? 2 : 1 } : MOB[type]?.predator ? { ...MOB[type].loot } : {};
      this.drops.spawn(loot, m ? m.pos.clone().setY(m.pos.y + 0.2) : this.player.pos.clone());
      this.quests.count('kill', type);
      if (this.player.underwater && (MOB[type]?.fish || MOB[type]?.water)) this.quests.count('killwater', type);
    }
    this.audio.play(type === 'crawler' || type === 'brute' ? 'crawlerdie' : 'unbuild');
  }
  updateMobs(dt) {
    const net = this.net;
    if (net.isHost) {
      const players = [{ id: net.id, quiet: this.quiet(), pos: this.player.pos, alive: !this.dead, ride: !!this.ride, spec: this.ending ? 0 : this.specimenCount(), water: this.player.swimming || this.player.pos.y < SEA - 0.6 }];
      for (const [id, a] of this.avatars.list) if (a.root.visible || a.dead) players.push({ id, quiet: a.quiet, pos: a.pos, alive: !a.dead && a.buf.length > 0, ride: !!a.sit, spec: this.ending ? 0 : a.spec || 0, water: a.pos.y < SEA - 0.6 });
      const fires = this.camp.litFires().map((f) => f.pos); // only burning fires keep them off
      const night = this.sky.state.night;
      if (night > 0.6 && !this.raidNight) { this.raidNight = true; if (!this.ending) this.maybeRaid(players); }
      else if (night < 0.3) this.raidNight = false;
      const events = this.mobs.simulate(dt, players, fires, night, net.id);
      for (const e of events) {
        if (e.kill) { net.send({ t: 'kill', id: e.kill, type: e.type, by: null }); this.onKill(e.kill, e.type, null); continue; }
        if (e.to === net.id) this.bitten(e.dmg, e.from, e.by, e.venom); else net.send({ t: 'hurt', dmg: e.dmg, from: e.from, by: e.by, venom: e.venom }, e.to);
      }
      this.pieceDmgT -= dt;
      if (this.pieceDmgT <= 0) { this.pieceDmgT = 0.5; this.flushPieceDamage(); }
      this.mobSendT -= dt;
      if (this.mobSendT <= 0) { this.mobSendT = 0.1; net.send({ t: 'mobs', m: this.mobs.state() }); }
    }
    this.mobs.render(dt, this.time, net.isHost);
    // a predator turning on someone: everyone nearby hears it, and the first time you meet each kind, a warning
    for (const m of this.mobs.list.values()) {
      const def = MOB[m.type];
      if (!def.predator) continue;
      const angry = m.fly > 0;
      if (angry && !m.wasAngry) {
        const d = m.pos.distanceTo(this.player.pos);
        if (d < 40) this.audio.play(PRED_SOUND[m.type] || 'growl', m.pos.clone());
        if (d < 30 && !(this.metPred ||= new Set()).has(m.type)) {
          this.metPred.add(m.type);
          this.hud.toast(`${def.name[0].toUpperCase() + def.name.slice(1)}! ${PRED_TIP[m.type] || 'Run: it gives up if you get far enough away.'}`, 4.5);
        }
      }
      m.wasAngry = angry;
    }
  }
  attack(dir, weapon) {
    if (this.attackCool > 0) return;
    const reach = weapon === 'axe' ? 2.3 : 2.9;
    const dmg = weapon === 'axe' ? 9 : this.inv.spearObs ? 26 : 15;
    this.attackCool = weapon === 'axe' ? 0.45 : 0.55;
    this.swing = 1; this.thrust = 1;
    const m = this.mobs.pick(this.camera.position, dir, reach);
    if (m && (m.type === 'crawler' || m.type === 'brute') && this.ending?.e === 'accord') { this.hud.toast('She is a friend now. She just looks at you, and sings.', 2); return; }
    this.audio.play(m ? 'hit' : 'swish', m ? m.pos.clone() : null);
    if (!m) return;
    if (this.net.isHost) this.hostHit(m.id, dmg, this.net.id);
    else { this.net.send({ t: 'hit', id: m.id, dmg }, 'host'); m.flash = 1; }
  }
  // ----- raids (host) -----
  damagePiece(pc, dmg) {
    if (!this.build.pieces.has(pc.id)) return;
    const h = pc.h - dmg;
    this.build.setHp(pc.id, h);
    this.pieceDmg.set(pc.id, h);
    if (h <= 0) this.flushPieceDamage();
    if (pc.p.distanceTo(this.player.pos) < 30 && (this.thudT = (this.thudT || 0) - dmg) < 0) { this.thudT = 10; this.audio.play('hit', pc.p.clone()); }
  }
  flushPieceDamage() {
    for (const [id, h] of this.pieceDmg) this.net.sendBuild({ op: 'dmg', id, h: Math.max(0, Math.round(h)) });
    this.pieceDmg.clear();
  }
  // At nightfall the host may send a raid at someone's base (12+ pieces within 16 m).
  maybeRaid(players) {
    const force = this.debug && this.params.has('raid');
    for (const p of players) {
      if (!p.alive || p.ride) continue;
      const ids = [...this.build.near(p.pos.x - 16, p.pos.z - 16, p.pos.x + 16, p.pos.z + 16)].map((id) => this.build.pieces.get(id)).filter((pc) => !pc.rec.bp && pc.p.distanceTo(p.pos) < 16);
      // carrying rare plants: they come for even a small camp, and more often
      const spec = p.spec || 0;
      if (ids.length < (force ? 1 : spec ? 6 : 12) || (!force && Math.random() > 0.5 + spec * 0.08)) continue;
      // the weakest point: the upright piece (wall, door, pole) with the least health, nearest the player
      const walls = ids.filter((pc) => VERTICAL[pc.t]);
      const pool = walls.length ? walls : ids;
      pool.sort((a, b) => a.h - b.h || a.p.distanceTo(p.pos) - b.p.distanceTo(p.pos));
      const count = Math.min(12, 3 + Math.floor(ids.length / 15) + spec);
      if (this.mobs.startRaid(p, pool[0], count, this.net.id)) {
        const name = this.net.peers.get(p.id) || 'someone';
        this.net.send({ t: 'raid', name });
        this.announceRaid(name);
        return; // one raid a night
      }
    }
  }
  // ----- sleep (src/survival.js; the server moves the clock on when everyone sleeps) -----
  // What keeps the hours from passing while you sleep: a raid, or something that bites close by with nothing between you
  // (behind your walls, or sea-folk held off by a burning fire, it can prowl all it likes).
  sleepThreat() {
    if ((this.raidT || 0) > this.time) return 'The sea-folk are raiding';
    const p = this.player.pos, fire = this.nearFire(), eye = p.clone().setY(p.y + 0.6);
    for (const m of this.mobs.list.values()) {
      const def = MOB[m.type];
      if (!def?.dmg || def.fish || def.water || m.pos.distanceTo(p) > 14 || (fire && (m.type === 'crawler' || m.type === 'brute'))) continue;
      const to = m.pos.clone().setY(m.pos.y + 0.6).sub(eye), d = to.length();
      if (d > 0.5 && this.build.raycast(eye, to.divideScalar(d), d)) continue; // a wall between you
      return 'Something is prowling close by';
    }
    return '';
  }
  onSleepers(m) {
    const me = this.net.id, was = this.body.others.ids, name = (id) => this.net.peers.get(id) || 'Someone';
    const fresh = m.ids.filter((id) => id !== me && !was.includes(id));
    this.body.others = { ids: m.ids.filter((id) => id !== me), awake: m.awake };
    if (fresh.length && !this.body.sleeping) this.hud.toast(`${fresh.map(name).join(' and ')} ${fresh.length > 1 ? 'are' : 'is'} asleep (${m.ids.length} of ${m.ids.length + m.awake.length}). When everyone sleeps, ${SLEEP_HOURS} hours pass: E on a bed, or Z`, 6);
  }
  onTimePassed(m) {
    const p = this.dayPhase();
    if (this.fixedTime() !== null) this.timeSkip = (this.timeSkip || 0) + phaseAhead(p, m.hours); // (tests: ?time= holds the sun still)
    this.body.others = { ids: [], awake: [] };
    this.drops.timePassed(m.jump);
    if (this.body.sleeping) { this.body.pass(m.jump / 1000, m.hours, HUNGER_MINUTES); this.saveNow(true); }
    else this.hud.toast(`Everyone else slept: ${m.hours} hours have passed`, 4);
  }
  announceRaid(name) {
    this.hud.toast(`A raid is coming! The sea-folk are gathering near ${name === this.net.peers.get(this.net.id) ? 'your' : `${name}'s`} camp, the Matriarch with them`, 6);
    this.audio.play('horn');
    this.raidT = this.time + 120; // nobody sleeps through it
  }
  // ----- campfires -----
  addFire(pc) {
    const flame = makeFire();
    flame.position.copy(pc.p);
    flame.visible = false; // until it's lit (src/camp.js)
    this.scene.add(flame);
    this.fires.set(pc.id, { pos: pc.p.clone(), flame });
  }
  removeFire(id) { const f = this.fires.get(id); if (f) { this.scene.remove(f.flame); this.fires.delete(id); } }
  nearFire() { return this.camp.nearLitFire(4); } // cooking needs a burning fire
  // A palm with coconuts on it, in front of you and close enough to shake: its coconuts (null if none).
  aimedCoconuts() {
    const hit = this.veg.pick(this.camera.position, this.player.lookDir(_dirTmp), 3.6);
    if (!hit || hit.item.kind !== 'palm') return null;
    const nuts = this.veg.nutsOn(hit.item);
    return nuts.length ? nuts : null;
  }
  nearBed() {
    const p = this.player.pos;
    for (const id of this.build.near(p.x - 3, p.z - 3, p.x + 3, p.z + 3)) { const pc = this.build.pieces.get(id); if (pc.t === 'bed' && pc.p.distanceTo(p) < 2.8) return pc; }
    return null;
  }
  // ----- crafting -----
  toggleCraft(v = !this.craftMenu.open) {
    if (v === this.craftMenu.open) return;
    if (v && this.guide.open) this.guide.show(false);
    if (v) this.closeOverlays();
    this.craftMenu.show(v);
    if (v) document.exitPointerLock?.(); else this.input.requestLock();
    this.onCraftToggle?.(v);
  }
  nearBench() {
    const p = this.player.pos;
    for (const id of this.build.near(p.x - 4, p.z - 4, p.x + 4, p.z + 4)) { const pc = this.build.pieces.get(id); if (pc.t === 'bench' && pc.p.distanceTo(p) < 4.5) return true; }
    return false;
  }
  craft(r) {
    if (!r || canCraft(r, this.inv, this.nearBench(), this.nearFire())) return;
    if (r.story) { this.brew(); return; }
    if (r.blueprint && !r.place) { this.toggleCraft(false); this.bp.startPlacing({ sail: r.id === 'sailraft' }); return; }
    this.bp.cancel();
    if (r.place) { // placed like a building piece; the cost is paid when it's placed
      this.toggleCraft(false);
      this.placing = null; this.selectSlotForce(HAND); // (placed by hand)
      this.placing = r.place;
      this.tool.setActive(true, r.place);
      this.tool.blueprint = !!r.blueprint;
      this.tool.cooldown = 0; // the pause after the last thing you built only counts down while building: don't carry it over
      this.tool.restoreRotation(r.place, this.player.yaw);
      this.hud.setSlot(this.slot, true);
      this.hud.toast(r.blueprint ? `Put the ${PIECES[r.place].name.toLowerCase()}'s blueprint where it should stand: left click` : `Place the ${PIECES[r.place].name.toLowerCase()}: left click`, 2.5);
      return;
    }
    for (const [k, n] of Object.entries(r.needs)) this.inv[k] -= n;
    for (const [k, n] of Object.entries(r.gives)) this.inv[k] += n;
    this.invChanged = true;
    this.quests.count('craft', r.id);
    if (r.fire) this.quests.count('cook', r.id);
    this.audio.play('build', null);
    this.hud.toast(`Crafted: ${r.name}`, 1.5);
  }
  // A building piece picked in the menu (Tab): in your hand, on its own hotbar slot.
  pickPiece(t) {
    const g = groupOf(t);
    if (!g) return;
    this.toggleCraft(false);
    this.bp.cancel();
    if (this.placing) { this.placing = null; this.tool.setActive(false); }
    this.tool.pick[g] = t; this.tool.remember();
    this.tool.cooldown = 0.25; // (the click on the menu isn't a click on the world)
    this.selectSlotForce(SLOTS.indexOf(g));
    this.hud.toast(t === 'doorway' ? 'Door: aim at a floor\'s edge, or at a wall you built to cut it in' : t === 'window' ? 'Window: aim at a floor\'s edge, or at a wall you built to cut it in' : `${PIECES[t].name}: left click to build`, 3);
  }
  craftAction(a) { // a raft crafted before there were blueprints: from your pack
    const item = a === 'put-sailraft' ? 'sailraft' : 'raft';
    if (this.inv[item] < 1) return;
    this.toggleCraft(false);
    this.bp.startPlacing({ sail: item === 'sailraft', item });
  }
  // ----- rafts -----
  onSeats(all) {
    for (const [vid, seats] of Object.entries(all)) this.vehicles.setSeats(vid, seats);
    let mine = null;
    for (const v of this.vehicles.list.values()) { const i = v.seats.indexOf(this.net.id); if (i >= 0) mine = { v, seat: i }; }
    if (mine && (!this.ride || this.ride.v !== mine.v || this.ride.seat !== mine.seat)) {
      this.ride = mine; this.player.seated = true; this.player.swimming = false; this.player.vel.set(0, 0, 0);
      if (mine.seat === 0) { mine.v.buf.length = 0; this.hud.toast('W/S paddle · A/D steer · E to stand up', 3); }
      else this.hud.toast('You are a passenger · E to stand up', 2.5);
    } else if (!mine && this.ride) this.leaveRaft(false);
  }
  // Standing on a raft as it moves and turns (someone paddling it, or it bobbing): you move with it, unless that
  // would put you in a wall.
  rideAlong(p, v) {
    const m = this.vehicles.moved(v);
    if (!m || (!m.dx && !m.dz && !m.dyaw)) return;
    const ox = p.pos.x - (m.cx - m.dx), oz = p.pos.z - (m.cz - m.dz), c = Math.cos(m.dyaw), s = Math.sin(m.dyaw);
    const nx = m.cx + ox * c + oz * s, nz = m.cz - ox * s + oz * c;
    if (Math.hypot(nx - p.pos.x, nz - p.pos.z) > 30) return; // (a long, slow frame is fine; this far is something else)
    if (p.blocked(nx, p.pos.y + 0.05, nz)) return;
    p.pos.x = nx; p.pos.z = nz; p.yaw += m.dyaw;
  }
  leaveRaft(tell = true) {
    const r = this.ride;
    if (!r) return;
    if (tell) {
      if (r.seat === 0) this.net.sendVeh({ op: 'move', id: r.v.id, p: [r.v.pos.x, r.v.pos.y, r.v.pos.z], yaw: r.v.yaw, park: true });
      this.net.sendSeat(r.v.id, -1);
    }
    this.ride = null; this.player.seated = false;
    // stand up where you sat, on the deck (walk or jump off from there); if the raft has gone, to the side
    const p = this.player, seat = this.vehicles.list.has(r.v.id) && this.vehicles.seatWorld(r.v, r.seat);
    const deck = seat && this.vehicles.deckUnder(seat.x, seat.z, seat.y + 1, 2);
    if (deck && !p.blocked(seat.x, deck.y + 0.02, seat.z)) { p.pos.set(seat.x, deck.y, seat.z); p.onGround = true; p.onRaft = r.v; p.stepOff = -0.5; }
    else {
      const side = new THREE.Vector3(1.6, 0, 0).applyQuaternion(r.v.mesh.quaternion);
      p.pos.set(r.v.pos.x + side.x, r.v.pos.y + 0.4, r.v.pos.z + side.z);
    }
    p.vel.set(0, 0, 0);
  }
  aimedDoor() {
    const hit = this.build.raycast(this.camera.position, this.player.lookDir(), 3.2);
    return hit && hit.piece.t === 'door' ? hit.piece : null;
  }
  // Use what's in front of you (E, or a click of the hand). Returns whether there was anything.
  useThing() {
    const inp = this.input, p = this.player, shift = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    if (!this.placing && !shift && this.bp.use()) return true; // adding to a blueprint, whatever you're holding
    if (PIECES[SLOTS[this.slot]] || this.placing) return false; // holding a building piece: nothing else
    if (this.camp.use()) return true;
    if (this.power.use()) return true;
    if (this.diving.use()) return true;
    if (this.gardenUse(shift)) return true;
    const door = this.aimedDoor();
    if (door) { this.net.sendBuild({ op: 'toggle', id: door.id }); return true; }
    const nuts = this.aimedCoconuts();
    if (nuts) {
      for (const n of nuts) this.net.sendGather(n.id);
      this.swing = 1; this.audio.play('chop', new THREE.Vector3(nuts[0].parentRef.x, nuts[0].parentRef.y + 1, nuts[0].parentRef.z));
      this.hud.toast(`You shake the palm: ${nuts.length > 1 ? `${nuts.length} coconuts fall` : 'a coconut falls'}`, 1.8);
      return true;
    }
    const v = this.vehicles.aimed(this.camera.position, p.lookDir(), 5) || this.vehicles.nearest(p.pos);
    const bed = !v && this.nearBed();
    if (bed) {
      const first = !this.spawnPos || this.spawnPos.distanceTo(bed.p) > 0.5;
      this.spawnPos = bed.p.clone(); this.saveNow(true); this.quests.count('bed');
      if (!this.body.sleep(true) && first) this.hud.toast('You will wake up here after dying', 2.5);
    }
    if (v) {
      if (shift || v.land) { // (a raft on land goes nowhere: E picks it up too)
        if (v.seats.some((x) => x)) this.hud.toast('Someone is aboard', 1.5); else this.bp.startPlacing({ v });
      } else {
        const free = v.seats.findIndex((x) => !x);
        if (free < 0) this.hud.toast('The raft is full', 1.5); else this.net.sendSeat(v.id, free);
      }
    }
    return !!(v || bed);
  }
  updateRide(dt) {
    const inp = this.input, r = this.ride, p = this.player;
    if (r && !this.vehicles.list.has(r.v.id)) { this.ride = null; p.seated = false; }
    if (this.body.sleeping || this.body.justWoke) return; // asleep: the keys wake you (src/survival.js)
    if (inp.pressed('KeyZ') && !this.ride && !this.dead) { this.body.sleep(false); return; }
    if (inp.pressed('KeyE')) {
      if (this.ride) { this.leaveRaft(true); return; }
      if (this.seedPicker.open) { this.seedPicker.hide(); return; }
      if (this.bp.carry) return; // a raft in hand (src/blueprint.js)
      this.useThing();
    }
    if (!this.ride) {
      if (this.bp.carry) return;
      if (!this.placing) this.raftHint = this.bp.hint();
      if (this.raftHint) return;
      if (PIECES[SLOTS[this.slot]] || this.placing) return; // building: the build hints show instead
      const door = this.aimedDoor();
      this.raftHint = this.camp.hint() || this.power.hint() || this.diving.hint();
      if (this.raftHint) return;
      const nutsHint = !door && this.aimedCoconuts();
      let raft = null;
      if (door) this.raftHint = `E: ${door.o ? 'close' : 'open'} the ${door.l > 1.25 ? 'gate' : 'door'}`;
      else if (nutsHint) this.raftHint = `E: shake the palm (${nutsHint.length > 1 ? `${nutsHint.length} coconuts` : 'a coconut'} up there)`;
      else if ((raft = this.vehicles.aimed(this.camera.position, p.lookDir(), 5) || this.vehicles.nearest(p.pos))) this.raftHint = raft.land ? 'E: pick up the raft and carry it to the water' : 'E: sit down on the raft  ·  Shift+E: pick it up';
      else if (this.nearBed()) this.raftHint = `E: sleep ${SLEEP_HOURS} hours${this.body.canSleep() ? '' : ' (at night, or when you are tired)'}, and wake up here after dying`;
      if (!this.raftHint) this.raftHint = this.gardenHint();
      return;
    }
    const v = this.ride.v;
    if (this.ride.seat === 0) {
      const fwd = (inp.isDown('KeyW') ? 1 : 0) - (inp.isDown('KeyS') ? 1 : 0), turn = (inp.isDown('KeyA') ? 1 : 0) - (inp.isDown('KeyD') ? 1 : 0);
      this.vehicles.drive(v, dt, fwd, turn);
      v.lastSent -= dt;
      if (v.lastSent <= 0) { v.lastSent = 0.1; this.net.sendVeh({ op: 'move', id: v.id, p: [+v.pos.x.toFixed(2), 0, +v.pos.z.toFixed(2)], yaw: +v.yaw.toFixed(3) }); }
      this.raftHint = `W/S paddle · A/D steer · E stand up${v.sail ? ' · sail raft' : ''}`;
    } else this.raftHint = 'Passenger · E: stand up';
  }
  // After a change we made: everything in `pieces` with no support left falls down (we tell everyone).
  collapse(pieces) {
    if (!pieces || !pieces.length) return;
    let n = 0;
    for (const pc of pieces) {
      if (pc.support > 0 || this.collapsing.has(pc.id) || !this.build.pieces.has(pc.id)) continue;
      this.collapsing.add(pc.id);
      (this.delQueue ||= []).push(pc.id); // sent a few at a time (see flushCollapse): the server takes so many a second
      n++;
    }
    this.flushCollapse(0);
    if (n) this.hud.toast(n === 1 ? 'A piece fell down' : `${n} pieces fell down`, 2);
  }
  // Send queued collapse removals (at most ~40 a second), and the pile of what fell once it's all down.
  flushCollapse(dt) {
    if (this.delQueue?.length) {
      this.delBudget = Math.min(40, (this.delBudget ?? 40) + dt * 40);
      while (this.delQueue.length && this.delBudget >= 1) { const id = this.delQueue.shift(); this.delBudget--; if (this.build.pieces.has(id)) this.net.sendBuild({ op: 'del', id, c: 1 }); else this.collapsing.delete(id); }
    } else this.delBudget = 40;
    if (this.bag && !this.delQueue?.length) { this.bag.t -= dt; if (this.bag.t <= 0) { const it = {}; for (const [k, n] of Object.entries(this.bag.items)) if (Math.floor(n) > 0) it[k] = Math.floor(n); if (Object.keys(it).length) this.drops.spawn(it, this.bag.p); this.bag = null; } }
  }
  debrisMaterial(m) {
    this.debrisMats ||= {};
    if (!this.debrisMats[m]) { const c = MATERIALS[m].color; this.debrisMats[m] = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace) }); }
    return this.debrisMats[m];
  }
  spawnPieceDebris(pc) {
    const mesh = new THREE.Mesh(this.build.geo(this.build.shapeOf(pc.t, pc.r)), this.debrisMaterial(pc.m));
    mesh.position.copy(pc.p); mesh.quaternion.copy(pc.q);
    if (PIECES[pc.t].axisY) mesh.scale.set(1, pc.l, 1); else if (PIECES[pc.t].axisZ) mesh.scale.set(1, 1, pc.l); else mesh.scale.set(pc.l, 1, 1); // (stairs: width)
    mesh.castShadow = true;
    this.scene.add(mesh);
    const r = () => (Math.random() - 0.5);
    this.debris.push({ obj: mesh, vel: new THREE.Vector3(r() * 1.5, 0.5, r() * 1.5), spin: new THREE.Vector3(r() * 3, r() * 3, r() * 3), life: 2.2, fall: true });
  }
  spawnGatherDebris(it) {
    const k = this.veg.kinds[it.kind];
    const mesh = new THREE.Mesh(k.geo, k.mat);
    mesh.scale.setScalar(it.s); mesh.rotation.y = it.rot; mesh.castShadow = true;
    const pivot = new THREE.Group(); pivot.position.set(it.x, it.y - 0.15, it.z); pivot.add(mesh);
    this.scene.add(pivot);
    if (TREES[it.kind]) {
      // topple away from the player
      const away = new THREE.Vector3(it.x - this.player.pos.x, 0, it.z - this.player.pos.z).normalize();
      const axis = new THREE.Vector3(away.z, 0, -away.x);
      this.debris.push({ obj: pivot, axis, angle: 0, life: 2.6, tree: true });
      this.audio.play('treefall', pivot.position.clone());
    } else this.debris.push({ obj: pivot, life: 0.35, shrink: true });
  }
  updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.fall) {
        d.vel.y -= 14 * dt; d.obj.position.addScaledVector(d.vel, dt);
        d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      } else if (d.tree) {
        d.angle = Math.min(Math.PI / 2 - 0.05, d.angle + dt * (0.3 + d.angle * 2.2));
        d.obj.quaternion.setFromAxisAngle(d.axis, d.angle);
        if (d.life < 0.8) d.obj.position.y -= dt * 2;
      } else if (d.shrink) d.obj.scale.setScalar(Math.max(0.01, d.life / 0.35));
      if (d.life <= 0) { this.scene.remove(d.obj); this.debris.splice(i, 1); }
    }
  }
  // Saved position and inventory from the server (players are recognised by name).
  applySaved(saved) {
    if (!saved) return;
    if (Array.isArray(saved.p)) {
      this.player.pos.fromArray(saved.p); this.player.vel.set(0, 0, 0); this.player.yaw = saved.y || 0;
      this.player.waitingForGround = false; this.player.setCamera(0);
    }
    if (saved.inv && !this.creative) for (const k of Object.keys(this.inv)) if (Number.isInteger(saved.inv[k])) this.inv[k] = saved.inv[k];
    this.invReset = true; // (not a pickup)
    if (Array.isArray(saved.p) && saved.p[1] < -0.5) this.player.swimming = true;
    if (typeof saved.hp === 'number') this.hp = Math.max(20, saved.hp);
    if (typeof saved.food === 'number') this.food = saved.food;
    if (typeof saved.water === 'number') this.body.water = Math.max(20, saved.water);
    if (typeof saved.energy === 'number') this.body.energy = Math.max(20, saved.energy);
    if (typeof saved.heat === 'number') this.body.heat = saved.heat;
    if (Array.isArray(saved.spawn)) this.spawnPos = new THREE.Vector3().fromArray(saved.spawn);
    if (saved.skills) this.skills = { fire: +saved.skills.fire || 0, fish: +saved.skills.fish || 0 };
    if (Number.isFinite(saved.tank)) this.diving.tank = Math.max(0, Math.min(TANK_MAX, saved.tank));
    if (saved.story) this.story = { found: saved.story.found || [], pol: saved.story.pol || {}, read: !!saved.story.read };
    this.lastIsland = undefined;
  }
  // Called once the saved world has arrived: work out which buildings stand.
  afterSync() {
    this.build.recomputeAll();
    if (this.net.ending) this.setEnding(this.net.ending, false);
    for (const v of this.net.vehicles || []) this.vehicles.add(v);
    this.onSeats(this.net.seats || {});
    this.quests.set(this.net.quest?.s || 0);
    this.drops.load(this.net.drops);
  }
  saveNow(force = false) {
    if (this.net.offline) return;
    const p = this.player.pos;
    const key = `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}|${JSON.stringify(this.inv)}|${Math.round(this.hp / 5)},${Math.round(this.food / 5)},${Math.round(this.body.water / 5)},${Math.round(this.body.energy / 5)}|${JSON.stringify(this.story)}|${JSON.stringify(this.skills)}|${Math.round(this.diving.tank / 5)}`;
    if (!force && key === this.savedKey) return;
    this.savedKey = key;
    this.net.send({ t: 'save', p: [p.x, p.y, p.z], y: this.player.yaw, inv: this.inv, hp: Math.max(1, this.hp), food: this.food, water: this.body.water, energy: this.body.energy, heat: this.body.heat, spawn: this.spawnPos ? this.spawnPos.toArray() : undefined, story: this.story, skills: this.skills, tank: Math.round(this.diving.tank) });
  }

  selectSlot(i, keepRotation = false) {
    if (this.placing) { this.placing = null; this.tool.setActive(false); if (i === this.slot) { this.selectSlotForce(i); return; } }
    if (i === this.slot && !keepRotation) return;
    this.selectSlotForce(i, keepRotation);
  }
  selectSlotForce(i, keepRotation = false) {
    this.slot = i;
    const type = SLOTS[i], piece = !!PIECES[type];
    this.tool.setActive(piece, piece ? this.tool.typeFor(type) : undefined);
    if (piece && !keepRotation) this.tool.restoreRotation(type, this.player.yaw); // furniture faces you; grid pieces start unturned
    this.hud.setSlot(i, piece);
  }

  // Wait until the ground around the spawn point is meshed.
  async waitForWorld(onProgress) {
    const p = this.player.pos, start = performance.now();
    while (performance.now() - start < 25000) {
      this.terrain.lastStream = -1;
      this.terrain.update(p.x, p.z);
      const near = this.terrain.meshesNear(p.x - 40, p.z - 40, p.x + 40, p.z + 40).length;
      const total = this.terrain.chunks.size, done = total - this.terrain.pendingCount;
      onProgress?.(done / Math.max(1, total));
      if (this.terrain.isLoaded(p.x, p.z) && near >= 9 && done / total > 0.6) break;
      await new Promise((res) => setTimeout(res, 80));
    }
    this.updateGroundWork();
    this.veg.update(p.x, p.z);
  }
  // Buildings changed: cut the ground away under floors built into a slope, and keep plants from poking through.
  updateGroundWork() {
    if (this.build.version === this.groundVer) return;
    this.groundVer = this.build.version;
    const { boxes, cover } = this.build.groundWork();
    this.terrain.setCarve(boxes); // (re-meshes only what changed)
    const old = this.coverMap; // plants are only redrawn when where they may grow changed (furniture doesn't change it)
    let same = !!old && old.size === cover.size;
    if (same) for (const [k, v] of cover) if (old.get(k) !== v) { same = false; break; }
    if (!same) { this.coverMap = cover; this.veg.setCover(cover); }
    this.build.updateProps(); // posts under whatever still hangs over a gap
  }

  start() {
    this.running = true;
    this.hud.show(true);
    this.hud.toast(this.net.offline ? 'Exploring offline: nothing is saved' : `World ${this.code}: your building is saved`, 4);
    if (!this.story.read) setTimeout(() => this.hud.toast("There's a waterlogged diary in your pack. Press H to read it.", 7), 4500);
    this.last = performance.now();
    window.__game = this;
    window.__step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) this.frame(dt); };
    if (!this.params.has('noloop')) {
      const loop = () => {
        if (!this.running) return;
        requestAnimationFrame(loop);
        const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        try { this.frame(dt); } catch (e) { // keep going, but say so (once per kind of error)
          const k = String(e?.message);
          if (!this.frameErrs?.has(k)) { (this.frameErrs ||= new Set()).add(k); console.error('frame error', e); }
        }
      };
      requestAnimationFrame(loop);
    }
  }

  fixedTime() { const t = this.debug && this.params.get('time'); return t !== null && t !== false && t !== undefined && t !== '' ? t : null; }
  dayPhase() {
    const t = this.fixedTime();
    if (t !== null) return ((parseFloat(t) + (this.timeSkip || 0)) % 1 + 1) % 1;
    return ((this.net.now() / 1000 / DAY_LENGTH + 0.05 + (this.timeSkip || 0)) % 1 + 1) % 1;
  }

  // Terrain edits: players can't dig any more, but worlds from before keep their edits, and the tests use this to
  // shape test terrain.
  editCell(c, fill) {
    const flat = this.terrain.planCell(c[0], c[1], c[2], fill);
    if (!flat) return false;
    this.terrain.applyEdits(flat);
    this.net.sendEdit(flat);
    const p = new THREE.Vector3(c[0], c[1], c[2]);
    this.audio.play(fill ? 'place' : 'dig', p, { rock: !fill && c[1] < this.gen.height(c[0], c[2]) - 3 });
    return true;
  }

  frame(dt) {
    this.renderer.info.reset();
    this.time += dt;
    shared.uTime.value = this.time;
    const inp = this.input, p = this.player, cam = this.camera;
    const playing = inp.locked || this.debug;

    // (not on the settings or disconnected screen: a panel would open over it, then take the mouse with it still up)
    this.menuEls ||= ['settings', 'disconnected'].map((id) => document.getElementById(id)).filter(Boolean);
    const menuUp = this.menuEls.some((e) => !e.classList.contains('hidden'));
    if (menuUp) for (const k of ['KeyM', 'KeyI', 'KeyH', 'Tab']) inp.pressedSet.delete(k);
    if (inp.pressed('KeyM')) { if (!this.hud.mapOpen) { this.toggleGuide(false); this.toggleCraft(false); this.toggleInventory(false); this.closeOverlays(); } this.hud.toggleMap(!this.hud.mapOpen); }
    if (inp.pressed('KeyI')) this.toggleInventory();
    if (inp.pressed('KeyH')) this.toggleGuide(); // the Helper: Mara's diary, field notes, quest log
    if (this.seedPicker.open) this.updateSeedPicker();
    else if (inp.pressed('KeyP') && playing && !this.ride && !this.dead) this.openSeedPicker(this.gardenTarget(true), true);
    if (inp.pressed('Tab')) this.toggleCraft();
    if (!this.seedPicker.open && !this.dead) { if (inp.pressed(EAT_KEY)) this.eat(); if (inp.pressed(DRINK_KEY)) this.drink(); }
    if (inp.pressed('KeyF') && !this.dead) this.bandage(); // first aid
    this.updateSurvival(dt);
    this.attackCool -= dt; this.thrust = Math.max(0, this.thrust - dt * 4);
    if (inp.pressed('KeyL') && !this.dead) this.camp.toggleTorch(); // a torch lights only at a burning fire
    this.camp.update(dt);
    this.raftHint = '';
    if (playing) this.updateRide(dt);
    this.vehicles.update(dt, this.time, this.ride && this.ride.seat === 0 ? this.ride.v : null);
    if (this.ride) p.pos.copy(this.vehicles.seatWorld(this.ride.v, this.ride.seat)).y -= 0.15;
    else if (p.onRaft && this.vehicles.list.has(p.onRaft.id) && !this.dead) this.rideAlong(p, p.onRaft); // standing on a raft that moves
    this.vehicles.remember();
    if (this.debug && inp.pressed('KeyN')) this.timeSkip = (this.timeSkip || 0) + 0.05;
    if (playing && !this.dead) p.update(dt, settings.sensitivity); else p.setCamera(dt);
    if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) { p.spawn(this.gen.spawnPoint()); p.setCamera(0); } // safety net
    const wasSwim = this.wasSwim;
    this.wasSwim = p.swimming;
    if (p.swimming && !wasSwim) this.audio.play('splash', p.pos);
    if (p.swimming && p.speed > 1) { this.strokeT = (this.strokeT || 0) + dt; if (this.strokeT > 0.9) { this.strokeT = 0; this.audio.play('stroke'); } }

    this.updateGroundWork();
    this.terrain.update(p.pos.x, p.pos.z);
    this.veg.update(p.pos.x, p.pos.z);
    this.garden.update(dt, p.pos.x, p.pos.z);
    const masts = this.vehicles.masts();
    p.colliders = this.landmarks.colliders.length || this.garden.colliders.length || this.build.propColliders.length || masts.length ? this.veg.colliders.concat(this.landmarks.colliders, this.garden.colliders, this.build.propColliders, masts) : this.veg.colliders;

    // sky, light, water, fog
    const phase = this.dayPhase();
    this.sky.update(phase, cam);
    const d = this.sky.dir;
    if (d.castShadow) { // keep the shadow area centred on the player
      const L = this.sky.state.lightDir;
      d.target.position.set(p.pos.x, p.pos.y, p.pos.z);
      d.position.set(p.pos.x + L.x * 150, p.pos.y + L.y * 150, p.pos.z + L.z * 150);
    }
    this.water.update(cam, this.sky);
    shared.uFolSun.value.copy(this.sky.state.lightDir); shared.uFolSunCol.value.copy(this.sky.dir.color).multiplyScalar(Math.min(this.sky.dir.intensity, 2.5) * 0.45);
    const under = p.underwater;
    this.sky.group.visible = !under;
    const fog = this.scene.fog;
    if (under) { // the mask lets you see much further
      const mask = this.inv.scuba > 0;
      fog.color.setRGB(0.02, 0.16, 0.2).multiplyScalar((0.4 + (1 - this.sky.state.night) * 0.6) * (mask ? 1.35 : 1)); fog.near = mask ? 4 : 0.5; fog.far = mask ? 62 : 30;
    }
    else { fog.color.copy(this.sky.state.fogColor); fog.near = 90; fog.far = this.sky.state.night > 0.5 ? 600 : 950; }
    this.renderer.setClearColor(fog.color);

    // hotbar
    if (!this.seedPicker.open) for (let i = 0; i < SLOTS.length; i++) {
      if (!inp.pressed(slotKey(i)) || this.bp.slotKey()) continue;
      if (SLOTS[i] === 'spear' && this.slot === i && !this.placing) this.cycleWeapon(); // 3 again: spear -> bow -> speargun
      else if (i === HAND && this.slot === i && !this.placing) this.toggleCraft(true); // 1 again: crafting
      else this.selectSlot(i);
    }
    if (inp.pressed('KeyJ')) this.quests.toggle();
    const dir = p.lookDir();
    const carrying = playing && this.bp.update(dt); // placing or carrying a raft: both hands full
    const building = (!!PIECES[SLOTS[this.slot]] || !!this.placing) && playing && !this.ride && !carrying;
    if (building) this.updateBuilding(dt, dir);
    else this.tool.show(null);
    if (building && !this.placing && groupOf(this.tool.type) !== SLOTS[this.slot] && SLOTS.includes(groupOf(this.tool.type))) this.selectSlot(SLOTS.indexOf(groupOf(this.tool.type)), true); // after a middle-click copy
    this.axePiece = null;
    if (SLOTS[this.slot] === 'hand' && playing && !this.ride && !this.dead && !carrying && !this.placing) this.updateHand(dt, dir);
    if (SLOTS[this.slot] === 'axe' && playing && !this.ride && !this.dead && !carrying && !this.placing) this.updateAxe(dt, dir);
    this.showAxeTarget();
    const rodSlot = SLOTS[this.slot] === 'rod' && playing && !this.placing && !this.dead && !carrying;
    this.fishing.update(dt, dir, rodSlot && this.inv.rod > 0);
    if (rodSlot && !(this.inv.rod > 0) && !this.ride) this.hud.setTargetHint('Craft a fishing rod (Tab): palm wood and fibre');
    if (SLOTS[this.slot] === 'spear' && playing && !this.dead && !carrying && !this.placing) this.updateSpear(dt, dir);
    this.updateMobs(dt);
    this.diving.update(dt);
    this.power.update(dt);
    this.quests.update(dt);
    this.drops.update(dt);
    this.flushCollapse(dt);

    this.swing = Math.max(0, this.swing - dt * 4);
    const s = Math.sin(this.swing * Math.PI);
    const walk = p.onGround ? Math.sin(p.bob) * Math.min(1, p.speed / 4) : 0;
    const hands = !p.swimming && !this.ride && !this.dead && !carrying;
    this.hammer.visible = hands && (!!PIECES[SLOTS[this.slot]] || !!this.placing);
    this.handMesh.visible = hands && SLOTS[this.slot] === 'hand' && !this.placing;
    this.axe.visible = hands && SLOTS[this.slot] === 'axe' && !this.placing;
    this.spear.visible = !this.dead && !this.ride && !carrying && SLOTS[this.slot] === 'spear' && !this.placing && this.weaponNow() === 'spear' && (this.inv.spear > 0 || this.inv.spearObs > 0);
    this.bow.setVisible(!this.dead && !this.ride && !carrying && SLOTS[this.slot] === 'spear' && !this.placing && this.weaponNow() === 'bow');
    const wl = { spear: 'Spear', bow: 'Bow', gun: 'Speargun' }[this.weaponNow()];
    if (wl !== this.wLabel) { this.wLabel = wl; this.hud.setSlotLabel(SLOTS.indexOf('spear'), wl); }
    this.spear.position.z = -0.55 - Math.sin(this.thrust * Math.PI) * 0.45;
    this.spearTip.material.color.setHex(this.inv.spearObs ? 0x2a2035 : 0x8a8d90);
    fireTick(this.time);
    this.updateTorches(dt);
    this.ambient.update(dt, p.pos, this.sky.state.night, p.underwater);
    this.veg.setNight(this.sky.state.night);
    this.spotT -= dt;
    if (this.spotT <= 0) { // notice rare plants nearby
      this.spotT = 0.5;
      for (const it of this.veg.nearItems) {
        if (!RARE[it.kind] || this.spotted.has(it.id)) continue;
        if (Math.hypot(it.x - p.pos.x, it.z - p.pos.z) < 9) { this.spotted.add(it.id); this.hud.toast(it.kind === 'rafflesia' ? 'You spot a Rafflesia!' : 'You spot an orchid on that tree!', 3); break; }
      }
    }
    this.landmarks.update(dt, this.time, this.sky.state.night);
    this.handMesh.position.z = -0.34 - s * 0.14; this.handMesh.rotation.set(0.25 - s * 0.35, 0.3, -0.2);
    this.hammer.rotation.set(-0.35 - s * 1.1, 0.2, -0.25);
    this.axe.rotation.set(-0.3 - s * 1.3, 0.3, -0.2 - s * 0.3);
    this.updateDebris(dt);
    if (this.notePickups() && this.inventory.open) this.inventory.render();
    { const f = this.bestFood(), d = this.body.bestDrink(); this.hud.setMeal(8, f ? ITEMS[f] : '', this.inv[f]); this.hud.setMeal(9, d ? ITEMS[d] : '', this.inv[d]); }
    this.craftRenderT = (this.craftRenderT || 0) - dt;
    if (this.craftMenu.open && (this.invChanged || this.craftRenderT <= 0)) { this.craftMenu.render(); this.craftRenderT = 0.5; } // launch spot / workbench distance change as you move
    this.invChanged = false;
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) { this.saveTimer = 10; this.saveNow(); }

    // network: our position 10x a second
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) { this.sendTimer = 0.1; this.sendState(); }
    this.avatars.update(dt);

    // HUD
    const isl = this.gen.islandAt(p.pos.x, p.pos.z);
    const name = isl ? isl.name : 'Open sea';
    if (name !== this.lastIsland) { if (this.lastIsland !== undefined) this.hud.toast(name, 2.5); this.lastIsland = name; }
    this.hud.setPlace(name);
    this.hud.setClock(clockText(phase));
    const qt = this.quests.target, head = ((-p.yaw * 180 / Math.PI) % 360 + 360) % 360;
    this.hud.setCompass(head, qt && !this.quests.hidden ? (Math.atan2(qt.x - p.pos.x, -(qt.z - p.pos.z)) * 180 / Math.PI + 360) % 360 : null);
    if (this.raftHint) this.hud.setTargetHint(this.raftHint);
    this.hud.update(dt);
    if (this.hud.mapOpen) {
      const others = [];
      for (const [id, a] of this.avatars.list) others.push({ x: a.pos.x, z: a.pos.z, name: a.name, color: SHIRT_CSS[hashString(a.name || 'Player') % SHIRT_CSS.length] });
      const qm = this.quests.mapMarker();
      if (qm) others.push(qm);
      this.hud.drawMap({ x: p.pos.x, z: p.pos.z, yaw: p.yaw }, others);
      this.hud.setPlayers([...this.net.peers.values()]);
    }

    // audio
    this.audio.setListener(cam);
    const gh = this.terrain.gridHeight(p.pos.x, p.pos.z);
    this.audio.setAmbient(Math.max(0, 1 - Math.abs(gh) / 10), p.pos.y, under, this.sky.state.night, gh > 2.5);
    let danger = false; // something that bites is close: the music steps aside
    for (const m of this.mobs.list.values()) if (MOB[m.type]?.dmg && Math.abs(m.pos.x - p.pos.x) < 28 && Math.abs(m.pos.z - p.pos.z) < 28) { danger = true; break; }
    this.music.update(dt, { night: this.sky.state.night, danger: danger || this.dead, under });

    if (this.post) this.post.render(dt, { time: this.time, water: under ? 1 : 0 });
    else this.renderer.render(this.scene, cam);
    inp.endFrame();
  }

  updateBuilding(dt, dir) {
    const inp = this.input, tool = this.tool, cam = this.camera;
    tool.handleKeys(inp, this.player.yaw);
    const plan = tool.aim(cam.position, dir, this.terrain, this.player.bodyPoints(), this.creative ? null : this.inv, this.player.pos);
    const target = plan.hitPiece && plan.hitPiece.p.distanceTo(cam.position) < 8 ? plan.hitPiece : null;
    tool.show(target);
    tool.cooldown -= dt;
    const shift = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    const damaged = target && target.h < target.maxH;
    const repairCost = damaged ? pieceCosts(target.t, target.l, target.m, target.r).map((c) => ({ res: c.res, n: Math.max(1, Math.ceil(c.n * (1 - target.h / target.maxH))) })) : null;
    if (inp.mousePressed[0] && shift && damaged) {
      const missing = !this.creative && repairCost.find((c) => this.inv[c.res] < c.n);
      if (missing) this.hud.toast(`Repair needs ${missing.n} ${ITEMS[missing.res].toLowerCase()}`, 1.5);
      else {
        if (!this.creative) { for (const c of repairCost) this.inv[c.res] -= c.n; this.invChanged = true; }
        this.net.sendBuild({ op: 'repair', id: target.id, h: target.maxH }); this.swing = 1; this.audio.play('build', target.p.clone());
      }
    } else if (inp.mousePressed[0] && tool.cooldown <= 0) {
      if (plan.valid && plan.cut) { // a window or doorway cut into a wall that's already there
        this.net.sendBuild({ op: 'swap', id: plan.cut, to: plan.t });
        for (const ex of tool.extraRecords(plan.cut)) this.net.sendBuild({ op: 'add', pc: ex }); // the doorway's door
        tool.remember(); tool.cooldown = 0.2; this.swing = 1;
        this.quests.count('build', plan.t);
      } else if (plan.valid && plan.hang) { // a new door in a doorway that lost its own
        for (const ex of tool.extraRecords(plan.hang)) this.net.sendBuild({ op: 'add', pc: ex });
        if (!this.creative) { for (const c of plan.costs) this.inv[c.res] -= c.n; this.invChanged = true; }
        tool.cooldown = 0.6; this.swing = 1; // (long enough for it to come back from the server: no second door)
      } else if (plan.valid) {
        const rec = tool.newRecord();
        this.net.sendBuild({ op: 'add', pc: rec });
        for (const ex of tool.extraRecords(rec.id)) this.net.sendBuild({ op: 'add', pc: ex }); // a doorway's door
        tool.remember(); // the material and the piece picked on this slot, for next time
        if (!this.creative) { for (const c of plan.costs) this.inv[c.res] -= c.n; this.invChanged = true; }
        tool.cooldown = 0.12; this.swing = 1;
        if (plan.blueprint) this.hud.toast('Blueprint down: look at it and hold E to add materials', 3.5);
        else this.quests.count('build', plan.t);
        // cable keeps coming while you have some (lay a run length by length); everything else is placed once
        if (this.placing && !(PIECES[this.placing].repeat && pieceCosts(this.placing, 1, 'wood').every((c) => this.inv[c.res] >= c.n))) { this.placing = null; this.selectSlotForce(this.slot); }
      } else this.hud.toast(plan.why, 1.2);
    }
    if (inp.mousePressed[1] && target) tool.copyFrom(target);
    this.hud.setBuildInfo(tool.describe(), plan.valid ? '' : plan.why, tool.keysHelp());
    const g = groupOf(tool.type);
    if (g && !this.placing && this.slotLabels?.[g] !== tool.type) { (this.slotLabels ||= {})[g] = tool.type; this.hud.setSlotLabel(SLOTS.indexOf(g), PIECES[tool.type].name); }
    const hp = target ? ` (${Math.ceil(target.h)}/${target.maxH})` : '';
    this.hud.setTargetHint(this.placing ? '' : target ? `${PIECES[target.t].name}${hp}  ·  Left click: build  ·  Axe (${SLOTS.indexOf('axe') + 1}): break it${damaged ? `  ·  Shift+click: repair (${repairCost.map((c) => `${c.n} ${ITEMS[c.res].toLowerCase()}`).join(', ')})` : ''}  ·  Middle click: copy` : 'Left click: build');
  }

  updateSpear(dt, dir) {
    const w = this.weaponNow();
    if (w === 'gun') { this.diving.updateGun(dt, dir); return; }
    if (w === 'bow') { this.bow.update(dt, dir); return; }
    const has = this.inv.spear > 0 || this.inv.spearObs > 0;
    const m = has && this.mobs.pick(this.camera.position, dir, 2.9);
    this.hud.setTargetHint(!has ? 'Craft a spear first (Tab)' : m ? this.mobHint(m) : 'Spear: conch maidens (strike while they sing), crabs, fish (in shallow water)');
    if (has && this.input.mouseDown[0]) this.attack(dir, 'spear');
  }
  updateAxe(dt, dir) {
    const cam = this.camera, inp = this.input;
    const mob = this.mobs.pick(cam.position, dir, 2.3);
    if (mob) { this.hud.setTargetHint(this.mobHint(mob)); if (inp.mouseDown[0]) this.attack(dir, 'axe'); return; }
    const hit = this.veg.pick(cam.position, dir, 3.4);
    const ground = this.terrain.raycast(cam.position, dir, 3.4);
    let target = hit && GATHER[hit.item.kind] && (!ground || hit.distance < ground.distance + 0.3) ? hit.item : null; // (the dive locker is E only)
    this.axeCooldown = (this.axeCooldown || 0) - dt;
    // a building piece in front of everything else: the axe breaks it, and it drops what it was made of
    const ph = this.build.raycast(cam.position, dir, 3.4);
    // (a floor on bumpy ground has the ground poking through it: ground right at the piece still counts as the piece)
    if (ph && (!target || ph.distance < hit.distance) && (!ground || ph.distance <= ground.distance + 0.05 || (ph.distance - ground.distance < 1.5 && this.build.nearBox(ph.piece, ground.point, 0.25, 0.8)))) {
      const pc = ph.piece, dmg = this.inv.ironAxe ? 60 : 35, left = Math.ceil(pc.h / dmg);
      this.axePiece = pc;
      if (pc.rec.bp) this.hud.setTargetHint(`Left click: take down the ${PIECES[pc.t].name.toLowerCase()} blueprint (you get back what's in it)`);
      else this.hud.setTargetHint(`Left click: break the ${PIECES[pc.t].name.toLowerCase()} (${Math.ceil(pc.h)}/${pc.maxH}, ${left} more hit${left > 1 ? 's' : ''})  ·  it drops what it's made of`);
      if (inp.mouseDown[0] && this.axeCooldown <= 0) {
        this.axeCooldown = 0.5; this.swing = 1;
        this.audio.play(pc.m === 'stone' || pc.m === 'metal' ? 'dig' : 'chop', ph.point.clone(), { rock: pc.m === 'stone' });
        this.net.sendBuild({ op: 'hit', id: pc.id, dmg });
      }
      return;
    }
    if (target) this.gather(target, dt);
    else this.hud.setTargetHint('Axe: chop trees, break rocks and ore, cut bushes, open crates, take down what you built');
  }
  // Left click on something that grows or lies about: one hit of the axe, or the hand picking it.
  gather(target, dt, byHand = false) {
    const inp = this.input, gate = this.storyGate(target);
    if (gate) {
      this.hud.setTargetHint(gate.hint);
      if (inp.mousePressed[0] && this.axeCooldown <= 0) { this.axeCooldown = 0.45; this.swing = 1; gate.act?.(); }
      return;
    }
    const g = GATHER[target.kind], done = this.hits.get(target.id) || 0;
    const need = this.inv.ironAxe && !byHand ? Math.ceil(g.hits / 2) : g.hits;
    this.hud.setTargetHint(`Left click: ${byHand && g.verb === 'cut' ? 'pick' : g.verb || 'chop'} ${g.name}${need > 1 ? ` (${done}/${need})` : ''}`);
    if (!inp.mouseDown[0] || this.axeCooldown > 0) return;
    this.axeCooldown = 0.45; this.swing = 1;
    const rocky = target.kind === 'rock' || target.kind === 'ore' || target.kind === 'obsidian';
    this.audio.play(rocky ? 'dig' : byHand || target.kind === 'drift' || target.kind === 'crate' ? 'unbuild' : 'chop', new THREE.Vector3(target.x, target.y + 1, target.z), { rock: rocky });
    const n = done + 1;
    if (n >= need) { this.hits.delete(target.id); this.net.sendGather(target.id); }
    else this.hits.set(target.id, n);
  }
  // The hand: picks up whatever needs no axe, and otherwise does what E does with what you look at.
  updateHand(dt, dir) {
    const cam = this.camera, inp = this.input, reach = 3.4;
    this.axeCooldown = (this.axeCooldown || 0) - dt;
    const hit = this.veg.pick(cam.position, dir, reach), ground = this.terrain.raycast(cam.position, dir, reach), ph = this.build.raycast(cam.position, dir, reach);
    const it = hit && GATHER[hit.item.kind] && (!ground || hit.distance < ground.distance + 0.3) && (!ph || hit.distance < ph.distance) ? hit.item : null;
    if (it && GATHER[it.kind].hits === 1) { this.gather(it, dt, true); const h = this.diving.hint(); this.raftHint = h.startsWith('E: ') ? `Left click or ${h}` : ''; return; } // (a box or a sunken chest says more)
    if (this.raftHint.startsWith('E: ')) this.raftHint = `Left click or ${this.raftHint}`;
    if (inp.mousePressed[0] && !this.seedPicker.open && this.axeCooldown <= 0) {
      this.axeCooldown = 0.3; this.swing = 1;
      if (this.useThing()) { if (this.bp.held) this.bp.held.click = true; } // (a blueprint: keep the button down to keep adding)
      else if (it) this.hud.toast(`You need the axe for that (${AXE + 1})`, 1.5);
    }
    this.hud.setTargetHint(it ? `${it.kind === 'palm' ? 'A palm' : `${GATHER[it.kind].name[0].toUpperCase()}${GATHER[it.kind].name.slice(1)}`}: ${it.kind === 'palm' ? 'chop it' : `${GATHER[it.kind].verb || 'chop'} it`} with the axe (${AXE + 1})` : 'Hand: pick things up, open and use them  ·  1 or Tab: crafting');
  }
  // ----- helpers for the speargun and the quest trail -----
  slotName() { return this.placing ? this.placing : SLOTS[this.slot]; }
  mobDef(m) { return MOB[m.type]; }
  mobName(m) { return MOB[m.type].name; }
  quiet() { return !(this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight')); } // not sprinting: fish let you nearer
  hitMob(m, dmg) {
    if ((m.type === 'crawler' || m.type === 'brute') && this.ending?.e === 'accord') return;
    this.audio.play('hit', m.pos.clone());
    if (this.net.isHost) this.hostHit(m.id, dmg, this.net.id);
    else { this.net.send({ t: 'hit', id: m.id, dmg }, 'host'); m.flash = 1; }
  }
  // Slot 3: the weapons you own, in turn.
  weapons() { return [(this.inv.spear > 0 || this.inv.spearObs > 0) && 'spear', this.inv.bow > 0 && 'bow', this.inv.speargun > 0 && 'gun'].filter(Boolean); }
  weaponNow() { const w = this.weapons(); return w.includes(this.weapon) ? this.weapon : w[0] || 'spear'; }
  cycleWeapon() {
    const w = this.weapons();
    if (w.length < 2) { if (!w.length) this.hud.toast('No weapon yet: craft a spear or a bow (Tab)', 2); return; }
    this.weapon = w[(w.indexOf(this.weaponNow()) + 1) % w.length];
    const name = { spear: 'Spear', bow: 'Bow', gun: 'Speargun' }[this.weapon];
    this.hud.setSlotLabel(SLOTS.indexOf('spear'), name);
    this.hud.toast(`${name}${this.weapon === 'bow' ? ` (${this.inv.arrow || 0} arrows)` : this.weapon === 'gun' ? ` (${this.inv.bolt || 0} bolts)` : ''}  ·  3: next weapon`, 1.5);
  }
  // An outline round the piece the axe would hit.
  showAxeTarget() {
    if (!this.axeBox) {
      this.axeBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.85, depthTest: false }));
      this.axeBox.matrixAutoUpdate = false; this.axeBox.renderOrder = 4; this.scene.add(this.axeBox);
    }
    const pc = this.axePiece && this.build.pieces.get(this.axePiece.id);
    this.axeBox.visible = !!pc;
    if (!pc) return;
    const b = pc.box, c = b.min.clone().add(b.max).multiplyScalar(0.5), sz = b.max.clone().sub(b.min).addScalar(0.04);
    this.axeBox.matrix.compose(c.applyQuaternion(pc.q).add(pc.p), pc.q, sz);
  }
  mobHint(m) {
    const name = MOB[m.type].name;
    if ((m.type === 'crawler' || m.type === 'brute') && this.ending?.e === 'accord') return `A ${name}, a friend now`;
    if (m.type === 'crawler' || m.type === 'brute') return m.closed > 0 ? `The ${name} is shut in her shell: wait for her to open` : m.wind > 0 ? `Left click: strike now, while she sings!` : `Left click: hit the ${name} (hardest while she sings)`;
    return `Left click: attack the ${name}`;
  }
  // ----- the story -----
  // A story plant that can't be picked right now: what to show, and what a click does instead.
  storyGate(it) {
    if (it.kind === 'rafflesia' && !rafflesiaBlooming(it.id, Math.floor(this.net.now() / 1000 / DAY_LENGTH + 0.05)))
      return { hint: 'A Rafflesia, still a closed bud. Each one opens for one day in three: come back tomorrow, or find one in bloom.' };
    if (it.kind === 'moonflower' && this.veg.looks(it) === 'moonbud') return { hint: 'A moonflower, closed tight. It opens only after dark.' };
    if (it.kind === 'brighamia') {
      const at = this.story.pol[it.id];
      if (!at) return { hint: 'Brighamia. Its moth is extinct, so nothing pollinates it now.  ·  Left click: pollinate it by hand', act: () => {
        this.story.pol[it.id] = this.net.now(); this.saveNow(true); this.audio.play('page');
        this.hud.toast('You brush pollen from flower to flower, as Mara did. Come back in about half a day for the seed pod.', 5);
      } };
      const left = at + POLLINATE_MS - this.net.now();
      if (left > 0) return { hint: `Brighamia, pollinated by you. The seed pod is swelling: ready in ${Math.ceil(left / 60000)} min` };
    }
    return null;
  }
  specimenCount() { let n = 0; for (const k of SPECIMEN_ITEMS) if (this.inv[k] > 0) n++; return n; }
  onFound(sp) {
    const first = !this.story.found.includes(sp.id);
    if (first) this.story.found.push(sp.id);
    else { this.story.found = this.story.found.filter((x) => x !== sp.id); this.story.found.push(sp.id); } // most recent last
    const n = this.specimenCount();
    this.audio.play('page');
    this.hud.toast(first ? `${sp.name}! A new page in Mara's diary (H): ${n} of 6 found. The sea-folk will smell it on you tonight.` : `${sp.name}: back in your pack (${n} of 6).`, 6);
    this.saveNow(true);
  }
  // Brewing: all six over a fire, then the choice (for the whole world).
  brew() {
    if (this.ending) { this.hud.toast(`The draught has already been brewed: ${ENDINGS[this.ending.e].name}.`, 3); return; }
    const el = document.getElementById('ending');
    el.innerHTML = `<div class="end-card"><h2>The draught is ready</h2><p>All six are in the pot: the Rafflesia, the ghost orchid, the silversword, the Brighamia, the moonflower and Middlemist's Red. Mara's diary says it can end the quarrel with the sea one way or the other. This decides it for everyone on these islands.</p>
      <div class="end-choices">${Object.entries(ENDINGS).map(([k, e]) => `<button data-end="${k}"><b>${e.name}</b><span>${e.choose}</span></button>`).join('')}</div>
      <button class="end-later" data-end="">Not yet</button></div>`;
    el.classList.remove('hidden');
    if (this.craftMenu.open) { this.craftMenu.show(false); this.onCraftToggle?.(false); } // closed without grabbing the mouse: the choice needs it
    document.exitPointerLock?.();
    this.endingOpen = true;
    el.onclick = (ev) => {
      const b = ev.target.closest('[data-end]');
      if (!b) return;
      el.classList.add('hidden'); this.endingOpen = false;
      if (!this.debug) this.input.requestLock();
      const choice = b.dataset.end;
      if (!choice || this.ending) return;
      for (const k of SPECIMEN_ITEMS) this.inv[k] = Math.max(0, this.inv[k] - 1);
      this.invChanged = true;
      this.audio.play('brew');
      this.net.sendBrew(choice);
    };
  }
  // The ending arrives (from us, a friend, or when joining a world where it's already decided).
  setEnding(e, announce, from) {
    if (!e || !ENDINGS[e.e] || (this.ending && this.ending.e === e.e)) return;
    this.ending = e;
    this.mobs.mode = e.e;
    this.ambient.bane = e.e === 'bane';
    if (e.e === 'bane') for (const m of [...this.mobs.list.values()]) if (m.type === 'crawler' || m.type === 'brute') this.mobs.kill(m.id); // they sink away
    if (announce) {
      const who = from === this.net.id ? 'You' : e.by || 'Someone';
      this.hud.toast(`${who} brewed the draught: ${ENDINGS[e.e].name}. ${e.e === 'accord' ? 'The sea-folk are your friends now.' : 'The sea-folk have left the islands.'} (I: the last page of the diary)`, 9);
      this.audio.play(e.e === 'accord' ? 'sing' : 'horn', null, { friend: true });
    }
  }

  // ----- gardening -----
  // What the player is looking at for gardening: a plant, a free spot on a garden bed, or (forGround) open ground.
  gardenTarget(forGround = false) {
    const cam = this.camera.position, dir = this.player.lookDir(), far = 3.6;
    const ph = this.garden.pick(cam, dir, far), bh = this.build.raycast(cam, dir, far);
    const th = forGround ? this.terrain.raycast(cam, dir, far) : null;
    const best = [ph && { d: ph.distance, plant: ph.plant }, bh && { d: bh.distance, bh }, th && { d: th.distance, th }].filter(Boolean).sort((a, b) => a.d - b.d)[0];
    if (!best) return null;
    if (best.plant) return { plant: best.plant };
    if (best.bh) {
      const pc = best.bh.piece;
      if (pc.t !== 'garden') return null;
      const s = this.garden.nearestSlot(pc, best.bh.point), taken = this.garden.slotTaken(pc.id, s);
      return taken ? { plant: taken } : { bed: pc, s, pos: this.garden.slotPos(pc, s) };
    }
    return { ground: true, pos: best.th.point.clone(), normalY: best.th.normal.y };
  }
  hostTrees() { return this.veg.nearItems.filter((it) => it.kind === 'jungle').map((it) => ({ x: it.x, z: it.z })).concat(this.garden.grownTrees('jungle')); }
  gardenHint() {
    const t = this.gardenTarget();
    if (!t) return '';
    if (t.bed) return 'Garden bed  ·  E: plant something here';
    const pl = t.plant, c = CROPS[pl.k];
    if (this.garden.ripe(pl)) return `E: ${c.tree ? 'fell' : 'harvest'} the ${c.name.toLowerCase()} (${Object.entries(c.give).map(([k, n]) => `${n} ${ITEMS[k].toLowerCase()}`).join(', ')})`;
    return `${c.name}: ${Math.floor(this.garden.frac(pl) * 100)}% grown, ${this.garden.minutesLeft(pl)} min to go  ·  Shift+E: dig it up`;
  }
  // E (Shift+E) on garden things. Returns true if it did something.
  gardenUse(shift) {
    const t = this.gardenTarget();
    if (!t) return false;
    if (t.bed) { this.openSeedPicker(t); return true; }
    const pl = t.plant;
    if (shift) { this.net.sendPlant({ op: 'del', id: pl.id, r: 1 }); return true; }
    if (!this.garden.ripe(pl)) { this.hud.toast(`Not ready yet: ${this.garden.minutesLeft(pl)} min to go`, 1.5); return true; }
    this.net.sendPlant({ op: 'reap', id: pl.id }); this.swing = 1;
    return true;
  }
  openSeedPicker(spot, viaP = false) {
    if (!spot || spot.plant) { if (viaP) this.hud.toast(spot?.plant ? 'Something is already growing there' : 'Look at the ground or a garden bed to plant', 1.8); return; }
    const trees = CROPS.rafflesia && this.inv.rafflesia ? this.hostTrees() : [];
    const opts = CROP_KEYS.filter((k) => this.inv[CROPS[k].seed] > 0 || this.creative).map((k) => {
      const c = CROPS[k];
      return { k, why: this.garden.canPlant(k, spot, trees), label: `${ITEMS[c.seed]}${this.creative ? '' : ` ×${this.inv[c.seed]}`} → ${c.name} <span class="sp-dim">${c.grow} min${c.perennial ? ', fruits again' : ''}</span>` };
    }).sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0)).slice(0, 9);
    this.pickSpot = spot; this.pickFrom = this.player.pos.clone();
    this.seedPicker.show(opts, spot.bed ? 'Plant in the garden bed' : 'Plant in the ground');
  }
  updateSeedPicker() {
    const inp = this.input;
    if (this.player.pos.distanceTo(this.pickFrom) > 3 || this.dead || (!inp.locked && !this.debug)) { this.seedPicker.hide(); return; }
    if (inp.pressed('Escape') || inp.pressed('KeyP')) { this.seedPicker.hide(); return; }
    for (let i = 0; i < 9; i++) {
      if (!inp.pressed(`Digit${i + 1}`)) continue;
      const o = this.seedPicker.options[i];
      if (!o) return;
      if (o.why) { this.hud.toast(o.why, 2.2); return; }
      this.plant(o.k, this.pickSpot);
      this.seedPicker.hide();
      return;
    }
  }
  plant(k, spot) {
    const c = CROPS[k];
    if (!this.creative) { if (this.inv[c.seed] < 1) return; this.inv[c.seed]--; this.invChanged = true; }
    const id = Array.from({ length: 10 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
    const pl = { id, k, p: [+spot.pos.x.toFixed(3), +spot.pos.y.toFixed(3), +spot.pos.z.toFixed(3)] };
    if (spot.bed) { pl.b = spot.bed.id; pl.s = spot.s; }
    this.net.sendPlant({ op: 'add', pl });
    this.swing = 1;
    this.hud.toast(`Planted: ${c.name.toLowerCase()} (ready in ${c.grow} min)`, 2);
  }
  onPlant(m, initial, from) {
    const g = this.garden, net = this.net;
    if (net.offline) { // no server: apply its rules here
      if (m.op === 'add') m.pl = { ...m.pl, at: net.now() };
      if (m.op === 'reap') {
        const pl = g.plants.get(m.id);
        if (!pl || !g.ripe(pl)) return;
        if (CROPS[pl.k].perennial) m.at = net.now() - growMs(pl.k) * 0.5; else m.del = 1;
      }
    }
    if (m.op === 'add' && m.pl) {
      const pl = g.add(m.pl);
      if (pl && !initial && from === net.id) this.quests.count('plant', pl.k);
      if (pl && !initial && pl.p.distanceTo(this.camera.position) < 30) this.audio.play('place', pl.p.clone());
    } else if (m.op === 'reap') {
      const pl = g.plants.get(m.id);
      if (!pl) return;
      const c = CROPS[pl.k];
      if (m.del) {
        g.remove(m.id);
        if (pl.p.distanceTo(this.camera.position) < 120) this.spawnGatherDebris({ kind: pl.k, x: pl.p.x, y: pl.p.y + (pl.b ? 0.11 : 0.03), z: pl.p.z, s: 1, rot: pl.rot });
      } else g.setAt(m.id, m.at);
      if (pl.p.distanceTo(this.camera.position) < 30) this.audio.play(c.tree ? 'chop' : 'unbuild', pl.p.clone());
      if (from === net.id) {
        for (const [k, n] of Object.entries(c.give)) this.inv[k] += n;
        this.invChanged = true; // (what you got shows above the hotbar)
      }
    } else if (m.op === 'del') {
      const pl = g.remove(m.id);
      if (pl && from === net.id && m.r) { this.inv[CROPS[pl.k].seed]++; this.invChanged = true; this.hud.toast(`Dug up: ${ITEMS[CROPS[pl.k].seed].toLowerCase()} back`, 1.5); }
    }
  }
  // Opening the book or crafting closes the chest and the brewing choice, and stops lighting a fire (they'd sit
  // underneath otherwise, with the fire still taking A/D/Space).
  closeOverlays() {
    if (this.camp.chestId) { this.camp.chestId = null; this.camp.chestEl.classList.add('hidden'); }
    if (this.camp.fg) this.camp.endFireGame(false);
    if (this.endingOpen) { document.getElementById('ending').classList.add('hidden'); this.endingOpen = false; }
    if (this.hud.mapOpen) this.hud.toggleMap(false);
    if (this.inventory?.open) this.inventory.show(false); // (whatever opens next takes the mouse)
  }
  // I: the inventory. Opening it closes the book, crafting and the other panels; closing it takes the mouse back.
  toggleInventory(v = !this.inventory.open) {
    if (v === this.inventory.open) return;
    if (v) {
      this.closeOverlays();
      if (this.guide.open) this.guide.show(false);
      if (this.craftMenu.open) this.craftMenu.show(false);
      if (this.seedPicker.open) this.seedPicker.hide();
    }
    this.inventory.show(v);
    if (v) document.exitPointerLock?.(); else if (!this.debug) this.input.requestLock();
    this.onCraftToggle?.(v);
  }
  // What you pick up shows for a moment above the hotbar (gathering, drops, loot, traps, the chest...). Only gains;
  // the first look (and loading a save) just takes note.
  notePickups() {
    const seen = this.invSeen;
    if (!seen || this.invReset) { this.invSeen = { ...this.inv }; this.invReset = false; return true; }
    let changed = false;
    for (const k in this.inv) {
      const n = this.inv[k], d = n - (seen[k] || 0);
      if (!d) continue;
      changed = true; seen[k] = n;
      if (d > 0 && ITEMS[k] && n < 9000) this.hud.pickup(k, ITEMS[k], d, n);
    }
    return changed; // (every frame, so a change made without invChanged still counts)
  }
  toggleGuide(v = !this.guide.open) {
    if (v === this.guide.open) return;
    if (v) this.closeOverlays();
    if (v && !this.story.read) { this.story.read = true; this.saveNow(true); }
    if (v && this.craftMenu.open) this.toggleCraft(false);
    this.guide.show(v);
    if (v) document.exitPointerLock?.(); else if (!this.debug) this.input.requestLock();
    this.onCraftToggle?.(v);
  }

  sendState() {
    const p = this.player;
    this.net.send({ t: 'p', p: [+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2)], y: +p.yaw.toFixed(3), s: this.ride ? 2 : p.swimming ? 1 : 0, l: this.torchOn ? 1 : 0, d: this.dead ? 1 : 0, k: this.specimenCount(), q: this.quiet() ? 1 : 0, sc: this.inv.scuba > 0 ? 1 : 0 });
  }
  // Our torch, and lights for the nearest friends carrying lit torches.
  updateTorches(dt) {
    const on = this.torchOn && this.inv.torch > 0;
    this.torch.visible = on && !this.player.swimming;
    const flick = 1 + Math.sin(this.time * 17) * 0.06 + Math.sin(this.time * 7.3) * 0.08;
    const L0 = this.lights[0];
    // Fire light matters at night; by day it would only bleach the sand around it white (and bloom), so it's faint.
    const dim = 0.12 + 0.88 * this.sky.state.night;
    L0.intensity = on && !this.player.underwater ? 10 * flick * dim : 0;
    if (on) L0.position.set(-0.5, 0.6, 0.1).applyMatrix4(this.camera.matrixWorld); // above the shoulder, so your hands aren't blown out
    // the other lights go to the nearest friends' torches and campfires
    const src = [];
    for (const a of this.avatars.list.values()) if (a.torch && a.root.visible) src.push({ x: a.pos.x, y: a.pos.y + 1.9, z: a.pos.z, i: 10 });
    for (const f of this.camp.litFires()) src.push({ x: f.pos.x, y: f.pos.y + 1.4, z: f.pos.z, i: 11 }); // high enough not to burn the ground under it white
    const me = this.player.pos;
    src.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    for (let i = 1; i < this.lights.length; i++) {
      const sl = src[i - 1], l = this.lights[i];
      if (sl) { l.position.set(sl.x, sl.y, sl.z); l.intensity = sl.i * flick * dim; } else l.intensity = 0;
    }
  }

  stats() {
    const i = this.renderer.info;
    return { calls: i.render.calls, tris: i.render.triangles, chunks: this.terrain.chunks.size, pending: this.terrain.pendingCount, edits: this.terrain.edits.size, pieces: this.build.pieces.size };
  }

  dispose() {
    this.running = false;
    this.music?.dispose();
    removeEventListener('resize', this.onResize);
    this.terrain?.dispose(); // (any of these can be missing if starting up failed)
    this.build?.dispose();
    this.post?.dispose();
    this.renderer?.dispose();
  }
}

export { RADIUS, HEIGHT, SEA, HARD };
