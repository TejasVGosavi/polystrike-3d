/**
 * Physics.js — AABB world, character-body movement, raycasts, line-of-sight and a
 * generated waypoint navigation graph for bots.
 *
 * Everything solid in a map is an axis-aligned box stored in a uniform XZ grid.
 * Bodies are AABBs: { pos(feet), vel, half, height, stepH, onGround }.
 */
import * as THREE from 'three';

const EPS = 1e-4;

/** Surface materials. `cost` = wallbang penetration cost per metre of thickness. */
export const MATS = {
  concrete: { cost: 6, step: 'concrete', imp: 0xcfcfcf },
  metal: { cost: 1.8, step: 'metal', imp: 0xffd27a },
  wood: { cost: 1, step: 'wood', imp: 0xc89b64 },
  glass: { cost: 0.3, step: 'concrete', imp: 0xbfeaff },
  sand: { cost: 2.5, step: 'sand', imp: 0xd8c08a },
  rail: { cost: 0, step: 'metal', imp: 0xffd27a, ghost: true },
  grass: { cost: 6, step: 'grass', imp: 0x9ccc7a },
};

export class World {
  constructor() {
    this.boxes = [];
    this.solids = [];
    this.grid = new Map();
    this.cs = 8;
    this._stamp = 0;
    this.bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    this.pads = [];
    this.smokes = [];
    this.groundMat = 'concrete';
    this.gravity = 22;
    this._q1 = [];
    this._q2 = [];
    this._q3 = [];
    this.nav = null;
  }

  /** o: {x,y,z,w,h,d} centre-x/z, bottom-y. Extra: mat, tex, color, tile, em, solid, visual, hp, transparent */
  addBox(o) {
    const matName = o.mat || 'concrete';
    const m = MATS[matName] || MATS.concrete;
    const b = {
      minX: o.x - o.w / 2, maxX: o.x + o.w / 2, minY: o.y, maxY: o.y + o.h, minZ: o.z - o.d / 2, maxZ: o.z + o.d / 2,
      mat: matName, ghost: !!(o.ghost || m.ghost), solid: o.solid !== false, visual: o.visual !== false,
      transparent: !!o.transparent || matName === 'glass', hp: o.hp ?? null, destroyed: false, id: this.boxes.length, _q: 0,
      spec: { c: o.color ?? 0x888888, tex: o.tex || null, rough: o.rough ?? 0.85, metal: o.metal ?? 0, em: o.em ?? 0, emI: o.emI ?? 1, opacity: o.opacity ?? 1 },
      tile: o.tile ?? 2.5, dynamic: !!o.dynamic, mesh: null, owner: o.owner || null,
    };
    this.boxes.push(b);
    if (b.solid) { this.solids.push(b); this._insert(b); }
    return b;
  }

  removeBox(b) {
    if (b.destroyed) return;
    b.destroyed = true;
    if (b.solid) { this._remove(b); const i = this.solids.indexOf(b); if (i >= 0) this.solids.splice(i, 1); }
    if (b.mesh) b.mesh.visible = false;
    if (b.onDestroy) b.onDestroy(b);
  }

  damageBox(b, dmg) {
    if (b.hp == null || b.destroyed) return;
    b.hp -= dmg;
    if (b.hp <= 0) this.removeBox(b);
  }

  _key(cx, cz) { return (cx + 512) * 1024 + (cz + 512); }
  _each(b, fn) {
    const cs = this.cs;
    for (let cx = Math.floor(b.minX / cs); cx <= Math.floor(b.maxX / cs); cx++)
      for (let cz = Math.floor(b.minZ / cs); cz <= Math.floor(b.maxZ / cs); cz++) fn(this._key(cx, cz));
  }
  _insert(b) { this._each(b, (k) => { let a = this.grid.get(k); if (!a) this.grid.set(k, (a = [])); a.push(b); }); }
  _remove(b) { this._each(b, (k) => { const a = this.grid.get(k); if (a) { const i = a.indexOf(b); if (i >= 0) a.splice(i, 1); } }); }

