/**
 * Weapon.js — runtime state of one equipped weapon: ammo, reload, cooldowns, bloom and
 * the position inside its learnable recoil pattern. Shared by the player and bots.
 */
import { computeStats, sanitizeSelection } from '../config/attachments.js';

export class WeaponState {
  constructor(def, selection, skin) {
    this.def = def; this.skin = skin || null;
    this.setSelection(selection);
    this.ammo = this.st.mag; this.reserve = this.st.reserve;
    this.cool = 0; this.reloading = false; this.reloadLeft = 0; this.reloadTotal = 0;
    this.burstLeft = 0; this.burstTimer = 0; this.bloom = 0; this.shotIdx = 0; this.sinceShot = 99;
    this.semi = false; this.kills = 0; this.shellMode = false;
  }

  setSelection(sel) {
    this.sel = sanitizeSelection(this.def, sel);
    this.st = computeStats(this.def, this.sel);
    if (this.ammo > this.st.mag) this.ammo = this.st.mag;
  }

  get isMelee() { return this.def.cat === 'melee'; }
  get usesAmmo() { return this.def.mag > 0; }
  get fullAmmo() { return this.ammo >= this.st.mag; }

  refill() { this.ammo = this.st.mag; this.reserve = this.st.reserve; this.reloading = false; this.reloadLeft = 0; this.burstLeft = 0; this.cool = 0; this.bloom = 0; }

  canFire() {
    if (this.cool > 0) return false;
    if (this.isMelee) return true;
    if (this.reloading && !(this.shellMode && this.ammo > 0)) return false;
    return this.ammo > 0;
  }

  /** Begin a reload; speedMult > 1 makes it faster. Returns true when started. */
  startReload(speedMult = 1, infinite = false) {
    if (!this.usesAmmo || this.reloading || this.ammo >= this.st.mag || (this.reserve <= 0 && !infinite)) return false;
    this.reloading = true;
    this.shellMode = this.st.shellReload > 0;
    this.reloadTotal = this.reloadLeft = (this.shellMode ? this.st.shellReload : this.st.reload) / speedMult;
    this.burstLeft = 0;
    return true;
  }
  cancelReload() { this.reloading = false; this.reloadLeft = 0; this.shellMode = false; }

  /** Advance timers. `speedMult` speeds up reload/cooldown (Overdrive). Returns 'reloaded'|'shell'|null. */
  update(dt, speedMult = 1, infinite = false) {
    let ev = null;
    this.cool = Math.max(0, this.cool - dt * speedMult);
    this.sinceShot += dt;
    if (this.sinceShot > 0.12) this.bloom = Math.max(0, this.bloom - dt * 3.2);
    if (this.sinceShot > 0.34) this.shotIdx = Math.max(0, this.shotIdx - Math.ceil(dt * 60 * 0.4));
    if (this.reloading) {
      this.reloadLeft -= dt;
      if (this.reloadLeft <= 0) {
        if (this.shellMode) {
          if (this.reserve > 0 || infinite) { this.ammo++; if (!infinite) this.reserve--; }
          ev = 'shell';
          if (this.ammo < this.st.mag && (this.reserve > 0 || infinite)) this.reloadLeft = this.reloadTotal; else this.cancelReload();
        } else {
          const take = infinite ? this.st.mag - this.ammo : Math.min(this.st.mag - this.ammo, this.reserve);
          this.ammo += take; if (!infinite) this.reserve -= take;
          this.cancelReload(); ev = 'reloaded';
        }
      }
    }
    return ev;
  }
}
