/**
 * Combatant.js — base class for the player and every bot: body, health model (overshield →
 * armor → HP), loadout slots, weapon firing, status effects, assists, respawn.
 *
 * Damage model: head shots bypass armor; armor absorbs 40% of body damage until depleted.
 */
import * as THREE from 'three';
import { WeaponState } from './Weapon.js';
import { WEAPONS } from '../config/weapons.js';

const DEG = Math.PI / 180;
const _eye = new THREE.Vector3(), _dir = new THREE.Vector3(), _pd = new THREE.Vector3(), _mz = new THREE.Vector3();
const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _up = new THREE.Vector3();

export class Combatant {
  constructor(game, o) {
    this.game = game; this.id = o.id; this.name = o.name; this.team = o.team; this.op = o.op;
    this.isPlayer = !!o.isPlayer; this.isBot = !!o.isBot; this.isCombatant = true;
    this.passive = o.op.passive.id;
    this.body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), half: 0.3, height: 1.8, stepH: 0.45, onGround: true };
    this.pos = this.body.pos; this.vel = this.body.vel;
    this.yaw = 0; this.pitch = 0; this.crouch = 0; this.lean = 0; this.ads = false; this.adsAmt = 0;
    this.alive = false; this.maxHp = o.op.hp; this.maxArmor = o.op.armor; this.hp = this.maxHp; this.armor = this.maxArmor; this.shield = 0;
    this.kills = 0; this.deaths = 0; this.assists = 0; this.score = 0; this.obj = 0; this.headshots = 0; this.streak = 0; this.bestStreak = 0; this.shots = 0; this.hits = 0; this.firstBlood = false;
    this.slots = { primary: null, secondary: null, melee: null, special: null }; this.curSlot = 'primary';
    this.akimbo = null; this.swapLeft = 0;
    this.until = {}; this.damagers = new Map(); this.lastDamagedAt = -99; this.lastCombatAt = -99; this.lastLoudShot = -99; this.lastAttacker = null;
    this.tacCd = 0; this.ult = 0; this.grenades = 1; this.respawnAt = 0; this.invulnUntil = 0; this.inObjective = false;
    this.slowMult = 1; this.burnBy = null; this.c4 = null; this.ping = 18 + Math.floor(Math.random() * 40);
    this._regions = [
      { name: 'legs', minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 },
      { name: 'body', minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 },
      { name: 'head', minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 },
    ];
  }

  /* ----------------------------------------------------------------- state */
  has(name) { return (this.until[name] || 0) > this.game.time; }
  passiveMult(k) { return k === 'pen' && this.has('rail') ? 2 : 1; }
  get weapon() { return this.akimbo && this.has('akimbo') ? this.akimbo : (this.slots[this.curSlot] || this.slots.secondary || this.slots.melee); }

  /** lo: {primary:{id,sel,skin}|null, secondary, melee, special} */
  setLoadout(lo) {
    for (const k of ['primary', 'secondary', 'melee', 'special']) {
      const e = lo[k];
      this.slots[k] = e && WEAPONS[e.id] ? new WeaponState(WEAPONS[e.id], e.sel, e.skin) : null;
    }
    this.curSlot = this.slots.primary ? 'primary' : this.slots.secondary ? 'secondary' : 'melee';
    this.akimbo = null;
  }

  respawn(sp) {
    const g = this.game;
    this.body.pos.set(sp.x, sp.y || 0, sp.z); this.body.vel.set(0, 0, 0); this.body.onGround = true; this.body.height = 1.8;
    this.yaw = sp.yaw || 0; this.pitch = 0; this.crouch = 0; this.lean = 0; this.ads = false; this.adsAmt = 0;
    this.maxHp = this.op.hp; this.maxArmor = this.op.armor; this.hp = this.maxHp; this.armor = this.maxArmor; this.shield = 0;
    this.alive = true; this.until = {}; this.damagers.clear(); this.slowMult = 1; this.akimbo = null;
    for (const k in this.slots) if (this.slots[k]) this.slots[k].refill();
    this.curSlot = this.slots.primary ? 'primary' : this.slots.secondary ? 'secondary' : 'melee';
    this.grenades = 1 + (this.passive === 'lethal2' ? 1 : 0); this.tacCd = 0; this.c4 = null;
    this.invulnUntil = g.time + 2; this.lastDamagedAt = -99; this.respawnAt = 0; this.swapLeft = 0.3;
    this.onRespawn && this.onRespawn();
  }

  eyeHeight() { return (1.65 - 0.55 * this.crouch) * Math.min(1.08, this.op.hitbox); }
  eyePos(out) {
    out.set(this.pos.x, this.pos.y + this.eyeHeight(), this.pos.z);
    if (this.lean) { out.x += Math.cos(this.yaw) * this.lean * 0.32; out.z += -Math.sin(this.yaw) * this.lean * 0.32; out.y -= Math.abs(this.lean) * 0.05; }
    return out;
  }
  aimDir(out) { const cp = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp); }
  muzzleWorld(out) { this.eyePos(out); this.aimDir(_t1); return out.addScaledVector(_t1, 0.7); }

  baseSpeedMult() {
    let m = this.op.speed;
    if (this.has('nano')) m *= 1.25;
    if (this.has('slow')) m *= this.slowMult;
    if (this.game.moveMult !== 1) m *= this.game.moveMult;
    return m;
  }

  hitRegions() {
    const p = this.pos, s = this.op.hitbox, H = this.body.height * s, r = this._regions;
    const set = (o, y0, y1, hw) => { o.minX = p.x - hw; o.maxX = p.x + hw; o.minZ = p.z - hw; o.maxZ = p.z + hw; o.minY = p.y + y0; o.maxY = p.y + y1; };
    set(r[0], 0, 0.46 * H, 0.2 * s); set(r[1], 0.46 * H, 0.8 * H, 0.28 * s); set(r[2], 0.8 * H, H + 0.02, 0.16 * s);
    return r;
  }

  /* --------------------------------------------------------------- damage */
  takeDamage(amt, atk, info = {}) {
    const g = this.game;
    if (!this.alive || this.invulnUntil > g.time) return null;
    if (atk && atk.owner) atk = atk.owner;
    if (atk && atk.isBot && this.isPlayer && atk.diff) amt *= atk.diff.dmgMult;
    if (info.explosive && this.passive === 'heavy') amt *= 0.7;
    if (this.passive === 'objResist' && this.inObjective) amt *= 0.75;
    let dealt = 0;
    if (this.shield > 0) { const s = Math.min(this.shield, amt); this.shield -= s; amt -= s; dealt += s; }
    if (!info.head && this.armor > 0 && amt < 5000) { const ab = Math.min(this.armor, amt * 0.4); this.armor -= ab; amt -= ab; }
    this.hp -= amt; dealt += amt;
    this.lastDamagedAt = g.time; this.lastCombatAt = g.time; this.lastAttacker = atk;
    if (atk && atk !== this) { const e = this.damagers.get(atk) || { dmg: 0, time: 0 }; e.dmg += dealt; e.time = g.time; this.damagers.set(atk, e); }
    if (info.dragon) this.ignite(atk, 3);
    const killed = this.hp <= 0;
    this.onDamaged && this.onDamaged(dealt, atk, info);
    if (killed) this.die(atk, info);
    return { dealt, killed, head: !!info.head };
  }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
  ignite(atk, secs) { if (this.passive === 'fireImmune') return; this.until.burn = this.game.time + secs; this.burnBy = atk; }
  addUlt(n) { const was = this.ult; this.ult = Math.min(100, this.ult + n); if (was < 100 && this.ult >= 100 && this.onUltReady) this.onUltReady(); }

  die(attacker, info) {
    const g = this.game;
    if (!this.alive) return;
    this.alive = false; this.deaths++; this.streak = 0; this.hp = 0; this.shield = 0; this.ads = false; this.adsAmt = 0;
    const assisters = [];
    for (const [c, e] of this.damagers) if (c !== attacker && c.isCombatant && g.time - e.time < 8 && e.dmg >= 20) assisters.push(c);
    this.damagers.clear();
    this.until = {};
    for (const k in this.slots) if (this.slots[k]) this.slots[k].cancelReload();
    g.onKill(this, attacker && attacker.isCombatant ? attacker : null, { ...info, assisters });
    this.onDeath && this.onDeath(attacker, info);
  }

  /** Called on the shooter when one of its bullets damaged something. */
  onDealt(target, res, info) {
    if (target.isCombatant) { this.hits++; if (info.head) this.headshots++; this.addUlt(res.dealt * 0.08); if (res.killed) this.addUlt(12); }
    this.onHitFeedback && this.onHitFeedback(target, res, info);
  }

  /* --------------------------------------------------------------- weapons */
  currentSpread(ws) {
    const st = ws.st, sp = Math.hypot(this.vel.x, this.vel.z);
    let s = (this.ads ? st.ads : st.hip) + ws.bloom;
    s += sp * (this.ads ? 0.03 : 0.07);
    if (!this.body.onGround) s += 2.5;
    if (this.crouch > 0.5) s *= 0.8;
    return s * (this.spreadMult || 1);
  }

  jitter(d, deg) {
    const r = Math.tan(deg * DEG) * Math.sqrt(Math.random()), a = Math.random() * 6.2832;
    _up.set(Math.abs(d.y) > 0.99 ? 1 : 0, Math.abs(d.y) > 0.99 ? 0 : 1, 0);
    _t1.crossVectors(d, _up).normalize(); _t2.crossVectors(d, _t1);
    d.addScaledVector(_t1, r * Math.cos(a)).addScaledVector(_t2, r * Math.sin(a)).normalize();
  }

  tryReload() {
    const ws = this.weapon; if (!ws || !this.alive) return false;
    const inf = this.game.mutators.has('infinite');
    if (this.akimbo && ws === this.akimbo) return false;
    if (ws.startReload(this.has('overdrive') ? 1.35 : 1, inf)) { this.onReloadStart && this.onReloadStart(ws); return true; }
    return false;
  }

  switchTo(slot) {
    if (!this.slots[slot] || slot === this.curSlot || this.has('akimbo')) return false;
    const w = this.weapon; if (w) w.cancelReload();
    this.curSlot = slot; this.swapLeft = 0.28; this.ads = false; this.adsAmt = 0;
    this.onSwitch && this.onSwitch(slot);
    return true;
  }

  /** Handles trigger logic for auto / semi / burst / bolt / pump / switch weapons. */
  updateWeapon(dt, held, pressed) {
    const ws = this.weapon, g = this.game;
    this.swapLeft = Math.max(0, this.swapLeft - dt);
    if (!ws) return;
    const spd = this.has('overdrive') ? 1.35 : 1, inf = g.mutators.has('infinite');
    const ev = ws.update(dt, spd, inf);
    if (ev === 'reloaded') this.onReloadDone && this.onReloadDone(ws);
    if (ev === 'shell') this.onShellLoaded && this.onShellLoaded(ws);
    if (inf && ws.usesAmmo && ws !== this.akimbo) ws.ammo = ws.st.mag;
    if (!this.alive || this.swapLeft > 0 || this.has('flash') && this.isBot) return;
    if (ws.burstLeft > 0) {
      ws.burstTimer -= dt;
      if (ws.burstTimer <= 0) {
        if (ws.ammo > 0) { this.fireShot(ws); ws.burstLeft--; ws.burstTimer = ws.st.interval; if (ws.burstLeft <= 0) ws.cool = Math.max(ws.cool, ws.st.burstGap); } else ws.burstLeft = 0;
      }
      return;
    }
    if (!held) return;
    const mode = ws.st.mode === 'switch' ? (ws.semi ? 'semi' : 'auto') : ws.st.mode;
    if (mode !== 'auto' && !pressed) return;
    if (!ws.canFire()) {
      if (pressed && ws.usesAmmo && ws.ammo <= 0 && !ws.reloading) { this.onDryFire && this.onDryFire(ws); this.tryReload(); }
      return;
    }
    if (this.sprinting && !ws.st.sprintToFire && !ws.isMelee) return;
    if (ws.reloading && ws.shellMode) ws.cancelReload();
    if (ws.isMelee) this.meleeSwing(ws);
    else if (mode === 'burst') { this.fireShot(ws); ws.burstLeft = ws.st.burst - 1; ws.burstTimer = ws.st.interval; }
    else this.fireShot(ws);
    if (ws.ammo <= 0 && ws.usesAmmo && !ws.reloading && this.autoReload !== false) this.tryReload();
  }

  fireShot(ws) {
    const g = this.game, st = ws.st;
    if (!g.mutators.has('infinite') && ws !== this.akimbo) ws.ammo = Math.max(0, ws.ammo - 1);
    ws.sinceShot = 0; const idx = ws.shotIdx++;
    let interval = st.mode === 'switch' && ws.semi ? 60 / st.semiRpm : st.interval;
    if (st.mode === 'bolt' && this.passive === 'steady') interval *= 0.7;
    ws.cool = ws.def.cat === 'melee' ? interval : interval;
    this.eyePos(_eye); this.aimDir(_dir);
    const spread = this.currentSpread(ws);
    const mw = this.muzzleWorld(_mz);
    if (ws.def.cat === 'rpg') g.projectiles.rocket(this, _eye, _dir, st);
    else {
      for (let i = 0; i < st.pellets; i++) {
        _pd.copy(_dir); if (spread > 0 || this.aimErr) this.jitter(_pd, spread + (this.aimErr || 0));
        g.ballistics.fire(this, _eye, _pd, st, { visualOrigin: mw, rail: this.has('rail'), dragon: this.has('dragon') });
      }
    }
    ws.bloom = Math.min(st.bloomMax, ws.bloom + st.bloom);
    this.shots++;
    g.sound.gunshot(ws.def, { pos: this.isPlayer ? null : _eye, suppressed: st.suppressed, local: this.isPlayer });
    if (!st.suppressed) { this.lastLoudShot = g.time; if (!this.isPlayer && st.flash > 0) g.fx.flashLight(mw, 0xffc070, 2.4 * st.flash, 0.05); }
    this.lastCombatAt = g.time;
    this.onFired && this.onFired(ws, idx, mw);
  }

  meleeSwing(ws) {
    const g = this.game;
    ws.cool = ws.st.interval;
    this.eyePos(_eye); this.aimDir(_dir);
    g.sound.gunshot(ws.def, { pos: this.isPlayer ? null : _eye, suppressed: false, local: this.isPlayer });
    g.ballistics.melee(this, _eye, _dir, ws.st);
    this.lastCombatAt = g.time;
    this.onFired && this.onFired(ws, 0, null);
  }

  /* --------------------------------------------------------- status update */
  updateStatus(dt) {
    const g = this.game, t = g.time;
    this.tacCd = Math.max(0, this.tacCd - dt);
    if (this.shield > 0 && !this.has('titan')) this.shield = 0;
    if (this.has('burn') && this.alive) {
      this._burnAcc = (this._burnAcc || 0) + dt;
      if (this._burnAcc >= 0.25) { this._burnAcc = 0; this.takeDamage(2.2, this.burnBy || null, { burn: true, weapon: 'fire' }); }
    }
    if (this.alive && t - this.lastDamagedAt > 6 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + (this.passive === 'regen' ? 9 : 4.5) * dt);
    if (this.akimbo && !this.has('akimbo')) { this.akimbo = null; this.onAkimboEnd && this.onAkimboEnd(); }
  }
}
