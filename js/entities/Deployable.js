/**
 * Deployable.js — placeable gadgets (mini-turret, riot barricade, healing beacon, cryo trap,
 * laser tripwire, disruptor jammer) plus the Abilities dispatcher that implements every
 * operator Tactical and Ultimate defined in config/operators.js.
 */
import * as THREE from 'three';
import { Style, boxMesh as B, cylMesh as C } from '../engine/ProceduralAssets.js';
import { WeaponState } from './Weapon.js';
import { WEAPONS } from '../config/weapons.js';
import { TEAMS } from '../config/operators.js';

const TURRET_ST = { id: 'turret', cat: 'smg', dmg: 7, head: 1.4, leg: 1, pellets: 1, range: [22, 38], minMult: 0.55, pen: 0.1, muzzleVel: 0, suppressed: false, flash: 0, splash: 0 };
const _f = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const teamColor = (t) => (TEAMS[t] ? TEAMS[t].color : 0xffd23f);

export class Deployable {
  constructor(game, kind, owner, x, y, z, o = {}) {
    this.game = game; this.kind = kind; this.owner = owner; this.team = owner.team;
    this.pos = new THREE.Vector3(x, y, z); this.alive = true; this.hittable = o.hittable ?? true;
    this.hp = o.hp ?? 100; this.life = o.life ?? 20; this.age = 0; this.yaw = o.yaw || 0; this.hr = 0.3; this.hh = 0.8;
    this.group = new THREE.Group(); this.group.position.set(x, y, z); this.group.rotation.y = this.yaw;
    game.renderer.scene.add(this.group);
    this.cool = 0; this.scanT = 0; this.target = null; this.acc = 0; this.armed = false;
    this._build(o);
    game.deployables.push(this);
    Style.apply(this.group);
  }

