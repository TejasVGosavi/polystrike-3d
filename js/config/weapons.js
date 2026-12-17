/**
 * weapons.js — the 20-weapon arsenal.
 *
 * Every weapon is plain data. Runtime numbers are produced by
 * attachments.js → computeStats(def, attachmentSelection).
 *
 * Weapon-local model axes (used by ProceduralAssets.buildWeaponModel):
 *   -Z = muzzle direction, +Y = up, +X = right.
 *
 * Damage model (see Combatant.takeDamage): head shots bypass armor; body shots are
 * partly absorbed by armor. `dmg` is per bullet / per pellet at point-blank range.
 */

const rngF = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

/**
 * Learnable recoil pattern: array of [horizontal, vertical] multipliers per shot.
 * The first `rise` shots climb hard, afterwards the spray plateaus and drifts sideways.
 */
export function makePattern(seed, rise = 7, sway = 1) {
  const r = rngF(seed), ph = r() * 6.28, bias = (r() - 0.5) * 0.6, out = [];
  for (let i = 0; i < 48; i++) {
    const v = i < rise ? 1.25 - i * 0.04 : 0.62 + 0.08 * Math.sin(i * 0.9 + ph);
    const h = sway * (Math.sin(i * 0.42 + ph) * 0.9 + bias) * Math.min(1, 0.25 + (i / rise) * 0.75);
    out.push([h, v]);
  }
  return out;
}

const BASE = {
  head: 2.0, leg: 0.8, mode: 'auto', burst: 1, adsTime: 0.18,
  hip: 2.6, ads: 0.3, bloom: 0.12, bloomMax: 2.5,
  rv: 0.9, rh: 0.3, range: [28, 65], minMult: 0.7,
  pen: 0.35, speed: 0.95, pellets: 1,
};

function def(o) {
  const d = { ...BASE, ...o };
  d.pattern = makePattern(d.seed ?? d.id.length * 977 + d.mag * 13, d.rise ?? 7, d.sway ?? 1);
  d.reserve = o.reserve ?? d.mag * 4;
  d.defaults = { optic: 'iron', muzzle: 'flash', under: 'none', mag: 'std', stock: 'std', ...(o.defaults || {}) };
  d.interval = 60 / d.rpm; // seconds between shots (burst weapons use burstGap)
  return d;
}

/* --- model param glossary --------------------------------------------------
 * kind: 'rifle' | 'pistol' | 'revolver' | 'melee' | 'rpg'
 * body[len,h,w]  barrel[len,radius]  guard[len,h]  stock[len,h]  grip(h)
 * mag{kind:'box'|'curved'|'drum'|'top'|'none', h, w}   flags: wood, bullpup, tube, pump,
 * carry (carry handle), bolt (bolt handle), integralSupp, bipod
 * col = main metal/polymer color, furn = furniture color
 * -------------------------------------------------------------------------- */
