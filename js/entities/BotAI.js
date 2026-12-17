/**
 * BotAI.js — AI combatant. Perception (vision cone + line of sight + hearing), reaction delay,
 * aim tracking with difficulty-scaled error, burst fire, strafing, cover seeking, A* navigation
 * over the generated NavGraph (multi-level, ramps and stairs), objective goals and ability use.
 *
 * Difficulty tiers come from config/modes.js (react, track, err, burst, strafe, vision, dmgMult).
 */
import * as THREE from 'three';
import { Combatant } from './Combatant.js';
import { buildCharacter, buildWeaponModel, Style, disposeTree } from '../engine/ProceduralAssets.js';
import { Abilities } from './Deployable.js';
import { DEFAULT_SKIN } from '../config/themes.js';

const DEG = Math.PI / 180;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rnd = (a, b) => a + Math.random() * (b - a);

/** Preferred fighting distance (min, max) per weapon category. */
const PREF = {
  shotgun: [2, 9], smg: [4, 16], pistol: [4, 14], ar: [8, 30], lmg: [10, 30], sniper: [28, 70], melee: [0, 1.4], rpg: [14, 40],
};
const DEFAULT_PREF = [7, 26];

export class BotAI extends Combatant {
  constructor(game, o) {
    super(game, { ...o, isBot: true });
    this.diff = o.diff;
    this.aiMode = o.aiMode || 'normal';          // 'normal' | 'dummy' (stands still) | 'strafe' (moves side to side)
    this.state = 'spawn';
    this.char = buildCharacter(o.op, o.color ?? 0xffffff, 'bot' + o.id);
    this.char.group.visible = false;
    game.renderer.scene.add(this.char.group);
    this.char.group.traverse((m) => { if (m.isMesh) m.userData.botId = this.id; });
    this.resetAI();
    this._cloak = 1; this._heat = false; this._hl = null; this.deadT = 0;
    this.stuckPos = new THREE.Vector3(); this.rangeHome = null;
  }

  resetAI() {
    this.target = null; this.canSee = false; this.seenFor = 0; this.lostFor = 99; this.reactJitter = rnd(0, 0.15);
    this.lastKnown = null; this.goal = null; this.path = null; this.pi = 0; this.arrived = true; this.repathAt = 0;
    this.thinkT = rnd(0, 0.2); this.wishX = 0; this.wishZ = 0; this.wantSprint = false; this.wantCrouch = false; this.jumpReq = false;
    this.strafeDir = 1; this.strafeT = 0; this.doStrafe = false; this.burstT = 0; this.pauseT = rnd(0, 0.3); this.clickT = 0;
    this.headAim = false; this.stuckT = 0; this.stuckN = 0; this.sideT = 0; this.sideDir = 1; this.holdT = 0; this.holdPoint = null;
    this.glanceUntil = 0; this.lastNade = -99; this.c4Timer = 0; this.coverUntil = 0; this.aimErr = this.diff.err; this.scanPhase = Math.random() * 6;
    this.rangeT = 0; this.mode = 'roam'; this.aimTol = 4;
  }

  /* ----------------------------------------------------------- loadout/visual */
  setLoadout(lo) { super.setLoadout(lo); this.refreshGun(); }
  refreshGun() {
    const gun = this.char.gun;
    for (const ch of [...gun.children]) { gun.remove(ch); ch.geometry && ch.geometry.dispose(); }
    const ws = this.weapon; if (!ws) return;
    const m = buildWeaponModel(ws.def, ws.sel, ws.skin || DEFAULT_SKIN);
    m.group.position.set(0, -0.02, 0.12); gun.add(m.group);
    Style.apply(gun);
  }
  onSwitch() { this.refreshGun(); }
  onAkimbo() { this.refreshGun(); }
  onAkimboEnd() { this.refreshGun(); }

