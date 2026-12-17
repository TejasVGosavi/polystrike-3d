/**
 * Progression.js — persistent profile: settings, loadouts, attachments + skins per weapon,
 * per-weapon statistics (StatTrak + mastery), XP / levels, achievements, JSON import/export
 * and the shareable crosshair code. Everything lives in localStorage (with an in-memory
 * fallback when storage is blocked, e.g. in a sandboxed iframe).
 */
import { WEAPONS } from '../config/weapons.js';
import { defaultSelection, sanitizeSelection } from '../config/attachments.js';
import { DEFAULT_SKIN, CAMO_MAP, HUD_THEMES, WORLD_STYLES } from '../config/themes.js';
import { OPERATOR_MAP } from '../config/operators.js';
import { DEFAULT_MATCH, MODES } from '../config/modes.js';
import { MAPS } from '../config/maps.js';

const KEY = 'polystrike3d.profile.v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const isHex = (s) => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);

export const DEFAULT_SETTINGS = {
  hudTheme: 'nord', worldStyle: 'lowpoly', fov: 100, sens: 1.0, shadows: 2,
  viewmodel: { x: 0, y: 0, z: 0, leftHanded: false, bob: 1 },
  crosshair: { style: 'cross', length: 8, thickness: 2, gap: 4, dot: true, outline: true, alpha: 1, color: '#88C0D0', dynamic: true },
  hud: { rotatingMinimap: true, damageNumbers: true, telemetry: true },
  audio: { master: 0.8, sfx: 0.9 },
  keybinds: {},
};

export const ACHIEVEMENTS = [
  { id: 'first_blood', name: 'First Blood', desc: 'Get your first elimination.' },
  { id: 'headhunter', name: 'Headhunter', desc: 'Land 25 headshots.' },
  { id: 'centurion', name: 'Centurion', desc: 'Reach 100 total eliminations.' },
  { id: 'streak5', name: 'On Fire', desc: 'Reach a 5 kill streak in one life.' },
  { id: 'streak10', name: 'Unstoppable', desc: 'Reach a 10 kill streak in one life.' },
  { id: 'knife', name: 'Up Close', desc: 'Eliminate an enemy with a melee weapon.' },
  { id: 'ult', name: 'Overcharged', desc: 'Use an operator ultimate.' },
  { id: 'winner', name: 'Victory Lap', desc: 'Win a match.' },
  { id: 'mvp', name: 'Most Valuable', desc: 'Finish a match as MVP.' },
  { id: 'gg', name: 'Gun Gamer', desc: 'Finish all 18 Gun Game tiers.' },
  { id: 'level10', name: 'Veteran', desc: 'Reach level 10.' },
];

export const xpForLevel = (l) => Math.round(Math.pow(l - 1, 2) * 120);
export const levelFor = (xp) => { let l = 1; while (xp >= xpForLevel(l + 1) && l < 99) l++; return l; };
export const MASTERY = [10, 30, 75, 150, 300];

function freshProfile() {
  return {
    version: 1, name: 'Operator', xp: 0, level: 1, operator: OPERATOR_MAP.vanguard ? 'vanguard' : Object.keys(OPERATOR_MAP)[0],
    loadout: { primary: 'm4a1', secondary: 'glock18', melee: 'karambit' },
    selections: {}, skins: {}, weaponStats: {}, achievements: {},
    totals: { kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, matches: 0, wins: 0, bestStreak: 0 },
    settings: clone(DEFAULT_SETTINGS), match: clone(DEFAULT_MATCH),
  };
}

/** Merge `src` over a copy of `base` (only keys that exist in base), recursing into plain objects. */
function mergeInto(base, src) {
  if (!src || typeof src !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (!(k in src)) continue;
    const b = base[k], s = src[k];
    if (b && typeof b === 'object' && !Array.isArray(b)) { if (s && typeof s === 'object') mergeInto(b, s); }
    else if (typeof b === typeof s) base[k] = s;
  }
  return base;
}

