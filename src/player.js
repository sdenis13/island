// First-person player: walking, sprinting, jumping, swimming and diving, colliding with the voxel terrain and trees.
import * as THREE from 'three';
import { SEA } from './gen.js';

export const EYE = 1.62, RADIUS = 0.32, HEIGHT = 1.8;
const STEP = 0.55, GRAVITY = 20;
const PIECE_HEIGHTS = [STEP + 0.02, 0.65, 0.73, 0.81, 0.89, 0.97, 1.05, 1.13, 1.21, 1.29, 1.37, 1.45, 1.53, 1.61, 1.69, HEIGHT - 0.05];
const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];

export class Player {
  constructor(camera, terrain, input) {
    this.camera = camera; this.terrain = terrain; this.input = input;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.onGround = false; this.swimming = false; this.fly = false;
    this.bob = 0; this.speed = 0; this.waitingForGround = true;
    this.colliders = [];
    this.stepT = 0;
  }
  spawn(sp) {
    this.pos.set(sp.x, sp.y + 0.3, sp.z); this.vel.set(0, 0, 0);
    this.yaw = sp.yaw ?? 0; this.pitch = -0.05; this.waitingForGround = true; this.onRaft = null;
  }
  get eye() { return this.camera.position; }
  get underwater() { return this.camera.position.y < SEA - 0.05; }
  lookDir(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyEuler(this.camera.rotation); }

  blocked(x, y, z) {
    const t = this.terrain;
    for (const h of [STEP + 0.02, 1.15, HEIGHT - 0.1]) {
      if (t.density(x, y + h, z) > 0) return true;
      for (const [ox, oz] of RING) if (t.density(x + ox * RADIUS, y + h, z + oz * RADIUS) > 0) return true;
    }
    // built pieces (walls, floors, beams...)
    const b = this.build;
    if (b && b.pieces.size) {
      const ids = b.near(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
      if (ids.size) {
        for (const h of PIECE_HEIGHTS) { // close enough together that no board (0.1 m) slips between them
          const low = h < 0.9; // stairs: each step is climbed, not bumped into
          if (b.pointInside(x, y + h, z, 0, ids, low)) return true;
          for (const [ox, oz] of RING) if (b.pointInside(x + ox * RADIUS, y + h, z + oz * RADIUS, 0, ids, low)) return true;
        }
      }
    }
    return false;
  }
  // Points on the body, for checking that a new piece doesn't trap the player.
  bodyPoints(pos = this.pos) {
    const out = [];
    for (const h of [0.1, 0.9, 1.7]) {
      out.push(new THREE.Vector3(pos.x, pos.y + h, pos.z));
      for (const [ox, oz] of RING) out.push(new THREE.Vector3(pos.x + ox * RADIUS, pos.y + h, pos.z + oz * RADIUS));
    }
    return out;
  }

  update(dt, sens) {
    const inp = this.input, t = this.terrain;
    // look
    const s = 0.0022 * sens;
    this.yaw -= inp.mouseDX * s;
    this.pitch -= inp.mouseDY * s * (inp.invertY ? -1 : 1);
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));

    if (inp.pressed('Backquote') && this.debug) { this.fly = !this.fly; this.vel.set(0, 0, 0); }
    if (this.seated) { this.speed = 0; this.onGround = false; this.setCamera(dt); return; } // riding a raft: the game moves us
    if (this.busy) { this.speed = 0; this.vel.set(0, 0, 0); this.setCamera(dt); return; } // busy with our hands (lighting a fire)
    // Don't simulate until the ground under us is meshed (avoids falling through on load / fast travel).
    if (!t.isLoaded(this.pos.x, this.pos.z)) { this.setCamera(dt); return; }
    if (this.waitingForGround) {
      const g = t.groundAt(this.pos.x, this.pos.y + 40, this.pos.z, 80);
      if (g === null) { this.setCamera(dt); return; }
      if (g !== undefined) this.pos.y = g;
      this.waitingForGround = false;
    }

    let fx = 0, fz = 0;
    if (inp.isDown('KeyW')) fz -= 1;
    if (inp.isDown('KeyS')) fz += 1;
    if (inp.isDown('KeyA')) fx -= 1;
    if (inp.isDown('KeyD')) fx += 1;
    const len = Math.hypot(fx, fz) || 1;
    fx /= len; fz /= len;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = fx * cos + fz * sin, wz = -fx * sin + fz * cos;
    const sprint = (inp.isDown('ShiftLeft') || inp.isDown('ShiftRight')) && !this.tired; // too tired or too hot to run

