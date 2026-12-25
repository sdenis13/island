// Cloudflare Worker: serves the game files and runs one Durable Object per world code.
// The World object relays player messages and is the authority for terrain edits:
// it orders them, stores them in its SQLite storage, and sends the saved world to anyone who joins.
import { DurableObject } from 'cloudflare:workers';
import { msAhead, SLEEP_HOURS } from '../src/clock.js';

const MAX_PLAYERS = 6;
const CHUNK = 32;            // must match src/gen.js
const WORLD_HALF = 768;
const Y_MIN = -32, Y_MAX = 72;
const MAX_EDITS_PER_MSG = 64; // samples (x,y,z,v) per edit message
const SEND_BATCH = 4000;      // samples per 'edits' message when sending the saved world
const PIECE_TYPES = ['plank', 'beam', 'pole', 'floor', 'wall', 'triangle', 'bench', 'campfire', 'bed', 'door', 'spikes', 'firetrap', 'garden', 'chest', 'fishtrap', 'birdtrap', 'compost', 'windmill', 'cable', 'battery', 'compressor', 'lamp', 'stairs', 'doorway', 'window', 'halfwall', 'roof']; // must match src/pieces.js
const PIECE_MATS = ['wood', 'drift', 'dark', 'stone', 'metal'];
const MAT_HP = { wood: 120, drift: 80, dark: 180, stone: 300, metal: 500 };   // must match src/pieces.js
const TYPE_HP = { spikes: 150, firetrap: 250 };
const pieceMax = (pc) => TYPE_HP[pc.t] ?? MAT_HP[pc.m] ?? 100;
const MAX_PIECES = 30000;
const PIECE_BATCH = 400;
const REGROW_MS = 45 * 60 * 1000;   // must match src/vegetation.js
const RESOURCES = ['palm', 'hard', 'drift', 'stone', 'soil', 'fiber', 'rope', 'iron', 'cloth', 'resin', 'obsidian',
  'torch', 'raft', 'sailraft', 'ironAxe', 'ironShovel', 'spear', 'spearObs', 'bandage',
  'coconut', 'fishRaw', 'fishCooked', 'crabRaw', 'crabCooked', 'banana', 'rafflesia', 'orchid',
  'seedTree', 'propagule', 'cutting', 'sucker', 'hibiscus', 'frangipani', 'wildflower', 'morningglory', 'fern', 'mushroom', 'berries', 'tea', 'salve',
  'specRafflesia', 'specGhost', 'specSilver', 'specBrighamia', 'specMoon', 'specCamellia',
  'rod', 'birdRaw', 'birdCooked', 'feather', 'meatRaw', 'meatCooked', 'leaves', 'compost',
  'scuba', 'speargun', 'bolt', 'copper', 'parts', 'cable', 'tinned', 'bow', 'arrow', 'cocoShell', 'freshwater']; // must match src/crafting.js
// Traps: how often they catch something and how much they hold, and what. Must match src/camp.js.
const TRAPS = { fishtrap: { every: 4 * 60000, cap: 3, item: 'fishRaw' }, birdtrap: { every: 6 * 60000, cap: 1, item: 'birdRaw' } };
const AWAY_MS = 20000;   // a player we haven't heard from for this long (a tab in the background) doesn't keep the others from sleeping
const FIRE_MAX_MS = 16 * 60000;   // a campfire holds at most this much fuel. Must match src/camp.js.
const CHEST_KINDS = 40, CHEST_MAX = 9999;
// Compost heap: 3 leaves rot into 1 compost every 2 minutes; holds 30 leaves and 20 compost. Must match src/camp.js.
const COMPOST = { leaves: 3, every: 2 * 60000, maxLeaves: 30, maxReady: 20 };
// Bring a heap up to date: how much has rotted since we last looked.
function settleCompost(pc, now) { // (pc.q is the piece's rotation: the heap keeps lv = leaves, cp = compost ready)
  pc.lv = pc.lv || 0; pc.cp = pc.cp || 0;
  if (pc.lv >= COMPOST.leaves && pc.cp < COMPOST.maxReady) {
    const made = Math.min(Math.floor(pc.lv / COMPOST.leaves), Math.floor((now - (pc.c ?? now)) / COMPOST.every), COMPOST.maxReady - pc.cp);
    pc.cp += made; pc.lv -= made * COMPOST.leaves; pc.c = (pc.c ?? now) + made * COMPOST.every;
  }
  if (pc.lv < COMPOST.leaves || pc.cp >= COMPOST.maxReady) pc.c = now; // nothing rotting: the clock starts when leaves go in
}
// Electricity: a battery stores up to this much charge (units). Must match src/power.js.
const BATTERY_CAP = 200;
const TANK_MAX = 180; // seconds of air in a full dive tank. Must match src/diving.js.
const QUEST_STEPS = 40; // more than there are steps (src/quests.js): the trail ends there
const SPECIES_IDS = ['rafflesia', 'ghost', 'silver', 'brighamia', 'moon', 'camellia']; // must match src/story.js
// Gardening: minutes to ripen, which plants fruit again after harvest, which can go straight into the ground. Must match src/garden.js.
const CROP_GROW = { palm: 20, jungle: 30, mangrove: 25, banana: 12, bush: 8, rafflesia: 40, hibiscus: 6, frangipani: 6, fern: 5, mushroom: 6, wildflower: 4, morningglory: 5, orchid: 20 };
const CROP_PERENNIAL = { banana: 1, bush: 1, hibiscus: 1, frangipani: 1, fern: 1, orchid: 1 };
const CROP_GROUND = { palm: 1, jungle: 1, mangrove: 1, banana: 1, bush: 1, rafflesia: 1 };
const MAX_PLANTS = 5000;
const MAX_VEHICLES = 40;
// Blueprints: what a raft or a machine takes before it's finished. Must match src/vehicles.js (RAFT_COST) and src/pieces.js (craft, BLUEPRINTS).
const RAFT_COST = { raft: { palm: 3, rope: 4 }, sail: { palm: 3, rope: 6, hard: 2, cloth: 3 } };
const raftCost = (v) => RAFT_COST[v.sail || v.up ? 'sail' : 'raft'];
const PIECE_COST = {
  windmill: { hard: 6, iron: 4, cloth: 3, parts: 2, copper: 2 }, battery: { iron: 3, copper: 2, resin: 2, parts: 1 },
  compressor: { iron: 6, copper: 3, parts: 3, rope: 1 }, lamp: { iron: 1, copper: 1, resin: 1 },
};
// Put up to n of item k into a blueprint. Returns how many it took; rec.bp goes once everything is in.
function feedBlueprint(rec, cost, k, n) {
  if (!rec.bp || !Object.hasOwn(cost, k)) return 0;
  const take = Math.max(0, Math.min(n, cost[k] - (rec.bp[k] || 0)));
  if (take) rec.bp[k] = (rec.bp[k] || 0) + take;
  if (Object.entries(cost).every(([r, c]) => (rec.bp[r] || 0) >= c)) delete rec.bp;
  return take;
}
// Things lying on the ground (dropped by broken pieces, felled trees, killed animals): anyone can pick them up.
const DROP_MS = 30 * 60 * 1000, MAX_DROPS = 1500, DROP_KINDS = 12, DROP_MAX = 500;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/world\/([A-Z0-9]{4,8})$/);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const stub = env.WORLDS.get(env.WORLDS.idFromName(m[1]));
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