  _build(o) {
    const g = this.group, tc = teamColor(this.team);
    const dark = { c: 0x2a2e35, rough: 0.5, metal: 0.7 }, glow = { c: tc, em: tc, emI: 2, rough: 1 };
    this.glowSpec = glow;
    switch (this.kind) {
      case 'turret':
        B(g, 0.5, 0.1, 0.5, 0, 0.05, 0, dark, { wire: false }); C(g, 0.06, 0.06, 0.4, 0, 0.3, 0, dark, 'y', { wire: false });
        this.head = new THREE.Group(); this.head.position.y = 0.55; g.add(this.head);
        B(this.head, 0.34, 0.22, 0.4, 0, 0, 0, dark, { wire: false }); C(this.head, 0.03, 0.03, 0.5, 0.07, 0, -0.4, dark, 'z', { wire: false }); C(this.head, 0.03, 0.03, 0.5, -0.07, 0, -0.4, dark, 'z', { wire: false });
        B(this.head, 0.1, 0.06, 0.04, 0, 0.08, -0.2, glow, { deco: false });
        this.hr = 0.3; this.hh = 0.9; this.hp = o.hp ?? 150; break;
      case 'beacon':
        C(g, 0.3, 0.3, 0.1, 0, 0.05, 0, dark, 'y', { wire: false }); C(g, 0.06, 0.06, 0.6, 0, 0.4, 0, { c: 0x40ff90, em: 0x40ff90, emI: 2, rough: 1 }, 'y', { deco: false });
        this.ring = new THREE.Mesh(new THREE.RingGeometry(5.3, 5.6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff90, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
        this.ring.position.y = 0.05; this.ring.userData.keepMat = true; g.add(this.ring);
        this.hr = 0.35; this.hh = 0.9; this.hp = o.hp ?? 80; break;
      case 'cryo':
        C(g, 0.4, 0.4, 0.08, 0, 0.04, 0, { c: 0x9fe8ff, em: 0x40b8ff, emI: 1.2, rough: 0.3 }, 'y', { wire: false }); C(g, 0.12, 0.02, 0.22, 0, 0.17, 0, { c: 0xd8f6ff, em: 0x60c8ff, emI: 1.5, rough: 0.2 }, 'y', { wire: false });
        this.hr = 0.4; this.hh = 0.3; this.hp = o.hp ?? 60; break;
      case 'jammer':
        B(g, 0.3, 0.22, 0.3, 0, 0.11, 0, dark, { wire: false }); C(g, 0.015, 0.015, 0.5, 0, 0.45, 0, dark, 'y', { deco: false }); B(g, 0.06, 0.06, 0.06, 0, 0.72, 0, glow, { deco: false });
        this.hr = 0.25; this.hh = 0.8; this.hp = o.hp ?? 60; break;
      case 'tripwire': {
        const L = 2.2; this.p1 = new THREE.Vector3(Math.cos(this.yaw) * L, 0, -Math.sin(this.yaw) * L).add(this.pos); this.p2 = new THREE.Vector3(-Math.cos(this.yaw) * L, 0, Math.sin(this.yaw) * L).add(this.pos);
        this.pos.y += 0; for (const s of [1, -1]) B(g, 0.1, 0.4, 0.1, s * L, 0.3, 0, dark, { wire: false });
        this.beam = B(g, L * 2, 0.012, 0.012, 0, 0.45, 0, { c: 0xff2020, em: 0xff2020, emI: 3, rough: 1 }, { deco: false });
        this.hr = 0.2; this.hh = 0.5; this.hp = o.hp ?? 40; this.hittable = true; break;
      }
      case 'barricade': {
        const alongX = !!o.alongX, w = alongX ? 3.4 : 0.4, d = alongX ? 0.4 : 3.4;
        this.group.rotation.y = 0;
        B(g, w, 1.6, d, 0, 0.8, 0, { c: 0x4d5560, tex: 'diamond', rough: 0.6, metal: 0.6 }, { wire: true });
        B(g, alongX ? 3.5 : 0.1, 0.12, alongX ? 0.1 : 3.5, 0, 1.5, 0, { c: 0xe8c21a, em: 0x4a3c00, rough: 0.5 }, { deco: false });
        this.box = this.game.world.addBox({ x: this.pos.x, y: this.pos.y, z: this.pos.z, w, h: 1.6, d, mat: 'metal', hp: 450, dynamic: true, visual: false });
        this.box.onDestroy = () => this.destroy();
        this.hittable = false; this.life = o.life ?? 28; break;
      }
    }
  }

  recolor() {
    const tc = teamColor(this.team);
    if (this.glowSpec) { this.glowSpec.c = tc; this.glowSpec.em = tc; Style.apply(this.group); }
  }

  hitBox() { const p = this.pos; return { minX: p.x - this.hr, maxX: p.x + this.hr, minY: p.y, maxY: p.y + this.hh, minZ: p.z - this.hr, maxZ: p.z + this.hr }; }

  takeDamage(dmg, atk) {
    if (!this.alive) return null;
    this.hp -= dmg;
    this.game.fx.burst(_a.set(this.pos.x, this.pos.y + 0.5, this.pos.z), _b.set(0, 1, 0), 3, [1, 0.8, 0.4], 3);
    const killed = this.hp <= 0;
    if (killed) { this.destroy(); if (atk && atk.isCombatant && atk.team !== this.team) { atk.score += 25; atk.addUlt && atk.addUlt(6); } }
    return { dealt: dmg, killed };
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    const g = this.game;
    g.fx.burst(_a.set(this.pos.x, this.pos.y + 0.4, this.pos.z), _b.set(0, 1, 0), 14, [1, 0.7, 0.3], 5);
    if (this.kind !== 'barricade') g.sound.impact('metal', this.pos);
    if (this.box) g.world.removeBox(this.box);
    this.group.parent && this.group.parent.remove(this.group);
    this.group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.userData.keepMat && o.material) o.material.dispose(); });
    if (this.owner.deployed) this.owner.deployed[this.kind] = null;
  }

  update(dt) {
    if (!this.alive) return;
    const g = this.game, t = g.time;
    this.age += dt;
    if (this.age > this.life) { this.destroy(); return; }
    if (this.owner.passive === 'tech' && this.hp < 150 && this.kind !== 'barricade') this.hp = Math.min(this.kind === 'turret' ? 150 : 100, this.hp + 6 * dt);
    this.cool -= dt;
    switch (this.kind) {
      case 'turret': this._turret(dt); break;
      case 'beacon': {
        this.ring.scale.setScalar(1 + Math.sin(this.age * 3) * 0.03); this.acc += dt;
        if (this.acc >= 0.25) { this.acc = 0; for (const c of g.combatants) if (c.alive && c.team === this.team && Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z) < 5.5 && Math.abs(c.pos.y - this.pos.y) < 2.5) c.heal(3.2); }
        break;
      }
      case 'jammer':
        this.acc += dt;
        if (this.acc >= 0.5) { this.acc = 0; for (const c of g.combatants) if (c.alive && c.team !== this.team && Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z) < 24) c.until.jammed = t + 1.2; }
        break;
      case 'cryo':
        if (this.age > 0.8) for (const c of g.combatants) {
          if (!c.alive || c.team === this.team || Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z) > 3.2 || Math.abs(c.pos.y - this.pos.y) > 2) continue;
          this._cryoBurst(); break;
        }
        break;
      case 'tripwire':
        if (this.age > 1) for (const c of g.combatants) {
          if (!c.alive || c.team === this.team || c.pos.y > this.pos.y + 1.4) continue;
          if (this._segDist(c.pos.x, c.pos.z) < 0.55) { g.ballistics.explode(_a.set(this.pos.x, this.pos.y + 0.5, this.pos.z).clone(), 5.2, 120, this.owner, { weapon: 'tripwire', size: 1.1 }); this.destroy(); break; }
        }
        break;
    }
  }

  _segDist(x, z) {
    const ax = this.p1.x, az = this.p1.z, bx = this.p2.x, bz = this.p2.z, dx = bx - ax, dz = bz - az;
    let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz); t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
  }

  _cryoBurst() {
    const g = this.game;
    g.sound.ability('cryo');
    for (let i = 0; i < 40; i++) { const a = Math.random() * 6.283, s = 2 + Math.random() * 5; g.fx.sparks.spawn(this.pos.x, this.pos.y + 0.3, this.pos.z, Math.cos(a) * s, 2 + Math.random() * 3, Math.sin(a) * s, 0.8, 0.12, 0.03, 0.5, 0.85, 1, 1); }
    for (const c of g.combatants) if (c.alive && c.team !== this.team && Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z) < 5.5) { c.until.slow = g.time + 5; c.slowMult = 0.4; c.onSlowed && c.onSlowed(); }
    this.destroy();
  }

  _turret(dt) {
    const g = this.game;
    this.scanT -= dt;
    const mz = _a.set(this.pos.x, this.pos.y + 0.6, this.pos.z);
    if (this.scanT <= 0) {
      this.scanT = 0.18; this.target = null; let best = 1e9;
      for (const c of g.combatants) {
        if (!c.alive || c.team === this.team) continue;
        const d = Math.hypot(c.pos.x - mz.x, c.pos.z - mz.z);
        if (d > 34 || d >= best || (c.has('cloak') && d > 6)) continue;
        if (!g.world.hasLOS(mz.x, mz.y, mz.z, c.pos.x, c.pos.y + 1.2, c.pos.z)) continue;
        best = d; this.target = c;
      }
    }
    const tg = this.target;
    if (!tg || !tg.alive) return;
    const dx = tg.pos.x - mz.x, dz = tg.pos.z - mz.z, want = Math.atan2(-dx, -dz);
    let diff = want - this.head.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.head.rotation.y += Math.max(-7 * dt, Math.min(7 * dt, diff));
    if (Math.abs(diff) < 0.18 && this.cool <= 0) {
      this.cool = 0.09;
      _d.set(dx, tg.pos.y + 1.15 - mz.y, dz).normalize();
      for (let k = 0; k < 2; k++) { /* two-barrel alternate spread */ }
      const dir = _b.copy(_d); dir.x += (Math.random() - 0.5) * 0.04; dir.y += (Math.random() - 0.5) * 0.04; dir.z += (Math.random() - 0.5) * 0.04; dir.normalize();
      g.ballistics.fire(this, mz, dir, TURRET_ST, { visualOrigin: _d.clone().multiplyScalar(0.7).add(mz) });
      g.sound.gunshot({ cat: 'smg', rpm: 700, id: 'turret' }, { pos: mz, suppressed: false, local: false });
      g.fx.flashLight(_d.clone().multiplyScalar(0.7).add(mz), 0xffc070, 1.6, 0.04);
    }
  }
}

