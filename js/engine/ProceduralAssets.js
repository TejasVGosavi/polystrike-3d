/**
 * ProceduralAssets.js — every texture, material, weapon mesh and character rig in the game
 * is produced here from code (Canvas 2D + Three.js primitives). No external assets.
 *
 *   Tex    – lazy procedural texture sets (albedo + bump + roughness) and sprite textures
 *   Style  – the 4 switchable world render styles (low-poly / toon / PBR / synthwave)
 *   buildWeaponModel – parametric first-person gun with live attachment meshes + camo skin
 *   buildCharacter   – humanoid operator rig with visor, team colours and animation hooks
 */
import * as THREE from 'three';
import { CAMO_MAP, DEFAULT_SKIN, seededRng } from '../config/themes.js';

/* ============================================================================
 * TEXTURES
 * ========================================================================== */
const mkCanvas = (s) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; };

function grain(ctx, s, amt, r) {
  const img = ctx.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}

const TEX_DRAW = {
  concrete(ctx, s, r) {
    ctx.fillStyle = '#c9c9c6'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) { ctx.fillStyle = `rgba(${r() < 0.5 ? '90,90,88' : '235,235,230'},${0.05 + r() * 0.1})`; ctx.beginPath(); ctx.ellipse(r() * s, r() * s, 6 + r() * 30, 4 + r() * 20, r() * 3, 0, 6.28); ctx.fill(); }
    ctx.strokeStyle = 'rgba(60,60,60,.35)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) { let x = r() * s, y = r() * s; ctx.beginPath(); ctx.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += r() * 22; ctx.lineTo(x, y); } ctx.stroke(); }
    grain(ctx, s, 38, r);
  },
  steel(ctx, s, r) {
    ctx.fillStyle = '#b9bdc3'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 700; i++) { ctx.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,45,55'},${r() * 0.12})`; ctx.fillRect(0, r() * s, s, 1 + r() * 2); }
    grain(ctx, s, 18, r);
  },
  diamond(ctx, s, r) {
    ctx.fillStyle = '#9ea3aa'; ctx.fillRect(0, 0, s, s);
    const c = 32;
    for (let y = 0; y < s; y += c) for (let x = 0; x < s; x += c) {
      for (const [ox, oy, a] of [[8, 8, 0.785], [24, 24, -0.785]]) { ctx.save(); ctx.translate(x + ox, y + oy); ctx.rotate(a); ctx.fillStyle = '#d6dadf'; ctx.fillRect(-9, -2.5, 18, 5); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(-9, 2.5, 18, 1.5); ctx.restore(); }
    }
    grain(ctx, s, 14, r);
  },
  hazard(ctx, s) {
    ctx.fillStyle = '#e8c21a'; ctx.fillRect(0, 0, s, s); ctx.fillStyle = '#16171a';
    for (let i = -s; i < s * 2; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0); ctx.lineTo(i + 32 - s, s); ctx.lineTo(i - s, s); ctx.fill(); }
  },
  wood(ctx, s, r) {
    ctx.fillStyle = '#b8895a'; ctx.fillRect(0, 0, s, s);
    const pw = s / 4;
    for (let p = 0; p < 4; p++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? '60,35,15' : '255,225,180'},${0.08 + r() * 0.1})`; ctx.fillRect(p * pw, 0, pw, s);
      for (let i = 0; i < 40; i++) { ctx.strokeStyle = `rgba(70,40,18,${0.1 + r() * 0.25})`; ctx.lineWidth = 1; const x = p * pw + r() * pw; ctx.beginPath(); ctx.moveTo(x, 0); ctx.bezierCurveTo(x + (r() - 0.5) * 8, s * 0.3, x + (r() - 0.5) * 8, s * 0.7, x + (r() - 0.5) * 5, s); ctx.stroke(); }
      ctx.fillStyle = 'rgba(30,15,5,.6)'; ctx.fillRect(p * pw, 0, 2, s);
    }
    grain(ctx, s, 16, r);
  },
  corrugated(ctx, s, r) {
    for (let x = 0; x < s; x += 16) { const g = ctx.createLinearGradient(x, 0, x + 16, 0); g.addColorStop(0, '#f2f2f2'); g.addColorStop(0.5, '#b4b4b4'); g.addColorStop(1, '#f2f2f2'); ctx.fillStyle = g; ctx.fillRect(x, 0, 16, s); }
    ctx.fillStyle = 'rgba(80,60,40,.18)'; for (let i = 0; i < 25; i++) ctx.fillRect(r() * s, r() * s, 2 + r() * 14, 10 + r() * 40);
    grain(ctx, s, 14, r);
  },
  asphalt(ctx, s, r) {
    ctx.fillStyle = '#9c9ea3'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(${r() < 0.5 ? '40,40,44' : '215,215,215'},${0.15 + r() * 0.3})`; ctx.fillRect(r() * s, r() * s, 1 + r() * 2, 1 + r() * 2); }
    grain(ctx, s, 24, r);
  },
  sand(ctx, s, r) {
    ctx.fillStyle = '#dcc89a'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) { ctx.strokeStyle = `rgba(${r() < 0.5 ? '140,110,70' : '255,240,200'},.18)`; ctx.lineWidth = 2; ctx.beginPath(); const y = r() * s; ctx.moveTo(0, y); ctx.bezierCurveTo(s * 0.3, y + (r() - 0.5) * 20, s * 0.6, y + (r() - 0.5) * 20, s, y); ctx.stroke(); }
    grain(ctx, s, 28, r);
  },
  grid(ctx, s) {
    ctx.fillStyle = '#7d8696'; ctx.fillRect(0, 0, s, s); ctx.strokeStyle = '#e6f6ff'; ctx.lineWidth = 3; ctx.strokeRect(1, 1, s - 2, s - 2);
    ctx.lineWidth = 1; ctx.strokeStyle = '#a9b6c8'; for (let i = 32; i < s; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, s); ctx.moveTo(0, i); ctx.lineTo(s, i); ctx.stroke(); }
  },
  tile(ctx, s, r) {
    ctx.fillStyle = '#d9d9d6'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 64) for (let x = 0; x < s; x += 64) { ctx.fillStyle = `rgba(0,0,0,${r() * 0.07})`; ctx.fillRect(x, y, 64, 64); ctx.strokeStyle = 'rgba(70,70,70,.5)'; ctx.lineWidth = 2; ctx.strokeRect(x, y, 64, 64); }
    grain(ctx, s, 14, r);
  },
  plain(ctx, s) { ctx.fillStyle = '#e6e6e6'; ctx.fillRect(0, 0, s, s); },
};

