/**
 * Ballistics.js — bullets, wallbang penetration, ricochets, melee and explosions.
 *
 *  • Hitscan weapons resolve instantly.
 *  • Weapons with `muzzleVel` (snipers / DMR) fly as real projectiles with bullet drop.
 *  • Each bullet carries a penetration budget; thin wood / sheet metal can be shot through.
 *  • Shallow-angle metal hits ricochet once.
 *  • Aegis domes absorb bullets that cross them from outside.
 */
import * as THREE from 'three';
import { MATS } from './Physics.js';
import { rangeMult } from '../config/attachments.js';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3();

function rayBox(ox, oy, oz, ix, iy, iz, b, maxT) {
  let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
  t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax < 0 || tmin > tmax || tmin > maxT) return -1;
  return Math.max(0, tmin);
}

export class Ballistics {
  constructor(game) {
    this.game = game;
    this.bullets = [];
  }

  /**
   * Fire one bullet (or one pellet).
   * ctx: { visualOrigin?:Vector3, wallMult?:number, rail?:bool, dragon?:bool }
   */
  fire(shooter, origin, dir, st, ctx = {}) {
    const b = {
      shooter, st, ox: origin.x, oy: origin.y, oz: origin.z, dx: dir.x, dy: dir.y, dz: dir.z, speed: st.muzzleVel || 0,
      dmgMul: 1, penLeft: st.pen * (ctx.wallMult || 1) * (shooter.passiveMult ? shooter.passiveMult('pen') : 1), bounced: false, travelled: 0,
      visual: ctx.visualOrigin || null, ctx, done: false, wallbang: false, maxRange: Math.max(60, st.range[1] * 1.6),
    };
    if (b.speed > 0) { this.bullets.push(b); this._advance(b, b.speed * 0.016); } else this._advance(b, b.maxRange);
  }

