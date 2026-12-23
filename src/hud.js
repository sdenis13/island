// HUD: clock, toasts, hints, the player list and the archipelago map (M).
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(terrain, gen) {
    this.terrain = terrain; this.gen = gen;
    this.el = $('hud');
    this.toastEl = $('toast'); this.clockEl = $('clock'); this.placeEl = $('place');
    this.mapEl = $('map'); this.mapCanvas = $('map-canvas'); this.listEl = $('player-list');
    this.targetEl = $('target-hint');
    this.slots = [...document.querySelectorAll('#hotbar .slot')];
    this.buildEl = $('build-info'); this.whyEl = $('build-why'); this.keysEl = $('build-keys');
    this.toastTimer = 0;
    this.pickEl = $('pickups'); this.picks = [];
    this.mapImage = null;
  }
  show(v) { this.el.classList.toggle('hidden', !v); }
  toast(text, secs = 3) {
    this.lastToast = text; // (the inventory shows what a click there did)
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastTimer = secs;
  }
  update(dt) {
    if (this.picks.length) { const fading = this.picks.some((p) => p.t >= 0.6 && p.t - dt < 0.6); for (const p of this.picks) p.t -= dt; const n = this.picks.length; this.picks = this.picks.filter((p) => p.t > 0); if (fading || n !== this.picks.length) this.drawPicks(); }
    if (this.toastTimer > 0) { this.toastTimer -= dt; if (this.toastTimer <= 0) this.toastEl.classList.remove('show'); }
  }
  setClock(text) { if (this.clockEl.textContent !== text) this.clockEl.textContent = text; }
  setPlace(text) { if (this.placeEl.textContent !== text) this.placeEl.textContent = text; }
  setTargetHint(text) { if (this.targetEl.textContent !== text) this.targetEl.textContent = text; }
  setSlotLabel(i, text) { const el = this.slots[i]; if (el) el.innerHTML = `<b>${el.querySelector('b').textContent}</b>${text}`; }
  // The eat and drink slots: what the key would have now, and how many ('' when there's nothing).
  setMeal(i, what, n) {
    const el = this.slots[i], key = `${what}|${n}`;
    if (!el || el.dataset.k === key) return;
    el.dataset.k = key;
    el.classList.toggle('none', !what);
    el.querySelector('em').textContent = what ? `${what} ${n > 9000 ? '∞' : n}` : 'nothing';
  }
  flashSlot(i) { const el = this.slots[i]; if (!el) return; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 180); }
  setSlot(i, building = false) {
    this.slots.forEach((el, k) => el.classList.toggle('active', k === i));
    const b = building;
    this.buildEl.classList.toggle('hidden', !b); this.whyEl.classList.toggle('hidden', !b); this.keysEl.classList.toggle('hidden', !b);
  }
  // A line above the hotbar for each thing you pick up ("+2 Driftwood  14"); the same thing again soon after adds to
  // its line. Lines fade after a few seconds; at most five.
  pickup(k, name, n, total) {
    let it = this.picks.find((p) => p.k === k && p.t > 0.6);
    if (it) { it.n += n; it.t = 3.5; this.picks.splice(this.picks.indexOf(it), 1); this.picks.push(it); }
    else { it = { k, n, t: 3.5 }; this.picks.push(it); if (this.picks.length > 5) this.picks.shift(); }
    it.name = name; it.total = total;
    this.drawPicks();
  }
  drawPicks() {
    this.pickEl.innerHTML = this.picks.map((p) => `<div class="pick${p.t < 0.6 ? ' fade' : ''}"><b>+${p.n}</b> ${p.name}<span>${p.total}</span></div>`).join('');
  }
  setBars(hp, food, breath, body) {
    const set = (id, v) => { const el = $(id); const w = `${Math.max(0, Math.min(100, v)).toFixed(0)}%`; if (el.style.width !== w) el.style.width = w; };
    set('bar-hp', hp); set('bar-food', food); set('bar-breath', breath * 100);
    $('bar-breath-row').classList.toggle('hidden', breath >= 0.999);
    $('bars').classList.toggle('low', hp < 30);
    if (body) {
      set('bar-water', body.water); set('bar-energy', body.energy); set('bar-heat', body.heat);
      $('bar-heat-row').classList.toggle('hot', body.heat > 85);
      const t = body.tempText(), el = $('temp'), row = $('temp-row');
      if (el.textContent !== t) el.textContent = t;
      if (row.dataset.w !== body.where) { row.className = `bar-row ${body.where}`; row.dataset.w = body.where; }
    }
  }
  // Asleep: the screen goes dark (text: what's happening), or back to normal.
  setSleep(on, text) {
    $('sleep').classList.toggle('hidden', !on);
    if (text) $('sleep-text').textContent = text;
  }
  // The dive tank: frac 0..1 (null: no dive set). Shown underwater (and while the compressor fills it).
  setTank(frac, secs, under) {
    const row = $('bar-tank-row'), show = frac !== null && under;
    row.classList.toggle('hidden', !show);
    if (!show) return;
    const w = `${Math.max(0, Math.min(100, frac * 100)).toFixed(0)}%`, el = $('bar-tank');
    if (el.style.width !== w) el.style.width = w;
    const t = `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
    if ($('tank-time').textContent !== t) $('tank-time').textContent = t;
    row.classList.toggle('low', secs < 30);
  }
  // The compass: heading in degrees (0 = north, 90 = east); mark: bearing of the quest marker, or null.
  setCompass(heading, mark) {
    const c = this.compassEl || (this.compassEl = $('compass'));
    const key = `${Math.round(heading)}|${mark === null ? '' : Math.round(mark)}`;
    if (!c || key === this.compassKey) return;
    this.compassKey = key;
    const g = c.getContext('2d'), W = c.width, H = c.height, PX = 2.2; // pixels per degree
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(8,30,38,0.55)'; g.beginPath(); g.roundRect(0, 0, W, H, 6); g.fill();
    const rel = (b) => (((b - heading) % 360) + 540) % 360 - 180;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let b = 0; b < 360; b += 15) {
      const x = W / 2 + rel(b) * PX;
      if (x < 4 || x > W - 4) continue;
      const card = b % 90 === 0, half = b % 45 === 0;
      if (half) { g.fillStyle = card ? (b === 0 ? '#ff7a6a' : '#fff3d6') : '#bfe8e0'; g.font = `bold ${card ? 13 : 10}px Trebuchet MS, sans-serif`; g.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][b / 45], x, H / 2 + 1); }
      else { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x - 0.5, H - 8, 1, 5); }
    }
    if (mark !== null) {
      const r = Math.max(-52, Math.min(52, rel(mark))), x = W / 2 + r * PX;
      g.fillStyle = '#ffd24a'; g.beginPath(); g.moveTo(x, 2); g.lineTo(x + 5, 7); g.lineTo(x, 12); g.lineTo(x - 5, 7); g.closePath(); g.fill();
    }
    g.fillStyle = '#fff'; g.fillRect(W / 2 - 1, H - 4, 2, 4); g.fillRect(W / 2 - 1, 0, 2, 3);
  }
  setPoison(v) { if (v !== this.poisoned) { this.poisoned = v; document.getElementById('bar-hp')?.classList.toggle('poisoned', v); } }
  flashHurt(k) {
    const el = $('hurt');
    el.style.transition = 'none'; el.style.opacity = String(0.35 + k * 0.5);
    requestAnimationFrame(() => { el.style.transition = 'opacity 0.8s'; el.style.opacity = '0'; });
  }
  showDeath(reason) {
    $('death').classList.toggle('hidden', !reason);
    if (reason) $('death-reason').textContent = reason;
  }
  setBuildInfo(text, why, keys) {
    if (this.buildEl.textContent !== text) this.buildEl.textContent = text;
    if (this.whyEl.textContent !== why) this.whyEl.textContent = why;
    if (keys && this.keysEl.textContent !== keys) this.keysEl.textContent = keys;
  }
  setPlayers(names) {
    const html = names.map((n) => `<li>${n.replace(/[<&>]/g, '')}</li>`).join('');
    if (this.listEl.innerHTML !== html) this.listEl.innerHTML = html;
  }
  toggleMap(v) { this.mapEl.classList.toggle('hidden', !v); }
  get mapOpen() { return !this.mapEl.classList.contains('hidden'); }

  buildMapImage() {
    const { N, h } = this.terrain.grid;
    const c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), img = g.createImageData(N, N);
    for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
      const y = h[k * N + i], o = (k * N + i) * 4;
      let r, gg, b;
      if (y < -0.2) { const d = Math.min(1, -y / 16); r = 30 + (1 - d) * 60; gg = 110 + (1 - d) * 90; b = 150 + (1 - d) * 40; }
      else if (y < 2.2) { r = 230; gg = 212; b = 160; }
      else if (y > 26) { r = 150; gg = 145; b = 135; }
      else { const t = y / 26; r = 90 + t * 40; gg = 150 - t * 20; b = 70; }
      // contour lines
      if (y > 2.2 && Math.abs((y % 6) - 0) < 0.35) { r *= 0.85; gg *= 0.85; b *= 0.85; }
      img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.mapImage = c;
  }
  drawMap(self, others) {
    if (!this.mapImage) this.buildMapImage();
    const cv = this.mapCanvas, S = cv.width, g = cv.getContext('2d');
    const half = this.terrain.grid.half, view = 600; // show -600..600 m
    const toPx = (x) => ((x + view) / (2 * view)) * S;
    g.fillStyle = '#1e6e96'; g.fillRect(0, 0, S, S);
    const src = this.mapImage.width, k = src / (2 * half);
    g.drawImage(this.mapImage, (half - view) * k, (half - view) * k, 2 * view * k, 2 * view * k, 0, 0, S, S);
    g.font = 'bold 15px Trebuchet MS, sans-serif'; g.textAlign = 'center';
    for (const isl of this.gen.islands) {
      if (isl.type === 'sandbar') continue;
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(isl.name, toPx(isl.x) + 1, toPx(isl.z) - isl.r * (S / (2 * view)) * 0.2 + 1);
      g.fillStyle = '#fff8e0'; g.fillText(isl.name, toPx(isl.x), toPx(isl.z) - isl.r * (S / (2 * view)) * 0.2);
    }
    g.font = '13px Trebuchet MS, sans-serif';
    for (const o of others) {
      g.fillStyle = o.color; g.beginPath(); g.arc(toPx(o.x), toPx(o.z), 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#fff'; g.fillText(o.name, toPx(o.x), toPx(o.z) - 9);
    }
    // you: an arrow
    const x = toPx(self.x), y = toPx(self.z);
    g.save(); g.translate(x, y); g.rotate(-self.yaw);
    g.fillStyle = '#ff4b3a'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}
