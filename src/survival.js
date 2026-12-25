// The body: water (thirst), energy (tiredness and sleep) and heat (the sun), and the air temperature around you.
// Health and food live in game.js; this adds the rest and is ticked from Game.updateSurvival.
import * as THREE from 'three';
import { sunDirection, clockText } from './sky.js';
import { SLEEP_HOURS, isNight } from './clock.js';
import { SEA } from './gen.js';
import { PALM_TOP } from './vegetation.js';

// What each drink gives (0 drinks the first of these you have). Coconuts and boiled water leave you a shell.
export const DRINK = {
  freshwater: { water: 40, shell: 1 },
  coconut: { water: 30, food: 6, shell: 1 },
  tea: { water: 25, food: 14, hp: 10 },
};
export const THIRST_MINUTES = 18;  // full to empty (faster when hot or running): always quicker than food (45 min)
export const AWAKE_MINUTES = 40;   // energy, full to empty: about two days and nights awake
const SLEEP_BED = 30, SLEEP_GROUND = 70; // seconds of sleep from empty to rested
const DROP_OFF = 3;                // seconds before you're really asleep
const COMFORT = 33;                // feels hotter than this: you heat up; cooler: you cool down

// A tree's crown, as a ball the sun can be behind: [height up the trunk, radius], times the tree's size.
const CROWNS = { palm: [6.8, 2.6], jungle: [6.8, 3], mangrove: [3.2, 2.2], banana: [3, 1.6] };

export class Body {
  constructor(game) {
    this.g = game;
    this.water = 100; this.energy = 100; this.heat = 0;
    this.air = 28; this.felt = 28; this.where = 'shade';
    this.sleeping = null;         // { bed, t, out, ready, passed } while asleep
    this.others = { ids: [], awake: [] }; // who else sleeps, and who is still up (from the server)
    this.shadeT = 0; this.shade = false;
    this.warned = {};
    this._sun = new THREE.Vector3(); this._o = new THREE.Vector3();
  }

  // ----- the weather on your skin -----
  // Air: 24 °C at night, about 32 °C at midday, a little cooler up a mountain.
  airTemp(phase, y) {
    const sun = sunDirection(phase, this._sun);
    const day = Math.max(0, sun.y / 0.935);
    return 24 + 8.5 * Math.pow(day, 0.8) - Math.max(0, y - 10) * 0.06;
  }
  // Is something between you and the sun? A roof or floor, a hill, a tree's crown. Checked a few times a second.
  inShade(eye, sun) {
    const g = this.g;
    if (g.build.pieces.size && g.build.raycast(eye, sun, 40, true)) return true;
    if (g.terrain.raycast(eye, sun, 60)) return true;
    for (const c of g.veg.colliders) {
      const cr = CROWNS[c.kind];
      if (!cr) continue;
      const s = c.s || 1, o = this._o.set(c.x, c.y + cr[0] * s, c.z);
      if (c.kind === 'palm' && c.rot !== undefined) { // a palm's crown leans out from its trunk
        const lean = PALM_TOP.x * s;
        o.x += Math.cos(c.rot) * lean; o.z -= Math.sin(c.rot) * lean;
      }
      o.sub(eye); const r = cr[1] * s;
      const t = o.dot(sun);
      if (t > 0 && o.lengthSq() - t * t < r * r) return true;
    }
    return false;
  }