export const Tex = {
  _sets: new Map(),
  _sprites: new Map(),
  /** {map, bump, rough} for a named procedural texture (256px, repeating). */
  get(kind) {
    if (!kind) return null;
    if (this._sets.has(kind)) return this._sets.get(kind);
    const s = 256, c = mkCanvas(s), ctx = c.getContext('2d');
    (TEX_DRAW[kind] || TEX_DRAW.plain)(ctx, s, seededRng(kind.length * 7919 + kind.charCodeAt(0) * 31));
    const mk = (srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const set = { map: mk(true), bump: mk(false), rough: mk(false) };
    this._sets.set(kind, set);
    return set;
  },
  /** Soft round glow sprite (muzzle flash, smoke, fire, sonar rings). */
  soft(name = 'soft') {
    if (this._sprites.has(name)) return this._sprites.get(name);
    const s = 128, c = mkCanvas(s), ctx = c.getContext('2d');
    if (name === 'soft') { const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, s, s); }
    else if (name === 'flash') {
      ctx.translate(64, 64);
      for (let i = 0; i < 8; i++) { ctx.rotate(0.785); const g = ctx.createLinearGradient(0, 0, 60, 0); g.addColorStop(0, 'rgba(255,240,180,1)'); g.addColorStop(1, 'rgba(255,140,30,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(i % 2 ? 40 : 62, 0); ctx.lineTo(0, 4); ctx.fill(); }
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 22); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,200,80,0)'); ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128);
    } else if (name === 'hole') { const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 40); g.addColorStop(0, 'rgba(10,10,10,.95)'); g.addColorStop(0.45, 'rgba(20,20,20,.8)'); g.addColorStop(1, 'rgba(20,20,20,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, s, s); }
    else if (name === 'ring') { ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(64, 64, 54, 0, 6.28); ctx.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this._sprites.set(name, t);
    return t;
  },
  disposeAll() { for (const s of this._sets.values()) { s.map.dispose(); s.bump.dispose(); s.rough.dispose(); } this._sets.clear(); },
};

/* ---- weapon camo textures ------------------------------------------------ */
const _camoCache = new Map();
export function camoTexture(camo, pal) {
  const key = camo.id + pal.join('');
  if (_camoCache.has(key)) return _camoCache.get(key);
  const s = 256, c = mkCanvas(s), ctx = c.getContext('2d');
  camo.draw(ctx, s, pal, seededRng(camo.id.length * 4099 + 17));
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  _camoCache.set(key, t);
  return t;
}

/* ============================================================================
 * STYLE MANAGER — material factory + live restyling
 * ========================================================================== */
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x0a0c10, side: THREE.BackSide });