  /** Solid boxes whose XZ footprint overlaps the rectangle (strict). Results go into `out`. */
  query(minX, maxX, minZ, maxZ, out) {
    out.length = 0;
    const st = ++this._stamp, cs = this.cs;
    for (let cx = Math.floor(minX / cs); cx <= Math.floor(maxX / cs); cx++)
      for (let cz = Math.floor(minZ / cs); cz <= Math.floor(maxZ / cs); cz++) {
        const a = this.grid.get(this._key(cx, cz));
        if (!a) continue;
        for (let i = 0; i < a.length; i++) {
          const b = a[i];
          if (b._q === st) continue;
          b._q = st;
          if (b.maxX > minX && b.minX < maxX && b.maxZ > minZ && b.minZ < maxZ) out.push(b);
        }
      }
    return out;
  }

  /** True when no solid occupies the vertical column [y, y+h] within radius r of (x,z). */
  isFree(x, y, z, r, h) {
    const q = this.query(x - r, x + r, z - r, z + r, this._q3);
    for (let i = 0; i < q.length; i++) if (q[i].maxY > y + EPS && q[i].minY < y + h - EPS) return false;
    return true;
  }

  /** Highest walkable surface at or below y (+0.05) under footprint radius r. */
  groundAt(x, z, y, r = 0.05) {
    let g = 0;
    const q = this.query(x - r, x + r, z - r, z + r, this._q3);
    for (let i = 0; i < q.length; i++) { const b = q[i]; if (!b.ghost && b.maxY <= y + 0.05 && b.maxY > g) g = b.maxY; }
    return g;
  }

  /**
   * Move a body for dt seconds with collision. Sets onGround, landed, hitWall.
   */
  moveBody(b, dt) {
    const half = b.half, h = b.height, p = b.pos, v = b.vel;
    const wasGround = b.onGround;
    b.hitWall = false; b.landed = false; b.padLaunch = false;

    // --- vertical
    const prevY = p.y;
    p.y += v.y * dt;
    b.onGround = false;
    let q = this.query(p.x - half, p.x + half, p.z - half, p.z + half, this._q1);
    for (let i = 0; i < q.length; i++) {
      const bx = q[i];
      if (bx.maxY > p.y + EPS && bx.minY < p.y + h - EPS) {
        if (v.y <= 0 && prevY >= bx.maxY - 0.03) {
          p.y = bx.maxY;
          if (v.y < 0) { b.landed = true; b.landSpeed = -v.y; }
          v.y = 0; b.onGround = true;
        } else if (v.y > 0 && prevY + h <= bx.minY + 0.03) {
          p.y = bx.minY - h; v.y = 0;
        }
      }
    }
    if (p.y <= 0) {
      p.y = 0;
      if (v.y < 0) { b.landed = true; b.landSpeed = -v.y; }
      v.y = 0; b.onGround = true;
    }

    // --- horizontal, one axis at a time (with step-up)
    for (const axis of ['x', 'z']) {
      p[axis] += v[axis] * dt;
      for (let it = 0; it < 3; it++) {
        q = this.query(p.x - half, p.x + half, p.z - half, p.z + half, this._q1);
        let hit = false;
        for (let i = 0; i < q.length; i++) {
          const bx = q[i];
          if (!(bx.maxY > p.y + EPS && bx.minY < p.y + h - EPS)) continue;
          const rise = bx.maxY - p.y;
          if ((b.onGround || wasGround) && !bx.ghost && rise > 0 && rise <= b.stepH + EPS && v.y <= 0.01 && this.isFree(p.x, bx.maxY, p.z, half, h)) {
            p.y = bx.maxY; b.onGround = true; hit = true; continue;
          }
          const lo = axis === 'x' ? bx.minX : bx.minZ, hi = axis === 'x' ? bx.maxX : bx.maxZ;
          const dir = v[axis] !== 0 ? Math.sign(v[axis]) : p[axis] < (lo + hi) / 2 ? 1 : -1;
          p[axis] = dir > 0 ? lo - half - EPS : hi + half + EPS;
          v[axis] = 0; b.hitWall = true; hit = true;
        }
        if (!hit) break;
      }
    }

    // --- stick to stairs when walking down
    if (wasGround && !b.onGround && v.y <= 0 && !b.noSnap) {
      const g = this.groundAt(p.x, p.z, p.y, half * 0.9);
      if (p.y - g <= b.stepH + EPS) { p.y = g; b.onGround = true; v.y = 0; }
    }

    // --- world bounds
    const bd = this.bounds;
    p.x = Math.min(bd.maxX - half, Math.max(bd.minX + half, p.x));
    p.z = Math.min(bd.maxZ - half, Math.max(bd.minZ + half, p.z));

    // --- jump pads
    if (b.onGround && this.pads.length) {
      for (const pad of this.pads) {
        if (Math.abs(p.x - pad.x) < pad.w / 2 && Math.abs(p.z - pad.z) < pad.d / 2 && Math.abs(p.y - pad.y) < 0.3) {
          v.y = pad.power; b.onGround = false; b.padLaunch = true; break;
        }
      }
    }
  }