const chunkKey = (x, z) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;

// Bump this to wipe every world: each one is emptied (building, players, plants, edits, everything) the first time
// it's opened afterwards. 2: December 2026, a fresh start for the body/shelter update.
const WORLD_EPOCH = '2';
export class World extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (key TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS pieces (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS cut (id TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS vehicles (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS plants (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS drops (id TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)');
    let epoch = null;
    for (const row of this.sql.exec("SELECT v FROM meta WHERE k = 'epoch'")) epoch = row.v;
    if (epoch !== WORLD_EPOCH) { // a world from before the last wipe (or a brand-new one): start it empty
      for (const t of ['chunks', 'meta', 'pieces', 'players', 'cut', 'vehicles', 'plants', 'drops']) this.sql.exec(`DELETE FROM ${t}`);
      this.sql.exec("INSERT INTO meta (k, v) VALUES ('epoch', ?)", WORLD_EPOCH);
    }
    this.plants = null; // id -> plant record, loaded on first use
    this.lastSave = new Map(); // ws -> time of last player save
    this.seats = new Map();    // vehicle id -> [player id or null] x4 (not stored; everyone stands up when the world empties)
    this.carried = new Map();  // vehicle id -> id of the player carrying it (not stored: it stays where it was if they leave)
    this.vehSaved = new Map(); // vehicle id -> time its position was last written
    this.chunks = null; // chunkKey -> Map("x,y,z" -> v), loaded on first use
    this.pieces = null; // id -> piece record, loaded on first use
    this.rate = new Map(); // ws -> {t, n}
    this.heard = new Map(); // ws -> when they last sent anything
    this.sleepKey = '';     // who is asleep, as last told to everyone
    this.sleepCheckAt = 0;
    this.skip = Number(this.getMeta('skip')) || 0; // ms the world's clock is ahead of real time, from everyone sleeping
  }
  // The world's clock. Everything that grows, burns, catches or grows back goes by it.
  now() { return Date.now() + this.skip; }

  load() {
    if (!this.plants) {
      this.plants = new Map();
      for (const row of this.sql.exec('SELECT id, data FROM plants')) this.plants.set(row.id, JSON.parse(row.data));
    }
    if (!this.pieces) {
      this.pieces = new Map();
      for (const row of this.sql.exec('SELECT id, data FROM pieces')) this.pieces.set(row.id, JSON.parse(row.data));
    }
    if (this.chunks) return;
    this.chunks = new Map();
    for (const row of this.sql.exec('SELECT key, data FROM chunks')) {
      const flat = JSON.parse(row.data), m = new Map();
      for (let i = 0; i < flat.length; i += 4) m.set(`${flat[i]},${flat[i + 1]},${flat[i + 2]}`, flat[i + 3]);
      this.chunks.set(row.key, m);
    }
  }
  saveChunk(key) {
    const m = this.chunks.get(key), flat = [];
    for (const [k, v] of m) { const [x, y, z] = k.split(','); flat.push(+x, +y, +z, v); }
    this.sql.exec('INSERT INTO chunks (key, data) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data', key, JSON.stringify(flat));
  }

  peers(except) {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws === except || ws.readyState !== 1) return false;
      const a = ws.deserializeAttachment();
      return a && !a.gone;
    });
  }
  info(ws) { return ws.deserializeAttachment(); }
  hostId(except) {
    let best = null;
    for (const ws of this.peers(except)) {
      const a = this.info(ws);
      if (!best || a.joined < best.joined || (a.joined === best.joined && a.id < best.id)) best = a;
    }
    return best ? best.id : null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const name = (url.searchParams.get('name') || 'Player').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 16) || 'Player';
    const pid = /^[a-z0-9]{12}$/.test(url.searchParams.get('pid') || '') ? url.searchParams.get('pid') : '';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    // Coming back after a dropped connection: the old connection may not have noticed yet. Say goodbye to it, so
    // nobody sees you twice. Only the same browser (pid) under the same name: two people can share a name.
    if (pid) for (const ws of this.peers()) { const a = this.info(ws); if (a.pid === pid && (a.name || '').toLowerCase() === name.toLowerCase()) this.left(ws); }
    const existing = this.peers();
    this.ctx.acceptWebSocket(server);
    if (existing.length >= MAX_PLAYERS) {
      server.send(JSON.stringify({ t: 'full' }));
      server.close(4000, 'World full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const id = crypto.randomUUID().slice(0, 8);
    server.serializeAttachment({ id, name, pid, joined: Date.now() });
    // This player's saved position and inventory (players are recognised by name within a world).
    let saved = null;
    for (const row of this.sql.exec('SELECT data FROM players WHERE name = ?', name.toLowerCase())) saved = JSON.parse(row.data);
    // Trees and rocks that were cut recently (older ones have grown back).
    this.sql.exec('DELETE FROM cut WHERE at < ?', this.now() - REGROW_MS);
    const cut = [];
    for (const row of this.sql.exec('SELECT id, at FROM cut')) cut.push([row.id, row.at]);
    const vehicles = [];
    for (const row of this.sql.exec('SELECT data FROM vehicles')) { const v = JSON.parse(row.data), by = this.carried.get(v.id); vehicles.push(by ? { ...v, by } : v); }
    this.sql.exec('DELETE FROM drops WHERE at < ?', this.now() - DROP_MS);
    const drops = [];
    for (const row of this.sql.exec('SELECT data FROM drops')) drops.push(JSON.parse(row.data));
    // forget seats of players who are no longer here
    const here = new Set(existing.map((ws) => this.info(ws).id));
    for (const [vid, seats] of this.seats) this.seats.set(vid, seats.map((pid) => (pid && here.has(pid) ? pid : null)));
    server.send(JSON.stringify({
      t: 'welcome', id, hostId: this.hostId() || id, now: this.now(), saved, cut, vehicles, seats: Object.fromEntries(this.seats), ending: this.getMeta('ending'), quest: this.getMeta('quest'), drops,
      peers: existing.map((ws) => { const a = this.info(ws); return { id: a.id, name: a.name }; }),
    }));
    // Send the saved terrain edits in batches, then a marker so the client knows the world is complete.
    this.load();
    let batch = [];
    for (const m of this.chunks.values()) {
      for (const [k, v] of m) {
        const [x, y, z] = k.split(',');
        batch.push(+x, +y, +z, v);
        if (batch.length >= SEND_BATCH * 4) { server.send(JSON.stringify({ t: 'edits', e: batch })); batch = []; }
      }
    }
    if (batch.length) server.send(JSON.stringify({ t: 'edits', e: batch }));
    let pcs = [];
    for (const pc of this.pieces.values()) {
      pcs.push(pc);
      if (pcs.length >= PIECE_BATCH) { server.send(JSON.stringify({ t: 'pieces', list: pcs })); pcs = []; }
    }
    if (pcs.length) server.send(JSON.stringify({ t: 'pieces', list: pcs }));
    let pls = [];
    for (const pl of this.plants.values()) {
      pls.push(pl);
      if (pls.length >= PIECE_BATCH) { server.send(JSON.stringify({ t: 'plants', list: pls })); pls = []; }
    }
    if (pls.length) server.send(JSON.stringify({ t: 'plants', list: pls }));
    server.send(JSON.stringify({ t: 'synced' }));
    const joinMsg = JSON.stringify({ t: 'join', id, name });
    for (const ws of existing) ws.send(joinMsg);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 16384) return;
    const me = this.info(ws);
    if (!me || me.gone) return;
    this.heard.set(ws, Date.now());
    if (Date.now() - this.sleepCheckAt > 1000) this.checkSleep(); // (someone may have gone quiet since)
    let msg;
    try { msg = JSON.parse(message); } catch { return; }
    if (msg.t === 'sleep') { ws.serializeAttachment({ ...me, zz: msg.on ? 1 : 0 }); this.checkSleep(); return; }
    if (msg.t === 'edit') { this.edit(ws, me, msg); return; }
    if (msg.t === 'build') { this.build(ws, me, msg); return; }
    if (msg.t === 'save') { this.savePlayer(ws, me, msg); return; }
    if (msg.t === 'gather') { this.gather(ws, me, msg); return; }
    if (msg.t === 'plant') { this.plant(ws, me, msg); return; }
    if (msg.t === 'brew') { // the story's ending: decided once, for the whole world
      if ((msg.ending !== 'accord' && msg.ending !== 'bane') || this.getMeta('ending')) return;
      const ending = JSON.stringify({ e: msg.ending, by: me.name, at: this.now() });
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'ending', ending);
      const out = JSON.stringify({ t: 'ending', ending: JSON.parse(ending), from: me.id });
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (msg.t === 'quest') { // the shared quest trail: a step is done for everyone, once, in order
      const cur = this.getMeta('quest') || { s: 0 };
      if (!Number.isInteger(msg.s) || msg.s !== cur.s || cur.s >= QUEST_STEPS) return;
      const next = { s: cur.s + 1, by: me.name, at: this.now() };
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', 'quest', JSON.stringify(next));
      const out = JSON.stringify({ t: 'quest', q: next, done: cur.s, from: me.id });
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (msg.t === 'drop') { this.drop(ws, me, msg); return; }
    if (msg.t === 'veh') { this.vehicle(ws, me, msg); return; }
    if (msg.t === 'seat') { this.seat(ws, me, msg); return; }
    const to = msg.to;
    delete msg.to;
    msg.from = me.id;
    const out = JSON.stringify(msg);
    if (to === undefined || to === null) {
      for (const p of this.peers(ws)) p.send(out);
      return;
    }
    const target = to === 'host' ? this.hostId() : to;
    for (const p of this.peers()) if (this.info(p).id === target) { p.send(out); break; }
  }

  // ----- sleep -----
  // Time is everyone's, so it only moves on when everyone in the world is asleep (`zz` in a player's attachment, so it
  // survives hibernation): then the clock jumps SLEEP_HOURS ahead for all. Until then the others are told who sleeps.
  checkSleep() {
    const real = Date.now(), here = this.peers(), asleep = here.filter((ws) => this.info(ws).zz);
    this.sleepCheckAt = real;
    const tell = (o) => { const out = JSON.stringify(o); for (const p of here) p.send(out); };
    if (!asleep.length) { if (this.sleepKey) { this.sleepKey = ''; tell({ t: 'sleepers', ids: [], awake: [] }); } return; }
    const ids = asleep.map((ws) => this.info(ws).id);
    const awake = here.filter((ws) => !this.info(ws).zz && real - Math.max(this.heard.get(ws) || 0, this.info(ws).joined) < AWAY_MS).map((ws) => this.info(ws).id);
    if (awake.length) {
      const key = `${ids.join()}|${awake.join()}`;
      if (key !== this.sleepKey) { this.sleepKey = key; tell({ t: 'sleepers', ids, awake }); }
      return;
    }
    const jump = msAhead(this.now(), SLEEP_HOURS);
    this.skip += jump;
    this.sql.exec("INSERT INTO meta (k, v) VALUES ('skip', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", String(this.skip));
    // what lies on the ground doesn't rot away overnight (a backpack from a death, say)
    for (const row of [...this.sql.exec('SELECT data FROM drops')]) { const d = JSON.parse(row.data); d.at += jump; this.sql.exec('UPDATE drops SET at = ?, data = ? WHERE id = ?', d.at, JSON.stringify(d), d.id); }
    for (const ws of asleep) ws.serializeAttachment({ ...this.info(ws), zz: 0 });
    this.sleepKey = '';
    tell({ t: 'time', now: this.now(), jump, hours: SLEEP_HOURS, ids });
  }

  // Validate, store and broadcast a terrain edit (to everyone, sender included, so all clients apply edits in the same order).
  edit(ws, me, msg) {
    const e = msg.e;
    if (!Array.isArray(e) || e.length % 4 !== 0 || e.length === 0 || e.length > MAX_EDITS_PER_MSG * 4) return;
    if (!this.rateOk(ws)) return;
    for (let i = 0; i < e.length; i += 4) {
      const [x, y, z, v] = [e[i], e[i + 1], e[i + 2], e[i + 3]];
      if (![x, y, z, v].every(Number.isInteger)) return;
      if (Math.abs(x) > WORLD_HALF || Math.abs(z) > WORLD_HALF || y < Y_MIN + 2 || y > Y_MAX - 2 || v < -127 || v > 127) return;
    }
    this.load();
    const touched = new Set();
    for (let i = 0; i < e.length; i += 4) {
      const key = chunkKey(e[i], e[i + 2]);
      if (!this.chunks.has(key)) this.chunks.set(key, new Map());
      this.chunks.get(key).set(`${e[i]},${e[i + 1]},${e[i + 2]}`, e[i + 3]);
      touched.add(key);
    }
    for (const key of touched) this.saveChunk(key);
    const out = JSON.stringify({ t: 'edit', e, from: me.id });
    for (const p of this.peers()) p.send(out);
  }

  // At most `max` messages of a kind per second per player. Kinds are counted apart: a collapse sends a burst of
  // removals and drops at once, and those mustn't crowd each other (or chopping) out.
  rateOk(ws, kind = 'build', max = 60) {
    const now = Date.now(), all = this.rate.get(ws) || {}, r = all[kind] || (all[kind] = { t: now, n: 0 });
    if (now - r.t > 1000) { r.t = now; r.n = 0; }
    this.rate.set(ws, all);
    return ++r.n <= max;
  }

  // Add or remove a building piece: validate, store, broadcast to everyone in order.
  build(ws, me, msg) {
    this.load();
    // Damage from creatures: only the host runs them, so only the host may report it. At 0 the piece is destroyed.
    if (msg.op === 'dmg' || msg.op === 'repair') {
      const pc = typeof msg.id === 'string' && this.pieces.get(msg.id);
      if (!pc || typeof msg.h !== 'number' || !Number.isFinite(msg.h)) return;
      if (msg.op === 'dmg' && me.id !== this.hostId()) return;
      const max = pieceMax(pc), cur = pc.h ?? max;
      const h = Math.max(0, Math.min(max, Math.round(msg.h)));
      if (msg.op === 'dmg' ? h >= cur : h <= cur) return; // damage only lowers, repairs only raise
      if (h <= 0) {
        this.pieces.delete(pc.id);
        this.sql.exec('DELETE FROM pieces WHERE id = ?', pc.id);
        const out = JSON.stringify({ t: 'build', op: 'del', id: pc.id, c: 1, from: me.id });
        for (const p of this.peers()) p.send(out);
        if (pc.t === 'garden') this.clearBed(pc.id, me);
        return;
      }
      pc.h = h;
      this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
      const out = JSON.stringify({ t: 'build', op: 'hp', id: pc.id, h, from: me.id });
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (!this.rateOk(ws)) return;
    if (msg.op === 'toggle') { // open / close a door
      const pc = typeof msg.id === 'string' && this.pieces.get(msg.id);
      if (!pc || pc.t !== 'door') return;
      pc.o = pc.o ? 0 : 1;
      this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
      const out = JSON.stringify({ t: 'build', op: 'toggle', id: pc.id, o: pc.o, from: me.id });
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (msg.op === 'feed') { // materials for a machine's blueprint
      const pc = typeof msg.id === 'string' && this.pieces.get(msg.id), n = msg.n;
      if (typeof msg.k !== 'string' || !Number.isInteger(n) || n < 1 || n > 99) return;
      const take = pc && PIECE_COST[pc.t] ? feedBlueprint(pc, PIECE_COST[pc.t], msg.k, n) : 0;
      const reply = { t: 'build', op: 'feed', id: msg.id, k: msg.k, n: take, sent: n, bp: pc?.bp || null, from: me.id };
      if (!take) { ws.send(JSON.stringify(reply)); return; } // nothing taken: the sender gets it back
      if (!pc.bp && pc.t === 'battery') { pc.e = reply.e = 0; pc.c = reply.c = this.now(); } // a new battery starts flat
      this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
      const out = JSON.stringify(reply);
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (msg.op === 'fire' || msg.op === 'collect' || msg.op === 'chest' || msg.op === 'compost' || msg.op === 'power') { this.camp(ws, me, msg); return; }
    if (msg.op === 'hit') { // a player breaking a piece with the axe: at 0 it comes down (the breaker drops what it was made of)
      if (!this.rateOk(ws)) return;
      const pc = typeof msg.id === 'string' && this.pieces.get(msg.id);
      if (!pc || typeof msg.dmg !== 'number' || !Number.isFinite(msg.dmg) || msg.dmg <= 0 || msg.dmg > 80) return;
      if (pc.t === 'chest' && pc.items && Object.keys(pc.items).length) { ws.send(JSON.stringify({ t: 'notice', text: 'Empty the chest before you break it.' })); return; }
      const h = pc.bp ? 0 : (typeof pc.h === 'number' ? pc.h : pieceMax(pc)) - msg.dmg; // a blueprint comes down at a touch
      if (h > 0) {
        pc.h = Math.round(h); this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
        const out = JSON.stringify({ t: 'build', op: 'hp', id: pc.id, h: pc.h, from: me.id });
        for (const p of this.peers()) p.send(out);
        return;
      }
      this.pieces.delete(pc.id);
      this.sql.exec('DELETE FROM pieces WHERE id = ?', pc.id);
      const out = JSON.stringify({ t: 'build', op: 'del', id: pc.id, c: 1, broke: 1, from: me.id });
      for (const p of this.peers()) p.send(out);
      if (pc.t === 'garden') this.clearBed(pc.id, me);
      return;
    }
    if (msg.op === 'swap') { // cut a window or a doorway into a plain wall, in place (whatever stands on it stays up)
      const pc = typeof msg.id === 'string' && this.pieces.get(msg.id);
      if (!pc || pc.t !== 'wall' || (msg.to !== 'window' && msg.to !== 'doorway')) return;
      pc.t = msg.to;
      this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
      const out = JSON.stringify({ t: 'build', op: 'swap', id: pc.id, to: pc.t, from: me.id });
      for (const p of this.peers()) p.send(out);
      return;
    }
    if (msg.op === 'del') {
      if (typeof msg.id !== 'string' || !this.pieces.has(msg.id)) return;
      const gone = this.pieces.get(msg.id);
      if (gone.t === 'chest' && gone.items && Object.keys(gone.items).length) { ws.send(JSON.stringify({ t: 'notice', text: 'Empty the chest before taking it down.' })); return; }
      this.pieces.delete(msg.id);
      this.sql.exec('DELETE FROM pieces WHERE id = ?', msg.id);
      const out = JSON.stringify({ t: 'build', op: 'del', id: msg.id, c: msg.c ? 1 : 0, from: me.id });
      for (const p of this.peers()) p.send(out);
      if (gone.t === 'garden') this.clearBed(msg.id, me);
      return;
    }
    if (msg.op !== 'add') return;
    const pc = msg.pc;
    if (!pc || typeof pc !== 'object') return;
    const fin = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
    if (typeof pc.id !== 'string' || !/^[a-z0-9]{8,12}$/.test(pc.id) || this.pieces.has(pc.id)) return;
    if (!PIECE_TYPES.includes(pc.t) || !PIECE_MATS.includes(pc.m)) return;
    if (typeof pc.l !== 'number' || pc.l < 0.5 || pc.l > 6 || Math.abs(pc.l * 4 - Math.round(pc.l * 4)) > 1e-6) return;
    if (!fin(pc.p, 3) || !fin(pc.q, 4)) return;
    if (Math.abs(pc.p[0]) > WORLD_HALF || Math.abs(pc.p[2]) > WORLD_HALF || pc.p[1] < Y_MIN || pc.p[1] > Y_MAX + 40) return;
    if (Math.abs(Math.hypot(...pc.q) - 1) > 0.01) return;
    const a = Array.isArray(pc.a) ? pc.a.filter((x) => typeof x === 'string' && x.length <= 12).slice(0, 4) : [];
    if (this.pieces.size >= MAX_PIECES) { ws.send(JSON.stringify({ t: 'notice', text: 'This world has reached its building limit.' })); return; }
    const rec = { id: pc.id, t: pc.t, m: pc.m, l: pc.l, p: pc.p.map((x) => +x.toFixed(3)), q: pc.q.map((x) => +x.toFixed(5)), a };
    if (rec.t === 'stairs') { // how high they climb (a storey unless it says)
      if (pc.r !== undefined && (typeof pc.r !== 'number' || !(pc.r >= 0.25 && pc.r <= 9.5))) return;
      if (pc.r !== undefined) rec.r = +pc.r.toFixed(3);
    }
    if (rec.t === 'floor' && pc.s) rec.s = 1; // put up on posts of its own (src/building.js)
    if (pc.bp && PIECE_COST[rec.t]) rec.bp = {}; // a blueprint: it starts empty
    if (TRAPS[rec.t]) rec.c = this.now();   // traps start catching from when they're set
    if (rec.t === 'chest') rec.items = {};
    if (rec.t === 'compost') { rec.lv = 0; rec.cp = 0; rec.c = this.now(); }
    if (rec.t === 'battery') { rec.e = 0; rec.c = this.now(); } // a new battery starts flat
    this.pieces.set(rec.id, rec);
    this.sql.exec('INSERT INTO pieces (id, data) VALUES (?, ?)', rec.id, JSON.stringify(rec));
    const out = JSON.stringify({ t: 'build', op: 'add', pc: rec, from: me.id });
    for (const p of this.peers()) p.send(out);
  }

  // Campfires, traps and chests.
  // fire: { id, f } sets when the fire burns out (0 = out). collect: empties a trap (the server counts the catch).
  // chest: { id, k, n } puts n of item k in (n < 0 takes them out, only if they're there).
  camp(ws, me, msg) {
    if (!this.rateOk(ws)) return;
    const pc = typeof msg.id === 'string' && this.pieces.get(msg.id);
    if (!pc) return;
    const now = this.now(), save = () => this.sql.exec('UPDATE pieces SET data = ? WHERE id = ?', JSON.stringify(pc), pc.id);
    const send = (o) => { const out = JSON.stringify({ t: 'build', ...o, id: pc.id, from: me.id }); for (const p of this.peers()) p.send(out); };
    if (msg.op === 'fire') {
      if (pc.t !== 'campfire' || typeof msg.f !== 'number' || !Number.isFinite(msg.f)) return;
      const f = msg.f === 0 ? 0 : Math.round(msg.f);
      if (f !== 0 && (f < now - 5000 || f > now + FIRE_MAX_MS + 5000)) return;
      pc.f = f; save();
      send({ op: 'fire', f });
    } else if (msg.op === 'compost') { // put leaves in
      const n = msg.n;
      if (pc.t !== 'compost' || !Number.isInteger(n) || n < 1) return;
      settleCompost(pc, now);
      const take = Math.min(n, COMPOST.maxLeaves - pc.lv);
      if (take < 1) return;
      const wasIdle = pc.lv < COMPOST.leaves;
      pc.lv += take; if (wasIdle) pc.c = now;
      save();
      send({ op: 'compost', n: take, lv: pc.lv, cp: pc.cp, c: pc.c });
    } else if (msg.op === 'collect' && pc.t === 'compost') { // take the compost out
      settleCompost(pc, now);
      const n = pc.cp;
      if (n < 1) return;
      pc.cp = 0; if (pc.lv < COMPOST.leaves) pc.c = now;
      save();
      send({ op: 'collect', n, k: 'compost', lv: pc.lv, cp: 0, c: pc.c });
    } else if (msg.op === 'collect') {
      const tr = TRAPS[pc.t];
      if (!tr) return;
      const n = Math.min(tr.cap, Math.floor((now - (pc.c ?? now)) / tr.every));
      if (n < 1) return;
      pc.c = now; save();
      send({ op: 'collect', c: now, n, k: tr.item });
    } else if (msg.op === 'power') { // a battery's charge, worked out by the players' games (wind is the same for everyone)
      if (pc.t !== 'battery' || pc.bp || typeof msg.e !== 'number' || !Number.isFinite(msg.e) || msg.e < 0 || msg.e > BATTERY_CAP) return;
      if (typeof msg.c !== 'number' || Math.abs(msg.c - now) > 60000) return;
      pc.e = Math.round(msg.e * 100) / 100; pc.c = Math.round(msg.c); save();
      send({ op: 'power', e: pc.e, c: pc.c });
    } else if (msg.op === 'chest') {
      const k = msg.k, n = msg.n;
      if (pc.t !== 'chest' || !RESOURCES.includes(k) || !Number.isInteger(n) || n === 0 || Math.abs(n) > CHEST_MAX) return;
      const items = pc.items || (pc.items = {}), have = items[k] || 0;
      if (n < 0 && have < -n) return;
      if (n > 0 && (have + n > CHEST_MAX || (!have && Object.keys(items).length >= CHEST_KINDS))) return;
      if (have + n) items[k] = have + n; else delete items[k];
      save();
      send({ op: 'chest', k, n, items });
    }
  }

  // Gardening. add: plant something (the server stamps the time); reap: harvest a ripe plant; del: dig it up.
  plant(ws, me, msg) {
    if (!this.rateOk(ws, 'plant', 25)) return;
    this.load();
    const now = this.now(), send = (o) => { const out = JSON.stringify({ t: 'plant', ...o, from: me.id }); for (const p of this.peers()) p.send(out); };
    if (msg.op === 'add') {
      const pl = msg.pl, fin = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
      if (!pl || typeof pl.id !== 'string' || !/^[a-z0-9]{8,12}$/.test(pl.id) || this.plants.has(pl.id) || !CROP_GROW[pl.k] || !fin(pl.p, 3)) return;
      if (Math.abs(pl.p[0]) > WORLD_HALF || Math.abs(pl.p[2]) > WORLD_HALF || pl.p[1] < Y_MIN || pl.p[1] > Y_MAX + 40) return;
      const rec = { id: pl.id, k: pl.k, p: pl.p.map((x) => +x.toFixed(3)), at: now };
      if (pl.b !== undefined) { // on a garden bed: the bed must exist, the spot must be free
        const bed = typeof pl.b === 'string' && this.pieces.get(pl.b);
        if (!bed || bed.t !== 'garden' || !Number.isInteger(pl.s) || pl.s < 0 || pl.s > 3 || pl.k === 'mangrove') return;
        if (Math.hypot(bed.p[0] - rec.p[0], bed.p[2] - rec.p[2]) > 1.2) return;
        for (const o of this.plants.values()) if (o.b === pl.b && o.s === pl.s) return;
        rec.b = pl.b; rec.s = pl.s;
      } else if (!CROP_GROUND[pl.k]) return;
      if (this.plants.size >= MAX_PLANTS) { ws.send(JSON.stringify({ t: 'notice', text: 'This world has too many plants.' })); return; }
      this.plants.set(rec.id, rec);
      this.sql.exec('INSERT INTO plants (id, data) VALUES (?, ?)', rec.id, JSON.stringify(rec));
      send({ op: 'add', pl: rec });
      return;
    }
    const pl = typeof msg.id === 'string' && this.plants.get(msg.id);
    if (!pl) return;
    const grow = CROP_GROW[pl.k] * 60000;
    if (msg.op === 'reap') {
      if (now - pl.at < grow - 3000) return; // not ripe yet (a little slack for clocks)
      if (CROP_PERENNIAL[pl.k]) {
        pl.at = now - grow * 0.5; // fruits again in half the time
        this.sql.exec('UPDATE plants SET data = ? WHERE id = ?', JSON.stringify(pl), pl.id);
        send({ op: 'reap', id: pl.id, at: pl.at });
      } else {
        this.plants.delete(pl.id);
        this.sql.exec('DELETE FROM plants WHERE id = ?', pl.id);
        send({ op: 'reap', id: pl.id, del: 1 });
      }
    } else if (msg.op === 'del') {
      this.plants.delete(pl.id);
      this.sql.exec('DELETE FROM plants WHERE id = ?', pl.id);
      send({ op: 'del', id: pl.id, r: msg.r ? 1 : 0 });
    }
  }
  // Things on the ground. add: { d: { id, items, p } } (whoever dropped it says what's in it, as with backpacks);
  // take: { id } (the first to ask gets it; everyone is told who).
  drop(ws, me, msg) {
    if (!this.rateOk(ws, 'drop', 80)) return;
    const send = (o) => { const out = JSON.stringify({ t: 'drop', ...o, from: me.id }); for (const p of this.peers()) p.send(out); };
    if (msg.op === 'add') {
      const d = msg.d, fin = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
      if (!d || typeof d.id !== 'string' || !/^[a-z0-9]{8,12}$/.test(d.id) || !fin(d.p, 3) || !d.items || typeof d.items !== 'object') return;
      if (Math.abs(d.p[0]) > WORLD_HALF || Math.abs(d.p[2]) > WORLD_HALF || d.p[1] < Y_MIN || d.p[1] > Y_MAX + 40) return;
      const items = {};
      for (const [k, n] of Object.entries(d.items).slice(0, DROP_KINDS)) if (RESOURCES.includes(k) && Number.isInteger(n) && n > 0 && n <= DROP_MAX) items[k] = n;
      if (!Object.keys(items).length) return;
      const rec = { id: d.id, items, p: d.p.map((x) => +x.toFixed(2)), at: this.now() };
      let count = 0;
      for (const row of this.sql.exec('SELECT COUNT(*) AS n FROM drops')) count = row.n;
      if (count >= MAX_DROPS) this.sql.exec('DELETE FROM drops WHERE id IN (SELECT id FROM drops ORDER BY at LIMIT 50)');
      this.sql.exec('INSERT INTO drops (id, at, data) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING', rec.id, rec.at, JSON.stringify(rec));
      send({ op: 'add', d: rec });
    } else if (msg.op === 'take') {
      if (typeof msg.id !== 'string') return;
      let rec = null;
      for (const row of this.sql.exec('SELECT data FROM drops WHERE id = ?', msg.id)) rec = JSON.parse(row.data);
      if (!rec) return;
      this.sql.exec('DELETE FROM drops WHERE id = ?', msg.id);
      send({ op: 'take', id: rec.id, items: rec.items, by: me.id });
    }
  }
  // A garden bed was removed: whatever grew on it goes too.
  clearBed(bedId, me) {
    for (const pl of [...this.plants.values()]) {
      if (pl.b !== bedId) continue;
      this.plants.delete(pl.id);
      this.sql.exec('DELETE FROM plants WHERE id = ?', pl.id);
      const out = JSON.stringify({ t: 'plant', op: 'del', id: pl.id, r: 0, from: me.id });
      for (const p of this.peers()) p.send(out);
    }
  }

  getMeta(k) { for (const row of this.sql.exec('SELECT v FROM meta WHERE k = ?', k)) { try { return JSON.parse(row.v); } catch { return row.v; } } return null; }

  // Save a player's position and inventory (at most every 2 s per player).
  savePlayer(ws, me, msg) {
    const now = Date.now();
    if (now - (this.lastSave.get(ws) || 0) < 2000) return;
    const fin = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
    if (!fin(msg.p, 3) || typeof msg.y !== 'number' || !Number.isFinite(msg.y) || !msg.inv || typeof msg.inv !== 'object') return;
    if (Math.abs(msg.p[0]) > WORLD_HALF || Math.abs(msg.p[2]) > WORLD_HALF || msg.p[1] < Y_MIN || msg.p[1] > Y_MAX + 60) return;
    const inv = {};
    for (const k of RESOURCES) { const v = msg.inv[k]; inv[k] = Number.isInteger(v) && v >= 0 && v <= 100000 ? v : 0; }
    this.lastSave.set(ws, now);
    const rec = { p: msg.p.map((x) => +x.toFixed(2)), y: +msg.y.toFixed(3), inv, t: now };
    const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 100);
    rec.hp = pct(msg.hp); rec.food = pct(msg.food); rec.water = pct(msg.water); rec.energy = pct(msg.energy);
    rec.heat = typeof msg.heat === 'number' && Number.isFinite(msg.heat) ? Math.max(0, Math.min(100, Math.round(msg.heat))) : 0;
    if (fin(msg.spawn, 3) && Math.abs(msg.spawn[0]) <= WORLD_HALF && Math.abs(msg.spawn[2]) <= WORLD_HALF) rec.spawn = msg.spawn.map((x) => +x.toFixed(2));
    // the diary: which species you've found (in order), and plants you've hand-pollinated (item id -> when)
    const st = msg.story;
    if (st && typeof st === 'object') {
      const found = Array.isArray(st.found) ? [...new Set(st.found.filter((x) => SPECIES_IDS.includes(x)))] : [];
      const pol = {};
      if (st.pol && typeof st.pol === 'object') for (const [k, v] of Object.entries(st.pol).slice(0, 20)) if (/^-?\d{1,3},-?\d{1,3},\d{1,4}$/.test(k) && Number.isFinite(v)) pol[k] = Math.round(v);
      rec.story = { found, pol, read: !!st.read };
    }
    if (Number.isFinite(msg.tank)) rec.tank = Math.max(0, Math.min(TANK_MAX, Math.round(msg.tank))); // air left in the dive tank
    // skills that grow with practice (0..10)
    if (msg.skills && typeof msg.skills === 'object') {
      rec.skills = {};
      for (const k of ['fire', 'fish']) { const v = msg.skills[k]; if (Number.isFinite(v)) rec.skills[k] = Math.max(0, Math.min(10, Math.round(v * 100) / 100)); }
    }
    this.sql.exec('INSERT INTO players (name, data) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET data = excluded.data', me.name.toLowerCase(), JSON.stringify(rec));
  }

  // A tree, rock or driftwood log was gathered: remember when, and tell everyone.
  gather(ws, me, msg) {
    if (!this.rateOk(ws, 'gather', 30)) return;
    if (typeof msg.id !== 'string' || !/^-?\d{1,3},-?\d{1,3},\d{1,4}$/.test(msg.id)) return;
    const now = this.now();
    for (const row of this.sql.exec('SELECT at FROM cut WHERE id = ?', msg.id)) if (now - row.at < REGROW_MS) return; // already gone
    this.sql.exec('INSERT INTO cut (id, at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at', msg.id, now);
    const out = JSON.stringify({ t: 'gather', id: msg.id, at: now, from: me.id });
    for (const p of this.peers()) p.send(out);
  }

  // Rafts. add: put one down (bp: as an empty blueprint). feed: materials for a blueprint. upgrade: a finished raft gets
  // a sail blueprint. carry: pick it up (on) or let go of it where it was. place: put the one you carry down. del: take
  // it apart (you get back what's in it). move: where it is, from whoever sits in seat 0.
  vehicle(ws, me, msg) {
    const fin = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
    const inWorld = (p) => Math.abs(p[0]) <= WORLD_HALF && Math.abs(p[2]) <= WORLD_HALF;
    const get = (id) => { for (const row of this.sql.exec('SELECT data FROM vehicles WHERE id = ?', id)) return JSON.parse(row.data); return null; };
    if (msg.op === 'move') {
      const seats = this.seats.get(msg.id);
      if (!seats || seats[0] !== me.id || !fin(msg.p, 3) || !inWorld(msg.p) || typeof msg.yaw !== 'number' || !Number.isFinite(msg.yaw)) return;
      const out = JSON.stringify({ t: 'veh', op: 'move', id: msg.id, p: msg.p, yaw: msg.yaw, from: me.id });
      for (const p of this.peers(ws)) p.send(out);
      const now = Date.now();
      if (now - (this.vehSaved.get(msg.id) || 0) > 5000 || msg.park) {
        const v = get(msg.id);
        if (v) { v.p = msg.p.map((x) => +x.toFixed(2)); v.yaw = +msg.yaw.toFixed(3); this.sql.exec('UPDATE vehicles SET data = ? WHERE id = ?', JSON.stringify(v), v.id); this.vehSaved.set(msg.id, now); }
      }
      return;
    }
    if (!this.rateOk(ws)) return;
    const all = (o) => { const out = JSON.stringify({ t: 'veh', ...o, from: me.id }); for (const p of this.peers()) p.send(out); };
    const save = (v) => this.sql.exec('UPDATE vehicles SET data = ? WHERE id = ?', JSON.stringify(v), v.id);
    const spot = (o) => fin(o.p, 3) && inWorld(o.p) && o.p[1] >= Y_MIN && o.p[1] <= Y_MAX && typeof o.yaw === 'number' && Number.isFinite(o.yaw);
    if (msg.op === 'add') {
      const v = msg.v;
      if (!v || typeof v.id !== 'string' || !/^[a-z0-9]{8,12}$/.test(v.id) || get(v.id) || !spot(v)) return;
      let n = 0; for (const row of this.sql.exec('SELECT COUNT(*) AS n FROM vehicles')) n = row.n;
      if (n >= MAX_VEHICLES) { ws.send(JSON.stringify({ t: 'notice', text: 'This world has too many rafts.' })); return; }
      const rec = { id: v.id, type: 'raft', sail: !!v.sail, p: v.p.map((x) => +x.toFixed(2)), yaw: +v.yaw.toFixed(3), land: v.land ? 1 : 0 };
      if (v.bp) rec.bp = {};
      this.sql.exec('INSERT INTO vehicles (id, data) VALUES (?, ?)', rec.id, JSON.stringify(rec));
      all({ op: 'add', v: rec });
      return;
    }
    const v = typeof msg.id === 'string' ? get(msg.id) : null;
    if (msg.op === 'feed') {
      const n = msg.n;
      if (typeof msg.k !== 'string' || !Number.isInteger(n) || n < 1 || n > 99) return;
      const take = v ? feedBlueprint(v, raftCost(v), msg.k, n) : 0;
      const o = { op: 'feed', id: msg.id, k: msg.k, n: take, sent: n, bp: v?.bp || null };
      if (!take) { ws.send(JSON.stringify({ t: 'veh', ...o, from: me.id })); return; } // nothing taken: the sender gets it back
      if (!v.bp && v.up) { v.sail = true; delete v.up; }
      save(v);
      all(o);
      return;
    }
    if (!v) return;
    const aboard = (this.seats.get(v.id) || []).some((x) => x), by = this.carried.get(v.id);
    if (msg.op === 'carry') {
      if (msg.on ? aboard || (by && by !== me.id) : by !== me.id) { ws.send(JSON.stringify({ t: 'veh', op: 'carry', id: v.id, by: by || null, from: me.id })); return; }
      if (msg.on) this.carried.set(v.id, me.id); else this.carried.delete(v.id);
      all({ op: 'carry', id: v.id, by: msg.on ? me.id : null });
      return;
    }
    if (aboard || (by && by !== me.id)) return; // someone is on it, or has it in their hands
    if (msg.op === 'place') {
      if (!spot(msg)) return;
      v.p = msg.p.map((x) => +x.toFixed(2)); v.yaw = +msg.yaw.toFixed(3); v.land = msg.land ? 1 : 0;
      this.carried.delete(v.id);
      save(v);
      all({ op: 'place', v });
    } else if (msg.op === 'upgrade') {
      if (v.sail || v.bp) return;
      v.up = 1; v.bp = { ...RAFT_COST.raft };
      save(v);
      all({ op: 'upgrade', v });
    } else if (msg.op === 'del') {
      this.sql.exec('DELETE FROM vehicles WHERE id = ?', v.id);
      this.seats.delete(v.id); this.carried.delete(v.id);
      all({ op: 'del', id: v.id, items: v.bp || raftCost(v) });
    }
  }
  // Take a seat (seat 0..3) or stand up (seat -1). The server decides, so two players can't share a seat.
  seat(ws, me, msg) {
    if (typeof msg.id !== 'string' || !Number.isInteger(msg.seat) || msg.seat < -1 || msg.seat > 3) return;
    let v = null;
    for (const row of this.sql.exec('SELECT data FROM vehicles WHERE id = ?', msg.id)) v = JSON.parse(row.data);
    if (!v) return;
    if (msg.seat >= 0 && ((v.bp && !v.up) || v.land || this.carried.has(v.id))) return; // not finished, not in the water, or in someone's hands
    const seats = this.seats.get(msg.id) || [null, null, null, null];
    for (const [vid, ss] of this.seats) for (let i = 0; i < 4; i++) if (ss[i] === me.id) ss[i] = null; // one seat at a time
    if (msg.seat >= 0) { if (seats[msg.seat]) return this.broadcastSeats(); seats[msg.seat] = me.id; }
    this.seats.set(msg.id, seats);
    this.broadcastSeats();
  }
  broadcastSeats() {
    const out = JSON.stringify({ t: 'seats', seats: Object.fromEntries(this.seats) });
    for (const p of this.peers()) p.send(out);
  }

  async webSocketClose(ws) { this.left(ws); }
  async webSocketError(ws) { this.left(ws); }
  left(ws) {
    const me = this.info(ws);
    this.rate.delete(ws); this.lastSave.delete(ws); this.heard.delete(ws);
    if (!me || me.gone) return;
    ws.serializeAttachment({ ...me, gone: true });
    let freed = false;
    for (const ss of this.seats.values()) for (let i = 0; i < 4; i++) if (ss[i] === me.id) { ss[i] = null; freed = true; }
    const hostId = this.hostId(ws);
    for (const [vid, by] of this.carried) if (by === me.id) { // they were carrying a raft: it's back where it was
      this.carried.delete(vid);
      const out = JSON.stringify({ t: 'veh', op: 'carry', id: vid, by: null, from: me.id });
      for (const p of this.peers(ws)) p.send(out);
    }
    if (freed) { const out = JSON.stringify({ t: 'seats', seats: Object.fromEntries(this.seats) }); for (const p of this.peers(ws)) p.send(out); }
    const msg = JSON.stringify({ t: 'leave', id: me.id, hostId });
    for (const p of this.peers(ws)) p.send(msg);
    this.checkSleep(); // whoever is left may all be asleep
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
  }
}
