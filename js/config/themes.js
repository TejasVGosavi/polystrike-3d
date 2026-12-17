/**
 * themes.js — HUD themes (CSS variables live in css/themes.css), world render styles and
 * the 10 procedural camo generators used by the weapon Skin Studio.
 *
 * Each camo draws onto a square 2D canvas context: draw(ctx, size, palette, rng)
 * palette = [primary, secondary, accent] (CSS colour strings).
 */
export const HUD_THEMES = [
  { id: 'nord', name: 'Arctic Nord Tactical', crosshair: '#88C0D0' },
  { id: 'cs2', name: 'CS2 Competitive Minimalist', crosshair: '#33ff66' },
  { id: 'cyber', name: 'Cyberpunk Neon HUD', crosshair: '#00F5D4' },
  { id: 'nvg', name: 'Mil-Spec Night Vision', crosshair: '#39FF14' },
  { id: 'arcade', name: 'Retro Low-Poly Arcade', crosshair: '#ffd23f' },
];

export const WORLD_STYLES = [
  { id: 'lowpoly', name: 'Crisp Stylized Low-Poly', desc: 'Flat-shaded faces, sunlight, soft shadows.' },
  { id: 'toon', name: 'Cel-Shaded Comic (Toon)', desc: 'Toon gradients with inked outlines on characters and weapons.' },
  { id: 'pbr', name: 'Tactical PBR Matte', desc: 'Procedural albedo, bump and roughness maps.' },
  { id: 'synth', name: 'Synthwave Wireframe', desc: 'Dark matte surfaces with neon edge lines.' },
];

export function seededRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const blob = (ctx, x, y, rx, ry, rot, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 6.283); ctx.fill(); };