export const Style = {
  current: 'lowpoly',
  neon: 0x00f5d4,
  _cache: new Map(),
  _grad: null,
  _wire: new THREE.LineBasicMaterial({ color: 0x00f5d4, transparent: true, opacity: 0.9 }),

  grad() {
    if (this._grad) return this._grad;
    const d = new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 255, 255, 255, 255]);
    const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    return (this._grad = t);
  },

  set(id) {
    if (id === this.current) return;
    this.current = id;
    for (const m of this._cache.values()) m.dispose();
    this._cache.clear();
  },

  mat(spec) {
    const key = [this.current, spec.c, spec.tex, spec.rough, spec.metal, spec.em, spec.emI, spec.opacity, spec.mapId, spec.glass ? 1 : 0, spec.u || ''].join('|');
    let m = this._cache.get(key);
    if (m) return m;
    const color = new THREE.Color(spec.c ?? 0x888888);
    const em = spec.em ? new THREE.Color(spec.em) : new THREE.Color(0x000000);
    const trans = (spec.opacity ?? 1) < 1 || spec.glass;
    const base = { color, emissive: em, emissiveIntensity: spec.emI ?? 1, transparent: !!trans, opacity: spec.opacity ?? 1, depthWrite: !trans };
    switch (this.current) {
      case 'toon':
        m = new THREE.MeshToonMaterial({ ...base, gradientMap: this.grad(), map: spec.map || null });
        break;
      case 'pbr': {
        const t = Tex.get(spec.tex);
        m = new THREE.MeshStandardMaterial({ ...base, map: spec.map || (t && t.map) || null, bumpMap: t ? t.bump : null, bumpScale: 1.4, roughnessMap: t ? t.rough : null, roughness: spec.rough ?? 0.8, metalness: spec.metal ?? 0 });
        break;
      }
      case 'synth':
        color.multiplyScalar(0.28);
        m = new THREE.MeshStandardMaterial({ ...base, color, map: null, roughness: 0.92, metalness: 0.05 });
        break;
      default:
        m = new THREE.MeshStandardMaterial({ ...base, map: spec.map || null, roughness: 0.9, metalness: (spec.metal ?? 0) * 0.35, flatShading: true });
    }
    this._cache.set(key, m);
    return m;
  },

  /** Add inverted-hull outline + neon edge overlay children (shown only in matching style). */
  decorate(mesh, { outline = true, wire = true } = {}) {
    const geo = mesh.geometry;
    if (outline) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const sz = new THREE.Vector3(); geo.boundingBox.getSize(sz);
      const t = 0.006;
      const o = new THREE.Mesh(geo, OUTLINE_MAT);
      o.scale.set(1 + (2 * t) / Math.max(sz.x, 0.01), 1 + (2 * t) / Math.max(sz.y, 0.01), 1 + (2 * t) / Math.max(sz.z, 0.01));
      o.userData.isOutline = true; o.visible = this.current === 'toon';
      mesh.add(o);
    }
    if (wire) {
      if (!geo.userData.edges) geo.userData.edges = new THREE.EdgesGeometry(geo, 25);
      const l = new THREE.LineSegments(geo.userData.edges, this._wire);
      l.userData.isWire = true; l.visible = this.current === 'synth';
      mesh.add(l);
    }
  },

  /** Re-skin everything under `root` for the current style. */
  apply(root) {
    root.traverse((o) => {
      if (o.isMesh && o.userData.spec) o.material = this.mat(o.userData.spec);
      if (o.userData.isOutline) o.visible = this.current === 'toon';
      if (o.userData.isWire) o.visible = this.current === 'synth';
    });
  },

  setNeon(hex) { this.neon = hex; this._wire.color.setHex(hex); },
};

/** Dispose geometries below root (materials/textures are shared and cached). */
export function disposeTree(root) {
  const seen = new Set();
  root.traverse((o) => { if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); if (!o.geometry.userData.shared) o.geometry.dispose(); if (o.geometry.userData.edges) o.geometry.userData.edges.dispose(); } });
}

/* ============================================================================
 * MESH HELPERS
 * ========================================================================== */
function B(parent, w, h, d, x, y, z, spec, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), Style.mat(spec));
  m.position.set(x, y, z); if (o.rx) m.rotation.x = o.rx; if (o.rz) m.rotation.z = o.rz;
  m.userData.spec = spec; m.castShadow = !!o.cast;
  parent.add(m);
  if (o.deco !== false) Style.decorate(m, { outline: o.outline !== false, wire: o.wire !== false });
  return m;
}
/** Cylinder along z (default) or x/y. r1 = radius at -axis end... symmetric unless r2 given. */
function C(parent, r1, r2, len, x, y, z, spec, axis = 'z', o = {}) {
  const geo = new THREE.CylinderGeometry(r2 ?? r1, r1, len, o.seg || 10);
  if (axis === 'z') geo.rotateX(Math.PI / 2); else if (axis === 'x') geo.rotateZ(Math.PI / 2);
  const m = new THREE.Mesh(geo, Style.mat(spec));
  m.position.set(x, y, z); m.userData.spec = spec; m.castShadow = !!o.cast;
  parent.add(m);
  if (o.deco !== false) Style.decorate(m, { outline: o.outline !== false, wire: o.wire !== false });
  return m;
}
const hex = (css) => new THREE.Color(css).getHex();
const GLASS = { c: 0x7fc8ff, opacity: 0.28, rough: 0.05, metal: 0.2, glass: true };
const DARK = { c: 0x14161a, rough: 0.45, metal: 0.8 };
const GLOW = (c) => ({ c, em: c, emI: 2.2, rough: 1, metal: 0 });

function skinSpecs(def, skin) {
  const m = def.model, sk = skin || DEFAULT_SKIN, paint = sk.paint || DEFAULT_SKIN.paint;
  const camo = CAMO_MAP[sk.camo];
  let body, furn;
  if (camo) {
    const pal = sk.usePaint ? [paint.primary, paint.secondary, paint.accent] : camo.pal;
    body = { c: 0xffffff, map: camoTexture(camo, pal), mapId: camo.id + pal.join(''), rough: sk.usePaint ? paint.roughness : camo.rough, metal: sk.usePaint ? paint.metallic : camo.metal };
    furn = { ...body };
  } else if (sk.usePaint) {
    body = { c: hex(paint.primary), rough: paint.roughness, metal: paint.metallic };
    furn = { c: hex(paint.secondary), rough: 0.7, metal: 0.1 };
  } else {
    body = { c: m.col, rough: 0.55, metal: 0.4 };
    furn = { c: m.furn, rough: 0.7, metal: 0.1 };
  }
  return { body, furn, dark: DARK, accent: GLOW(hex(paint.accent)) };
}

/* ============================================================================
 * WEAPON MODEL
 * ========================================================================== */
export function buildWeaponModel(def, sel, skin, opts = {}) {
  const m = def.model, g = new THREE.Group(), S = skinSpecs(def, skin);
  const res = { group: g, aim: new THREE.Vector3(0, 0.05, 0.1), muzzle: new THREE.Vector3(0, 0, -0.5), eject: new THREE.Vector3(0.03, 0.02, 0), handR: new THREE.Vector3(0, -0.08, 0.1), handL: new THREE.Vector3(0, -0.05, -0.2), laser: null, laserOrigin: null, setKills() {}, pump: null, optic: null, bolt: null, def };
  const sl = sel || def.defaults;

  if (m.kind === 'melee') return buildKnife(res, S);
  if (m.kind === 'rpg') return buildRpg(res, S);

  const [bl, bh, bw] = m.body;
  const isPistol = m.kind === 'pistol', isRev = m.kind === 'revolver';
  const bz0 = -bl / 2, bz1 = bl / 2;
  let barrelY = isPistol || isRev ? bh * 0.1 : bh * 0.12;
  let muzzleZ;

  if (isRev) {
    B(g, bw, bh, 0.13, 0, 0, 0.0, S.body);
    C(g, 0.03, 0.03, 0.06, 0, 0.0, -0.075, S.dark, 'z');
    muzzleZ = bz0 - 0.1 - m.barrel[0];
    C(g, m.barrel[1], m.barrel[1], m.barrel[0] + 0.1, 0, 0.012, -0.1 - m.barrel[0] / 2 + 0.03, S.dark, 'z');
    B(g, 0.03, 0.11, 0.05, 0, -0.085, 0.07, S.furn, { rx: 0.35 });
    B(g, 0.012, 0.03, 0.02, 0, bh / 2 + 0.01, 0.07, S.dark, { deco: false });
    B(g, 0.01, 0.02, 0.01, 0, bh / 2 + 0.02, muzzleZ + 0.02, S.dark, { deco: false });
    res.handR.set(0, -0.1, 0.1); res.handL.set(0.01, -0.12, 0.1);
    res.aim.set(0, bh / 2 + 0.024, 0.07);
    muzzleZ -= 0.0;
    res.muzzle.set(0, 0.012, muzzleZ);
  } else if (isPistol) {
    B(g, bw, bh, bl, 0, 0, 0, S.body);
    B(g, bw * 0.9, 0.02, bl * 0.85, 0, -bh / 2 - 0.01, 0.01, S.dark, { deco: false });
    B(g, bw * 0.95, m.grip, 0.04, 0, -bh / 2 - m.grip / 2, bl * 0.25, S.furn, { rx: 0.2 });
    B(g, 0.01, 0.03, 0.04, 0, -bh / 2 - 0.02, -0.01, S.dark, { deco: false });
    muzzleZ = bz0;
    if (m.integralSupp) { C(g, 0.019, 0.019, 0.12, 0, barrelY, bz0 - 0.06, S.dark, 'z'); muzzleZ = bz0 - 0.12; }
    res.handR.set(0, -bh / 2 - m.grip * 0.45, bl * 0.25); res.handL.set(0.012, -bh / 2 - m.grip * 0.5, bl * 0.2);
    res.aim.set(0, bh / 2 + 0.014, bl * 0.4);
    res.muzzle.set(0, barrelY, muzzleZ);
    // stock slot on a pistol = stabilizer brace
    if (sl.stock === 'marksman') B(g, bw * 0.8, bh * 1.2, 0.09, 0, -0.005, bl / 2 + 0.05, S.furn);
  } else {
    // ---- RIFLE FAMILY
    B(g, bw, bh, bl, 0, 0, 0, S.body);
    if (!m.carry) B(g, bw * 0.5, 0.012, bl * 0.9, 0, bh / 2 + 0.006, 0, S.dark, { deco: false });
    const longB = sl.muzzle === 'longbarrel' ? 0.12 : 0;
    const barLen = m.barrel[0] + longB, br = m.barrel[1] * (longB ? 1.25 : 1);
    C(g, br, br, barLen + 0.02, 0, barrelY, bz0 - barLen / 2 + 0.01, S.dark, 'z');
    if (m.guard[0] > 0) B(g, bw * 0.92, m.guard[1], m.guard[0], 0, barrelY - 0.002, bz0 - m.guard[0] / 2, m.wood ? S.furn : S.body);
    if (m.tube) C(g, 0.014, 0.014, 0.42, 0, barrelY - 0.032, bz0 - 0.21, S.dark, 'z');
    if (m.pump) res.pump = B(g, bw * 0.95, 0.05, 0.18, 0, barrelY - 0.035, bz0 - 0.2, S.furn);
    muzzleZ = bz0 - barLen;
    if (m.integralSupp) C(g, 0.024, 0.024, 0.1, 0, barrelY, muzzleZ - 0.04, S.dark, 'z');

    // stock
    const [sLen, sH] = m.stock;
    if (!m.bullpup && sLen > 0) {
      if (sl.stock === 'skeleton') {
        C(g, 0.006, 0.006, sLen, 0.014, bh * 0.1, bz1 + sLen / 2, S.dark, 'z', { deco: false }); C(g, 0.006, 0.006, sLen, -0.014, bh * 0.1, bz1 + sLen / 2, S.dark, 'z', { deco: false });
        B(g, bw * 0.8, sH * 0.8, 0.02, 0, bh * 0.05, bz1 + sLen, S.dark);
      } else if (sl.stock === 'marksman') {
        B(g, bw * 0.95, sH * 1.15, sLen * 1.08, 0, -bh * 0.1, bz1 + sLen * 0.54, S.furn);
        B(g, bw * 0.8, 0.035, sLen * 0.55, 0, sH * 0.55, bz1 + sLen * 0.3, S.furn);
      } else B(g, bw * 0.85, sH, sLen, 0, -bh * 0.1, bz1 + sLen / 2, m.wood ? S.furn : S.body);
    } else if (m.bullpup) B(g, bw * 0.95, bh * 0.95, 0.07, 0, -bh * 0.04, bz1 + 0.02, S.furn);

    // grip
    const gz = m.bullpup ? -0.02 : bl * 0.2;
    B(g, bw * 0.75, m.grip, 0.035, 0, -bh / 2 - m.grip / 2 + 0.005, gz, S.furn, { rx: 0.28 });
    B(g, 0.01, 0.03, 0.05, 0, -bh / 2 - 0.012, gz - 0.04, S.dark, { deco: false });

    // magazine (+ attachment variants)
    if (m.mag.kind !== 'none') {
      const grow = sl.mag === 'ext' ? 1.38 : 1;
      const mh = m.mag.h * grow, mw = m.mag.w;
      const magSpec = sl.mag === 'ap' ? { ...S.dark, c: 0x3a3a3f } : S.dark;
      let mz = m.mag.back ? bl * 0.22 : -0.02;
      if (m.mag.kind === 'box') B(g, bw * 0.85, mh, mw + 0.02, 0, -bh / 2 - mh / 2, mz, magSpec, { rx: m.mag.angled ? 0.5 : 0.06 });
      else if (m.mag.kind === 'curved') B(g, bw * 0.85, mh, mw + 0.02, 0, -bh / 2 - mh / 2 + 0.005, mz - 0.01, magSpec, { rx: -0.32 });
      else if (m.mag.kind === 'drum') C(g, 0.07, 0.07, 0.07, 0, -bh / 2 - 0.06, mz, magSpec, 'x');
      else if (m.mag.kind === 'top') B(g, 0.045, m.mag.h + (sl.mag === 'ext' ? 0.012 : 0), bl * 0.62, 0, bh / 2 + m.mag.h / 2 + 0.002, 0, magSpec);
      if (m.mag.kind !== 'top' && m.mag.kind !== 'drum') {
        if (sl.mag === 'fast') B(g, bw * 0.5, 0.025, 0.05, 0, -bh / 2 - mh - 0.005, mz + 0.01, S.accent, { deco: false });
        if (sl.mag === 'ap') B(g, bw * 0.9, 0.012, mw + 0.025, 0, -bh / 2 - mh * 0.55, mz, S.accent, { deco: false });
      } else if (sl.mag === 'ap') B(g, 0.05, 0.01, 0.05, 0, bh / 2 + m.mag.h + 0.002, 0.0, S.accent, { deco: false });
    }
    if (m.carry) { B(g, 0.012, 0.045, 0.012, 0, bh / 2 + 0.03, -bl * 0.18, S.dark, { deco: false }); B(g, 0.012, 0.045, 0.012, 0, bh / 2 + 0.03, bl * 0.12, S.dark, { deco: false }); B(g, 0.02, 0.012, bl * 0.34, 0, bh / 2 + 0.058, -bl * 0.03, S.dark, { deco: false }); }
    if (m.bolt) res.bolt = C(g, 0.006, 0.006, 0.07, bw / 2 + 0.03, bh * 0.22, bl * 0.12, S.dark, 'x', { deco: false });
    if (m.bipod) { for (const sx of [-1, 1]) B(g, 0.008, 0.008, 0.16, sx * 0.03, -0.02, bz0 - 0.07, S.dark, { rx: 0.4, deco: false }); }

    res.handR.set(0, -bh / 2 - m.grip * 0.45, gz);
    res.handL.set(0, -bh * 0.55 + (m.mag.kind === 'drum' ? -0.06 : 0), m.guard[0] > 0 ? bz0 - m.guard[0] * 0.5 : (m.bullpup ? bz0 - 0.02 : bz0 - 0.07));
    res.aim.set(0, bh / 2 + 0.026, bl * 0.3);
    res.muzzle.set(0, barrelY, muzzleZ);
    if (m.bullpup) res.eject.set(bw / 2, bh * 0.2, 0.05);
  }

  // ---- ATTACHMENTS ---------------------------------------------------------
  const topY = (isPistol || isRev) ? bh / 2 : bh / 2 + (m.carry ? 0 : 0.012);
  const mz = isPistol ? 0.0 : (isRev ? 0.03 : -bl * 0.04);
  const optic = sl.optic || 'iron';
  if (optic === 'iron') {
    // front post + rear aperture
    const fz = isPistol ? bz0 + 0.015 : (isRev ? muzzleZ + 0.03 : bz0 - Math.max(m.guard ? m.guard[0] : 0, 0.1) * 0.9);
    const fy = (isPistol || isRev) ? bh / 2 + 0.012 : barrelY + 0.045;
    B(g, 0.006, Math.max(0.02, topY + 0.026 - fy + 0.012), 0.008, 0, fy + 0.006, fz, S.dark, { deco: false });
    const rz = isPistol ? bl * 0.4 : bl * 0.3;
    B(g, 0.005, 0.02, 0.008, 0.012, topY + 0.012, rz, S.dark, { deco: false }); B(g, 0.005, 0.02, 0.008, -0.012, topY + 0.012, rz, S.dark, { deco: false });
    res.aim.set(0, topY + 0.026, rz);
  } else if (optic === 'reddot' || optic === 'holo') {
    const holo = optic === 'holo', hw = holo ? 0.05 : 0.036, hh = holo ? 0.05 : 0.042, hd = holo ? 0.09 : 0.06;
    const oy = topY + hh / 2 + 0.012;
    B(g, 0.03, 0.014, hd * 0.9, 0, topY + 0.007, mz, S.dark, { deco: false });
    B(g, hw, 0.008, hd, 0, oy + hh / 2 - 0.004, mz, S.dark); B(g, 0.006, hh, hd, hw / 2 - 0.003, oy, mz, S.dark, { deco: false }); B(g, 0.006, hh, hd, -hw / 2 + 0.003, oy, mz, S.dark, { deco: false });
    B(g, hw - 0.01, hh - 0.01, 0.003, 0, oy, mz - hd / 2 + 0.002, GLASS, { deco: false, wire: false });
    if (holo) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0012, 4, 16), Style.mat(GLOW(0xff3030))); t.position.set(0, oy, mz - hd / 2 + 0.006); t.userData.spec = GLOW(0xff3030); g.add(t); B(g, 0.002, 0.002, 0.002, 0, oy, mz - hd / 2 + 0.006, GLOW(0xff3030), { deco: false }); }
    else { const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 6), Style.mat(GLOW(0xff2a2a))); dot.position.set(0, oy, mz - hd / 2 + 0.006); dot.userData.spec = GLOW(0xff2a2a); g.add(dot); }
    res.aim.set(0, oy, mz + hd * 0.3);
    res.optic = 'dot';
  } else if (optic === 'acog') {
    const oy = topY + 0.036;
    B(g, 0.03, 0.02, 0.07, 0, topY + 0.01, mz, S.dark, { deco: false });
    C(g, 0.026, 0.026, 0.14, 0, oy, mz, S.dark, 'z'); C(g, 0.033, 0.026, 0.04, 0, oy, mz - 0.09, S.dark, 'z'); C(g, 0.022, 0.03, 0.03, 0, oy, mz + 0.085, S.dark, 'z');
    C(g, 0.024, 0.024, 0.004, 0, oy, mz - 0.11, GLASS, 'z', { deco: false, wire: false });
    B(g, 0.004, 0.012, 0.004, 0, oy + 0.002, mz - 0.1, GLOW(0xff3030), { deco: false });
    res.aim.set(0, oy, mz + 0.1); res.optic = 'zoom';
  } else if (optic === 'scope') {
    const oy = topY + 0.04;
    B(g, 0.03, 0.026, 0.05, 0, topY + 0.013, mz + 0.06, S.dark, { deco: false }); B(g, 0.03, 0.026, 0.05, 0, topY + 0.013, mz - 0.1, S.dark, { deco: false });
    C(g, 0.019, 0.019, 0.3, 0, oy, mz, S.dark, 'z'); C(g, 0.032, 0.022, 0.07, 0, oy, mz - 0.17, S.dark, 'z'); C(g, 0.022, 0.03, 0.05, 0, oy, mz + 0.17, S.dark, 'z');
    C(g, 0.03, 0.03, 0.004, 0, oy, mz - 0.205, GLASS, 'z', { deco: false, wire: false });
    res.aim.set(0, oy, mz + 0.18); res.optic = 'scope';
  } else if (optic === 'thermal') {
    const oy = topY + 0.045;
    B(g, 0.03, 0.02, 0.07, 0, topY + 0.01, mz, S.dark, { deco: false });
    B(g, 0.06, 0.06, 0.14, 0, oy, mz, S.dark); C(g, 0.026, 0.026, 0.05, 0, oy, mz - 0.1, S.dark, 'z');
    C(g, 0.022, 0.022, 0.004, 0, oy, mz - 0.127, GLOW(0x30e0ff), 'z', { deco: false, wire: false });
    res.aim.set(0, oy, mz + 0.08); res.optic = 'scope';
  }

  // ---- MUZZLE
  const mu = sl.muzzle || 'flash';
  const mr = isPistol || isRev ? 0.014 : m.barrel[1];
  const mzp = res.muzzle.z, my = res.muzzle.y;
  let extra = 0;
  if (mu === 'flash') { C(g, mr * 1.5, mr * 1.5, 0.06, 0, my, mzp - 0.03, S.dark, 'z'); extra = 0.06; for (const sx of [-1, 1]) B(g, 0.004, mr, 0.03, sx * mr * 1.5, my, mzp - 0.03, S.body, { deco: false }); }
  else if (mu === 'suppressor') { C(g, 0.022, 0.022, 0.2, 0, my, mzp - 0.1, S.dark, 'z'); extra = 0.2; }
  else if (mu === 'comp') { B(g, mr * 3, mr * 3, 0.05, 0, my, mzp - 0.025, S.dark); for (const sx of [-1, 1]) B(g, 0.004, 0.02, 0.025, sx * mr * 1.6, my + mr * 1.5, mzp - 0.025, S.body, { deco: false }); extra = 0.05; }
  else if (mu === 'brake') { C(g, mr * 1.7, mr * 1.7, 0.055, 0, my, mzp - 0.028, S.dark, 'z'); for (const sx of [-1, 1]) B(g, 0.01, 0.008, 0.012, sx * mr * 1.7, my, mzp - 0.03, S.body, { deco: false }); extra = 0.055; }
  else if (mu === 'longbarrel') { C(g, mr * 1.1, mr * 1.1, 0.04, 0, my, mzp - 0.02, S.dark, 'z'); extra = 0.04; }
  res.muzzle.z = mzp - extra;

  // ---- UNDERBARREL
  const un = sl.under || 'none';
  const uz = isPistol ? bz0 + 0.04 : (isRev ? muzzleZ + 0.1 : bz0 - Math.max(m.guard ? m.guard[0] : 0.1, 0.1) * 0.55);
  const uy = (isPistol ? -bh / 2 : (isRev ? -0.03 : -bh * 0.55));
  if (un === 'vgrip' && !isPistol) { C(g, 0.014, 0.012, 0.1, 0, uy - 0.05, uz, S.furn, 'y'); res.handL.set(0, uy - 0.05, uz); }
  else if (un === 'angled' && !isPistol) { B(g, 0.022, 0.07, 0.04, 0, uy - 0.03, uz, S.furn, { rx: -0.55 }); res.handL.set(0, uy - 0.035, uz - 0.015); }
  else if (un === 'laser') {
    B(g, 0.025, 0.03, 0.06, 0, uy - 0.012, uz, S.dark);
    B(g, 0.01, 0.01, 0.004, 0, uy - 0.012, uz - 0.032, GLOW(0xff2020), { deco: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 1, 5).rotateX(Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.85, depthWrite: false }));
    beam.position.set(0, uy - 0.012, uz - 0.034); beam.scale.z = 25; beam.userData.keepMat = true; g.add(beam);
    res.laser = beam;
  } else if (un === 'bipod' && !isPistol && !m.bipod) {
    for (const sx of [-1, 1]) B(g, 0.007, 0.007, 0.15, sx * 0.025, uy - 0.015, uz - 0.03, S.dark, { rx: 0.3, deco: false });
    B(g, 0.05, 0.02, 0.03, 0, uy - 0.005, uz, S.dark, { deco: false });
  }

  // ---- StatTrak counter on the receiver
  if (!def.noAttach && !opts.noStatTrak) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 32;
    const ctx = c.getContext('2d'), tex = new THREE.CanvasTexture(c);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.0225), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    plate.position.set(bw / 2 + 0.0012, (isPistol || isRev ? 0 : 0.0), isPistol ? 0.0 : (isRev ? 0 : bl * 0.02)); plate.rotation.y = Math.PI / 2; plate.userData.keepMat = true;
    g.add(plate); res.statTrak = plate;
    res.setKills = (n) => {
      ctx.fillStyle = '#0a0a0c'; ctx.fillRect(0, 0, 128, 32); ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, 126, 30);
      ctx.fillStyle = '#ff9a3a'; ctx.font = 'bold 22px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(Math.min(99999, n | 0)).padStart(5, '0'), 64, 17);
      tex.needsUpdate = true;
    };
    res.setKills(0);
    plate.visible = !(skin && skin.statTrak === false);
  }
  g.traverse((o) => { if (o.isMesh && o.userData.spec) o.castShadow = false; });
  return res;
}