  onRespawn() {
    this.resetAI(); this.deadT = 0; this.state = 'spawn';
    const c = this.char;
    c.group.visible = true; c.group.rotation.x = 0; c.group.position.copy(this.pos); this._cloak = 1; c.setCloak(1); c.setHighlight(null); this._hl = null;
    this.thinkT = rnd(0.1, 0.5);
    this.refreshGun();
    if (this.aiMode === 'strafe') this.rangeHome = this.pos.clone();
  }
  onDeath() { this.deadT = 0; this.state = 'dead'; this.target = null; this.char.setHighlight(null); this._hl = null; if (this._cloak < 1) { this.char.setCloak(1); this._cloak = 1; } }
  onDamaged(dealt, atk) {
    if (this.aiMode !== 'normal') return;
    if (atk && atk.isCombatant && atk !== this && atk.alive) {
      const g = this.game;
      this.lastKnown = { x: atk.pos.x, y: atk.pos.y, z: atk.pos.z, t: g.time };
      this.glanceUntil = g.time + 0.9; this.seenFor = Math.max(this.seenFor, this.diff.react * 0.5);
      if (this.hp < this.maxHp * 0.3 && g.time > this.coverUntil) this.mode = 'cover';
    }
  }
  onFlashed() { this.target = null; this.canSee = false; }

  dispose() {
    this.game.renderer.scene.remove(this.char.group);
    disposeTree(this.char.group);
  }

  /* ----------------------------------------------------------------- update */
  update(dt) {
    const g = this.game;
    if (!this.alive) { this._deadVisual(dt); return; }
    this.updateStatus(dt);
    if (this.aiMode === 'dummy') { this._idleOnly(dt); }
    else if (this.aiMode === 'strafe') { this._rangeStrafe(dt); }
    else {
      this.thinkT -= dt;
      if (this.thinkT <= 0) { this.thinkT = 0.1 + Math.random() * 0.08; this._think(); }
      if (this.canSee) { this.seenFor += dt; this.lostFor = 0; } else { this.lostFor += dt; if (this.lostFor > 0.7) this.seenFor = 0; }
      this._steer(dt);
      this._aimAndFire(dt);
    }
    this._move(dt);
    this._visual(dt);
  }