  /**
   * Ray vs solid boxes (+ground plane). Returns {t, tFar, box, nx, ny, nz, mat} or null.
   * opts.los skips transparent boxes (glass) and the ground; ghost boxes (rails) never block.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxT, opts) {
    const ix = dx !== 0 ? 1 / dx : 1e12, iy = dy !== 0 ? 1 / dy : 1e12, iz = dz !== 0 ? 1 / dz : 1e12;
    const los = opts && opts.los;
    let best = null, bestT = maxT;
    const S = this.solids;
    for (let i = 0; i < S.length; i++) {
      const b = S[i];
      if (b.ghost || (los && b.transparent)) continue;
      let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2), axis = 0, sgn = t1 < t2 ? -1 : 1;
      t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
      let a = Math.min(t1, t2), c = Math.max(t1, t2);
      if (a > tmin) { tmin = a; axis = 1; sgn = t1 < t2 ? -1 : 1; }
      if (c < tmax) tmax = c;
      t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
      a = Math.min(t1, t2); c = Math.max(t1, t2);
      if (a > tmin) { tmin = a; axis = 2; sgn = t1 < t2 ? -1 : 1; }
      if (c < tmax) tmax = c;
      if (tmax < 0 || tmin > tmax) continue;
      const t = tmin < 0 ? 0 : tmin;
      if (t >= bestT) continue;
      bestT = t;
      best = { t, tFar: tmax, box: b, nx: axis === 0 ? sgn : 0, ny: axis === 1 ? sgn : 0, nz: axis === 2 ? sgn : 0, mat: b.mat };
    }
    if (!los && dy < 0 && oy > 0) {
      const t = -oy / dy;
      if (t < bestT && t > 0) {
        const px = ox + dx * t, pz = oz + dz * t, bd = this.bounds;
        if (px > bd.minX && px < bd.maxX && pz > bd.minZ && pz < bd.maxZ) best = { t, tFar: t, box: null, nx: 0, ny: 1, nz: 0, mat: this.groundMat };
      }
    }
    return best;
  }

  /** Footstep surface name ('concrete'|'metal'|'wood'|'sand'|'grass') under a point. */
  surfaceAt(x, y, z) {
    const q = this.query(x - 0.05, x + 0.05, z - 0.05, z + 0.05, this._q3);
    for (let i = 0; i < q.length; i++) if (!q[i].ghost && Math.abs(q[i].maxY - y) < 0.12) return (MATS[q[i].mat] || MATS.concrete).step;
    return (MATS[this.groundMat] || MATS.concrete).step;
  }

  smokeBlocked(ax, ay, az, bx, by, bz) {
    for (const s of this.smokes) {
      if (s.until < performance.now() / 1000) continue;
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const l2 = dx * dx + dy * dy + dz * dz || 1;
      let t = ((s.x - ax) * dx + (s.y - ay) * dy + (s.z - az) * dz) / l2;
      t = Math.max(0, Math.min(1, t));
      const px = ax + dx * t - s.x, py = ay + dy * t - s.y, pz = az + dz * t - s.z;
      if (px * px + py * py + pz * pz < s.r * s.r) return true;
    }
    return false;
  }

