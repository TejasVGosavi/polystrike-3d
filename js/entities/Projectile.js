/**
 * Projectile.js — thrown grenades (frag, flash, smoke, molotov, sonar dart, C4 satchel)
 * and rockets. Grenades bounce off world geometry with simple restitution; hold-to-cook
 * reduces the remaining fuse.
 */
import * as THREE from 'three';
import { Style } from '../engine/ProceduralAssets.js';

const KINDS = {
  frag: { fuse: 3.5, color: 0x4a6a3a, r: 0.055 },
  flash: { fuse: 1.5, color: 0xe8e8e8, r: 0.05 },
  smoke: { fuse: 1.4, color: 0x8a9096, r: 0.06 },
  molotov: { fuse: 3.0, color: 0xd9662a, r: 0.06, impact: true },
  sonar: { fuse: 0.9, color: 0x30e0ff, r: 0.04, stick: true },
  c4: { fuse: 999, color: 0x3a3d33, r: 0.07, stick: true, box: true },
};

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Projectiles {
  constructor(game) {
    this.game = game; this.list = []; this.hazards = []; this._hz = 0;
    this.sphere = new THREE.SphereGeometry(1, 8, 6); this.sphere.userData.shared = true;
    this.cube = new THREE.BoxGeometry(1, 1, 1); this.cube.userData.shared = true;
  }

  /** Throw a grenade from the owner's eye. cooked = seconds already burned off the fuse. */
  throw(owner, type, cooked = 0) {
    const g = this.game, k = KINDS[type]; if (!k) return null;
    owner.eyePos(_a); owner.aimDir(_b);
    const spec = { c: k.color, rough: 0.5, metal: 0.3 };
    const mesh = new THREE.Mesh(k.box ? this.cube : this.sphere, Style.mat(spec)); mesh.userData.spec = spec;
    if (k.box) mesh.scale.set(0.16, 0.06, 0.1); else mesh.scale.setScalar(k.r);
    mesh.position.copy(_a).addScaledVector(_b, 0.4); g.renderer.scene.add(mesh);
    const speed = 15;
    const pr = { kind: type, owner, mesh, vel: new THREE.Vector3(_b.x * speed + owner.vel.x * 0.5, _b.y * speed + 3.2, _b.z * speed + owner.vel.z * 0.5), fuse: Math.max(0.15, k.fuse - cooked), alive: true, stuck: false, bounces: 0, r: k.r, k };
    this.list.push(pr);
    g.sound.grenadeBounce(mesh.position);
    if (type === 'c4') { if (owner.c4 && owner.c4.alive) owner.c4.detonate(); owner.c4 = pr; pr.detonate = () => this._explode(pr); }
    return pr;
  }

  rocket(owner, origin, dir, st) {
    const g = this.game;
    const spec = { c: 0x5a5f48, rough: 0.5, metal: 0.4 };
    const mesh = new THREE.Mesh(this.cube, Style.mat(spec)); mesh.userData.spec = spec; mesh.scale.set(0.09, 0.09, 0.5);
    mesh.position.copy(origin).addScaledVector(dir, 1.0); mesh.lookAt(_p.copy(mesh.position).add(dir)); g.renderer.scene.add(mesh);
    this.list.push({ kind: 'rocket', owner, mesh, vel: new THREE.Vector3().copy(dir).multiplyScalar(st.projectileSpeed || 42), st, alive: true, fuse: 6, r: 0.1 });
    g.fx.burst(mesh.position, dir.clone().negate(), 8, [1, 0.8, 0.5], 3);
  }

  update(dt) {
    const g = this.game, w = g.world;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (!p.alive) { this._free(p); this.list.splice(i, 1); continue; }
      p.fuse -= dt;
      if (p.kind === 'rocket') { this._updateRocket(p, dt); continue; }
      if (!p.stuck) {
        p.vel.y -= 20 * dt;
        const len = p.vel.length() * dt;
        if (len > 1e-5) {
          _a.copy(p.vel).normalize();
          const h = w.raycast(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, _a.x, _a.y, _a.z, len + p.r);
          if (h && h.t <= len + p.r) {
            p.mesh.position.addScaledVector(_a, Math.max(0, h.t - p.r - 0.005));
            if (p.k.impact) { this._explode(p); continue; }
            const dn = p.vel.x * h.nx + p.vel.y * h.ny + p.vel.z * h.nz;
            if (p.k.stick) { p.stuck = true; p.vel.set(0, 0, 0); p.mesh.position.addScaledVector(_n.set(h.nx, h.ny, h.nz), 0.02); if (p.kind === 'sonar') p.fuse = 0.7; }
            else {
              p.vel.x -= 1.6 * dn * h.nx; p.vel.y -= 1.6 * dn * h.ny; p.vel.z -= 1.6 * dn * h.nz;
              p.vel.multiplyScalar(0.72); p.bounces++;
              if (Math.abs(dn) > 1.5) g.sound.grenadeBounce(p.mesh.position);
              if (h.ny > 0.6 && p.vel.length() < 1.2) p.vel.set(0, 0, 0);
            }
          } else p.mesh.position.addScaledVector(_a, len);
        }
        p.mesh.rotation.x += dt * 6; p.mesh.rotation.z += dt * 4;
      }
      if (p.fuse <= 0 && p.kind !== 'c4') this._explode(p);
    }
    // burning ground
    this._hz += dt;
    if (this._hz >= 0.25) {
      this._hz = 0;
      const now = g.time;
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        if (h.until < now) { this.hazards.splice(i, 1); continue; }
        for (const c of g.combatants) {
          if (!c.alive || c.passive === 'fireImmune' && c === h.owner) continue;
          if (c.passive === 'fireImmune') continue;
          if (Math.hypot(c.pos.x - h.x, c.pos.z - h.z) < h.r && Math.abs(c.pos.y - h.y) < 2) {
            if (c.team === h.owner.team && c !== h.owner && !g.isFriendlyFire) continue;
            const res = c.takeDamage(h.dps * 0.25, h.owner, { weapon: 'molotov', burn: true }); c.ignite(h.owner, 2);
            if (res && h.owner.onDealt && c !== h.owner) h.owner.onDealt(c, res, {});
          }
        }
      }
    }
  }

  _updateRocket(p, dt) {
    const g = this.game, len = p.vel.length() * dt;
    _a.copy(p.vel).normalize();
    const h = g.world.raycast(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, _a.x, _a.y, _a.z, len + 0.2);
    let hitEnt = false;
    for (const c of g.combatants) {
      if (!c.alive || c === p.owner || c.team === p.owner.team && !g.isFriendlyFire) continue;
      if (Math.hypot(c.pos.x - p.mesh.position.x, c.pos.z - p.mesh.position.z) < 0.6 && p.mesh.position.y > c.pos.y && p.mesh.position.y < c.pos.y + 1.9) { hitEnt = true; break; }
    }
    if ((h && h.t <= len + 0.2) || hitEnt || p.fuse <= 0) {
      if (h) p.mesh.position.addScaledVector(_a, Math.max(0, h.t - 0.15));
      g.ballistics.explode(p.mesh.position.clone(), p.st.splash || 5.5, p.st.dmg, p.owner, { weapon: 'rpg7', size: 2.1, knock: 13, selfMult: 0.4 });
      p.alive = false; return;
    }
    p.mesh.position.addScaledVector(_a, len);
    g.fx.smoke.spawn(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, 0, 0.2, 0, 0.8, 0.25, 0.9, 0.6, 0.6, 0.6, 0.45);
    g.fx.sparks.spawn(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z, (Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5), 0.2, 0.09, 0.02, 1, 0.6, 0.2, 1);
  }

  _explode(p) {
    if (!p.alive) return;
    const g = this.game, pos = p.mesh.position;
    p.alive = false;
    if (p.owner.c4 === p) p.owner.c4 = null;
    switch (p.kind) {
      case 'frag': g.ballistics.explode(pos.clone(), 7, 130, p.owner, { weapon: 'frag', size: 1, selfMult: 0.6, knock: 6 }); break;
      case 'c4': g.ballistics.explode(pos.clone(), 6.5, 170, p.owner, { weapon: 'c4', size: 1.4, selfMult: 0.5, knock: 8 }); break;
      case 'flash': this.flash(pos, p.owner); break;
      case 'smoke':
        g.sound.smokePop(pos);
        g.world.smokes.push({ x: pos.x, y: pos.y + 1.2, z: pos.z, r: 5.5, until: performance.now() / 1000 + 14 });
        g.fx.smokeCloud(pos.x, pos.y + 0.6, pos.z, 5.5, 14); break;
      case 'molotov': {
        g.sound.molotov(pos);
        const ground = g.world.groundAt(pos.x, pos.z, pos.y + 0.3, 0.1);
        this.hazards.push({ x: pos.x, y: ground, z: pos.z, r: 3.6, until: g.time + 8, owner: p.owner, dps: 16 });
        g.fx.firePatch(pos.x, ground, pos.z, 3.6, 8); g.fx.flashLight(_p.set(pos.x, ground + 1, pos.z), 0xff7a2a, 4, 0.4); break;
      }
      case 'sonar': this.sonar(pos, p.owner); break;
    }
  }

  flash(pos, owner) {
    const g = this.game;
    g.sound.flashbang(pos); g.fx.flashLight(pos, 0xffffff, 14, 0.3);
    g.fx.burst(pos, _n.set(0, 1, 0), 18, [1, 1, 1], 5);
    for (const c of g.combatants) {
      if (!c.alive) continue;
      c.eyePos(_a);
      const d = _a.distanceTo(pos);
      if (d > 24 || !g.world.hasLOS(pos.x, pos.y, pos.z, _a.x, _a.y, _a.z)) continue;
      c.aimDir(_b);
      const face = (((pos.x - _a.x) * _b.x + (pos.y - _a.y) * _b.y + (pos.z - _a.z) * _b.z) / (d || 1) + 1) / 2;
      let blind = (0.6 + 3.4 * face) * (1 - d / 26);
      if (c === owner) blind *= 0.6;
      if (blind < 0.25) continue;
      c.until.flash = g.time + blind; c.flashTotal = blind;
      c.onFlashed && c.onFlashed(blind);
    }
  }

  sonar(pos, owner) {
    const g = this.game;
    g.sound.ability('sonar');
    for (let i = 0; i < 60; i++) { const a = (i / 60) * 6.283; g.fx.sparks.spawn(pos.x, pos.y + 0.2, pos.z, Math.cos(a) * 22, 0.2, Math.sin(a) * 22, 0.9, 0.16, 0.05, 0.2, 0.9, 1, 1); }
    for (const c of g.combatants) {
      if (!c.alive || c.team === owner.team) continue;
      if (Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z) < 42) c.until.sonar = g.time + 5;
    }
  }

  _free(p) { p.mesh.parent && p.mesh.parent.remove(p.mesh); }
  clear() { for (const p of this.list) this._free(p); this.list.length = 0; this.hazards.length = 0; }
}