    if (this.fly) {
      const sp = sprint ? 40 : 12;
      const up = (inp.isDown('Space') ? 1 : 0) - (inp.isDown('KeyC') || inp.isDown('ControlLeft') ? 1 : 0);
      this.pos.x += wx * sp * dt; this.pos.z += wz * sp * dt; this.pos.y += up * sp * dt;
      this.speed = 0; this.setCamera(dt); return;
    }

    // swimming: the water is deeper than chest height
    const depth = SEA - this.pos.y;
    if (!this.swimming && depth > 1.25) this.swimming = true;
    else if (this.swimming && depth < 1.0 && this.onGround) this.swimming = false;

    const fin = this.fins && this.swimming ? 1.5 : 1; // a dive set's fins
    const target = (this.swimming ? (sprint ? 4.2 : 2.8) * fin : (sprint ? 7.2 : 4.5)) * (this.tired ? 0.88 : 1);
    const accel = this.onGround || this.swimming ? 12 : 3;
    this.vel.x += (wx * target - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wz * target - this.vel.z) * Math.min(1, accel * dt);
    if (!fx && !fz && (this.onGround || this.swimming)) { this.vel.x *= Math.max(0, 1 - 10 * dt); this.vel.z *= Math.max(0, 1 - 10 * dt); }

    if (this.swimming) {
      const dive = inp.isDown('KeyC') || inp.isDown('ControlLeft');
      const rise = inp.isDown('Space');
      const floatY = SEA - 1.45; // eyes just above the water
      if (dive) this.vel.y += (-3 * fin - this.vel.y) * Math.min(1, 4 * dt);
      else if (rise) this.vel.y += (3 * fin - this.vel.y) * Math.min(1, 4 * dt);
      else if (this.neutral && this.pos.y < floatY - 0.8) this.vel.y += (0 - this.vel.y) * Math.min(1, 3 * dt); // diving with a tank: you stay at your depth
      else this.vel.y += ((floatY - this.pos.y) * 2.5 - this.vel.y) * Math.min(1, 3 * dt);
      if (rise && this.pos.y > floatY - 0.1 && this.nearShoreLedge()) this.vel.y = 5.5; // climb out onto a ledge
    } else {
      this.vel.y -= GRAVITY * dt;
      if (this.onGround && inp.pressed('Space')) { this.vel.y = 6.6; this.onGround = false; }
    }
    // Space in the water next to a raft: pull yourself up onto its deck (swimming or wading, too low to jump on)
    if (inp.pressed('Space') && this.pos.y < SEA - 0.3 && this.climbAboard?.()) { this.setCamera(dt); return; }