  // ----- every frame -----
  update(dt, phase) {
    const g = this.g, p = g.player, eye = g.camera.position;
    this.justWoke = false;
    const sun = sunDirection(phase, this._sun), day = Math.max(0, sun.y / 0.935);
    this.air = this.airTemp(phase, p.pos.y);
    this.shadeT -= dt;
    if (this.shadeT <= 0) { this.shadeT = 0.25; this.shade = day > 0.05 && this.inShade(eye, sun); }
    const wet = p.swimming || p.pos.y < SEA - 0.4 || p.underwater;
    const fire = g.nearFire?.();
    const running = !this.sleeping && p.onGround && p.speed > 5.5;
    let felt = this.air, where = day < 0.05 ? 'night' : this.shade ? 'shade' : 'sun';
    if (wet) { felt -= 7; where = 'water'; }         // a swim cools you right down, sun or not
    else if (where === 'sun') felt += 10 * day;     // standing in the sun
    if (fire) { felt += 5; if (where !== 'water') where = 'fire'; }
    this.felt = felt; this.where = where;

    // heat: builds up above COMFORT (faster running), cools off below it (fast in the water)
    const effective = felt + (running ? 3 : 0);
    if (effective > COMFORT) this.heat += (effective - COMFORT) * 0.065 * dt; // full midday sun: about 2.5 minutes to overheat
    else this.heat -= ((COMFORT - effective) * 0.9 + 0.6) * dt;
    this.heat = Math.max(0, Math.min(100, this.heat));

    // thirst and tiredness
    const hot = 1 + this.heat / 100 + (running ? 0.3 : 0);
    this.water = Math.max(0, this.water - dt * (100 / (THIRST_MINUTES * 60)) * hot * (this.sleeping ? 0.6 : 1));
    if (this.sleeping) {
      this.sleeping.t += dt;
      this.energy = Math.min(100, this.energy + dt * (100 / (this.sleeping.bed ? SLEEP_BED : SLEEP_GROUND)));
    } else this.energy = Math.max(0, this.energy - dt * (100 / (AWAKE_MINUTES * 60)) * (running ? 1.6 : 1));

    // what it does to you
    if (this.water <= 0) g.hurt(dt * 1.2, null, 'thirst');
    if (this.heat >= 100) g.hurt(dt * 1.5, null, 'heat');
    p.tired = this.energy < 15 || this.heat >= 100; // no sprinting; a bit slower
    if (!this.sleeping && this.energy <= 0) { this.sleep(false, true); }
    this.warn('heat', this.heat > 70, 'You are getting very hot: find some shade or go for a swim', 4);
    this.warn('cook', this.heat >= 100, 'You are overheating! Get out of the sun, now', 4);
    this.warn('thirst', this.water < 20, 'You are thirsty: drink (0). Some palms have coconuts (E to shake them down)', 4.5);
    this.warn('tired', this.energy < 15 && !this.sleeping, 'You are exhausted: sleep in a bed (E) or on the ground (Z)', 4.5);

    // too hot, too thirsty or starving: you wake up (passed out, only once you've come round a little)
    if (this.sleeping && !this.sleeping.passed && (this.heat >= 100 || this.water <= 0 || g.food <= 0) && (!this.sleeping.out || this.energy > 15)) {
      this.wake(this.heat >= 100 ? 'You wake up far too hot: get into the shade!' : this.water <= 0 ? 'You wake up parched: find something to drink' : 'You wake up starving');
    }
    if (this.sleeping) this.sleepOn(dt);
    if (this.sleeping && !this.sleeping.passed) {
      const wake = (this.energy >= 100 && this.sleeping.t > DROP_OFF + 1 && (!this.sleeping.ready || this.sleeping.out)) || (this.sleeping.t > 1 && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyE', 'KeyZ'].some((k) => g.input.pressed(k)));
      if (wake) { this.wake(this.energy >= 100 ? 'You wake up rested' : 'You get up'); this.justWoke = true; }
    }
  }
  warn(key, on, text, secs) {
    if (on && !this.warned[key]) { this.warned[key] = true; this.g.hud.toast(text, secs); }
    else if (!on) this.warned[key] = false;
  }

  // ----- sleep -----
  sleep(bed, passedOut = false) {
    const g = this.g, p = g.player;
    if (this.sleeping || g.dead || g.ride) return false;
    if (!passedOut && !this.canSleep()) { g.hud.toast('You are not tired yet: sleep at night, or when your energy is lower', 2.5); return false; }
    if (!passedOut && (p.swimming || !p.onGround)) { g.hud.toast('You can only sleep on solid ground', 2); return false; }
    this.sleeping = { bed, t: 0, out: passedOut, ready: false, passed: 0 };
    p.busy = true; p.lying = true;
    g.hud.setSleep?.(true, passedOut ? 'You passed out from exhaustion…' : bed ? 'Sleeping in your bed…' : 'Sleeping on the ground…');
    if (passedOut) g.hud.toast('You passed out from exhaustion', 3);
    return true;
  }
  // Tired, or it's night, or a friend is asleep and waiting for you.
  canSleep() { return this.energy <= 90 || isNight(this.g.dayPhase()) || this.others.ids.length > 0; }
  // Asleep. Once you've dropped off, and nothing is after you, you count as asleep; when everyone in the world does,
  // the clock moves on SLEEP_HOURS (Net 'time' -> pass()). Until then you rest, and time goes on as usual.
  sleepOn(dt) {
    const g = this.g, s = this.sleeping;
    if (s.passed) { s.passed -= dt; if (s.passed <= 0) { const bed = s.bed; this.wake(); this.justWoke = true; g.hud.toast(`You slept ${SLEEP_HOURS} hours: it's ${clockText(g.dayPhase())}${bed ? '' : ' (a bed rests you better)'}`, 4); } return; }
    const threat = g.sleepThreat(), ready = s.t > DROP_OFF && !threat;
    if (ready !== s.ready) { s.ready = ready; g.net.sendSleep(ready); }
    const up = this.others.awake.filter((id) => id !== g.net.id).map((id) => g.net.peers.get(id)).filter(Boolean);
    const text = threat && s.t > DROP_OFF ? `${threat}: you sleep badly, and the hours won't pass` : ready && up.length ? `${this.energy >= 100 ? 'Rested' : 'Asleep'}. ${SLEEP_HOURS} hours pass once ${up.join(' and ')} ${up.length > 1 ? 'sleep' : 'sleeps'} too` : s.out ? 'You passed out from exhaustion…' : s.bed ? 'Sleeping in your bed…' : 'Sleeping on the ground…';
    if (text !== s.text) { s.text = text; g.hud.setSleep?.(true, text); }
  }
  // The hours have passed while you slept: rested, healed, but hungrier and thirstier. A bed does you more good.
  pass(secs, hours, foodMinutes) {
    const g = this.g, s = this.sleeping;
    if (!s) return;
    s.passed = 2; g.hud.setSleep?.(true, `${hours} hours pass…`);
    this.energy = s.bed ? 100 : Math.min(100, this.energy + 65);
    if (g.food > 10 && this.water > 10) g.hp = Math.min(100, g.hp + (s.bed ? 100 : 50));
    if (!g.creative) { // you never wake up dying: a little is left
      this.water = Math.max(Math.min(this.water, 8), this.water - secs * (100 / (THIRST_MINUTES * 60)) * 0.6);
      g.food = Math.max(Math.min(g.food, 8), g.food - secs * (100 / (foodMinutes * 60)) * 0.8);
    }
    this.heat = Math.min(this.heat, 10); g.poison = null;
  }
  wake(text) {
    const g = this.g, p = g.player;
    if (!this.sleeping) return;
    if (this.sleeping.ready && !this.sleeping.passed) g.net.sendSleep(false);
    this.sleeping = null;
    p.busy = false; p.lying = false;
    g.hud.setSleep?.(false);
    if (text) g.hud.toast(text, 1.5);
  }

  // ----- drinking -----
  drink(key) {
    const g = this.g, d = DRINK[key];
    if (!d || !(g.inv[key] > 0)) return false;
    g.inv[key]--;
    if (d.shell) g.inv.cocoShell = (g.inv.cocoShell || 0) + 1;
    g.invChanged = true;
    this.water = Math.min(100, this.water + d.water);
    this.heat = Math.max(0, this.heat - 8); // a cool drink
    if (d.food) g.food = Math.min(100, g.food + d.food);
    if (d.hp) g.hp = Math.min(100, g.hp + d.hp);
    return true;
  }
  bestDrink() { return Object.keys(DRINK).find((k) => this.g.inv[k] > 0) || null; }

  // what the HUD shows next to the bars
  tempText() {
    const w = { sun: 'in the sun', shade: 'in the shade', water: 'in the water', fire: 'by the fire', night: 'at night' }[this.where];
    return `${Math.round(this.felt)}°C ${w}`;
  }
  respawn() { this.water = Math.max(this.water, 60); this.energy = Math.max(this.energy, 60); this.heat = 0; this.wake(); }
}
