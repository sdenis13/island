// Cloudflare Worker: serves the game files and runs one Durable Object per world code.
// The World object relays player messages and is the authority for terrain edits:
// it orders them, stores them in its SQLite storage, and sends the saved world to anyone who joins.
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 6;
const CHUNK = 32;            // must match src/gen.js
const WORLD_HALF = 768;
const Y_MIN = -32, Y_MAX = 72;
const MAX_EDITS_PER_MSG = 64; // samples (x,y,z,v) per edit message
const SEND_BATCH = 4000;      // samples per 'edits' message when sending the saved world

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

export class World extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (key TEXT PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    this.chunks = null; // chunkKey -> Map("x,y,z" -> v), loaded on first use
    this.rate = new Map(); // ws -> {t, n}
  }

  load() {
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
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const existing = this.peers();
    this.ctx.acceptWebSocket(server);
    if (existing.length >= MAX_PLAYERS) {
      server.send(JSON.stringify({ t: 'full' }));
      server.close(4000, 'World full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const id = crypto.randomUUID().slice(0, 8);
    server.serializeAttachment({ id, name, joined: Date.now() });
    server.send(JSON.stringify({
      t: 'welcome', id, hostId: this.hostId() || id, now: Date.now(),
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
    server.send(JSON.stringify({ t: 'synced' }));
    const joinMsg = JSON.stringify({ t: 'join', id, name });
    for (const ws of existing) ws.send(joinMsg);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 16384) return;
    const me = this.info(ws);
    if (!me || me.gone) return;
    let msg;
    try { msg = JSON.parse(message); } catch { return; }
    if (msg.t === 'edit') { this.edit(ws, me, msg); return; }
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

  // Validate, store and broadcast a terrain edit (to everyone, sender included, so all clients apply edits in the same order).
  edit(ws, me, msg) {
    const e = msg.e;
    if (!Array.isArray(e) || e.length % 4 !== 0 || e.length === 0 || e.length > MAX_EDITS_PER_MSG * 4) return;
    const now = Date.now(), r = this.rate.get(ws) || { t: now, n: 0 };
    if (now - r.t > 1000) { r.t = now; r.n = 0; }
    if (++r.n > 25) return; // max 25 edit messages per second per player
    this.rate.set(ws, r);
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

  async webSocketClose(ws) { this.left(ws); }
  async webSocketError(ws) { this.left(ws); }
  left(ws) {
    const me = this.info(ws);
    this.rate.delete(ws);
    if (!me || me.gone) return;
    ws.serializeAttachment({ ...me, gone: true });
    const hostId = this.hostId(ws);
    const msg = JSON.stringify({ t: 'leave', id: me.id, hostId });
    for (const p of this.peers(ws)) p.send(msg);
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
  }
}