export const CAMOS = [
  {
    id: 'nord', name: 'Arctic Nord Camo', pal: ['#2E3440', '#4C566A', '#88C0D0'], metal: 0.3, rough: 0.6,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      const cols = [p[1], p[2], '#ECEFF4', p[1]];
      for (let i = 0; i < 110; i++) blob(ctx, r() * s, r() * s, 10 + r() * 34, 6 + r() * 20, r() * 3, cols[i % 4]);
    },
  },
  {
    id: 'carbon', name: 'Forged Carbon Fiber', pal: ['#14161a', '#2a2e36', '#5d6573'], metal: 0.5, rough: 0.35,
    draw(ctx, s, p) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      const c = 8;
      for (let y = 0; y < s; y += c) for (let x = 0; x < s; x += c) {
        const g = ctx.createLinearGradient(x, y, x + c, y + c);
        const alt = ((x + y) / c) % 2 === 0;
        g.addColorStop(0, alt ? p[1] : p[0]); g.addColorStop(1, alt ? p[0] : p[2]);
        ctx.fillStyle = g; ctx.fillRect(x, y, c - 1, c - 1);
      }
      const sh = ctx.createLinearGradient(0, 0, s, s); sh.addColorStop(0.3, 'rgba(255,255,255,0)'); sh.addColorStop(0.5, 'rgba(255,255,255,.16)'); sh.addColorStop(0.7, 'rgba(255,255,255,0)');
      ctx.fillStyle = sh; ctx.fillRect(0, 0, s, s);
    },
  },
  {
    id: 'gold', name: '24K Gold Plated', pal: ['#c9a227', '#ffe27a', '#8a6d12'], metal: 1.0, rough: 0.25,
    draw(ctx, s, p, r) {
      const g = ctx.createLinearGradient(0, 0, s, s); g.addColorStop(0, p[0]); g.addColorStop(0.35, p[1]); g.addColorStop(0.6, p[0]); g.addColorStop(1, p[2]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 220; i++) { ctx.strokeStyle = `rgba(255,255,255,${r() * 0.12})`; ctx.lineWidth = 1; const y = r() * s; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y + (r() - 0.5) * 6); ctx.stroke(); }
    },
  },
  {
    id: 'spider', name: 'Crimson Spiderweb', pal: ['#1a0507', '#7a0f1c', '#ff3b4e'], metal: 0.4, rough: 0.5,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      for (let w = 0; w < 5; w++) {
        const cx = r() * s, cy = r() * s, spokes = 9 + Math.floor(r() * 5);
        ctx.strokeStyle = w % 2 ? p[1] : p[2]; ctx.lineWidth = 1.4;
        for (let i = 0; i < spokes; i++) { const a = (i / spokes) * 6.283; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140); ctx.stroke(); }
        for (let ring = 1; ring < 8; ring++) {
          ctx.beginPath();
          for (let i = 0; i <= spokes; i++) { const a = (i / spokes) * 6.283, rr = ring * 14 - (i % 2) * 2; const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
          ctx.stroke();
        }
      }
    },
  },
  {
    id: 'asiimov', name: 'Sci-Fi White / Orange', pal: ['#f1f3f5', '#ff7a1a', '#15181c'], metal: 0.2, rough: 0.4,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = p[1]; ctx.beginPath(); ctx.moveTo(0, s * 0.35); ctx.lineTo(s, s * 0.15); ctx.lineTo(s, s * 0.4); ctx.lineTo(0, s * 0.6); ctx.fill();
      ctx.fillStyle = p[2]; ctx.fillRect(0, s * 0.72, s, 10); ctx.fillRect(s * 0.1, 0, 8, s);
      ctx.fillStyle = '#c9ced4'; for (let i = 0; i < 9; i++) ctx.fillRect(r() * s, r() * s, 20 + r() * 40, 8 + r() * 10);
      ctx.strokeStyle = p[2]; ctx.lineWidth = 2; for (let i = 0; i < 10; i++) { ctx.beginPath(); ctx.moveTo(r() * s, r() * s); ctx.lineTo(r() * s, r() * s); ctx.stroke(); }
    },
  },
  {
    id: 'woodland', name: 'Woodland Digital', pal: ['#3b4a2a', '#6b7a3a', '#8a6a3c'], metal: 0.1, rough: 0.85,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      const cols = [p[1], p[2], '#1c2314', p[0]];
      for (let scale = 32; scale >= 8; scale /= 2) for (let i = 0; i < (s / scale) * (s / scale) * 0.5; i++) {
        ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.fillRect(Math.floor((r() * s) / scale) * scale, Math.floor((r() * s) / scale) * scale, scale * (1 + Math.floor(r() * 2)), scale);
      }
    },
  },
  {
    id: 'damascus', name: 'Damascus Steel', pal: ['#6c7078', '#b9bec6', '#2c2f35'], metal: 0.9, rough: 0.35,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      for (let y = -10; y < s + 10; y += 3) {
        ctx.strokeStyle = [p[1], p[2], p[0]][Math.floor(r() * 3)]; ctx.globalAlpha = 0.6; ctx.lineWidth = 1 + r() * 2; ctx.beginPath();
        for (let x = 0; x <= s; x += 6) { const yy = y + Math.sin(x * 0.04 + y * 0.09) * 9 + Math.sin(x * 0.11 + y * 0.03) * 4; x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  },
  {
    id: 'circuit', name: 'Emerald Circuit', pal: ['#04140c', '#0d6b3f', '#3dffa0'], metal: 0.6, rough: 0.4,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      ctx.shadowColor = p[2]; ctx.shadowBlur = 6; ctx.lineWidth = 2;
      for (let t = 0; t < 34; t++) {
        let x = Math.floor(r() * 16) * 16, y = Math.floor(r() * 16) * 16; ctx.strokeStyle = t % 3 ? p[1] : p[2]; ctx.beginPath(); ctx.moveTo(x, y);
        for (let k = 0; k < 5; k++) { if (r() < 0.5) x += (r() < 0.5 ? -1 : 1) * 16 * (1 + Math.floor(r() * 3)); else y += (r() < 0.5 ? -1 : 1) * 16 * (1 + Math.floor(r() * 3)); ctx.lineTo(x, y); }
        ctx.stroke(); ctx.fillStyle = p[2]; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 6.283); ctx.fill();
      }
      ctx.shadowBlur = 0;
    },
  },
  {
    id: 'tiger', name: 'Urban Tiger Stripe', pal: ['#8a7a58', '#2a2418', '#b5532a'], metal: 0.1, rough: 0.8,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 46; i++) {
        ctx.strokeStyle = i % 3 ? p[1] : p[2]; ctx.lineWidth = 6 + r() * 14; ctx.lineCap = 'round'; ctx.beginPath();
        const x = r() * s * 1.4 - 30, y = r() * s; ctx.moveTo(x, y); ctx.bezierCurveTo(x + 30, y - 40, x + 60, y + 40, x + 90 + r() * 30, y - 20 + r() * 40); ctx.stroke();
      }
    },
  },
  {
    id: 'splatter', name: 'Neon Splatter', pal: ['#0b0b12', '#ff2fa8', '#2ff3ff'], metal: 0.3, rough: 0.45,
    draw(ctx, s, p, r) {
      ctx.fillStyle = p[0]; ctx.fillRect(0, 0, s, s);
      const cols = [p[1], p[2], '#ffe14a', '#a7ff2f'];
      for (let i = 0; i < 26; i++) {
        const cx = r() * s, cy = r() * s, col = cols[i % 4]; ctx.fillStyle = col; ctx.strokeStyle = col;
        for (let k = 0; k < 14; k++) { ctx.beginPath(); ctx.arc(cx + (r() - 0.5) * 36, cy + (r() - 0.5) * 36, 1 + r() * 7, 0, 6.283); ctx.fill(); }
        ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (r() - 0.5) * 14, cy + 20 + r() * 40); ctx.stroke();
      }
    },
  },
];

export const CAMO_MAP = Object.fromEntries(CAMOS.map((c) => [c.id, c]));
export const DEFAULT_SKIN = {
  camo: 'none', usePaint: false, statTrak: true,
  paint: { primary: '#2d3139', secondary: '#1f2227', accent: '#88c0d0', metallic: 0.4, roughness: 0.55 },
};