  hasLOS(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return true;
    if (this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.05, { los: true })) return false;
    return !this.smokeBlocked(ax, ay, az, bx, by, bz);
  }
}

/* ============================================================================
 * NavGraph — waypoint graph generated from the world, A* path search.
 * Nodes sit on every walkable surface (floor, crate tops, catwalks, stairs).
 * ========================================================================== */
class MinHeap {
  constructor(score) { this.a = []; this.s = score; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (this.s[a[p]] <= this.s[a[i]]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < a.length && this.s[a[l]] < this.s[a[m]]) m = l; if (r < a.length && this.s[a[r]] < this.s[a[m]]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
  get size() { return this.a.length; }
}

export class NavGraph {
  constructor(world, seeds) {
    this.w = world; this.cell = 1.0;
    this.X = []; this.Y = []; this.Z = []; this.adj = []; this.ok = [];
    this.cells = new Map();
    this._build(seeds || []);
  }

  _build(seeds) {
    const w = this.w, c = this.cell, bd = w.bounds;
    this.minX = bd.minX; this.minZ = bd.minZ;
    this.nx = Math.ceil((bd.maxX - bd.minX) / c); this.nz = Math.ceil((bd.maxZ - bd.minZ) / c);
    const tmp = [];
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) {
      const x = bd.minX + (ix + 0.5) * c, z = bd.minZ + (iz + 0.5) * c;
      const hs = [0];
      for (const b of w.query(x - 0.02, x + 0.02, z - 0.02, z + 0.02, tmp)) if (!b.ghost && b.maxY > 0.05) hs.push(b.maxY);
      hs.sort((a, b) => a - b);
      const list = [];
      let last = -9;
      for (const h of hs) {
        if (h - last < 0.05) continue; last = h;
        if (w.isFree(x, h + 0.3, z, 0.22, 1.45)) { const id = this.X.length; this.X.push(x); this.Y.push(h); this.Z.push(z); this.adj.push([]); this.ok.push(true); list.push(id); }
      }
      if (list.length) this.cells.set(iz * this.nx + ix, list);
    }
    // edges
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) {
      const mine = this.cells.get(iz * this.nx + ix);
      if (!mine) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const jx = ix + dx, jz = iz + dz;
        if (jx < 0 || jz < 0 || jx >= this.nx || jz >= this.nz) continue;
        const other = this.cells.get(jz * this.nx + jx);
        if (!other) continue;
        for (const a of mine) for (const b of other) {
          if (Math.abs(this.Y[a] - this.Y[b]) > 0.55) continue;
          const my = Math.max(this.Y[a], this.Y[b]) + 0.3;
          if (!w.isFree((this.X[a] + this.X[b]) / 2, my, (this.Z[a] + this.Z[b]) / 2, 0.24, 1.45)) continue;
          if (dx && dz && (!w.isFree(this.X[a] + dx * c, my, this.Z[a], 0.2, 1.45) || !w.isFree(this.X[a], my, this.Z[a] + dz * c, 0.2, 1.45))) continue;
          this.adj[a].push(b);
        }
      }
    }
    // keep only the component(s) reachable from spawn seeds
    const seen = new Uint8Array(this.X.length);
    const stack = [];
    for (const s of seeds) { const n = this.nearest(s.x, s.y || 0, s.z); if (n >= 0 && !seen[n]) { seen[n] = 1; stack.push(n); } }
    while (stack.length) { const n = stack.pop(); for (const m of this.adj[n]) if (!seen[m]) { seen[m] = 1; stack.push(m); } }
    if (seeds.length) for (let i = 0; i < this.X.length; i++) if (!seen[i]) { this.ok[i] = false; this.adj[i] = []; }
    this.valid = [];
    for (let i = 0; i < this.X.length; i++) if (this.ok[i]) this.valid.push(i);
  }

  /** Nearest valid node to a world position; -1 when none close. */
  nearest(x, y, z) {
    const ix = Math.floor((x - this.minX) / this.cell), iz = Math.floor((z - this.minZ) / this.cell);
    let best = -1, bd = 1e9;
    for (let r = 0; r <= 4 && best < 0; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const l = this.cells.get((iz + dz) * this.nx + ix + dx);
        if (!l) continue;
        for (const n of l) {
          if (!this.ok[n]) continue;
          const d = (this.X[n] - x) ** 2 + (this.Z[n] - z) ** 2 + ((this.Y[n] - y) * 2.5) ** 2;
          if (d < bd) { bd = d; best = n; }
        }
      }
    }
    return best;
  }

  randomNode(rng = Math.random) { return this.valid[Math.floor(rng() * this.valid.length)]; }

  /** A* from position to position. Returns array of {x,y,z} (smoothed) or null. */
  path(sx, sy, sz, tx, ty, tz) {
    const s = this.nearest(sx, sy, sz), t = this.nearest(tx, ty, tz);
    if (s < 0 || t < 0) return null;
    if (s === t) return [{ x: tx, y: this.Y[t], z: tz }];
    const N = this.X.length;
    if (!this._g || this._g.length !== N) { this._g = new Float32Array(N); this._f = new Float32Array(N); this._p = new Int32Array(N); this._m = new Uint32Array(N); this._stamp = 0; }
    const g = this._g, f = this._f, par = this._p, mark = this._m, st = ++this._stamp;
    const heap = new MinHeap(f);
    const hfn = (n) => Math.hypot(this.X[n] - this.X[t], this.Z[n] - this.Z[t], (this.Y[n] - this.Y[t]) * 1.5);
    g[s] = 0; f[s] = hfn(s); par[s] = -1; mark[s] = st; heap.push(s);
    const closed = new Set();
    let found = false, iter = 0;
    while (heap.size && iter++ < 14000) {
      const n = heap.pop();
      if (closed.has(n)) continue;
      closed.add(n);
      if (n === t) { found = true; break; }
      for (const m of this.adj[n]) {
        if (closed.has(m)) continue;
        const ng = g[n] + Math.hypot(this.X[n] - this.X[m], this.Z[n] - this.Z[m], this.Y[n] - this.Y[m]);
        if (mark[m] !== st || ng < g[m]) { mark[m] = st; g[m] = ng; f[m] = ng + hfn(m); par[m] = n; heap.push(m); }
      }
    }
    if (!found) return null;
    const out = [];
    for (let n = t; n >= 0; n = par[n]) out.push({ x: this.X[n], y: this.Y[n], z: this.Z[n] });
    out.reverse();
    return this._smooth(out);
  }

  /** Remove intermediate points when a straight walk between neighbours is clear and flat enough. */
  _smooth(p) {
    if (p.length < 3) return p;
    const out = [p[0]];
    let i = 0;
    while (i < p.length - 1) {
      let j = Math.min(p.length - 1, i + 8);
      while (j > i + 1 && !this._lineClear(p[i], p[j])) j--;
      out.push(p[j]); i = j;
    }
    return out;
  }
  _lineClear(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, len = Math.hypot(dx, dz);
    const n = Math.ceil(len / 0.7);
    for (let k = 1; k < n; k++) {
      const t = k / n, x = a.x + dx * t, z = a.z + dz * t, y = a.y + dy * t;
      if (!this.w.isFree(x, y + 0.3, z, 0.3, 1.45)) return false;
      if (Math.abs(this.w.groundAt(x, z, y + 0.3, 0.25) - y) > 0.3) return false;
    }
    return true;
  }

  /** A node near `from` that is hidden from `threat` (cover). */
  coverNode(from, threat, radius = 14, tries = 24) {
    let best = -1, bs = 1e9;
    for (let k = 0; k < tries; k++) {
      const n = this.randomNode();
      const d = Math.hypot(this.X[n] - from.x, this.Z[n] - from.z);
      if (d > radius || Math.abs(this.Y[n] - from.y) > 3) continue;
      if (this.w.hasLOS(threat.x, threat.y + 1.5, threat.z, this.X[n], this.Y[n] + 1.2, this.Z[n])) continue;
      if (d < bs) { bs = d; best = n; }
    }
    return best;
  }
}

/** Convenience vector scratch for other modules. */
export const V = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };
