// Connection to the world server. send(payload) goes to everyone else,
// send(payload, 'host') to the host, send(payload, id) to one player.
// Terrain edits go through the server (sendEdit), which stores them and echoes them to everyone in order.
import { msAhead, SLEEP_HOURS } from './clock.js';

export class Net {
  constructor() {
    this.id = null; this.hostId = null;
    this.peers = new Map(); // id -> name
    this.handlers = {};
    this.ws = null;
    this.offline = false;
    this.clockOffset = 0; // server time - local time
  }
  on(evt, fn) { (this.handlers[evt] ||= []).push(fn); }
  emit(evt, ...a) { for (const fn of this.handlers[evt] || []) fn(...a); }
  get isHost() { return this.id !== null && this.id === this.hostId; }
  now() { return Date.now() + this.clockOffset; }

  // Resolves once the saved world has been received.
  connect(code, name) {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      // a random id for this browser: coming back after a dropped connection replaces your old connection, but only
      // yours (two friends who both left their name as "Castaway" are different people)
      let pid = '';
      try { pid = localStorage.getItem('island-pid') || ''; if (!/^[a-z0-9]{12}$/.test(pid)) { pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); localStorage.setItem('island-pid', pid); } } catch { /* no storage */ }
      const ws = new WebSocket(`${proto}://${location.host}/world/${code}?name=${encodeURIComponent(name)}${pid ? `&pid=${pid}` : ''}`);
      this.ws = ws;
      let settled = false;
      const fail = (m) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error(m)); } };
      const timer = setTimeout(() => { fail('Could not reach the game server.'); ws.close(); }, 15000);
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch { return; }
        switch (msg.t) {
          case 'welcome':
            this.id = msg.id; this.hostId = msg.hostId;
            if (msg.now) this.clockOffset = msg.now - Date.now();
            this.saved = msg.saved || null;
            this.cut = msg.cut || [];
            this.vehicles = msg.vehicles || [];
            this.seats = msg.seats || {};
            this.ending = msg.ending || null; // the story's ending, if someone has brewed the draught
            this.quest = msg.quest || null;   // how far along the shared quest trail this world is
            this.drops = msg.drops || [];     // things lying on the ground
            this.peers.clear();
            for (const p of msg.peers) this.peers.set(p.id, p.name);
            this.peers.set(this.id, name);
            return;
          case 'edits': this.emit('edits', msg.e, true); return;
          case 'synced': settled = true; clearTimeout(timer); resolve(); return;
          case 'full': fail('That world is full (6 players).'); return;
          case 'edit': this.emit('edits', msg.e, false, msg.from); return;
          case 'pieces': for (const pc of msg.list) this.emit('build', { op: 'add', pc }, true); return;
          case 'build': this.emit('build', msg, false, msg.from); return;
          case 'plants': for (const pl of msg.list) this.emit('plant', { op: 'add', pl }, true); return;
          case 'plant': this.emit('plant', msg, false, msg.from); return;
          case 'notice': this.emit('notice', msg.text); return;
          case 'ending': this.emit('ending', msg.ending, msg.from); return;
          case 'time': this.clockOffset = msg.now - Date.now(); this.emit('time', msg); return; // everyone slept: hours passed
          case 'sleepers': this.emit('sleepers', msg); return;
          case 'quest': this.emit('quest', msg.q, msg.done, msg.from); return;
          case 'drop': this.emit('drop', msg, msg.from); return;
          case 'gather': this.emit('gather', msg.id, msg.at, msg.from); return;
          case 'veh': this.emit('veh', msg, msg.from); return;
          case 'seats': this.emit('seats', msg.seats); return;
          case 'join': this.peers.set(msg.id, msg.name); this.emit('join', msg.id, msg.name); return;
          case 'leave': {
            const pname = this.peers.get(msg.id);
            this.peers.delete(msg.id);
            const wasHost = this.isHost;
            this.hostId = msg.hostId;
            this.emit('leave', msg.id, pname);
            if (!wasHost && this.isHost) this.emit('becameHost');
            return;
          }
        }
        if (msg.from) this.emit('msg', msg, msg.from);
      };
      ws.onclose = () => {
        if (!settled) fail('Could not reach the game server.');
        else if (!this.closedByUs) this.emit('disconnect');
      };
      ws.onerror = () => {};
    });
  }

  // Offline exploring: you are alone, nothing is saved.
  startOffline(name) {
    this.offline = true; this.id = 'me'; this.hostId = 'me';
    this.peers.clear(); this.peers.set('me', name);
  }

  send(payload, to) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify(to ? { ...payload, to } : payload));
  }
  // Terrain edit: flat [x,y,z,v,...]. Offline it is applied straight away.
  sendEdit(flat) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      queueMicrotask(() => this.emit('edits', flat, false, this.id));
      return;
    }
    this.ws.send(JSON.stringify({ t: 'edit', e: flat }));
  }
  // Building: { op: 'add', pc } or { op: 'del', id }. The server echoes it to everyone (us included).
  sendBuild(op) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      const o = this.offlineBuild ? this.offlineBuild(op) : op; // the game plays the server's part (traps, chests)
      if (o) queueMicrotask(() => this.emit('build', o, false, this.id));
      return;
    }
    this.ws.send(JSON.stringify({ t: 'build', ...op }));
  }
  // Asleep (or awake again). When everyone in the world is, the server moves the clock on. Offline: it's just us.
  sendSleep(on) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      if (on) queueMicrotask(() => { const jump = msAhead(this.now(), SLEEP_HOURS); this.clockOffset += jump; this.emit('time', { now: this.now(), jump, hours: SLEEP_HOURS, ids: [this.id] }); });
      return;
    }
    this.ws.send(JSON.stringify({ t: 'sleep', on: on ? 1 : 0 }));
  }
  // The ending of the story (offline: straight back to us).
  sendBrew(ending) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) { queueMicrotask(() => this.emit('ending', { e: ending, by: this.peers.get(this.id) || 'you', at: this.now() }, this.id)); return; }
    this.ws.send(JSON.stringify({ t: 'brew', ending }));
  }
  // The quest trail: step s is done (the server moves everyone on, once). Offline: straight back to us.
  sendQuest(s) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) { queueMicrotask(() => this.emit('quest', { s: s + 1, by: this.peers.get(this.id) || 'you', at: this.now() }, s, this.id)); return; }
    this.ws.send(JSON.stringify({ t: 'quest', s }));
  }
  // Things on the ground: { op: 'add', d } / { op: 'take', id }. Offline: we are the server.
  sendDrop(op) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      const o = this.offlineDrop ? this.offlineDrop(op) : null;
      if (o) queueMicrotask(() => this.emit('drop', { t: 'drop', ...o, from: this.id }, this.id));
      return;
    }
    this.ws.send(JSON.stringify({ t: 'drop', ...op }));
  }
  // Gardening: { op: 'add', pl } / { op: 'reap', id } / { op: 'del', id }. Echoed to everyone, us included.
  sendPlant(op) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) { queueMicrotask(() => this.emit('plant', { t: 'plant', ...op }, false, this.id)); return; }
    this.ws.send(JSON.stringify({ t: 'plant', ...op }));
  }
  // A tree / rock / log was gathered. Offline it happens straight away.
  sendGather(id) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) { queueMicrotask(() => this.emit('gather', id, this.now(), this.id)); return; }
    this.ws.send(JSON.stringify({ t: 'gather', id }));
  }
  // Rafts. Offline there's no server, so seats are handed out here.
  sendVeh(msg) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      if (msg.op === 'del') delete this.localSeats?.[msg.id];
      const o = this.offlineVeh ? this.offlineVeh(msg) : null; // the game plays the server's part (src/blueprint.js)
      if (o) queueMicrotask(() => this.emit('veh', { t: 'veh', ...o }, this.id));
      return;
    }
    this.ws.send(JSON.stringify({ t: 'veh', ...msg }));
  }
  sendSeat(id, seat) {
    if (this.offline || !this.ws || this.ws.readyState !== 1) {
      this.localSeats ||= {};
      for (const k of Object.keys(this.localSeats)) this.localSeats[k] = this.localSeats[k].map((x) => (x === this.id ? null : x));
      if (seat >= 0) { const ss = this.localSeats[id] || [null, null, null, null]; if (!ss[seat]) ss[seat] = this.id; this.localSeats[id] = ss; }
      const seats = JSON.parse(JSON.stringify(this.localSeats));
      queueMicrotask(() => this.emit('seats', seats));
      return;
    }
    this.ws.send(JSON.stringify({ t: 'seat', id, seat }));
  }
  close() { this.closedByUs = true; this.ws?.close(); this.ws = null; }
}
