/**
 * attachments.js — optics, muzzles, underbarrels, magazines and stocks, plus the
 * stat calculator that turns (weapon def + selection) into effective numbers.
 *
 * `mods` are multipliers applied by computeStats. Flags (suppressed, laser, thermal,
 * bipod, sprintToFire) are copied through onto the stats object.
 */
export const SLOTS = ['optic', 'muzzle', 'under', 'mag', 'stock'];
export const SLOT_NAMES = { optic: 'Optic', muzzle: 'Muzzle', under: 'Underbarrel', mag: 'Magazine', stock: 'Stock' };

export const ATTACHMENTS = {
  optic: {
    iron: { name: 'Iron Sights', zoom: 1.25, desc: 'Fast and clear.' },
    reddot: { name: 'Red Dot Reflex', zoom: 1.4, mods: { adsTime: 1.03 }, desc: 'Glowing dot on a glass lens.' },
    holo: { name: 'Holographic Sight', zoom: 1.5, mods: { adsTime: 1.05 }, desc: 'Wide, bright ring reticle.' },
    acog: { name: '2.5x Tactical ACOG', zoom: 2.5, mods: { adsTime: 1.10, speed: 0.99 }, desc: 'Mid-range magnification.' },
    scope: { name: '4x-8x Variable Scope', zoom: [4, 8], mods: { adsTime: 1.22, speed: 0.98 }, desc: 'Mouse wheel zooms, Shift holds breath.' },
    thermal: { name: 'Thermal Optic', zoom: 2, thermal: true, mods: { adsTime: 1.15, speed: 0.985 }, desc: 'Heat signatures glow through the dark.' },
  },
  muzzle: {
    flash: { name: 'Flash Hider', mods: {}, flash: 0.45, desc: 'Default. Trims visible flash.' },
    suppressor: { name: 'Monolithic Suppressor', suppressed: true, mods: { dmg: 0.96, range: 0.92, rv: 0.95 }, desc: 'Muffled audio, no flash, no radar ping.' },
    comp: { name: 'Vertical Compensator', mods: { rv: 0.80, rh: 1.05 }, desc: 'Tames vertical climb.' },
    brake: { name: 'Horizontal Muzzle Brake', mods: { rh: 0.65, rv: 0.96 }, desc: 'Tames sideways drift.' },
    longbarrel: { name: 'Heavy Long Barrel', mods: { range: 1.25, dmg: 1.03, speed: 0.97, adsTime: 1.06 }, desc: 'Range and damage, slower handling.' },
  },
  under: {
    none: { name: 'None', mods: {} },
    vgrip: { name: 'Vertical Foregrip', mods: { rv: 0.88, rh: 0.95 }, desc: 'Calmer recoil.' },
    angled: { name: 'Angled Grip', mods: { adsTime: 0.88, hip: 0.92 }, desc: 'Faster ADS.' },
    laser: { name: 'Tactical Laser Sight', laser: true, mods: { hip: 0.7 }, desc: 'Visible beam and tighter hipfire.' },
    bipod: { name: 'Bipod', bipod: true, mods: { rv: 0.88, rh: 0.88, adsTime: 1.08 }, desc: 'Much steadier while crouched.' },
  },
  mag: {
    std: { name: 'Standard Mag', mods: {} },
    ext: { name: 'Extended Mag', mods: { mag: 1.35, speed: 0.985, reload: 1.08 }, desc: '+35% capacity.' },
    fast: { name: 'Fast-Pull Mag', mods: { reload: 0.70, mag: 0.92 }, desc: '-30% reload time.' },
    ap: { name: 'Armor-Piercing Rounds', mods: { pen: 2.0, dmg: 0.97 }, desc: 'Better wallbang penetration.' },
  },
  stock: {
    std: { name: 'Standard Stock', mods: {} },
    skeleton: { name: 'Skeleton / No Stock', sprintToFire: true, mods: { speed: 1.04, adsTime: 0.92, rv: 1.12, rh: 1.12 }, desc: 'Sprint-to-fire and mobility, wilder recoil.' },
    marksman: { name: 'Heavy Marksman Stock', mods: { rv: 0.90, rh: 0.85, speed: 0.96, adsTime: 1.08 }, flinch: 0.6, sway: 0.6, desc: 'Less flinch and sway.' },
  },
};