export function sanitizeSettings(st) {
  const d = DEFAULT_SETTINGS;
  st.hudTheme = HUD_THEMES.some((t) => t.id === st.hudTheme) ? st.hudTheme : d.hudTheme;
  st.worldStyle = WORLD_STYLES.some((t) => t.id === st.worldStyle) ? st.worldStyle : d.worldStyle;
  st.fov = clamp(st.fov, 75, 120, d.fov); st.sens = clamp(st.sens, 0.1, 5, d.sens); st.shadows = Math.round(clamp(st.shadows, 0, 2, d.shadows));
  const v = st.viewmodel; v.x = clamp(v.x, -0.3, 0.3, 0); v.y = clamp(v.y, -0.3, 0.3, 0); v.z = clamp(v.z, -0.3, 0.3, 0); v.bob = clamp(v.bob, 0, 2, 1); v.leftHanded = !!v.leftHanded;
  const c = st.crosshair;
  c.style = ['cross', 'circle', 'dot', 'chevron'].includes(c.style) ? c.style : 'cross';
  c.length = clamp(c.length, 0, 30, 8); c.thickness = clamp(c.thickness, 1, 8, 2); c.gap = clamp(c.gap, 0, 24, 4); c.alpha = clamp(c.alpha, 0.1, 1, 1);
  c.color = isHex(c.color) ? c.color : d.crosshair.color; c.dot = !!c.dot; c.outline = !!c.outline; c.dynamic = !!c.dynamic;
  st.hud.rotatingMinimap = !!st.hud.rotatingMinimap; st.hud.damageNumbers = !!st.hud.damageNumbers; st.hud.telemetry = !!st.hud.telemetry;
  st.audio.master = clamp(st.audio.master, 0, 1, 0.8); st.audio.sfx = clamp(st.audio.sfx, 0, 1, 0.9);
  const kb = {}; if (st.keybinds && typeof st.keybinds === 'object') for (const [a, code] of Object.entries(st.keybinds)) if (typeof code === 'string' && code.length < 24) kb[a] = code;
  st.keybinds = kb;
  return st;
}

function sanitizeMatch(m) {
  const d = DEFAULT_MATCH;
  if (!MODES[m.mode] || MODES[m.mode].disabled) m.mode = d.mode;
  if (!MAPS[m.map]) m.map = d.map;
  m.bots = Math.round(clamp(m.bots, 0, 23, d.bots)); m.difficulty = Math.round(clamp(m.difficulty, 0, 4, d.difficulty)); m.team = m.team === 1 ? 1 : 0;
  m.scoreLimit = Math.round(clamp(m.scoreLimit, 5, 300, d.scoreLimit));
  const mu = m.mutators; if (!['normal', 'moon', 'hyper'].includes(mu.gravity)) mu.gravity = 'normal';
  if (!Array.isArray(mu.combat)) mu.combat = []; mu.combat = mu.combat.filter((x) => ['headshots', 'instagib', 'vampire', 'infinite', 'ff'].includes(x));
  if (!['day', 'sunset', 'fog', 'night', 'rain', 'snow'].includes(mu.environment)) mu.environment = 'day';
  return m;
}