    // horizontal movement, one axis at a time so we slide along walls, in small steps so a fast player (or a slow
    // frame) can't skip through a thin wall
    const hx0 = this.pos.x, hz0 = this.pos.z;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(this.vel.x), Math.abs(this.vel.z)) * dt / 0.04));
    for (let i = 0; i < steps; i++) {
      const nx = this.pos.x + (this.vel.x * dt) / steps;
      if (!this.blocked(nx, this.pos.y, this.pos.z)) this.pos.x = nx; else this.vel.x = 0;
      const nz = this.pos.z + (this.vel.z * dt) / steps;
      if (!this.blocked(this.pos.x, this.pos.y, nz)) this.pos.z = nz; else this.vel.z = 0;
    }
    // trees and rocks
    for (const c of this.colliders) {
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + RADIUS;
      if (d < min && d > 1e-4 && this.pos.y < c.y + c.h) { this.pos.x = c.x + (dx / d) * min; this.pos.z = c.z + (dz / d) * min; }
    }

    // vertical movement and ground
    let ny = this.pos.y + this.vel.y * dt;
    if (this.vel.y > 0 && (t.density(this.pos.x, ny + HEIGHT, this.pos.z) > 0 || this.build?.pointInside(this.pos.x, ny + HEIGHT, this.pos.z))) { this.vel.y = 0; ny = this.pos.y; }
    const reach = STEP + 0.1 + Math.max(0, -this.vel.y * dt);
    const g = t.groundAt(this.pos.x, this.pos.y + STEP + 0.05, this.pos.z, reach);
    let ground = typeof g === 'number' ? g : -Infinity;
    if (this.build && this.build.pieces.size) ground = Math.max(ground, this.build.groundAt(this.pos.x, this.pos.y + STEP + 0.05, this.pos.z, reach, RADIUS * 0.8, true));
    const deck = this.decks?.(this.pos.x, this.pos.z, this.pos.y + STEP + 0.05, reach, RADIUS * 0.8); // a raft
    if (deck && deck.y > ground) ground = deck.y;
    if (ground === -Infinity) { // off the centre ray: still standing if the ground under our edge is solid
      for (const [ox, oz] of RING) if (t.density(this.pos.x + ox * RADIUS * 0.9, this.pos.y - 0.04, this.pos.z + oz * RADIUS * 0.9) > 0) { ground = this.pos.y; break; }
    }
    const wasGround = this.onGround, y0 = this.pos.y;
    if (this.vel.y <= 0.01 && (ny <= ground + 0.001 || (wasGround && !this.swimming && ny - ground < 0.35))) {
      this.pos.y = ground; this.vel.y = 0; this.onGround = true;
      if (deck && deck.y === ground) this.swimming = false;
    } else {
      this.pos.y = ny; this.onGround = this.swimming ? false : (ny - ground < 0.05);
    }
    // stepping up or down onto something (a floor's edge, a step): the body moves at once, the eyes follow smoothly
    // (a slope or the stairs' ramp rises at most about 1:1, so only a bigger change than that counts as a step)
    if (wasGround && this.onGround && Math.abs(this.pos.y - y0) > Math.hypot(this.pos.x - hx0, this.pos.z - hz0) * 1.15 + 0.08) this.stepOff = Math.max(-0.7, Math.min(0.7, (this.stepOff || 0) - (this.pos.y - y0)));
    this.onRaft = this.onGround && deck && Math.abs(this.pos.y - deck.y) < 1e-3 ? deck.v : null; // standing on a raft: it carries us (src/game.js)
    if (!wasGround && this.onGround && this.lastFallV < -7) this.onLand?.(this.lastFallV);
    this.lastFallV = this.vel.y;
    // stuck inside the ground (e.g. a friend filled a cell on us): nudge up
    if (t.density(this.pos.x, this.pos.y + 0.9, this.pos.z) > 0.2) this.pos.y += 4 * dt;

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && this.speed > 0.5) {
      this.stepT += dt * this.speed * 0.42;
      if (this.stepT > 1) { this.stepT -= 1; this.onStep?.(); }
    }
    this.setCamera(dt);
  }

  // Onto a raft's deck from the water, if one is within reach: the body moves at once, the eyes follow.
  climbAboard() {
    const spot = this.boardSpot?.(this.pos.x, this.pos.z, this.pos.y);
    if (!spot) return false;
    if (this.blocked(spot.x, spot.y, spot.z)) return false;
    const dy = spot.y - this.pos.y;
    this.pos.set(spot.x, spot.y, spot.z); this.vel.set(0, 0, 0);
    this.swimming = false; this.onGround = true; this.onRaft = spot.v;
    this.stepOff = Math.max(-0.7, Math.min(0.7, (this.stepOff || 0) - dy * 0.5));
    this.onClimb?.();
    return true;
  }
  nearShoreLedge() {
    const d = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const x = this.pos.x + d.x * 0.7, z = this.pos.z + d.z * 0.7;
    return this.terrain.density(x, SEA - 0.2, z) > 0 && this.terrain.density(x, SEA + 1.2, z) <= 0;
  }

  setCamera(dt) {
    const moving = this.onGround && this.speed > 0.5;
    this.bob = moving ? this.bob + dt * this.speed * 2.2 : this.bob * Math.max(0, 1 - 8 * dt);
    const bobY = moving ? Math.sin(this.bob) * 0.045 : 0;
    const swimY = this.swimming ? Math.sin(performance.now() * 0.0018) * 0.05 : 0;
    this.stepOff = (this.stepOff || 0) * Math.exp(-14 * dt);
    if (Math.abs(this.stepOff) < 1e-3 || this.seated || this.fly) this.stepOff = 0;
    this.camera.position.set(this.pos.x, this.pos.y + (this.lying ? 0.35 : this.seated ? 1.05 : EYE) + bobY + swimY + this.stepOff, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  // Does a 1 m cell centred on an integer sample overlap our body?
  overlapsCell(x, y, z, pos = this.pos) {
    return Math.abs(pos.x - x) < 0.5 + RADIUS && Math.abs(pos.z - z) < 0.5 + RADIUS && pos.y < y + 0.5 && pos.y + HEIGHT > y - 0.5;
  }
}