function buildKnife(res, S) {
  const g = res.group, blade = { c: 0xc6d0da, rough: 0.25, metal: 0.95 };
  B(g, 0.026, 0.11, 0.022, 0, 0, 0, S.furn);
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 5, 14, Math.PI * 0.95), Style.mat(blade));
  arc.rotation.y = Math.PI / 2; arc.rotation.z = -0.6; arc.scale.set(1, 1, 0.5); arc.position.set(0, 0.07, -0.01); arc.userData.spec = blade; g.add(arc); Style.decorate(arc, { wire: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 5, 12), Style.mat(blade));
  ring.position.set(0, -0.075, 0); ring.userData.spec = blade; g.add(ring);
  res.handR.set(0, -0.01, 0.0); res.handL.set(0.1, -0.2, 0.1); res.aim.set(0, 0, 0); res.muzzle.set(0, 0.05, -0.12);
  res.isMelee = true;
  return res;
}

function buildRpg(res, S) {
  const g = res.group;
  C(g, 0.035, 0.035, 0.9, 0, 0, 0, S.body, 'z'); C(g, 0.06, 0.035, 0.14, 0, 0, 0.52, S.dark, 'z');
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.2, 8).rotateX(-Math.PI / 2), Style.mat(S.furn));
  cone.position.set(0, 0, -0.55); cone.userData.spec = S.furn; g.add(cone); Style.decorate(cone, { wire: false });
  B(g, 0.03, 0.11, 0.04, 0, -0.075, 0.12, S.furn, { rx: 0.2 }); B(g, 0.03, 0.07, 0.04, 0, -0.06, -0.18, S.furn);
  B(g, 0.01, 0.04, 0.01, 0, 0.055, 0.22, S.dark, { deco: false }); B(g, 0.01, 0.025, 0.01, 0, 0.05, -0.3, S.dark, { deco: false });
  res.handR.set(0, -0.08, 0.12); res.handL.set(0, -0.08, -0.18); res.aim.set(0, 0.06, 0.22); res.muzzle.set(0, 0, -0.66); res.eject.set(0, 0, 0.6);
  return res;
}