export function defaultSelection(def) {
  return { ...def.defaults };
}

/** Only keep valid selections for a weapon. */
export function sanitizeSelection(def, sel) {
  const out = defaultSelection(def);
  if (!sel) return out;
  for (const s of SLOTS) if (sel[s] && ATTACHMENTS[s][sel[s]]) out[s] = sel[s];
  return out;
}

/**
 * Compute effective weapon stats. `bars` are 0-100 values for the Gunsmith UI.
 */
export function computeStats(def, selection) {
  const sel = sanitizeSelection(def, selection);
  const st = {
    id: def.id, cat: def.cat, dmg: def.dmg, head: def.head, leg: def.leg, rpm: def.rpm, semiRpm: def.semiRpm, mode: def.mode, burst: def.burst,
    burstGap: def.burstGap || 0, mag: def.mag, reserve: def.reserve, reload: def.reload, shellReload: def.shellReload || 0,
    adsTime: def.adsTime, hip: def.hip, ads: def.ads, bloom: def.bloom, bloomMax: def.bloomMax, rv: def.rv, rh: def.rh,
    range: [...def.range], minMult: def.minMult, pen: def.pen, speed: def.speed, pellets: def.pellets, muzzleVel: def.muzzleVel || 0,
    splash: def.splash || 0, reach: def.reach || 0, projectileSpeed: def.projectileSpeed || 0, backstab: def.backstab || 0,
    suppressed: !!(def.native && def.native.suppressed), laser: false, thermal: false, bipod: false, sprintToFire: false,
    zoom: 1.25, flash: 1, flinch: 1, sway: def.sway ?? 1, sel,
  };
  if (!def.noAttach) {
    for (const slot of SLOTS) {
      const a = ATTACHMENTS[slot][sel[slot]];
      if (!a) continue;
      const m = a.mods || {};
      if (m.dmg) st.dmg *= m.dmg;
      if (m.rpm) st.rpm *= m.rpm;
      if (m.hip) st.hip *= m.hip;
      if (m.ads) st.ads *= m.ads;
      if (m.rv) st.rv *= m.rv;
      if (m.rh) st.rh *= m.rh;
      if (m.speed) st.speed *= m.speed;
      if (m.adsTime) st.adsTime *= m.adsTime;
      if (m.range) { st.range[0] *= m.range; st.range[1] *= m.range; }
      if (m.mag) st.mag = Math.max(1, Math.round(st.mag * m.mag));
      if (m.reload) st.reload *= m.reload;
      if (m.pen) st.pen *= m.pen;
      if (a.suppressed) st.suppressed = true;
      if (a.laser) st.laser = true;
      if (a.thermal) st.thermal = true;
      if (a.bipod) st.bipod = true;
      if (a.sprintToFire) st.sprintToFire = true;
      if (a.flash !== undefined) st.flash = a.flash;
      if (a.flinch) st.flinch = a.flinch;
      if (a.sway) st.sway *= a.sway;
      if (slot === 'optic') st.zoom = a.zoom;
    }
    if (st.suppressed) st.flash = 0;
  }
  st.interval = 60 / st.rpm;
  const clamp = (v) => Math.max(2, Math.min(100, Math.round(v)));
  const perShot = st.dmg * (st.pellets > 1 ? st.pellets * 0.45 : 1);
  st.bars = def.noAttach ? null : {
    Damage: clamp(perShot / 1.7),
    'Fire Rate': clamp(st.rpm / 12),
    Accuracy: clamp(100 - st.ads * 28 - st.hip * 4),
    'Recoil Control': clamp(100 - (st.rv + st.rh) * 20),
    Mobility: clamp(((st.speed - 0.78) / 0.3) * 100),
    'ADS Speed': clamp(100 - ((st.adsTime - 0.1) / 0.28) * 100),
    Range: clamp(st.range[1] / 2.2),
  };
  return st;
}

/** Damage multiplier by distance (linear falloff between range[0] and range[1]). */
export function rangeMult(st, dist) {
  if (dist <= st.range[0]) return 1;
  if (dist >= st.range[1]) return st.minMult;
  return 1 - (1 - st.minMult) * ((dist - st.range[0]) / (st.range[1] - st.range[0]));
}