function sanitizeProfile(p) {
  const out = mergeInto(freshProfile(), p);
  if (p && p.mutators) out.mutators = p.mutators;
  out.name = String(out.name || 'Operator').replace(/[^\w \-.]/g, '').slice(0, 16) || 'Operator';
  if (!OPERATOR_MAP[out.operator]) out.operator = freshProfile().operator;
  for (const slot of ['primary', 'secondary', 'melee']) { const w = WEAPONS[out.loadout[slot]]; if (!w || w.slot !== slot) out.loadout[slot] = freshProfile().loadout[slot]; }
  // free-form maps: re-take them from the source when well formed
  const rawSel = (p && p.selections) || {}, rawSkins = (p && p.skins) || {}, rawStats = (p && p.weaponStats) || {}, rawAch = (p && p.achievements) || {};
  out.selections = {}; out.skins = {}; out.weaponStats = {}; out.achievements = {};
  for (const id of Object.keys(WEAPONS)) {
    if (rawSel[id]) out.selections[id] = sanitizeSelection(WEAPONS[id], rawSel[id]);
    if (rawSkins[id]) out.skins[id] = sanitizeSkin(rawSkins[id]);
    const s = rawStats[id]; if (s && typeof s === 'object') out.weaponStats[id] = { shots: clamp(s.shots, 0, 1e9, 0), hits: clamp(s.hits, 0, 1e9, 0), headshots: clamp(s.headshots, 0, 1e9, 0), kills: clamp(s.kills, 0, 1e9, 0) };
  }
  for (const a of ACHIEVEMENTS) if (rawAch[a.id]) out.achievements[a.id] = Number(rawAch[a.id]) || Date.now();
  for (const k of Object.keys(out.totals)) out.totals[k] = clamp(out.totals[k], 0, 1e9, 0);
  out.xp = clamp(out.xp, 0, 1e9, 0); out.level = levelFor(out.xp);
  sanitizeSettings(out.settings); sanitizeMatch(out.match);
  return out;
}

export function sanitizeSkin(s) {
  const out = mergeInto(clone(DEFAULT_SKIN), s);
  if (!CAMO_MAP[out.camo]) out.camo = 'none';
  const p = out.paint; for (const k of ['primary', 'secondary', 'accent']) if (!isHex(p[k])) p[k] = DEFAULT_SKIN.paint[k];
  p.metallic = clamp(p.metallic, 0, 1, 0.4); p.roughness = clamp(p.roughness, 0, 1, 0.55); out.usePaint = !!out.usePaint; out.statTrak = !!out.statTrak;
  return out;
}

/* ------------------------------------------------------------------ crosshair code */
const XH_KEYS = ['style', 'length', 'thickness', 'gap', 'alpha', 'color', 'dot', 'outline', 'dynamic'];
export function encodeCrosshair(c) {
  const o = {}; for (const k of XH_KEYS) o[k] = c[k];
  try { return 'PS1-' + btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); } catch (e) { return ''; }
}
export function decodeCrosshair(code) {
  try {
    const t = String(code || '').trim(); if (!t.startsWith('PS1-')) return null;
    let b = t.slice(4).replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    const o = JSON.parse(atob(b)); if (!o || typeof o !== 'object') return null;
    const c = clone(DEFAULT_SETTINGS.crosshair); for (const k of XH_KEYS) if (k in o && typeof o[k] === typeof c[k]) c[k] = o[k];
    const st = { ...clone(DEFAULT_SETTINGS), crosshair: c }; sanitizeSettings(st); return st.crosshair;
  } catch (e) { return null; }
}