/* ============================================================================
 * ABILITIES
 * ========================================================================== */
const forwardPoint = (g, c, dist) => {
  const x = c.pos.x - Math.sin(c.yaw) * dist, z = c.pos.z - Math.cos(c.yaw) * dist;
  return { x, z, y: g.world.groundAt(x, z, c.pos.y + 0.6, 0.2) };
};
function place(g, c, kind, dist, o = {}) {
  c.deployed = c.deployed || {};
  if (c.deployed[kind] && c.deployed[kind].alive) c.deployed[kind].destroy();
  const p = dist ? forwardPoint(g, c, dist) : { x: c.pos.x, y: c.pos.y, z: c.pos.z };
  const d = new Deployable(g, kind, c, p.x, p.y, p.z, { yaw: c.yaw, ...o });
  c.deployed[kind] = d; return d;
}

const TAC = {
  flash: (g, c) => !!g.projectiles.throw(c, 'flash'),
  smoke: (g, c) => !!g.projectiles.throw(c, 'smoke'),
  molotov: (g, c) => !!g.projectiles.throw(c, 'molotov'),
  sonar: (g, c) => !!g.projectiles.throw(c, 'sonar'),
  c4: (g, c) => !!g.projectiles.throw(c, 'c4'),
  barricade(g, c) {
    const p = forwardPoint(g, c, 2.6);
    for (const o of g.combatants) if (o.alive && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 2.0) return false;
    if (!g.world.isFree(p.x, p.y + 0.1, p.z, 0.8, 1.5)) return false;
    place(g, c, 'barricade', 2.6, { alongX: Math.abs(Math.sin(c.yaw)) < Math.abs(Math.cos(c.yaw)) }); return true;
  },
  beacon: (g, c) => { place(g, c, 'beacon', 0, { life: 10 }); return true; },
  turret: (g, c) => { place(g, c, 'turret', 1.4, { life: 30 }); return true; },
  tripwire: (g, c) => { place(g, c, 'tripwire', 1.8, { life: 70 }); return true; },
  cryo: (g, c) => { place(g, c, 'cryo', 1.8, { life: 45 }); return true; },
  jammer: (g, c) => { place(g, c, 'jammer', 0, { life: 14 }); return true; },
  grapple(g, c) {
    c.eyePos(_a); c.aimDir(_b);
    const h = g.world.raycast(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, 34);
    if (!h) return false;
    _f.set(_a.x + _b.x * h.t, _a.y + _b.y * h.t, _a.z + _b.z * h.t);
    g.fx.tracer(_d.set(_a.x + _b.x * 0.5, _a.y - 0.2, _a.z + _b.z * 0.5), _f, 0x66ffcc, 1.6);
    c.body.vel.set(_b.x * 26, _b.y * 26 + 4, _b.z * 26); c.body.onGround = false; c.body.noSnap = true; setTimeout(() => { c.body.noSnap = false; }, 300);
    return true;
  },
};

