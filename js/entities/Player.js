/**
 * Player.js — the first-person controller: input, Quake-style movement (acceleration,
 * friction, air-strafe / bunny-hop momentum), tactical slide, ledge mantle, leaning,
 * recoil + spread, ADS / scopes, the procedural viewmodel with hands, grenade cooking,
 * pings and operator abilities.
 */
import * as THREE from 'three';
import { Combatant } from './Combatant.js';
import { buildWeaponModel, Style, Tex, boxMesh as B } from '../engine/ProceduralAssets.js';
import { Abilities } from './Deployable.js';
import { DEFAULT_SKIN } from '../config/themes.js';

const RAD = Math.PI / 180;
const smooth = (x) => x * x * (3 - 2 * x);

export const DEFAULT_KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft', crouch: 'KeyC',
  leanLeft: 'KeyQ', leanRight: 'KeyE', reload: 'KeyR', inspect: 'KeyF', tactical: 'KeyT', ultimate: 'KeyX', grenade: 'KeyG',
  ping: 'KeyZ', slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', slot4: 'Digit4', slot5: 'Digit5', scoreboard: 'Tab', nvg: 'KeyN', fireMode: 'KeyB',
};
export const KEY_LABELS = {
  forward: 'Move forward', back: 'Move back', left: 'Strafe left', right: 'Strafe right', jump: 'Jump / mantle', sprint: 'Sprint / hold breath', crouch: 'Crouch / slide',
  leanLeft: 'Lean left', leanRight: 'Lean right', reload: 'Reload', inspect: 'Inspect weapon', tactical: 'Tactical ability', ultimate: 'Ultimate ability', grenade: 'Lethal (hold to cook)',
  ping: 'Tactical ping', slot1: 'Primary', slot2: 'Secondary', slot3: 'Melee', slot4: 'Lethal grenade', slot5: 'Heavy', scoreboard: 'Scoreboard', nvg: 'Night vision', fireMode: 'Fire mode (Glock)',
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const GLOVE = { c: 0x16181c, rough: 0.8, metal: 0.1 };

export class Player extends Combatant {
  constructor(game, o) {
    super(game, { ...o, isPlayer: true });
    this.name = o.name || 'You';
    this.cam = game.renderer.camera; this.vmCam = game.renderer.vmCamera;
    this.down = new Set(); this.edge = new Set(); this.fireHeld = false; this.firePressed = false; this.adsHeld = false;
    this.viewYaw = 0; this.viewPitch = 0; this.visKick = 0; this.swayT = 0; this.shake = 0;
    this.sliding = false; this.slideT = 0; this.slideDir = new THREE.Vector3(); this.lowered = false; this.sprinting = false; this.usedDouble = false;
    this.mantle = null; this.landDip = 0; this.bobT = 0; this.stepDist = 0; this.lastSprint = -9; this.lastStepTime = -9;
    this.cookStart = -1; this.scopeZoom = 4; this.holdBreath = 0; this.breathLeft = 3; this.noiseRadius = 0;
    this.vm = null; this.vmSwapT = 0; this.vmRebuilt = true; this.kickZ = 0; this.kickRot = 0; this.flashT = 0; this.cycleT = 0; this.inspectT = 0; this.swayX = 0; this.swayY = 0;
    this.reloadClickAt = 0; this.reloadClicked = true; this.pendingShell = 0; this.pendingCycle = 0; this.akiToggle = false;
    this.deadT = 0; this.crossSpread = 0; this.nvg = false; this.scoped = false; this.thermal = false; this.flashAmt = 0; this.hurtT = 0;
    this.rollNow = 0; this.mouseDX = 0; this.mouseDY = 0; this.useDrag = false; this.locked = false;
    this.flashlight = new THREE.SpotLight(0xfff4d8, 0, 55, 0.5, 0.5, 1.2); this.flashlight.position.set(0.1, -0.1, 0); this.flashlight.target.position.set(0, 0, -5);
    this.cam.add(this.flashlight); this.cam.add(this.flashlight.target);
    this.rebuildKeymap();
    this._bind();
  }

  get settings() { return this.game.settings; }

  /* ---------------------------------------------------------------- input */
  rebuildKeymap() {
    this.codeMap = new Map();
    const kb = { ...DEFAULT_KEYS, ...(this.settings.keybinds || {}) };
    for (const [a, c] of Object.entries(kb)) { if (!this.codeMap.has(c)) this.codeMap.set(c, []); this.codeMap.get(c).push(a); }
  }

  _bind() {
    const ac = (this.ac = new AbortController()), o = { signal: ac.signal }, g = this.game, canvas = g.canvas;
    window.addEventListener('keydown', (e) => this._key(e, true), o);
    window.addEventListener('keyup', (e) => this._key(e, false), o);
    window.addEventListener('blur', () => this.releaseAll(), o);
    window.addEventListener('mousedown', (e) => {
      if (!g.isPlaying()) return;
      if (e.button === 0) { this.fireHeld = true; this.firePressed = true; }
      if (e.button === 2) this.adsHeld = true;
      if (e.button === 1) { this.edge.add('ping'); e.preventDefault(); }
    }, o);
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.fireHeld = false; if (e.button === 2) this.adsHeld = false; }, o);
    window.addEventListener('mousemove', (e) => { if (g.isPlaying() && (this.locked || this.useDrag)) { this.mouseDX += e.movementX || 0; this.mouseDY += e.movementY || 0; } }, o);
    window.addEventListener('contextmenu', (e) => { if (g.isPlaying()) e.preventDefault(); }, o);
    window.addEventListener('wheel', (e) => {
      if (!g.isPlaying()) return;
      if (this.scoped && Array.isArray(this.weapon && this.weapon.st.zoom)) { const z = this.weapon.st.zoom; this.scopeZoom = Math.max(z[0], Math.min(z[1], this.scopeZoom + (e.deltaY < 0 ? 0.5 : -0.5))); return; }
      const order = ['primary', 'secondary', 'melee'].filter((s) => this.slots[s]);
      const i = order.indexOf(this.curSlot); if (i < 0 || order.length < 2) return;
      this.switchTo(order[(i + (e.deltaY > 0 ? 1 : -1) + order.length) % order.length]);
    }, { signal: ac.signal, passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked && g.isPlaying()) g.onPointerUnlocked(); }, o);
    document.addEventListener('pointerlockerror', () => { this.useDrag = true; g.toast('Mouse capture unavailable here - move the mouse inside the window to look (arrow keys also work).'); }, o);
  }

  requestLock() {
    const c = this.game.canvas;
    try { const r = c.requestPointerLock && c.requestPointerLock(); if (r && r.catch) r.catch(() => { this.useDrag = true; }); } catch (e) { this.useDrag = true; }
  }

  releaseAll() { this.down.clear(); this.edge.clear(); this.fireHeld = false; this.adsHeld = false; this.cookStart = -1; }

  _key(e, isDown) {
    const g = this.game;
    if (!g.isPlaying()) return;
    const acts = this.codeMap.get(e.code);
    if (!acts) {
      if (e.code.startsWith('Arrow')) { if (isDown) this.down.add(e.code); else this.down.delete(e.code); e.preventDefault(); }
      return;
    }
    if (e.repeat) { e.preventDefault(); return; }
    e.preventDefault();
    for (const a of acts) {
      if (isDown) { this.down.add(a); this.edge.add(a); } else { this.down.delete(a); if (a === 'grenade' || a === 'slot4') this.edge.add('grenadeRelease'); }
    }
  }

  dispose() {
    this.ac.abort(); this.clearVM();
    this.cam.remove(this.flashlight); this.cam.remove(this.flashlight.target); this.flashlight.dispose();
    this.cam.rotation.set(0, 0, 0); this.cam.fov = 70;
  }

  /* ------------------------------------------------------------- viewmodel */
  clearVM() {
    if (!this.vm) return;
    this.vmCam.remove(this.vm.root);
    this.vm.root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.userData.keepMat && o.material) { o.material.map && o.material.map.dispose(); o.material.dispose(); } });
    this.vm = null;
  }

  buildVM() {
    this.clearVM();
    const ws = this.weapon; if (!ws) return;
    const root = new THREE.Group(), skin = ws.skin || DEFAULT_SKIN;
    const mk = (ox) => {
      const model = buildWeaponModel(ws.def, ws.sel, skin); model.setKills(ws.kills);
      const hold = new THREE.Group(); hold.add(model.group); hold.position.x = ox;
      const sleeve = { c: this.op.accent, rough: 0.8, metal: 0.1 };
      const limb = (from, to, spec) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 1), Style.mat(spec)); m.userData.spec = spec;
        const d = _v.copy(to).sub(from), len = d.length(); m.scale.z = len; m.position.copy(from).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(_w.set(0, 0, 1), d.normalize()); model.group.add(m);
      };
      const hr = model.handR, hl = model.handL;
      B(model.group, 0.07, 0.085, 0.12, hr.x, hr.y, hr.z, GLOVE, { deco: false }); limb(hr, new THREE.Vector3(hr.x + 0.12, hr.y - 0.25, hr.z + 0.75), sleeve);
      if (ws.def.cat !== 'melee') { B(model.group, 0.07, 0.085, 0.12, hl.x, hl.y, hl.z, GLOVE, { deco: false }); limb(hl, new THREE.Vector3(hl.x - 0.14, hl.y - 0.3, hl.z + 0.6), sleeve); }
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.soft('flash'), color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); flash.position.copy(model.muzzle); flash.scale.setScalar(0.3); flash.visible = false; flash.userData.keepMat = true; model.group.add(flash);
      root.add(hold);
      return { model, hold, flash };
    };
    const a = mk(0); const parts = [a];
    if (this.akimbo && this.has('akimbo')) { const b = mk(-0.3); a.hold.position.x = 0.0; parts.push(b); }
    this.vmCam.add(root); Style.apply(root);
    this.vm = { root, parts, model: a.model, flash: a.flash };
    root.visible = true;
  }

  refreshVM() { this.vmRebuilt = true; this.buildVM(); }

  /** Position of the muzzle in world space (viewmodel is attached to the camera). */
  muzzleWorld(out) {
    if (!this.vm) return super.muzzleWorld(out);
    const m = this.vm.model, p = this.vm.parts[this.akiToggle && this.vm.parts[1] ? 1 : 0];
    p.model.group.updateWorldMatrix(true, false);
    out.copy(p.model.muzzle).applyMatrix4(p.model.group.matrixWorld);
    return out;
  }

  aimDir(out) { const cp = Math.cos(this.viewPitch); return out.set(-Math.sin(this.viewYaw) * cp, Math.sin(this.viewPitch), -Math.cos(this.viewYaw) * cp); }

  /* ---------------------------------------------------------------- hooks */
  onRespawn() {
    this.releaseAll(); this.deadT = 0; this.mantle = null; this.sliding = false; this.lowered = false; this.usedDouble = false; this.cookStart = -1; this.visKick = 0;
    this.viewYaw = this.yaw; this.viewPitch = this.pitch; this.breathLeft = 3; this.vmSwapT = 0.35; this.vmRebuilt = false; this.buildVM();
  }
  onSwitch() { this.vmSwapT = 0.28; this.vmRebuilt = false; this.inspectT = 0; }
  onFired(ws, idx, mw) {
    const st = ws.st, g = this.game;
    g.profile.recordShot(ws.def.id);
    if (ws.isMelee) { this.kickRot = 0.5; this.kickZ = -0.06; this.cycleT = 0.3; return; }
    const pat = ws.def.pattern[idx % ws.def.pattern.length];
    let k = (this.ads ? 0.78 : 1) * (st.bipod && this.crouch > 0.5 ? 0.6 : 1);
    if (this.akimbo && this.has('akimbo')) k *= 0.5;
    this.pitch += st.rv * pat[1] * RAD * k * 0.55; this.yaw += st.rh * pat[0] * RAD * k * 0.55;
    this.visKick += st.rv * RAD * 0.5;
    this.kickZ += 0.03 + st.rv * 0.012; this.kickRot += 0.025 + st.rv * 0.01;
    if (this.vm) {
      const pr = this.vm.parts[this.akiToggle && this.vm.parts[1] ? 1 : 0];
      if (st.flash > 0) { pr.flash.visible = true; pr.flash.scale.setScalar((0.22 + Math.random() * 0.2) * (0.5 + st.flash * 0.5)); pr.flash.material.rotation = Math.random() * 6; this.flashT = 0.045; this._flashSprite = pr.flash; g.fx.flashLight(this.muzzleWorld(_w), 0xffc070, 3 * st.flash, 0.05); }
    }
    if (this.akimbo && this.has('akimbo')) this.akiToggle = !this.akiToggle;
    if (st.mode === 'bolt' || st.mode === 'pump') { this.pendingCycle = 0.38; this.cycleT = 0.5; } else this._eject();
    g.hud && g.hud.crossKick(st.rv);
  }
  _eject() {
    const ws = this.weapon; if (!ws || !this.vm || ws.def.cat === 'rpg' || ws.def.cat === 'melee') return;
    const m = this.vm.model; m.group.updateWorldMatrix(true, false);
    _v.copy(m.eject).applyMatrix4(m.group.matrixWorld);
    this.cam.updateMatrixWorld(); _e.setFromQuaternion(this.cam.quaternion);
    const right = _w.set(1, 0, 0).applyQuaternion(this.cam.quaternion), up = new THREE.Vector3(0, 1, 0);
    this.game.fx.shell(_v, right.multiplyScalar(2 + Math.random()).addScaledVector(up, 1.6 + Math.random()));
  }
  onDryFire() { this.game.sound.dryFire(); }
  onReloadStart(ws) { this.game.sound.reload('out'); this.reloadClickAt = this.game.time + ws.reloadTotal * 0.62; this.reloadClicked = false; this.adsHeldCancel = true; this.inspectT = 0; }
  onReloadDone() { this.game.sound.reload(this.weapon && this.weapon.def.cat === 'sniper' ? 'bolt' : 'in'); }
  onShellLoaded() { this.game.sound.reload('shell'); }
  onDamaged(dealt, atk, info) {
    const g = this.game;
    this.hurtT = 0.5; g.sound.playerHurt();
    const flinch = (this.passive === 'heavy' ? 0.5 : 1) * (this.weapon ? this.weapon.st.flinch : 1);
    this.visKick += Math.min(0.08, dealt * 0.0012) * flinch; this.shake = Math.min(0.5, this.shake + dealt * 0.004 * flinch);
    if (atk && atk !== this) g.hud.damageFrom(atk.pos, dealt); else g.hud.damageFrom(null, dealt);
  }
  onHitFeedback(target, res, info) {
    const g = this.game, ws = this.weapon;
    if (target.isCombatant) { g.profile.recordHit(ws ? ws.def.id : 'unknown', !!info.head); g.match && g.match.onPlayerDealt(target, res); }
    g.hud.hitmarker(!!info.head, res.killed);
    g.sound.hitmarker(!!info.head);
    if (info.pos && g.settings.hud.damageNumbers) g.hud.damageNumber(info.pos, res.dealt, !!info.head);
  }
  onFlashed(t) { this.flashAmt = Math.min(1, 0.4 + t * 0.4); this.game.sound.flashRinging(Math.min(6, t * 1.5)); this.game.hud.flash(t); }
  onAkimbo() { this.refreshVM(); }
  onAkimboEnd() { this.refreshVM(); }
  onTeleport() { this.shake = 0.3; }
  onUltReady() { this.game.sound.ui('ultReady'); this.game.hud.toast('ULTIMATE READY'); }
  onAbility(kind, id) { this.game.hud.abilityUsed(kind, id); }
  onDeath() { this.deadT = 0; this.releaseAll(); this.cookStart = -1; if (this.vm) this.vm.root.visible = false; }

  /* --------------------------------------------------------------- update */
  update(dt) {
    const g = this.game, w = g.world, st = this.settings, b = this.body;
    // vitals feedback decays
    this.flashAmt = Math.max(0, this.flashAmt - dt * 0.35); this.hurtT = Math.max(0, this.hurtT - dt); this.shake = Math.max(0, this.shake - dt * 2.4);
    this.visKick *= Math.pow(0.0004, dt); this.kickZ *= Math.pow(0.0001, dt); this.kickRot *= Math.pow(0.0001, dt);
    if (!this.alive) { this._updateDead(dt); return; }
    this.updateStatus(dt);

    /* ----- look */
    const ws0 = this.weapon, ws = ws0 && ws0.st;
    const zoom = this._zoom(ws0);
    const fovH = st.fov * RAD, aspect = g.renderer.camera.aspect || 1.78;
    const vfov = 2 * Math.atan(Math.tan(fovH / 2) / aspect);
    const adsK = smooth(this.adsAmt);
    const tanNow = Math.tan(vfov / 2) / (1 + (zoom - 1) * adsK);
    const sensBase = 0.0022 * st.sens * (tanNow / Math.tan(vfov / 2));
    this.yaw -= this.mouseDX * sensBase * (this.has('slow') ? 0.6 : 1); this.pitch -= this.mouseDY * sensBase * (this.has('slow') ? 0.6 : 1);
    this.swayX += -this.mouseDX * 0.0006; this.swayY += -this.mouseDY * 0.0006; this.mouseDX = 0; this.mouseDY = 0;
    const turn = 2.0 * dt;
    if (this.down.has('ArrowLeft')) this.yaw += turn; if (this.down.has('ArrowRight')) this.yaw -= turn;
    if (this.down.has('ArrowUp')) this.pitch += turn; if (this.down.has('ArrowDown')) this.pitch -= turn;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    if (this.yaw > Math.PI * 4 || this.yaw < -Math.PI * 4) this.yaw %= Math.PI * 2;

    /* ----- edge actions */
    const E = this.edge, D = this.down;
    if (E.has('slot1')) this.switchTo('primary'); if (E.has('slot2')) this.switchTo('secondary'); if (E.has('slot3')) this.switchTo('melee'); if (E.has('slot5')) this.switchTo('special');
    if (E.has('reload')) this.tryReload();
    if (E.has('inspect') && ws0 && !this.fireHeld && !this.sprinting) { this.inspectT = ws0.isMelee ? 2.6 : 2.2; }
    if (E.has('tactical')) Abilities.tactical(g, this);
    if (E.has('ultimate')) Abilities.ultimate(g, this);
    if (E.has('ping')) this._ping();
    if (E.has('nvg')) { this.nvg = !this.nvg; g.sound.ui('click'); }
    if (E.has('fireMode') && ws0 && ws0.st.mode === 'switch') { ws0.semi = !ws0.semi; g.hud.toast(ws0.semi ? 'SEMI-AUTO' : 'FULL-AUTO'); g.sound.ui('click'); }
    if ((E.has('grenade') || E.has('slot4')) && this.grenades > 0 && this.cookStart < 0) this.cookStart = g.time;
    if (E.has('grenadeRelease') && this.cookStart >= 0) { this._throwLethal(); }
    if (this.cookStart >= 0 && g.time - this.cookStart > 3.4) this._throwLethal();

    /* ----- stance / movement input */
    const fwdIn = (D.has('forward') ? 1 : 0) - (D.has('back') ? 1 : 0), sideIn = (D.has('right') ? 1 : 0) - (D.has('left') ? 1 : 0);
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    let wx = -sinY * fwdIn + cosY * sideIn, wz = -cosY * fwdIn - sinY * sideIn;
    const wl = Math.hypot(wx, wz); if (wl > 0) { wx /= wl; wz /= wl; }
    const vel = this.vel, hsp = Math.hypot(vel.x, vel.z);

    const wantSprint = D.has('sprint') && fwdIn > 0 && !this.adsHeld && !this.fireHeld && !(ws0 && ws0.reloading && ws0.shellMode);
    const canSprint = wantSprint && b.onGround && !this.sliding && !this.lowered && !this.mantle;
    this.sprinting = canSprint || (this.sprinting && wantSprint && !b.onGround);
    if (this.sprinting) this.lastSprint = g.time;

    // slide
    if (E.has('crouch') && this.sprinting && b.onGround && hsp > 5.4 && !this.sliding && !this.mantle) {
      this.sliding = true; this.slideT = this.passive === 'acrobat' ? 1.45 : 1.0; this.slideDir.set(vel.x, 0, vel.z).normalize();
      const sp = Math.max(hsp, 9.2) * (this.passive === 'acrobat' ? 1.12 : 1); vel.x = this.slideDir.x * sp; vel.z = this.slideDir.z * sp; g.sound.slide(); this.sprinting = false;
    }
    if (this.sliding) {
      this.slideT -= dt;
      const sp = Math.hypot(vel.x, vel.z), ns = Math.max(0, sp - (this.passive === 'acrobat' ? 4.5 : 7) * dt);
      if (sp > 0) { vel.x *= ns / sp; vel.z *= ns / sp; }
      if (b.onGround && Math.random() < 0.6) g.fx.burst(_v.set(this.pos.x, this.pos.y + 0.05, this.pos.z), _w.set(-this.slideDir.x, 0.3, -this.slideDir.z), 1, [1, 0.8, 0.4], 3);
      if (this.slideT <= 0 || ns < 3.3 || !b.onGround) this.sliding = false;
    }
    const wantLow = D.has('crouch') || this.sliding;
    if (wantLow) this.lowered = true; else if (this.lowered && w.isFree(this.pos.x, this.pos.y, this.pos.z, 0.28, 1.8)) this.lowered = false;
    b.height = this.lowered ? 1.2 : 1.8;
    this.crouch += ((this.lowered ? 1 : 0) - this.crouch) * Math.min(1, dt * 13);

    // lean
    let leanT = (D.has('leanRight') ? 1 : 0) - (D.has('leanLeft') ? 1 : 0);
    if (leanT && !this.sprinting) { const ex = this.pos.x + Math.cos(this.yaw) * leanT * 0.45, ez = this.pos.z - Math.sin(this.yaw) * leanT * 0.45; if (!w.isFree(ex, this.pos.y + this.eyeHeight() - 0.15, ez, 0.1, 0.3)) leanT = 0; } else leanT = 0;
    this.lean += (leanT - this.lean) * Math.min(1, dt * 10);

    /* ----- speed */
    let max = 5.0;
    if (this.sprinting) max *= 1.52 * (this.passive === 'scout' ? 1.15 : 1);
    if (this.lowered) max *= 0.55;
    if (this.adsAmt > 0.5) max *= 0.68;
    if (fwdIn < 0) max *= 0.85;
    max *= this.baseSpeedMult() * (ws ? ws.speed / 0.95 : 1);
    if (this.cookStart >= 0) max *= 0.9;

    /* ----- jump / mantle / double jump */
    let jumped = false;
    const jumpEdge = E.has('jump'), jumpHeld = D.has('jump');
    if ((jumpEdge || jumpHeld) && !this.mantle) this._tryMantle(jumpEdge);
    if (!this.mantle) {
      if (jumpHeld && b.onGround) { vel.y = 7.5; b.onGround = false; jumped = true; this.sliding = false; g.sound.jump(); }
      else if (jumpEdge && !b.onGround && this.passive === 'acrobat' && !this.usedDouble) { vel.y = 7.0; this.usedDouble = true; g.sound.jump(); g.fx.burst(_v.set(this.pos.x, this.pos.y + 0.1, this.pos.z), _w.set(0, 1, 0), 6, [0.9, 0.9, 1], 2); }
    }

    if (this.mantle) this._updateMantle(dt);
    else {
      if (b.onGround && !this.sliding && !jumped) {
        // friction then accelerate
        const sp = Math.hypot(vel.x, vel.z);
        if (sp > 0) { const drop = Math.max(sp, 2.2) * 9 * dt, ns = Math.max(0, sp - drop); vel.x *= ns / sp; vel.z *= ns / sp; }
        if (wl > 0) {
          const cur = vel.x * wx + vel.z * wz, add = max - cur;
          if (add > 0) { const acc = Math.min(add, 14 * dt * max); vel.x += wx * acc; vel.z += wz * acc; }
        }
      } else if (!b.onGround && wl > 0) {
        const cap = Math.min(max, 0.95), cur = vel.x * wx + vel.z * wz, add = cap - cur;
        if (add > 0) { const acc = Math.min(add, 10 * dt * max); vel.x += wx * acc; vel.z += wz * acc; }
        const hs = Math.hypot(vel.x, vel.z); if (hs > 12.5) { vel.x *= 12.5 / hs; vel.z *= 12.5 / hs; }
      }
      // gravity
      vel.y -= w.gravity * g.gravityMult * dt;
      if (b.onGround && vel.y < -1) vel.y = -1;
      if (vel.y < -45) vel.y = -45;
      w.moveBody(b, dt);
      if (b.landed) { this.usedDouble = false; if (b.landSpeed > 4) { g.sound.land(null, Math.min(1, b.landSpeed / 14)); this.landDip = Math.min(0.14, b.landSpeed * 0.011); } }
    }
    this.pos.y = Math.max(0, this.pos.y);

    // footsteps
    const gs = Math.hypot(vel.x, vel.z);
    if (b.onGround && gs > 1.2 && !this.sliding && !this.mantle) {
      this.stepDist += gs * dt;
      const stride = this.sprinting ? 2.5 : 2.0;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        if (this.passive !== 'silent' || this.sprinting) { const surf = w.surfaceAt(this.pos.x, this.pos.y, this.pos.z); g.sound.footstep(surf, null, this.lowered ? 0.2 : this.sprinting ? 0.7 : 0.45); }
        this.lastStepTime = g.time; this.noiseRadius = this.lowered ? 0 : this.sprinting ? 14 : (this.passive === 'silent' ? 0 : 6);
      }
    }
    this.bobT += dt * gs * (this.sprinting ? 1.55 : 1.9) * (b.onGround ? 1 : 0);

    /* ----- ADS / scope / breath */
    const reloading = ws0 && ws0.reloading && !ws0.shellMode;
    const canAds = ws0 && !ws0.isMelee && !this.sprinting && !reloading && !this.mantle && this.swapLeft <= 0 && this.vmSwapT <= 0 && !this.has('flash');
    const adsGoal = this.adsHeld && canAds ? 1 : 0;
    let rate = ws ? 1 / Math.max(0.06, ws.adsTime) : 5;
    if (this.passive === 'sprintAds' && g.time - this.lastSprint < 1.3) rate *= 1.5;
    this.adsAmt += Math.max(-1, Math.min(1, adsGoal - this.adsAmt)) * Math.min(1, rate * dt * (adsGoal > this.adsAmt ? 1 : 1.4)) ;
    this.adsAmt = Math.max(0, Math.min(1, this.adsAmt));
    this.ads = this.adsAmt > 0.85;
    const optic = ws0 ? (ws0.def.noAttach ? 'iron' : ws0.st.sel.optic) : 'iron';
    this.scoped = this.adsAmt > 0.92 && (optic === 'scope' || optic === 'thermal') && !ws0.def.noAttach;
    this.thermal = this.scoped && ws.thermal;
    if (this.scoped && D.has('sprint') && this.breathLeft > 0) { this.holdBreath = 1; this.breathLeft = Math.max(0, this.breathLeft - dt); } else { this.holdBreath = 0; this.breathLeft = Math.min(3, this.breathLeft + dt * 0.5); }
    // scope sway
    let swayAmp = 0;
    if (this.scoped) {
      swayAmp = 0.11 * (ws.sway ?? 1) * (1 + Math.min(1, gs / 4) * 2.5);
      if (this.holdBreath || (this.passive === 'steady' && this.lowered) || (ws.bipod && this.lowered)) swayAmp = 0;
    }
    this.swayT += dt;
    this.viewYaw = this.yaw + Math.sin(this.swayT * 1.3) * swayAmp * RAD; this.viewPitch = this.pitch + Math.cos(this.swayT * 1.7) * swayAmp * RAD;

    /* ----- weapon */
    if (!this.reloadClicked && g.time >= this.reloadClickAt && ws0 && ws0.reloading) { this.reloadClicked = true; g.sound.reload('in'); }
    if (this.pendingCycle > 0) { this.pendingCycle -= dt; if (this.pendingCycle <= 0) { g.sound.reload(ws0 && ws0.def.cat === 'shotgun' ? 'pump' : 'bolt'); this._eject(); } }
    this.updateWeapon(dt, this.fireHeld && !this.mantle, this.firePressed);
    if (this.inspectT > 0 && (this.fireHeld || this.sprinting || this.adsAmt > 0.2 || ws0 && ws0.reloading)) this.inspectT = 0;
    this.inspectT = Math.max(0, this.inspectT - dt);
    // spread for the crosshair (degrees)
    this.crossSpread = ws0 ? this.currentSpread(ws0) : 0;
    // thermal / NVG / flashlight
    this.flashlight.intensity = g.renderer.envInfo.dark ? 60 : 0;

    this._updateCamera(dt, vfov, zoom);
    this._updateVM(dt);
    // finish frame
    E.clear(); this.firePressed = false;
  }

  _zoom(ws) {
    if (!ws) return 1;
    if (ws.def.noAttach) return ws.def.cat === 'rpg' ? 1.2 : 1;
    const z = ws.st.zoom;
    if (Array.isArray(z)) { this.scopeZoom = Math.max(z[0], Math.min(z[1], this.scopeZoom)); return this.scopeZoom; }
    return z;
  }

  _throwLethal() {
    const g = this.game, cooked = g.time - this.cookStart; this.cookStart = -1;
    if (this.grenades <= 0 || !this.alive) return;
    this.grenades--; g.projectiles.throw(this, 'frag', cooked); this.kickRot = 0.4; this.kickZ = -0.05; g.hud.grenadeThrown();
  }

  _ping() {
    const g = this.game; this.eyePos(_v); this.aimDir(_w);
    const h = g.world.raycast(_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, 120);
    if (!h) return;
    g.addPing({ x: _v.x + _w.x * h.t, y: _v.y + _w.y * h.t, z: _v.z + _w.z * h.t, team: this.team, until: g.time + 6, who: this.name });
    g.sound.ui('ping');
  }

  _tryMantle(jumpEdge) {
    const w = this.game.world, b = this.body;
    if (!jumpEdge && b.onGround) return false;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const px = this.pos.x + fx * 0.55, pz = this.pos.z + fz * 0.55;
    const top = w.groundAt(px, pz, this.pos.y + 1.5, 0.2), rise = top - this.pos.y;
    if (rise < 0.55 || rise > 1.42 || this.vel.y > 5.5) return false;
    if (!w.isFree(px, top + 0.02, pz, 0.28, 1.75)) return false;
    if (w.isFree(this.pos.x + fx * 0.4, this.pos.y + 0.55, this.pos.z + fz * 0.4, 0.2, 0.4)) return false;
    this.mantle = { t: 0, dur: 0.18 + rise * 0.22, from: this.pos.clone(), to: new THREE.Vector3(px, top, pz) };
    this.vel.set(0, 0, 0); this.sliding = false; this.game.sound.jump();
    return true;
  }
  _updateMantle(dt) {
    const m = this.mantle; m.t += dt; const k = Math.min(1, m.t / m.dur);
    this.pos.x = m.from.x + (m.to.x - m.from.x) * smooth(Math.max(0, (k - 0.35) / 0.65));
    this.pos.z = m.from.z + (m.to.z - m.from.z) * smooth(Math.max(0, (k - 0.35) / 0.65));
    this.pos.y = m.from.y + (m.to.y - m.from.y) * smooth(Math.min(1, k / 0.75));
    this.body.onGround = false; this.vel.set(0, 0, 0);
    if (k >= 1) { this.pos.copy(m.to); this.body.onGround = true; this.mantle = null; this.vel.set(-Math.sin(this.yaw) * 2, 0, -Math.cos(this.yaw) * 2); this.landDip = 0.05; }
  }

  _updateDead(dt) {
    this.deadT += dt;
    const k = Math.min(1, this.deadT / 0.6);
    this.eyePos(_v); _v.y = this.pos.y + 1.65 - k * 1.05;
    const a = this.lastAttacker;
    if (a && a.pos) { const want = Math.atan2(-(a.pos.x - this.pos.x), -(a.pos.z - this.pos.z)); let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 2.5); }
    this.cam.position.copy(_v); this.cam.rotation.set(-0.2 * (1 - k) + 0.1, this.yaw, k * 0.45, 'YXZ');
    this.rollNow = k * 0.45;
    this.game.renderer.showVM = false;
    this.edge.clear(); this.firePressed = false;
  }

  _updateCamera(dt, vfov, zoom) {
    const g = this.game, adsK = smooth(this.adsAmt);
    this.eyePos(_v);
    const bobAmp = (this.body.onGround ? Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 6) : 0) * this.settings.viewmodel.bob;
    let dy = Math.sin(this.bobT * 2) * 0.022 * bobAmp * (1 - adsK * 0.8) - this.landDip;
    this.landDip *= Math.pow(0.002, dt);
    if (this.mantle) dy -= 0.12 * Math.sin((Math.min(1, this.mantle.t / this.mantle.dur)) * Math.PI);
    if (this.sliding) dy -= 0.05;
    _v.y += dy; _v.x += Math.cos(this.bobT) * 0.012 * bobAmp * Math.cos(this.yaw) * (1 - adsK); _v.z -= Math.cos(this.bobT) * 0.012 * bobAmp * Math.sin(this.yaw) * (1 - adsK);
    this.cam.position.copy(_v);
    const sh = this.shake;
    const roll = this.lean * 0.17 + (this.sliding ? 0.07 : 0) + ((this.down.has('right') ? 1 : 0) - (this.down.has('left') ? 1 : 0)) * 0.008 * (1 - adsK) + (Math.random() - 0.5) * sh * 0.06;
    this.rollNow = roll;
    this.cam.rotation.set(this.viewPitch + this.visKick + (Math.random() - 0.5) * sh * 0.04, this.viewYaw + (Math.random() - 0.5) * sh * 0.04, roll, 'YXZ');
    const tanNow = Math.tan(vfov / 2) / (1 + (zoom - 1) * adsK);
    this.cam.fov = (2 * Math.atan(tanNow)) / RAD; this.cam.updateProjectionMatrix();
    g.fx.setScale(g.renderer.h || 720, this.cam.fov);
    this.cam.updateMatrixWorld(true);
    this.vmCam.position.copy(this.cam.position); this.vmCam.quaternion.copy(this.cam.quaternion);
    g.renderer.showVM = !this.scoped && this.alive;
  }

  _updateVM(dt) {
    const g = this.game, S = this.settings, vmS = S.viewmodel;
    if (this.vmSwapT > 0) { this.vmSwapT -= dt; if (!this.vmRebuilt && this.vmSwapT <= 0.14) { this.buildVM(); this.vmRebuilt = true; } }
    if (!this.vm) { if (this.weapon) this.buildVM(); if (!this.vm) return; }
    const vm = this.vm, ws = this.weapon, adsK = smooth(this.adsAmt), model = vm.model;
    // flash sprite timer
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) for (const p of vm.parts) p.flash.visible = false; }
    // laser
    if (model.laser) {
      this.eyePos(_v); this.aimDir(_w);
      const h = g.world.raycast(_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, 40);
      model.laser.scale.z = Math.max(0.5, (h ? h.t : 40) - 0.4);
    }
    // sway spring
    this.swayX *= Math.pow(0.01, dt); this.swayY *= Math.pow(0.01, dt);
    const sx = Math.max(-0.05, Math.min(0.05, this.swayX)), sy = Math.max(-0.04, Math.min(0.04, this.swayY));
    const hipX = (0.19 + vmS.x) * (vmS.leftHanded ? -1 : 1), hipY = -0.2 + vmS.y, hipZ = -0.42 + vmS.z;
    const VMS = 0.9, aim = model.aim, adsX = -aim.x * VMS * (vmS.leftHanded ? -1 : 1), adsY = -aim.y * VMS, adsZ = -0.3 - aim.z * VMS;
    const p = vm.root.position, r = vm.root.rotation;
    let px = hipX + (adsX - hipX) * adsK, py = hipY + (adsY - hipY) * adsK, pz = hipZ + (adsZ - hipZ) * adsK;
    const gs = Math.hypot(this.vel.x, this.vel.z) * (this.body.onGround ? 1 : 0.3), bobA = Math.min(1, gs / 6) * vmS.bob * (1 - adsK * 0.85);
    px += Math.cos(this.bobT) * 0.012 * bobA + sx * (1 - adsK * 0.7); py += Math.abs(Math.sin(this.bobT)) * 0.012 * bobA * -1 + sy * (1 - adsK * 0.7);
    pz += this.kickZ * (1 - adsK * 0.5);
    let rx = this.kickRot * (1 - adsK * 0.5) + sy * 0.6, ry = -sx * 0.6, rz = 0;
    // sprint pose
    this._sprintAmt = (this._sprintAmt || 0) + ((this.sprinting ? 1 : 0) - (this._sprintAmt || 0)) * Math.min(1, dt * 9);
    const sp = this._sprintAmt;
    px += -0.06 * sp * (vmS.leftHanded ? -1 : 1); py += -0.06 * sp; pz += 0.02 * sp; rx += 0.35 * sp; ry += -0.55 * sp * (vmS.leftHanded ? -1 : 1); rz += 0.15 * sp;
    // swap
    if (this.vmSwapT > 0) { const k = Math.sin(Math.PI * (1 - this.vmSwapT / 0.28)); py -= 0.32 * k; rx += 0.6 * k; }
    // reload
    if (ws && ws.reloading && !ws.shellMode) { const k = Math.sin(Math.PI * (1 - ws.reloadLeft / ws.reloadTotal)); py -= 0.1 * k; rx -= 0.5 * k; rz += 0.45 * k * (vmS.leftHanded ? -1 : 1); px -= 0.04 * k; }
    else if (ws && ws.reloading) { const k = Math.sin(Math.PI * (1 - ws.reloadLeft / ws.reloadTotal)); py -= 0.05 * k; rx -= 0.25 * k; }
    // bolt / pump cycle
    if (this.cycleT > 0) { this.cycleT -= dt; const k = Math.sin(Math.PI * (1 - this.cycleT / 0.5)); if (ws && ws.def.cat === 'melee') { rx += 0.9 * k; rz += 1.6 * k; px -= 0.1 * k; } else { rz += 0.5 * k; py -= 0.03 * k; if (model.pump) model.pump.position.z = model.pump.userData.z0 + 0.12 * k; if (model.bolt) model.bolt.position.z = model.bolt.userData.z0 + 0.06 * k; } }
    if (model.pump && model.pump.userData.z0 === undefined) model.pump.userData.z0 = model.pump.position.z; if (model.bolt && model.bolt.userData.z0 === undefined) model.bolt.userData.z0 = model.bolt.position.z;
    // inspect
    if (this.inspectT > 0) {
      const t = 1 - this.inspectT / (ws && ws.isMelee ? 2.6 : 2.2), k = Math.sin(Math.min(1, t) * Math.PI);
      px += (0 - px) * k * 0.6; py += (-0.12 - py) * k * 0.4; pz += (-0.5 - pz) * k * 0.5;
      if (ws && ws.isMelee) { rx += t * Math.PI * 4 * k; rz += Math.sin(t * 12) * 0.6 * k; ry += 0.5 * k; } else { ry += (Math.sin(t * Math.PI * 2) * 1.1) * k; rz += 0.35 * k; rx += 0.2 * k; }
    }
    // slide tilt
    if (this.sliding) { rz += 0.25; py -= 0.03; }
    // akimbo placement
    if (vm.parts.length > 1) { vm.parts[0].hold.position.x = 0.1; vm.parts[1].hold.position.x = -0.5; }
    p.set(px, py, pz); r.set(rx, ry, rz);
    vm.root.scale.set((vmS.leftHanded ? -1 : 1) * 0.9, 0.9, 0.9);
  }

  /** Crosshair info for the HUD. */
  crosshairState() { return { spread: this.crossSpread, ads: this.adsAmt, scoped: this.scoped }; }
}