  update(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      // drop
      let vx = b.dx * b.speed, vy = b.dy * b.speed - 9.8 * dt, vz = b.dz * b.speed;
      const sp = Math.hypot(vx, vy, vz); b.speed = sp; b.dx = vx / sp; b.dy = vy / sp; b.dz = vz / sp;
      this._advance(b, sp * dt);
      if (b.done || b.travelled > b.maxRange * 1.5) this.bullets.splice(i, 1);
    }
  }

  clear() { this.bullets.length = 0; }

  /* Move a bullet `len` metres along its ray, resolving hits, penetration and ricochet. */
  _advance(b, len) {
    const g = this.game, w = g.world, st = b.st;
    let remaining = len;
    for (let iter = 0; iter < 6 && remaining > 1e-4 && !b.done; iter++) {
      const wh = w.raycast(b.ox, b.oy, b.oz, b.dx, b.dy, b.dz, remaining);
      let tWorld = wh ? wh.t : remaining;
      // dome shield
      const dome = this._dome(b, tWorld);
      if (dome != null) { tWorld = dome; this._end(b, tWorld, null); g.fx.burst(_p.set(b.ox + b.dx * tWorld, b.oy + b.dy * tWorld, b.oz + b.dz * tWorld), _n.set(-b.dx, -b.dy, -b.dz), 6, [0.4, 0.8, 1], 3); b.done = true; return; }
      const eh = this._entityHit(b, tWorld);
      if (eh) { this._hitEntity(b, eh); return; }
      if (!wh) { this._end(b, remaining, null); b.ox += b.dx * remaining; b.oy += b.dy * remaining; b.oz += b.dz * remaining; b.travelled += remaining; return; }

      // world impact
      const px = b.ox + b.dx * wh.t, py = b.oy + b.dy * wh.t, pz = b.oz + b.dz * wh.t;
      _p.set(px, py, pz); _n.set(wh.nx, wh.ny, wh.nz);
      const matName = wh.mat, mat = MATS[matName] || MATS.concrete;
      this._end(b, wh.t, _p);
      b.travelled += wh.t;
      g.fx.impact(_p, _n, matName === 'glass' ? 'concrete' : matName, true);
      g.sound.impact(matName === 'metal' ? 'metal' : matName === 'wood' ? 'wood' : matName === 'glass' ? 'glass' : matName === 'sand' ? 'sand' : 'concrete', _p);
      if (wh.box && wh.box.hp != null) w.damageBox(wh.box, st.dmg * b.dmgMul);
      if (wh.box && wh.box.owner && wh.box.owner.takeDamage) wh.box.owner.takeDamage(st.dmg * b.dmgMul, b.shooter, { weapon: st.id });

      // ricochet
      const cosA = Math.abs(b.dx * wh.nx + b.dy * wh.ny + b.dz * wh.nz);
      if (matName === 'metal' && cosA < 0.22 && !b.bounced) {
        const dn = b.dx * wh.nx + b.dy * wh.ny + b.dz * wh.nz;
        b.dx -= 2 * dn * wh.nx; b.dy -= 2 * dn * wh.ny; b.dz -= 2 * dn * wh.nz;
        b.ox = px + wh.nx * 0.03; b.oy = py + wh.ny * 0.03; b.oz = pz + wh.nz * 0.03;
        b.dmgMul *= 0.5; b.bounced = true; b.visual = null; remaining -= wh.t; g.sound.ricochet(_p); continue;
      }
      // penetration
      const thick = Math.max(0, wh.tFar - wh.t), cost = mat.cost * thick;
      if (wh.box && cost > 0 && b.penLeft >= cost) {
        b.penLeft -= cost;
        b.dmgMul *= Math.max(0.35, 1 - (cost / (b.penLeft + cost + 0.001)) * 0.6);
        b.ox = px + b.dx * (thick + 0.03); b.oy = py + b.dy * (thick + 0.03); b.oz = pz + b.dz * (thick + 0.03);
        b.wallbang = true; b.visual = null; remaining -= wh.t + thick; b.travelled += thick; continue;
      }
      b.done = true; return;
    }
  }

  _end(b, t, hit) {
    const fx = this.game.fx;
    _o.set(b.visual ? b.visual.x : b.ox, b.visual ? b.visual.y : b.oy, b.visual ? b.visual.z : b.oz);
    _d.set(b.ox + b.dx * t, b.oy + b.dy * t, b.oz + b.dz * t);
    if (!b.st.suppressed || b.speed > 0) fx.tracer(_o, _d, b.ctx.dragon ? 0xff7a2a : (b.shooter.isPlayer ? 0xffe9a8 : 0xffd27a), b.ctx.rail ? 1.8 : 1);
    else fx.tracer(_o, _d, 0xbcc8d6, 0.6);
  }

  /** Enter point of an Aegis dome (only for bullets that start outside and are fired by non-owners). */
  _dome(b, tMax) {
    const domes = this.game.domes;
    if (!domes || !domes.length) return null;
    const now = this.game.time;
    for (const d of domes) {
      if (d.until < now || d.team === b.shooter.team) continue;
      const lx = b.ox - d.x, ly = b.oy - d.y, lz = b.oz - d.z;
      if (lx * lx + ly * ly + lz * lz < d.r * d.r) continue; // shooter inside → shots leave freely
      const bq = lx * b.dx + ly * b.dy + lz * b.dz, c = lx * lx + ly * ly + lz * lz - d.r * d.r, disc = bq * bq - c;
      if (disc < 0) continue;
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && t < tMax) return t;
    }
    return null;
  }

  _entityHit(b, tMax) {
    const g = this.game, shooter = b.shooter, ff = g.isFriendlyFire;
    const ix = b.dx !== 0 ? 1 / b.dx : 1e12, iy = b.dy !== 0 ? 1 / b.dy : 1e12, iz = b.dz !== 0 ? 1 / b.dz : 1e12;
    let best = null, bt = tMax;
    for (const c of g.combatants) {
      if (c === shooter || !c.alive) continue;
      if (!ff && c.team === shooter.team) continue;
      // cheap sphere reject
      const cx = c.pos.x - b.ox, cy = c.pos.y + 0.9 - b.oy, cz = c.pos.z - b.oz;
      const proj = cx * b.dx + cy * b.dy + cz * b.dz;
      if (proj < -1.5 || proj > bt + 1.5) continue;
      const px = cx - b.dx * proj, py = cy - b.dy * proj, pz = cz - b.dz * proj;
      if (px * px + py * py + pz * pz > 1.7 * 1.7) continue;
      for (const r of c.hitRegions()) {
        const t = rayBox(b.ox, b.oy, b.oz, ix, iy, iz, r, bt);
        if (t >= 0 && t < bt) { bt = t; best = { target: c, region: r.name, t }; }
      }
    }
    for (const d of g.deployables) {
      if (!d.alive || !d.hittable || (!ff && d.team === shooter.team)) continue;
      const bb = d.hitBox();
      const t = rayBox(b.ox, b.oy, b.oz, ix, iy, iz, bb, bt);
      if (t >= 0 && t < bt) { bt = t; best = { target: d, region: 'obj', t }; }
    }
    return best;
  }

  _hitEntity(b, hit) {
    const g = this.game, st = b.st, shooter = b.shooter, tgt = hit.target;
    const dist = b.travelled + hit.t;
    this._end(b, hit.t, null);
    _p.set(b.ox + b.dx * hit.t, b.oy + b.dy * hit.t, b.oz + b.dz * hit.t);
    _n.set(-b.dx, -b.dy, -b.dz);
    const head = hit.region === 'head';
    if (g.mutators.has('headshots') && !head && tgt.isCombatant) { g.fx.burst(_p, _n, 3, [0.7, 0.7, 0.7], 2); b.done = true; return; }
    let dmg = st.dmg * rangeMult(st, dist) * b.dmgMul;
    dmg *= head ? st.head : hit.region === 'legs' ? st.leg : 1;
    if (b.ctx.rail && b.wallbang) dmg *= 1.0;
    if (g.mutators.has('instagib')) dmg = 9999;
    g.fx.blood(_p, _n);
    const info = { head, weapon: st.id, pos: _p.clone(), dir: new THREE.Vector3(b.dx, b.dy, b.dz), wallbang: b.wallbang, region: hit.region, dragon: b.ctx.dragon };
    const res = tgt.takeDamage(dmg, shooter, info);
    if (res && shooter.onDealt) shooter.onDealt(tgt, res, info);
    b.done = true;
  }

  /** Close-range blade attack. Returns true when something was hit. */
  melee(shooter, origin, dir, st) {
    const g = this.game, reach = st.reach || 2.2;
    let best = null, bs = 1e9;
    for (const c of g.combatants) {
      if (c === shooter || !c.alive || (!g.isFriendlyFire && c.team === shooter.team)) continue;
      const dx = c.pos.x - origin.x, dy = c.pos.y + 1.0 - origin.y, dz = c.pos.z - origin.z, d = Math.hypot(dx, dy, dz);
      if (d > reach + 0.5) continue;
      const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / (d || 1);
      if (dot < 0.55) continue;
      if (!g.world.hasLOS(origin.x, origin.y, origin.z, c.pos.x, c.pos.y + 1.2, c.pos.z)) continue;
      if (d < bs) { bs = d; best = c; }
    }
    for (const d of g.deployables) {
      if (!d.alive || !d.hittable || d.team === shooter.team) continue;
      const dx = d.pos.x - origin.x, dz = d.pos.z - origin.z;
      if (Math.hypot(dx, dz) < reach) { d.takeDamage(st.dmg, shooter, {}); g.sound.impact('metal', d.pos); }
    }
    if (!best) return false;
    // backstab when attacker is behind the target
    const fx = -Math.sin(best.yaw), fz = -Math.cos(best.yaw);
    const back = ((shooter.pos.x - best.pos.x) * fx + (shooter.pos.z - best.pos.z) * fz) < 0;
    const dmg = back && st.backstab ? st.backstab : st.dmg;
    const info = { head: false, weapon: st.id, pos: best.pos.clone().setY(best.pos.y + 1.2), dir: dir.clone(), melee: true, backstab: back };
    g.sound.impact('flesh', best.pos);
    const res = best.takeDamage(g.mutators.has('instagib') ? 9999 : dmg, shooter, info);
    if (res && shooter.onDealt) shooter.onDealt(best, res, info);
    return true;
  }

  /**
   * Radial damage. opts: {owner, weapon, selfMult, knock, size, fire}
   */
  explode(pos, radius, dmg, owner, opts = {}) {
    const g = this.game;
    g.fx.explosion(pos, opts.size || radius / 5);
    g.sound.explosion(pos, opts.size >= 1.5 ? 2 : 1);
    if (g.onExplosion) g.onExplosion(pos, radius);
    for (const c of g.combatants) {
      if (!c.alive) continue;
      const cx = c.pos.x, cy = c.pos.y + 0.9, cz = c.pos.z;
      const d = Math.hypot(cx - pos.x, cy - pos.y, cz - pos.z);
      if (d > radius) continue;
      if (!g.world.hasLOS(pos.x, pos.y + 0.4, pos.z, cx, cy, cz) && d > 1.2) continue;
      const friendly = c.team === owner.team && c !== owner;
      if (friendly && !g.isFriendlyFire) continue;
      const k = 1 - d / radius;
      let amt = dmg * Math.max(0.12, k * k * 0.5 + k * 0.5);
      if (c === owner) amt *= opts.selfMult ?? 0.5;
      if (g.mutators.has('instagib')) amt = 9999;
      const res = c.takeDamage(amt, owner, { explosive: true, weapon: opts.weapon || 'explosive', pos: new THREE.Vector3(pos.x, pos.y, pos.z), dir: new THREE.Vector3(cx - pos.x, 0.3, cz - pos.z).normalize() });
      if (res && owner.onDealt && c !== owner) owner.onDealt(c, res, { explosive: true });
      if (opts.knock && c.body) { const dx = cx - pos.x, dz = cz - pos.z, l = Math.hypot(dx, dz) || 1; c.body.vel.x += (dx / l) * opts.knock * k; c.body.vel.z += (dz / l) * opts.knock * k; c.body.vel.y += opts.knock * 0.8 * k; c.body.onGround = false; }
      if (opts.fire && c !== owner) c.ignite && c.ignite(owner, 3);
    }
    for (const d of g.deployables) {
      if (!d.alive) continue;
      if (Math.hypot(d.pos.x - pos.x, d.pos.y - pos.y, d.pos.z - pos.z) < radius) d.takeDamage(dmg * 0.8, owner, { explosive: true });
    }
    for (const bx of g.world.boxes) {
      if (bx.hp != null && !bx.destroyed && Math.hypot((bx.minX + bx.maxX) / 2 - pos.x, (bx.minZ + bx.maxZ) / 2 - pos.z) < radius * 0.9) g.world.damageBox(bx, dmg * 0.6);
    }
  }
}