export const WEAPONS = {
  /* ------------------------------ ASSAULT RIFLES --------------------------- */
  m4a1: def({
    id: 'm4a1', name: 'M4A1 Tactical', cat: 'ar', slot: 'primary', desc: 'Balanced all-rounder.',
    dmg: 26, rpm: 800, mag: 30, reserve: 150, reload: 2.2, rv: 0.85, rh: 0.28, range: [30, 70], speed: 0.95,
    model: { kind: 'rifle', body: [0.40, 0.08, 0.05], barrel: [0.30, 0.011], guard: [0.22, 0.065], stock: [0.20, 0.08], grip: 0.10, mag: { kind: 'box', h: 0.16, w: 0.028 }, col: 0x2d3139, furn: 0x1f2227 },
  }),
  ak47: def({
    id: 'ak47', name: 'AK-47 Heavy', cat: 'ar', slot: 'primary', desc: 'High recoil, brutal headshot power.',
    dmg: 33, head: 2.3, rpm: 600, mag: 30, reserve: 120, reload: 2.5, rv: 1.35, rh: 0.5, range: [26, 62], minMult: 0.68, pen: 0.5, speed: 0.93, adsTime: 0.2,
    model: { kind: 'rifle', body: [0.38, 0.075, 0.05], barrel: [0.32, 0.011], guard: [0.20, 0.06], stock: [0.24, 0.085], grip: 0.10, mag: { kind: 'curved', h: 0.20, w: 0.03 }, wood: true, col: 0x30333a, furn: 0x7a4a24 },
  }),
  scarh: def({
    id: 'scarh', name: 'SCAR-H', cat: 'ar', slot: 'primary', desc: 'Slow-firing heavy battle rifle.',
    dmg: 42, rpm: 480, mag: 20, reserve: 100, reload: 2.7, rv: 1.6, rh: 0.3, range: [35, 80], minMult: 0.75, pen: 0.55, speed: 0.92, adsTime: 0.21,
    model: { kind: 'rifle', body: [0.44, 0.09, 0.055], barrel: [0.32, 0.013], guard: [0.20, 0.075], stock: [0.22, 0.095], grip: 0.10, mag: { kind: 'box', h: 0.15, w: 0.03 }, col: 0x8b7d62, furn: 0x6e6350 },
  }),
  famas: def({
    id: 'famas', name: 'FAMAS F1', cat: 'ar', slot: 'primary', desc: '3-round burst bullpup.',
    dmg: 25, rpm: 950, mode: 'burst', burst: 3, burstGap: 0.26, mag: 25, reserve: 125, reload: 2.1, rv: 0.8, rh: 0.25, range: [30, 70], speed: 0.96,
    model: { kind: 'rifle', body: [0.52, 0.10, 0.05], barrel: [0.14, 0.011], guard: [0.0, 0.0], stock: [0.0, 0.0], grip: 0.09, mag: { kind: 'box', h: 0.14, w: 0.028, back: true }, bullpup: true, carry: true, col: 0x4b5240, furn: 0x2a2d25 },
  }),

  /* ---------------------------------- SMGs --------------------------------- */
  mp5sd: def({
    id: 'mp5sd', name: 'MP5SD', cat: 'smg', slot: 'primary', desc: 'Integrally suppressed, low recoil.',
    dmg: 20, head: 1.9, rpm: 800, mag: 30, reserve: 150, reload: 2.0, rv: 0.5, rh: 0.2, range: [14, 40], minMult: 0.55, pen: 0.2, speed: 1.02, adsTime: 0.14, hip: 2.2, ads: 0.22, native: { suppressed: true },
    model: { kind: 'rifle', body: [0.34, 0.075, 0.05], barrel: [0.26, 0.022], guard: [0.12, 0.06], stock: [0.18, 0.05], grip: 0.10, mag: { kind: 'curved', h: 0.17, w: 0.026 }, integralSupp: true, col: 0x25272c, furn: 0x15161a },
  }),
  vector: def({
    id: 'vector', name: 'KRISS Vector .45', cat: 'smg', slot: 'primary', desc: 'Extreme 1100 RPM.',
    dmg: 19, head: 1.8, rpm: 1100, mag: 25, reserve: 150, reload: 1.9, rv: 0.7, rh: 0.45, range: [12, 35], minMult: 0.5, pen: 0.2, speed: 1.02, adsTime: 0.14, hip: 2.4, ads: 0.28,
    model: { kind: 'rifle', body: [0.30, 0.09, 0.05], barrel: [0.12, 0.012], guard: [0.0, 0.0], stock: [0.10, 0.06], grip: 0.10, mag: { kind: 'box', h: 0.16, w: 0.03, angled: true }, col: 0x3a3d44, furn: 0x232529 },
  }),
  p90: def({
    id: 'p90', name: 'FN P90', cat: 'smg', slot: 'primary', desc: '50-round top-mounted mag, high mobility.',
    dmg: 18, head: 1.9, rpm: 900, mag: 50, reserve: 200, reload: 2.5, rv: 0.55, rh: 0.3, range: [14, 40], minMult: 0.55, pen: 0.4, speed: 1.05, adsTime: 0.14, hip: 2.3, ads: 0.25,
    model: { kind: 'rifle', body: [0.46, 0.09, 0.06], barrel: [0.10, 0.011], guard: [0, 0], stock: [0, 0], grip: 0.09, mag: { kind: 'top', h: 0.035, w: 0.05 }, bullpup: true, col: 0x3d4148, furn: 0x20232a },
  }),

  /* ------------------------------ SNIPERS / DMRs --------------------------- */
  awp: def({
    id: 'awp', name: 'AWP Magnum', cat: 'sniper', slot: 'primary', desc: 'Bolt-action. One shot to chest or head.',
    dmg: 160, head: 2.0, leg: 0.6, rpm: 40, mode: 'bolt', mag: 5, reserve: 25, reload: 3.0, rv: 3.2, rh: 0.3, hip: 7, ads: 0.0, bloom: 0, bloomMax: 0,
    range: [200, 400], minMult: 1, pen: 1.2, speed: 0.85, adsTime: 0.3, muzzleVel: 900, defaults: { optic: 'scope' },
    model: { kind: 'rifle', body: [0.42, 0.09, 0.05], barrel: [0.55, 0.014], guard: [0.0, 0.0], stock: [0.30, 0.10], grip: 0.09, mag: { kind: 'box', h: 0.06, w: 0.03 }, bolt: true, col: 0x3d4a36, furn: 0x2f382b },
  }),
  m110: def({
    id: 'm110', name: 'M110 SASS', cat: 'dmr', slot: 'primary', desc: 'Semi-auto designated marksman rifle.',
    dmg: 56, rpm: 330, mode: 'semi', mag: 20, reserve: 80, reload: 2.6, rv: 1.3, rh: 0.25, hip: 4, ads: 0.1, bloom: 0.2, bloomMax: 2,
    range: [60, 140], minMult: 0.85, pen: 0.6, speed: 0.9, adsTime: 0.24, muzzleVel: 850, defaults: { optic: 'acog' },
    model: { kind: 'rifle', body: [0.45, 0.085, 0.05], barrel: [0.42, 0.014], guard: [0.25, 0.07], stock: [0.24, 0.09], grip: 0.10, mag: { kind: 'box', h: 0.12, w: 0.03 }, col: 0x2b2e35, furn: 0x1a1c20 },
  }),
  kar98k: def({
    id: 'kar98k', name: 'Kar98k', cat: 'sniper', slot: 'primary', desc: 'Fast-handling classic bolt rifle.',
    dmg: 105, head: 2.0, leg: 0.7, rpm: 55, mode: 'bolt', mag: 5, reserve: 30, reload: 3.1, rv: 2.6, rh: 0.3, hip: 5, ads: 0.0, bloom: 0, bloomMax: 0,
    range: [120, 300], minMult: 1, pen: 0.8, speed: 0.95, adsTime: 0.2, muzzleVel: 800,
    model: { kind: 'rifle', body: [0.50, 0.06, 0.04], barrel: [0.55, 0.011], guard: [0, 0], stock: [0.30, 0.09], grip: 0.07, mag: { kind: 'none', h: 0, w: 0 }, wood: true, bolt: true, col: 0x30333a, furn: 0x8a5a2b },
  }),

  /* -------------------------------- SHOTGUNS ------------------------------- */
  m870: def({
    id: 'm870', name: 'Remington M870', cat: 'shotgun', slot: 'primary', desc: '8-pellet pump-action.',
    dmg: 14, pellets: 8, rpm: 70, mode: 'pump', mag: 6, reserve: 36, reload: 0.5, shellReload: 0.5, rv: 3.6, rh: 0.4, hip: 3.6, ads: 2.6, bloom: 0, bloomMax: 0,
    range: [8, 22], minMult: 0.22, pen: 0.15, speed: 0.93, adsTime: 0.2,
    model: { kind: 'rifle', body: [0.28, 0.06, 0.05], barrel: [0.50, 0.016], guard: [0.20, 0.06], stock: [0.26, 0.08], grip: 0.08, mag: { kind: 'none', h: 0, w: 0 }, tube: true, pump: true, wood: true, col: 0x2a2d33, furn: 0x6e4524 },
  }),
  aa12: def({
    id: 'aa12', name: 'AA-12', cat: 'shotgun', slot: 'primary', desc: 'Full-auto drum shotgun.',
    dmg: 9, pellets: 8, rpm: 300, mag: 20, reserve: 80, reload: 3.2, rv: 1.5, rh: 0.5, hip: 4.0, ads: 3.0, bloom: 0.2, bloomMax: 1.5,
    range: [8, 20], minMult: 0.2, pen: 0.1, speed: 0.9, adsTime: 0.22,
    model: { kind: 'rifle', body: [0.44, 0.10, 0.07], barrel: [0.30, 0.02], guard: [0.10, 0.07], stock: [0.14, 0.07], grip: 0.10, mag: { kind: 'drum', h: 0.14, w: 0.14 }, col: 0x3b3e45, furn: 0x24262b },
  }),

  /* ----------------------------------- LMGs -------------------------------- */
  m249: def({
    id: 'm249', name: 'M249 SAW', cat: 'lmg', slot: 'primary', desc: '100-round belt-fed suppression.',
    dmg: 24, rpm: 750, mag: 100, reserve: 200, reload: 5.0, rv: 0.9, rh: 0.5, hip: 3.2, ads: 0.45, range: [30, 70], speed: 0.85, adsTime: 0.28, pen: 0.45,
    model: { kind: 'rifle', body: [0.46, 0.11, 0.07], barrel: [0.40, 0.012], guard: [0.0, 0.0], stock: [0.22, 0.09], grip: 0.10, mag: { kind: 'box', h: 0.10, w: 0.08 }, bipod: true, carry: true, col: 0x2e3238, furn: 0x1d1f23 },
  }),
  negev: def({
    id: 'negev', name: 'IWI Negev', cat: 'lmg', slot: 'primary', desc: 'Laser-accurate sustained fire.',
    dmg: 22, rpm: 1000, mag: 150, reserve: 300, reload: 5.4, rv: 0.6, rh: 0.25, hip: 3.0, ads: 0.28, range: [30, 70], speed: 0.84, adsTime: 0.3, pen: 0.4, sway: 0.5,
    model: { kind: 'rifle', body: [0.50, 0.11, 0.075], barrel: [0.35, 0.013], guard: [0.0, 0.0], stock: [0.20, 0.09], grip: 0.10, mag: { kind: 'box', h: 0.11, w: 0.09 }, bipod: true, carry: true, col: 0x3b4234, furn: 0x2a2f25 },
  }),

  /* ---------------------------------- SIDEARMS ----------------------------- */
  glock18: def({
    id: 'glock18', name: 'Glock-18', cat: 'pistol', slot: 'secondary', desc: 'Semi / full-auto switchable (hold B to toggle).',
    dmg: 20, rpm: 1100, semiRpm: 420, mode: 'switch', mag: 17, reserve: 85, reload: 1.5, rv: 0.9, rh: 0.4, hip: 2.6, ads: 0.6, range: [14, 35], minMult: 0.6, pen: 0.2, speed: 1.0, adsTime: 0.12,
    model: { kind: 'pistol', body: [0.19, 0.05, 0.03], barrel: [0.02, 0.01], grip: 0.09, mag: { kind: 'box', h: 0.06, w: 0.022 }, col: 0x25272b, furn: 0x1a1b1e },
  }),
  deagle: def({
    id: 'deagle', name: 'Desert Eagle .50 AE', cat: 'pistol', slot: 'secondary', desc: 'Hand cannon.',
    dmg: 58, head: 2.2, rpm: 240, mode: 'semi', mag: 7, reserve: 35, reload: 2.2, rv: 3.0, rh: 0.5, hip: 3.2, ads: 0.5, range: [20, 50], minMult: 0.65, pen: 0.6, speed: 0.98, adsTime: 0.14,
    model: { kind: 'pistol', body: [0.25, 0.065, 0.035], barrel: [0.02, 0.014], grip: 0.10, mag: { kind: 'box', h: 0.06, w: 0.026 }, col: 0xb0b4bb, furn: 0x2a2a2d },
  }),
  usps: def({
    id: 'usps', name: 'USP-S', cat: 'pistol', slot: 'secondary', desc: 'Precision suppressed pistol.',
    dmg: 30, head: 2.4, rpm: 400, mode: 'semi', mag: 12, reserve: 60, reload: 1.7, rv: 0.8, rh: 0.25, hip: 2.0, ads: 0.35, range: [20, 45], minMult: 0.65, pen: 0.2, speed: 1.0, adsTime: 0.12, native: { suppressed: true },
    model: { kind: 'pistol', body: [0.20, 0.055, 0.03], barrel: [0.12, 0.018], grip: 0.09, mag: { kind: 'box', h: 0.06, w: 0.022 }, integralSupp: true, col: 0x31353b, furn: 0x1d1f22 },
  }),
  revolver: def({
    id: 'revolver', name: '.357 Magnum Revolver', cat: 'revolver', slot: 'secondary', desc: '6-shot, high damage.',
    dmg: 78, head: 2.2, rpm: 130, mode: 'semi', mag: 6, reserve: 36, reload: 3.0, rv: 3.6, rh: 0.6, hip: 3.0, ads: 0.4, range: [25, 55], minMult: 0.7, pen: 0.55, speed: 0.99, adsTime: 0.13,
    model: { kind: 'revolver', body: [0.13, 0.06, 0.035], barrel: [0.20, 0.013], grip: 0.10, col: 0x8f959c, furn: 0x5e3a1c },
  }),

  /* -------------------------------- MELEE & HEAVY -------------------------- */
  karambit: def({
    id: 'karambit', name: 'Tactical Karambit', cat: 'melee', slot: 'melee', desc: 'Fast. Backstab = instant kill. Press F for spin inspect.',
    dmg: 55, head: 1.0, leg: 1.0, rpm: 135, mode: 'semi', mag: 0, reserve: 0, reload: 0, reach: 2.3, backstab: 150,
    speed: 1.1, adsTime: 0.1, hip: 0, ads: 0, bloom: 0, bloomMax: 0, rv: 0, rh: 0, range: [2, 3], minMult: 1, pen: 0, noAttach: true,
    model: { kind: 'melee', col: 0x9aa6b0, furn: 0x20242a },
  }),
  rpg7: def({
    id: 'rpg7', name: 'RPG-7', cat: 'rpg', slot: 'special', desc: 'Rocket launcher (Firing Range and rocket crates).',
    dmg: 160, splash: 5.5, rpm: 40, mode: 'semi', mag: 1, reserve: 3, reload: 3.4, rv: 4, rh: 0.2, hip: 2.0, ads: 0.4, bloom: 0, bloomMax: 0,
    range: [500, 600], minMult: 1, pen: 0, speed: 0.82, adsTime: 0.25, projectileSpeed: 42, noAttach: true,
    model: { kind: 'rpg', col: 0x4a4f3c, furn: 0x6a4a2a },
  }),
};

export const WEAPON_LIST = Object.values(WEAPONS);
export const CATEGORIES = [
  { id: 'ar', name: 'Assault Rifles' }, { id: 'smg', name: 'SMGs' }, { id: 'sniper', name: 'Snipers' }, { id: 'dmr', name: 'Marksman' },
  { id: 'shotgun', name: 'Shotguns' }, { id: 'lmg', name: 'LMGs' }, { id: 'pistol', name: 'Pistols' }, { id: 'revolver', name: 'Revolvers' },
  { id: 'melee', name: 'Melee' }, { id: 'rpg', name: 'Heavy' },
];

/** Gun Game: 18 tiers, ending with the Tactical Karambit. */
export const GUN_GAME_LADDER = [
  'ak47', 'm4a1', 'famas', 'scarh', 'mp5sd', 'vector', 'p90', 'm870', 'aa12',
  'm249', 'negev', 'm110', 'kar98k', 'awp', 'deagle', 'revolver', 'usps', 'karambit',
];

export const primaries = () => WEAPON_LIST.filter((w) => w.slot === 'primary');
export const secondaries = () => WEAPON_LIST.filter((w) => w.slot === 'secondary');