/* ============================================================================
 * CHARACTER RIG
 * ========================================================================== */
/**
 * Humanoid operator rig. Origin at the feet, facing -Z. Returns hooks used by Bot / podium.
 */
export function buildCharacter(op, teamColor, uid = '') {
  const g = new THREE.Group(), sc = op.hitbox || 1;
  const tint = new THREE.Color(teamColor).lerp(new THREE.Color(0x20242b), 0.55).getHex();
  const sBody = { c: tint, rough: 0.8, metal: 0.1, u: uid + 'b' };
  const sArmor = { c: op.accent, rough: 0.6, metal: 0.3, u: uid + 'a' };
  const sDark = { c: 0x1b1e24, rough: 0.8, metal: 0.2, u: uid + 'd' };
  const sSkin = { c: 0x2b2f36, rough: 0.9, metal: 0, u: uid + 's' };
  const sVisor = { c: op.visor, em: op.visor, emI: 1.7, rough: 0.2, metal: 0, u: uid + 'v' };
  const sGun = { c: 0x23262c, rough: 0.5, metal: 0.6, u: uid + 'g' };
  const root = new THREE.Group(); g.add(root);

  B(root, 0.36, 0.2, 0.22, 0, 0.92, 0, sDark, { wire: false });
  const torso = new THREE.Group(); torso.position.set(0, 1.0, 0); root.add(torso);
  B(torso, 0.44, 0.5, 0.26, 0, 0.27, 0, sBody); B(torso, 0.4, 0.3, 0.05, 0, 0.32, -0.15, sArmor); B(torso, 0.46, 0.08, 0.28, 0, 0.0, 0, sDark, { wire: false });
  const head = new THREE.Group(); head.position.set(0, 0.62, 0); torso.add(head);
  B(head, 0.22, 0.24, 0.24, 0, 0.12, 0, sSkin); B(head, 0.24, 0.1, 0.26, 0, 0.23, 0, sArmor, { wire: false });
  B(head, 0.18, 0.06, 0.04, 0, 0.13, -0.125, sVisor, { wire: false });
  const mk = (sx) => { const l = new THREE.Group(); l.position.set(sx * 0.1, 0.84, 0); B(l, 0.14, 0.8, 0.16, 0, -0.4, 0, sx > 0 ? sBody : sBody, { wire: false }); B(l, 0.15, 0.16, 0.2, 0, -0.76, -0.02, sDark, { wire: false }); root.add(l); return l; };
  const legL = mk(-1), legR = mk(1);
  const armR = new THREE.Group(); armR.position.set(0.28, 0.5, 0); torso.add(armR);
  B(armR, 0.11, 0.5, 0.11, 0, -0.25, 0, sArmor, { wire: false });
  const armL = new THREE.Group(); armL.position.set(-0.28, 0.5, 0); torso.add(armL);
  B(armL, 0.11, 0.5, 0.11, 0, -0.25, 0, sArmor, { wire: false });
  // gun, held across the chest
  const gun = new THREE.Group(); gun.position.set(0.12, 0.2, -0.28); torso.add(gun);
  B(gun, 0.06, 0.1, 0.55, 0, 0, 0, sGun, { wire: false }); B(gun, 0.03, 0.03, 0.3, 0, 0.01, -0.4, sGun, { wire: false }); B(gun, 0.04, 0.14, 0.05, 0, -0.1, 0.05, sGun, { wire: false });
  armR.rotation.x = -1.2; armL.rotation.x = -1.35; armL.rotation.y = -0.4;
  armR.position.z = -0.05;

  // see-through-walls highlight silhouette
  const hi = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.85, 0.45), new THREE.MeshBasicMaterial({ color: 0x88c0d0, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false }));
  hi.position.y = 0.92; hi.renderOrder = 999; hi.visible = false; hi.userData.keepMat = true; root.add(hi);

  g.scale.setScalar(sc);
  const all = []; g.traverse((o) => { if (o.isMesh && o.userData.spec) all.push(o); });
  const rig = {
    group: g, root, torso, head, legL, legR, armL, armR, gun, phase: Math.random() * 6, hi,
    /** speed in m/s, t = time, pitch = aim pitch radians, crouch 0..1 */
    animate(speed, dt, pitch = 0, crouch = 0) {
      this.phase += dt * Math.min(speed, 8) * 1.7;
      const sw = Math.sin(this.phase) * Math.min(1, speed / 3.5) * 0.8;
      legL.rotation.x = sw; legR.rotation.x = -sw;
      torso.rotation.x = -pitch * 0.35; head.rotation.x = -pitch * 0.5;
      armR.rotation.x = -1.2 - pitch * 0.5; armL.rotation.x = -1.35 - pitch * 0.5;
      root.position.y = -crouch * 0.28; legL.rotation.x += crouch * 0.5; legR.rotation.x += crouch * 0.5;
    },
    setHeat(on) { for (const m of all) { m.material.emissive.setHex(on ? 0xffb060 : (m.userData.spec.em || 0)); m.material.emissiveIntensity = on ? 1.1 : (m.userData.spec.emI ?? 1); } },
    setCloak(a) { for (const m of all) { m.material = Style.mat(m.userData.spec); if (a < 1) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = a; m.material.depthWrite = false; } } this._cloaked = a < 1; },
    setHighlight(col) { hi.visible = col != null; if (col != null) hi.material.color.setHex(col); },
    setOpacity(a) { for (const m of all) { if (!m._own) { m.material = m.material.clone(); m._own = true; } m.material.transparent = a < 1; m.material.opacity = a; m.material.depthWrite = a >= 1; } },
    restyle() { Style.apply(g); this._cloaked = false; },
  };
  return rig;
}

/** Mesh helpers reused by deployables and the podium. */
export { B as boxMesh, C as cylMesh };