const ULT = {
  overdrive: (g, c, d) => { c.until.overdrive = g.time + d; },
  cloak: (g, c, d) => { c.until.cloak = g.time + d; },
  titan: (g, c, d) => { c.shield = 125; c.until.titan = g.time + 15; },
  nanosurge(g, c, d) {
    c.hp = c.maxHp; c.armor = c.maxArmor; c.until.nano = g.time + d;
    for (const o of g.combatants) if (o !== c && o.alive && o.team === c.team && o.pos.distanceTo(c.pos) < 12) { o.hp = o.maxHp; o.until.nano = g.time + d; }
    for (let i = 0; i < 40; i++) { const a = Math.random() * 6.283; g.fx.sparks.spawn(c.pos.x, c.pos.y + 0.5, c.pos.z, Math.cos(a) * 9, 2, Math.sin(a) * 9, 0.7, 0.14, 0.03, 0.4, 1, 0.6, 1); }
  },
  emp(g, c) {
    for (const d of g.deployables) if (d.alive && d.team !== c.team && d.pos.distanceTo(c.pos) < 28) d.takeDamage(9999, c);
    for (const o of g.combatants) if (o.alive && o.team !== c.team && o.pos.distanceTo(c.pos) < 28) { o.until.jammed = g.time + 6; o.until.emp = g.time + 6; }
    for (let i = 0; i < 80; i++) { const a = (i / 80) * 6.283; g.fx.sparks.spawn(c.pos.x, c.pos.y + 0.5, c.pos.z, Math.cos(a) * 24, 0.5, Math.sin(a) * 24, 0.9, 0.18, 0.05, 0.4, 0.7, 1, 1); }
    g.fx.flashLight(_a.set(c.pos.x, c.pos.y + 1, c.pos.z), 0x66aaff, 10, 0.3);
  },
  railpiercer: (g, c, d) => { c.until.rail = g.time + d; },
  cluster(g, c) {
    c.eyePos(_a); c.aimDir(_b);
    const h = g.world.raycast(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, 80);
    const tp = h ? new THREE.Vector3(_a.x + _b.x * h.t, _a.y + _b.y * h.t, _a.z + _b.z * h.t) : new THREE.Vector3(_a.x + _b.x * 40, 0, _a.z + _b.z * 40);
    for (let i = 0; i < 9; i++) g.schedule(0.7 + i * 0.45, () => {
      const p = new THREE.Vector3(tp.x + (Math.random() - 0.5) * 18, 0.3, tp.z + (Math.random() - 0.5) * 18);
      p.y = g.world.groundAt(p.x, p.z, 30, 0.1) + 0.3;
      g.ballistics.explode(p, 5, 95, c, { weapon: 'cluster', size: 1.3 });
    });
  },
  phase(g, c) {
    const dx = -Math.sin(c.yaw), dz = -Math.cos(c.yaw); let moved = 0, ny = c.pos.y;
    for (let s = 0.5; s <= 8; s += 0.5) {
      const nx = c.pos.x + dx * s, nz = c.pos.z + dz * s, y = g.world.groundAt(nx, nz, c.pos.y + 0.5, 0.25);
      if (Math.abs(y - c.pos.y) > 0.9 || !g.world.isFree(nx, y + 0.05, nz, 0.3, 1.75)) break;
      moved = s; ny = y;
    }
    if (moved < 1) return false;
    g.fx.burst(_a.set(c.pos.x, c.pos.y + 1, c.pos.z), _b.set(0, 1, 0), 22, [0.7, 0.5, 1], 5);
    c.pos.set(c.pos.x + dx * moved, ny, c.pos.z + dz * moved); c.vel.multiplyScalar(0.3);
    g.fx.burst(_a.set(c.pos.x, c.pos.y + 1, c.pos.z), _b.set(0, 1, 0), 22, [0.7, 0.5, 1], 5);
    c.onTeleport && c.onTeleport();
    return true;
  },
  aegis(g, c, d) {
    const spec = new THREE.Mesh(new THREE.SphereGeometry(4.5, 22, 14), new THREE.MeshBasicMaterial({ color: teamColor(c.team), transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
    spec.position.set(c.pos.x, c.pos.y, c.pos.z); g.renderer.scene.add(spec);
    g.domes.push({ x: c.pos.x, y: c.pos.y, z: c.pos.z, r: 4.5, team: c.team, until: g.time + d, mesh: spec });
  },
  dragon: (g, c, d) => { c.until.dragon = g.time + d; },
  hijack(g, c) {
    for (const d of g.deployables) if (d.alive && d.team !== c.team && d.pos.distanceTo(c.pos) < 16) { d.team = c.team; d.owner = c; d.age = 0; d.recolor(); g.fx.burst(_a.set(d.pos.x, d.pos.y + 0.5, d.pos.z), _b.set(0, 1, 0), 12, [0.3, 1, 0.5], 4); }
  },
  akimbo(g, c, d) {
    const ws = new WeaponState(WEAPONS.vector, null, null);
    ws.st.mag = 999; ws.ammo = 999; ws.st.rpm *= 1.15; ws.st.interval = 60 / ws.st.rpm; ws.isAkimbo = true;
    c.akimbo = ws; c.until.akimbo = g.time + d; c.onAkimbo && c.onAkimbo();
  },
};

export const Abilities = {
  tactical(g, c) {
    if (!c.alive) return false;
    const id = c.op.tactical.id;
    if (id === 'c4' && c.c4 && c.c4.alive) { c.c4.detonate(); return true; }
    if (c.tacCd > 0 || c.has('flash') && c.isBot) return false;
    if (TAC[id](g, c) === false) return false;
    c.tacCd = c.op.tactical.cd; g.sound.ability(id); c.onAbility && c.onAbility('tactical', id);
    return true;
  },
  ultimate(g, c) {
    if (!c.alive || c.ult < 100) return false;
    const id = c.op.ultimate.id;
    if (ULT[id](g, c, c.op.ultimate.dur) === false) return false;
    c.ult = 0; g.sound.ability('ultimate'); c.onAbility && c.onAbility('ultimate', id);
    return true;
  },
};