  _idleOnly(dt) {
    this.wishX = this.wishZ = 0; this.wantSprint = false; this.wantCrouch = false;
    this.updateWeapon(dt, false, false);
  }
  _rangeStrafe(dt) {
    this.rangeT += dt;
    const h = this.rangeHome || this.pos, rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const side = Math.sin(this.rangeT * 0.8) * 5, tx = h.x + rx * side, tz = h.z + rz * side;
    const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz);
    this.wishX = d > 0.1 ? dx / d : 0; this.wishZ = d > 0.1 ? dz / d : 0; this.wantSprint = false; this.wantCrouch = false;
    this.updateWeapon(dt, false, false);
  }
  _deadVisual(dt) {
    this.deadT += dt;
    const c = this.char, k = Math.min(1, this.deadT / 0.35);
    c.group.position.copy(this.pos); c.group.rotation.x = -k * Math.PI * 0.5; c.group.rotation.y = this.yaw;
    if (this.deadT > 4) c.group.visible = false;
    this.body.vel.set(0, 0, 0);
  }

  /* -------------------------------------------------------------- perception */
  _think() {
    const g = this.game, w = g.world, me = this.eyePos(_a);
    const night = g.renderer.envInfo && g.renderer.envInfo.dark;
    const range = night ? 38 : 80, half = this.diff.vision * DEG;
    let best = null, bs = 1e9;
    for (const e of g.combatants) {
      if (!e.alive || !g.isEnemy(this, e)) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      if (e.has('cloak') && d > 5) continue;
      if (d > 5 && Math.abs(wrap(Math.atan2(-dx, -dz) - this.yaw)) > half) continue;
      const h = e.body.height;
      let seen = w.hasLOS(me.x, me.y, me.z, e.pos.x, e.pos.y + h * 0.62, e.pos.z);
      if (!seen) seen = w.hasLOS(me.x, me.y, me.z, e.pos.x, e.pos.y + h * 0.9, e.pos.z);
      if (!seen) continue;
      const score = d - (e === this.target ? 8 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    if (best) {
      if (best !== this.target) { this.target = best; this.seenFor = this.lastKnown && g.time - this.lastKnown.t < 4 ? this.diff.react * 0.5 : 0; this.reactJitter = rnd(0, 0.15); this.headAim = Math.random() < 0.08 + this.diff.id * 0.07; }
      this.canSee = true; this.lastKnown = { x: best.pos.x, y: best.pos.y, z: best.pos.z, t: g.time };
    } else {
      this.canSee = false;
      if (this.target && (!this.target.alive || this.lostFor > 5)) this.target = null;
      // hearing: loud gunfire and running footsteps
      let heard = null, hd = 1e9;
      for (const e of g.combatants) {
        if (!e.alive || !g.isEnemy(this, e)) continue;
        const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
        const shot = g.time - e.lastLoudShot < 0.7 && d < 55, step = e.noiseRadius > 0 && g.time - e.lastStepTime < 0.4 && d < e.noiseRadius;
        if ((shot || step) && d < hd) { hd = d; heard = e; }
      }
      if (heard && !(this.lastKnown && g.time - this.lastKnown.t < 1.5)) this.lastKnown = { x: heard.pos.x + rnd(-3, 3), y: heard.pos.y, z: heard.pos.z + rnd(-3, 3), t: g.time };
    }
    this._decide(me);
  }

  /* ------------------------------------------------------------- decisions */
  _decide(me) {
    const g = this.game, t = this.target, ws = this.weapon, hpFrac = this.hp / this.maxHp;
    const dist = t ? Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) : 0;
    this._chooseWeapon(dist);
    // reload while safe
    if (!this.canSee && ws && ws.usesAmmo && ws.ammo < ws.st.mag * 0.5 && !ws.reloading) this.tryReload();
    // abilities
    if (this.canSee && t) this._useAbilities(dist);
    if (this.c4 && this.c4.alive) {
      this.c4Timer -= 0.14;
      let close = false; for (const e of g.combatants) if (e.alive && g.isEnemy(this, e) && e.pos.distanceTo(this.c4.mesh.position) < 5.5) close = true;
      if (close || this.c4Timer < -4) { this.c4.detonate(); }
    }
    if (this.canSee && t) {
      if (hpFrac < 0.3 && g.time > this.coverUntil && this.diff.id >= 1 && Math.random() < 0.5) { this.mode = 'cover'; this.coverUntil = g.time + 4; }
      else if (this.mode !== 'cover') this.mode = 'combat';
      if (this.mode === 'cover') {
        if (g.time > this.coverUntil || !this.path) {
          const n = g.world.nav.coverNode(this.pos, t.pos, 16, 30);
          if (n >= 0) this._setPath(g.world.nav.X[n], g.world.nav.Y[n], g.world.nav.Z[n], true); else this.mode = 'combat';
          this.coverUntil = Math.max(this.coverUntil, g.time + 2.5);
        }
      }
      return;
    }
    if (this.mode === 'cover' && g.time < this.coverUntil) return;
    // hold for a bit when recovering health
    if (hpFrac < 0.45 && g.time - this.lastDamagedAt < 5 && this.mode !== 'cover') { this.mode = 'hold'; this.wantCrouch = true; return; }
    // investigate last known position
    if (this.lastKnown && g.time - this.lastKnown.t < 7 && this.diff.id > 0 && g.matchActive) {
      this.mode = 'seek';
      const lk = this.lastKnown;
      if (!this.goal || Math.hypot(this.goal.x - lk.x, this.goal.z - lk.z) > 4) this._setGoal(lk.x, lk.y, lk.z);
      if (this.arrived) this.lastKnown = null;
      return;
    }
    // mode objective
    const og = g.botGoal ? g.botGoal(this) : null;
    if (og) {
      const d = Math.hypot(og.x - this.pos.x, og.z - this.pos.z);
      this.mode = 'objective';
      if (d < (og.r || 6) * 0.7) {
        this.holdT -= 0.14;
        if (!this.holdPoint || this.holdT <= 0) { this.holdT = rnd(1.5, 4); const a = Math.random() * 6.28, rr = Math.random() * (og.r || 6) * 0.6; this._setGoal(og.x + Math.cos(a) * rr, og.y || this.pos.y, og.z + Math.sin(a) * rr); this.holdPoint = true; }
      } else { this.holdPoint = null; if (!this.goal || Math.hypot(this.goal.x - og.x, this.goal.z - og.z) > (og.r || 6)) this._setGoal(og.x, og.y || 0, og.z); }
      return;
    }
    // roam
    this.mode = 'roam';
    if (this.arrived || !this.goal) this._pickRoam();
    else if (!this.path && g.time > this.repathAt) this._setGoal(this.goal.x, this.goal.y, this.goal.z);
  }

  _pickRoam() {
    const g = this.game, nav = g.world.nav; if (!nav || !nav.valid.length) return;
    let x, y, z;
    const foes = g.combatants.filter((c) => c.alive && g.isEnemy(this, c));
    if (foes.length && Math.random() < 0.55) {
      const f = foes[Math.floor(Math.random() * foes.length)], n = nav.nearest(f.pos.x + rnd(-14, 14), f.pos.y, f.pos.z + rnd(-14, 14));
      if (n >= 0) { x = nav.X[n]; y = nav.Y[n]; z = nav.Z[n]; }
    }
    if (x === undefined) { const n = nav.randomNode(); x = nav.X[n]; y = nav.Y[n]; z = nav.Z[n]; }
    this._setGoal(x, y, z);
  }

  _setGoal(x, y, z) { this.goal = { x, y, z }; this._setPath(x, y, z); }
  _setPath(x, y, z, force) {
    const g = this.game, nav = g.world.nav;
    if (!nav) return false;
    if (g.time < this.repathAt && !force) return false;
    if (g.pathTokens !== undefined && g.pathTokens-- <= 0) return false;
    this.repathAt = g.time + 0.7;
    const p = nav.path(this.pos.x, this.pos.y, this.pos.z, x, y, z);
    this.path = p; this.pi = 0; this.arrived = !p;
    if (!p) this.goal = null;
    return !!p;
  }

  _prefRange() { const ws = this.weapon; return (ws && PREF[ws.def.cat]) || DEFAULT_PREF; }

  _chooseWeapon(dist) {
    const ws = this.weapon; if (!ws) return;
    const S = this.slots, cur = this.curSlot;
    if (this.has('akimbo')) return;
    const empty = (s) => !s || (s.usesAmmo && s.ammo <= 0 && s.reserve <= 0 && !this.game.mutators.has('infinite'));
    if (this.target && this.canSee && S.melee && cur !== 'melee' && dist < 3 && (ws.def.cat === 'sniper' || empty(ws) || ws.def.cat === 'rpg') && !S.secondary) { this.switchTo('melee'); return; }
    if (empty(ws) || (ws.def.cat === 'sniper' && this.canSee && dist < 9 && S.secondary && !empty(S.secondary))) {
      for (const s of ['secondary', 'primary', 'special', 'melee']) if (S[s] && s !== cur && !empty(S[s])) { this.switchTo(s); return; }
    }
    if (cur !== 'primary' && S.primary && !empty(S.primary) && (!this.canSee || dist > 7) && !ws.reloading) this.switchTo('primary');
  }

  _useAbilities(dist) {
    const g = this.game, id = this.op.tactical.id;
    if (this.has('flash')) return;
    const throwables = id === 'flash' || id === 'smoke' || id === 'molotov' || id === 'sonar' || id === 'c4' || id === 'cryo';
    if (this.tacCd <= 0 && id !== 'grapple' && Math.random() < 0.18) {
      const throwOk = dist > 6 && dist < 26;
      if ((throwables && throwOk) || (!throwables && (id === 'turret' || id === 'tripwire' || id === 'barricade' || id === 'beacon' || id === 'jammer') && Math.random() < 0.5)) {
        const p0 = this.pitch; this.pitch = throwables ? p0 + 0.12 + dist * 0.006 : -0.3;
        const ok = Abilities.tactical(g, this); this.pitch = p0;
        if (ok && id === 'c4') this.c4Timer = rnd(1, 2.5);
      }
    }
    if (this.ult >= 100 && (dist < 38) && Math.random() < 0.25) Abilities.ultimate(g, this);
    if (this.grenades > 0 && dist > 8 && dist < 24 && g.time - this.lastNade > 9 && Math.random() < 0.07 + this.diff.id * 0.02) {
      this.lastNade = g.time; this.grenades--;
      const p0 = this.pitch; this.pitch = p0 + 0.14 + dist * 0.0075;
      g.projectiles.throw(this, 'frag', rnd(0.3, 1.4)); this.pitch = p0;
    }
  }

  /* --------------------------------------------------------------- steering */
  _steer(dt) {
    const g = this.game, t = this.target, pos = this.pos;
    this.wishX = this.wishZ = 0; this.wantSprint = false; this.wantCrouch = false;
    if (g.freeze) return;                                   // pre-match countdown
    const flashed = this.has('flash');
    if (flashed) { this.wishX = Math.sin(g.time * 3) * 0.5; this.wishZ = Math.cos(g.time * 2.3) * 0.5; return; }
    if (this.mode === 'combat' && t && (this.canSee || this.lostFor < 0.5)) {
      const dx = t.pos.x - pos.x, dz = t.pos.z - pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
      const pref = this._prefRange(), ws = this.weapon, sniper = ws && ws.def.cat === 'sniper';
      let fwd = d > pref[1] ? 1 : d < pref[0] ? -1 : 0;
      if (sniper && fwd === 1 && d < pref[1] * 1.5) fwd = 0;
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeDir = Math.random() < 0.5 ? -1 : 1; this.strafeT = rnd(0.5, 1.6); this.doStrafe = Math.random() < this.diff.strafe; }
      const sx = -uz, sz = ux, sf = this.doStrafe && !sniper ? 0.85 : 0;
      this.wishX = ux * fwd + sx * this.strafeDir * sf; this.wishZ = uz * fwd + sz * this.strafeDir * sf;
      if (sniper && d > 30 && this.speed2() < 1) this.wantCrouch = true;
      if (ws && ws.def.cat === 'melee') { this.wishX = ux; this.wishZ = uz; this.wantSprint = d > 3; }
      if (fwd === 1 && d > pref[1] * 1.6) this._followOrStraight(ux, uz);
    } else if (this.mode === 'hold') {
      this.wantCrouch = true; this.scanPhase += dt;
    } else if (this.path) {
      this._follow();
      this.wantSprint = true;
    }
    this._unstick(dt);
    if (this.sideT > 0) { this.sideT -= dt; const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw); this.wishX += rx * this.sideDir * 0.9; this.wishZ += rz * this.sideDir * 0.9; }
    const l = Math.hypot(this.wishX, this.wishZ); if (l > 1) { this.wishX /= l; this.wishZ /= l; }
  }

  speed2() { return Math.hypot(this.vel.x, this.vel.z); }

  _followOrStraight(ux, uz) {
    if (this.path) { if (this._follow()) return; }
    this.wishX = ux; this.wishZ = uz;
  }

  _follow() {
    const p = this.path, pos = this.pos;
    if (!p || this.pi >= p.length) { this.path = null; this.arrived = true; return false; }
    let wp = p[this.pi], dx = wp.x - pos.x, dz = wp.z - pos.z, d = Math.hypot(dx, dz);
    if (d < 0.8 && Math.abs(wp.y - pos.y) < 1.3) {
      this.pi++;
      if (this.pi >= p.length) { this.path = null; this.arrived = true; return false; }
      wp = p[this.pi]; dx = wp.x - pos.x; dz = wp.z - pos.z; d = Math.hypot(dx, dz);
    }
    if (d > 1e-3) { this.wishX = dx / d; this.wishZ = dz / d; }
    if (wp.y - pos.y > 0.42 && this.body.onGround && d < 1.7) this.jumpReq = true;
    return true;
  }

  _unstick(dt) {
    this.stuckT += dt;
    if (this.stuckT < 1.0) return;
    const moved = Math.hypot(this.pos.x - this.stuckPos.x, this.pos.z - this.stuckPos.z);
    const wants = Math.hypot(this.wishX, this.wishZ) > 0.3;
    if (wants && moved < 0.4) {
      this.stuckN++;
      if (this.stuckN === 1) { this.jumpReq = true; this.sideT = 0.6; this.sideDir = Math.random() < 0.5 ? -1 : 1; }
      else { this.path = null; this.goal = null; this.arrived = true; this.stuckN = 0; this.repathAt = 0; this.sideT = 0.5; this.sideDir = Math.random() < 0.5 ? -1 : 1; }
    } else this.stuckN = 0;
    this.stuckPos.copy(this.pos); this.stuckT = 0;
  }

  /* ------------------------------------------------------------- aim & fire */
  _aimAndFire(dt) {
    const g = this.game, t = this.target, ws = this.weapon, d = this.diff;
    let held = false, pressed = false;
    const tracking = t && t.alive && (this.canSee || this.lostFor < 0.35) && !this.has('flash');
    if (tracking) {
      const hb = t.body.height, tx = t.pos.x, tz = t.pos.z;
      let ty = t.pos.y + hb * (this.headAim ? 0.9 : 0.62);
      this.eyePos(_a);
      let lead = 0;
      if (ws && ws.st.muzzleVel > 0) lead = Math.hypot(tx - _a.x, tz - _a.z) / ws.st.muzzleVel;
      const px = tx + t.vel.x * lead, pz = tz + t.vel.z * lead;
      if (ws && ws.st.muzzleVel > 0) ty += 0.5 * 22 * lead * lead;
      const dx = px - _a.x, dz = pz - _a.z, dh = Math.hypot(dx, dz), dy = ty - _a.y;
      const noise = Math.sin(g.time * 1.9 + this.scanPhase) * d.err * 0.35 * DEG;
      const wantYaw = Math.atan2(-dx, -dz) + noise, wantPitch = Math.atan2(dy, dh);
      const dYaw = wrap(wantYaw - this.yaw), dPitch = wantPitch - this.pitch;
      const step = d.track * DEG * dt * (this.has('slow') ? 0.7 : 1);
      this.yaw += clamp(dYaw * Math.min(1, dt * 9), -step, step) + (Math.abs(dYaw) > step * 3 ? clamp(dYaw, -step, step) * 0.5 : 0);
      this.pitch += clamp(dPitch * Math.min(1, dt * 9), -step, step);
      const moving = this.speed2();
      this.aimErr = d.err * (0.75 + Math.min(1, moving / 5) * 0.7 + (this.ads ? -0.25 : 0)) * (1 + Math.max(0, 0.6 - this.seenFor) * 0.4);
      const tol = Math.max(2.2, Math.atan2(0.32, Math.max(1, dh)) / DEG * 1.4);
      const dist = Math.hypot(dh, dy), inRange = ws && (ws.isMelee ? dist < (ws.def.reach || 2) + 0.5 : dist < ws.st.range[1] * 1.3);
      const ready = this.seenFor >= d.react + this.reactJitter && Math.abs(dYaw) * 57.3 < tol && Math.abs(dPitch) * 57.3 < tol + 1.5;
      this.aimTol = tol;
      if (ready && inRange && g.matchActive && !g.freeze) {
        if (this.burstT > 0) { held = true; this.burstT -= dt; if (this.burstT <= 0) this.pauseT = rnd(0.1, 0.45) * (1 - d.id * 0.12) + (ws.st.mode === 'bolt' || ws.st.mode === 'pump' ? 0.35 : 0); }
        else {
          this.pauseT -= dt;
          if (this.pauseT <= 0) {
            const n = Math.round(rnd(d.burst[0], d.burst[1]));
            const single = ws.st.mode === 'bolt' || ws.st.mode === 'pump' || ws.isMelee;
            this.burstT = single ? 0.02 : n * Math.max(0.05, ws.st.interval) * (ws.st.mode === 'semi' ? 1.0 : 1);
          }
        }
        if (held) { this.clickT -= dt; if (this.clickT <= 0) { pressed = true; this.clickT = Math.max(ws.st.interval, 0.04) + (ws.st.mode === 'auto' ? 0 : rnd(0.02, 0.16) * (1 - d.id * 0.18)); } }
      }
      // ADS at range for accuracy
      const wantAds = ws && !ws.isMelee && dist > 14 && !this.wantSprint;
      this.adsAmt += ((wantAds ? 1 : 0) - this.adsAmt) * Math.min(1, dt * 6); this.ads = this.adsAmt > 0.85;
    } else {
      this.adsAmt += (0 - this.adsAmt) * Math.min(1, dt * 8); this.ads = this.adsAmt > 0.85; this.aimErr = d.err;
      this.burstT = 0;
      // look where we are going, or toward the last sound / hit
      let wantYaw = this.yaw;
      if (this.glanceUntil > g.time && this.lastKnown) wantYaw = Math.atan2(-(this.lastKnown.x - this.pos.x), -(this.lastKnown.z - this.pos.z));
      else if (this.mode === 'hold' || this.mode === 'objective' && !this.path) { this.scanPhase += dt * 0.5; wantYaw = this.yaw + Math.sin(this.scanPhase) * 0.5; }
      else if (this.wishX !== 0 || this.wishZ !== 0) wantYaw = Math.atan2(-this.wishX, -this.wishZ);
      const dY = wrap(wantYaw - this.yaw), stp = 300 * DEG * dt;
      this.yaw += clamp(dY, -stp, stp) * (this.mode === 'hold' ? 0.3 : 1);
      this.pitch += (0 - this.pitch) * Math.min(1, dt * 4);
    }
    this.sprinting = this.wantSprint && !tracking;
    this.updateWeapon(dt, held && !!ws, pressed);
  }

  /* --------------------------------------------------------------- movement */
  _move(dt) {
    const g = this.game, w = g.world, b = this.body, ws = this.weapon, vel = this.vel;
    let max = 4.7 * this.baseSpeedMult() * (ws ? ws.st.speed / 0.95 : 1);
    if (this.sprinting) max *= 1.42; if (this.crouch > 0.5) max *= 0.55; if (this.adsAmt > 0.5) max *= 0.7;
    if (this.aiMode === 'strafe') max = 3;
    if (g.freeze) max = 0;
    const wx = this.wishX * max, wz = this.wishZ * max;
    const lowGoal = this.wantCrouch ? 1 : 0;
    this.crouch += (lowGoal - this.crouch) * Math.min(1, dt * 10); b.height = this.crouch > 0.5 ? 1.2 : 1.8;
    const acc = (b.onGround ? 42 : 7) * dt;
    const dx = wx - vel.x, dz = wz - vel.z, dl = Math.hypot(dx, dz);
    if (dl > 1e-4) { const k = Math.min(1, acc / dl); vel.x += dx * k; vel.z += dz * k; }
    if (this.jumpReq && b.onGround && !g.freeze) { vel.y = 7.4; b.onGround = false; }
    this.jumpReq = false;
    vel.y -= w.gravity * g.gravityMult * dt; if (b.onGround && vel.y < -1) vel.y = -1; if (vel.y < -45) vel.y = -45;
    w.moveBody(b, dt);
    this.pos.y = Math.max(0, this.pos.y);
    const sp = this.speed2();
    if (b.onGround && sp > 1.5) {
      this._step = (this._step || 0) + sp * dt;
      if (this._step > (this.sprinting ? 2.5 : 2.0)) {
        this._step = 0; this.lastStepTime = g.time; this.noiseRadius = this.crouch > 0.5 ? 0 : this.sprinting ? 14 : (this.passive === 'silent' ? 0 : 6);
        const pl = g.player;
        if (pl && this.passive !== 'silent' && Math.hypot(pl.pos.x - this.pos.x, pl.pos.z - this.pos.z) < 32) g.sound.footstep(w.surfaceAt(this.pos.x, this.pos.y, this.pos.z), this.pos, this.sprinting ? 0.8 : 0.5);
      }
    }
  }

  /* ----------------------------------------------------------------- visual */
  _visual(dt) {
    const g = this.game, c = this.char, pl = g.player;
    c.group.visible = true;
    c.group.position.set(this.pos.x, this.pos.y, this.pos.z); c.group.rotation.set(0, this.yaw, 0);
    c.animate(this.speed2(), dt, this.pitch, this.crouch);
    const cl = this.has('cloak') ? 0.1 : 1;
    if (cl !== this._cloak) { c.setCloak(cl); this._cloak = cl; }
    if (pl) {
      const heat = !!pl.thermal; if (heat !== this._heat) { c.setHeat(heat); this._heat = heat; }
      const hl = pl.alive && g.isEnemy(pl, this) && this.has('sonar') ? 0xffd34d : (!g.isEnemy(pl, this) && pl.team === this.team && g.teamHighlight ? 0x4c8dff : null);
      if (hl !== this._hl) { c.setHighlight(hl); this._hl = hl; }
    }
  }
}