/* ------------------------------------------------------------------------- class */
export class Progression {
  constructor() {
    this.mem = null; this.timer = 0; this.onEvent = null;
    this.profile = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return sanitizeProfile(JSON.parse(raw));
    } catch (e) { /* storage blocked or corrupt: fall through to a fresh profile */ }
    return freshProfile();
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }
  flush() {
    clearTimeout(this.timer);
    const txt = JSON.stringify(this.profile);
    try { localStorage.setItem(KEY, txt); } catch (e) { this.mem = txt; }
  }

  emit(ev) { if (this.onEvent) this.onEvent(ev); }

  /* ---- loadout / weapons */
  getSelection(id) { const d = WEAPONS[id]; return this.profile.selections[id] ? sanitizeSelection(d, this.profile.selections[id]) : defaultSelection(d); }
  setSelection(id, sel) { this.profile.selections[id] = sanitizeSelection(WEAPONS[id], sel); this.save(); }
  getSkin(id) { return this.profile.skins[id] ? sanitizeSkin(this.profile.skins[id]) : clone(DEFAULT_SKIN); }
  setSkin(id, skin) { this.profile.skins[id] = sanitizeSkin(skin); this.save(); }
  stats(id) { return this.profile.weaponStats[id] || (this.profile.weaponStats[id] = { shots: 0, hits: 0, headshots: 0, kills: 0 }); }
  killsWith(id) { const s = this.profile.weaponStats[id]; return s ? s.kills : 0; }
  mastery(id) { const k = this.killsWith(id); let t = 0; for (const m of MASTERY) if (k >= m) t++; return t; }
  loadoutEntry(id) { return { id, sel: this.getSelection(id), skin: this.getSkin(id) }; }
  setLoadoutSlot(slot, id) { if (WEAPONS[id] && WEAPONS[id].slot === slot) { this.profile.loadout[slot] = id; this.save(); } }
  setOperator(id) { if (OPERATOR_MAP[id]) { this.profile.operator = id; this.save(); } }

  /* ---- recording */
  recordShot(id) { this.stats(id).shots++; this.profile.totals.shots++; this.save(); }
  recordHit(id, head) { const s = this.stats(id); s.hits++; this.profile.totals.hits++; if (head) { s.headshots++; this.profile.totals.headshots++; if (this.profile.totals.headshots >= 25) this.unlock('headhunter'); } this.save(); }
  recordKill(id, head, melee, streak) {
    const s = this.stats(id), t = this.profile.totals, before = this.mastery(id);
    s.kills++; t.kills++; if (streak > t.bestStreak) t.bestStreak = streak;
    this.unlock('first_blood'); if (t.kills >= 100) this.unlock('centurion'); if (streak >= 5) this.unlock('streak5'); if (streak >= 10) this.unlock('streak10'); if (melee) this.unlock('knife');
    if (this.mastery(id) > before) this.emit({ type: 'mastery', text: `${WEAPONS[id] ? WEAPONS[id].name : id} mastery tier ${this.mastery(id)}` });
    this.save();
  }
  recordDeath() { this.profile.totals.deaths++; this.save(); }
  recordMatch(r) {
    const t = this.profile.totals; t.matches++; if (r.won) { t.wins++; this.unlock('winner'); } if (r.mvp) this.unlock('mvp'); if (r.gg) this.unlock('gg');
    this.addXP(r.xp || 0); this.save();
  }
  addXP(n) {
    if (!(n > 0)) return 0;
    const p = this.profile, before = p.level; p.xp += Math.round(n); p.level = levelFor(p.xp);
    if (p.level > before) { this.emit({ type: 'level', text: `Level ${p.level} reached` }); if (p.level >= 10) this.unlock('level10'); }
    this.save(); return p.level - before;
  }
  unlock(id) {
    const p = this.profile; if (p.achievements[id]) return;
    p.achievements[id] = Date.now(); const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a) this.emit({ type: 'achievement', text: `Achievement: ${a.name}` });
    this.save();
  }
  levelProgress() { const p = this.profile, a = xpForLevel(p.level), b = xpForLevel(p.level + 1); return { level: p.level, cur: p.xp - a, need: b - a, frac: Math.max(0, Math.min(1, (p.xp - a) / (b - a))) }; }

  /* ---- export / import */
  exportJSON() { return JSON.stringify({ game: 'polystrike-3d', exported: new Date().toISOString(), profile: this.profile }, null, 2); }
  importJSON(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'That file is not valid JSON.' }; }
    const raw = data && data.profile ? data.profile : data;
    if (!raw || typeof raw !== 'object' || !raw.settings && !raw.loadout && !raw.weaponStats) return { ok: false, error: 'No Polystrike profile data found in that file.' };
    this.profile = sanitizeProfile(raw); this.flush();
    return { ok: true };
  }
  reset() { this.profile = freshProfile(); this.flush(); }
}
