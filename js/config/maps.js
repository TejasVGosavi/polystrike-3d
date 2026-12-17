/**
 * maps.js — procedural arena builders.
 *
 * Each map is a function that places axis-aligned boxes through MapKit (solid, textured,
 * merged into a few draw calls by Renderer.buildMap), plus spawns, objective zones, point
 * lights and visual decorations. Navigation waypoints are generated from the finished
 * geometry (see NavGraph in Physics.js), so every prop is automatically pathable.
 *
 * Round 1 ships 5 of the 8 planned arenas: The Yard, Depot, Outpost, Neon Harbor, Cyber Grid.
 */
import { World, NavGraph } from '../engine/Physics.js';
import { seededRng } from './themes.js';

const CONTAINER_COLORS = [0xb5532a, 0x2f6ea5, 0x3f7f4c, 0xc9a227, 0x8d3a3a, 0x5a5f66];

class Kit {
  constructor(world) {
    this.w = world; this.spawns = { 0: [], 1: [], ffa: [] }; this.zones = [];
    world.decos = []; world.lights = [];
  }
  box(x, y, z, w, h, d, o = {}) { return this.w.addBox({ x, y, z, w, h, d, ...o }); }
  perimeter(minX, maxX, minZ, maxZ, h, o = {}) {
    const t = 1, W = maxX - minX, D = maxZ - minZ;
    this.w.bounds = { minX, maxX, minZ, maxZ };
    this.box((minX + maxX) / 2, 0, minZ - t / 2, W + 2 * t, h, t, o); this.box((minX + maxX) / 2, 0, maxZ + t / 2, W + 2 * t, h, t, o);
    this.box(minX - t / 2, 0, (minZ + maxZ) / 2, t, h, D, o); this.box(maxX + t / 2, 0, (minZ + maxZ) / 2, t, h, D, o);
  }
  /** Waist-high wooden crate. */
  crate(x, z, s = 1.2, y = 0, o = {}) { return this.box(x, y, z, s, s, s, { mat: 'wood', tex: 'wood', color: 0xb98e5a, tile: 1.2, ...o }); }
  container(x, z, axis, color, level = 0, o = {}) {
    const L = 12.2, Wd = 2.44, H = 2.6, w = axis === 'x' ? L : Wd, d = axis === 'x' ? Wd : L, y = level * H;
    const b = this.box(x, y, z, w, H, d, { mat: 'metal', tex: 'corrugated', color, tile: 2.4, metal: 0.5, rough: 0.6, ...o });
    const ex = axis === 'x' ? L / 2 : 0, ez = axis === 'z' ? L / 2 : 0;
    for (const sg of [-1, 1]) this.box(x + sg * ex, y + 0.15, z + sg * ez, axis === 'x' ? 0.08 : 2.1, 2.3, axis === 'x' ? 2.1 : 0.08, { solid: false, color: 0x1b1e22, mat: 'metal' });
    return b;
  }
  /** Rise 0.25, run 0.5. dir ascends toward +x/-x/+z/-z from (x,z). */
  stairs(x, z, dir, steps, width, y0 = 0, o = {}) {
    const rise = 0.25, run = 0.5, ax = dir[1] === 'x', sg = dir[0] === '+' ? 1 : -1;
    for (let i = 0; i < steps; i++) {
      const dist = (i + 0.5) * run * sg;
      this.box(ax ? x + dist : x, y0, ax ? z : z + dist, ax ? run : width, (i + 1) * rise, ax ? width : run, { mat: 'metal', tex: 'diamond', color: 0x8b939e, tile: 1.5, ...o });
    }
  }
  /** Flat deck whose TOP surface is at y. */
  platform(x, y, z, w, d, o = {}) { return this.box(x, y - 0.3, z, w, 0.3, d, { mat: 'metal', tex: 'diamond', color: 0x9aa2ac, tile: 2, ...o }); }
  rail(x1, z1, x2, z2, y) {
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, w = Math.abs(x2 - x1) || 0.07, d = Math.abs(z2 - z1) || 0.07;
    this.box(cx, y, cz, w, 1.05, d, { mat: 'rail', color: 0xd9a21b, metal: 0.4, tile: 3 });
  }
  catwalk(x1, z1, x2, z2, y, width, o = {}) {
    const alongX = Math.abs(x2 - x1) > Math.abs(z2 - z1), len = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    this.platform(cx, y, cz, alongX ? len : width, alongX ? width : len, o);
    if (alongX) { this.rail(x1, cz - width / 2 + 0.035, x2, cz - width / 2 + 0.035, y); this.rail(x1, cz + width / 2 - 0.035, x2, cz + width / 2 - 0.035, y); }
    else { this.rail(cx - width / 2 + 0.035, z1, cx - width / 2 + 0.035, z2, y); this.rail(cx + width / 2 - 0.035, z1, cx + width / 2 - 0.035, z2, y); }
    for (let t = 0.1; t <= 1; t += 0.45) this.box(alongX ? x1 + (x2 - x1) * t : cx, 0, alongX ? cz : z1 + (z2 - z1) * t, 0.35, y - 0.3, 0.35, { mat: 'metal', tex: 'steel', color: 0x6c747e });
  }
  forklift(x, z, rot = 0) {
    const a = rot % 2 === 0;
    this.box(x, 0.15, z, a ? 1.4 : 2.4, 1.3, a ? 2.4 : 1.4, { mat: 'metal', color: 0xe0a21b, tex: 'steel', metal: 0.3 });
    this.box(x, 1.55, z + (a ? 0.45 : 0), a ? 1.3 : 1.3, 0.1, a ? 1.1 : 1.1, { mat: 'metal', color: 0x2b2e33 });
    this.box(x, 0.05, z - (a ? 1.55 : 0), a ? 0.14 : 1.2, 1.9, a ? 1.2 : 0.14, { mat: 'metal', color: 0x2f3338 });
  }
  light(x, y, z, color, i = 20, dist = 26) { this.w.lights.push({ x, y, z, color, i, dist }); }
  deco(o) { this.w.decos.push(o); }
  sign(x, y, z, w, h, d, color, i = 2.2) { this.box(x, y, z, w, h, d, { solid: false, color, em: color, emI: i, rough: 1 }); this.deco({ k: 'glow', x, y: y + h / 2, z, color, size: Math.max(w, d, h) * 2.6, opacity: 0.5 }); }
  pad(x, z, w, d, power = 15) { this.w.pads.push({ x, z, w, d, y: 0, power }); this.box(x, 0, z, w, 0.06, d, { color: 0x9dff3a, em: 0x9dff3a, emI: 1.6, rough: 1 }); this.deco({ k: 'glow', x, y: 0.3, z, color: 0x9dff3a, size: w * 2.2, opacity: 0.5 }); }
  spawn(team, x, z, yaw) { (team === 'ffa' ? this.spawns.ffa : this.spawns[team]).push({ x, z, yaw }); this.spawns.ffa.push({ x, z, yaw }); }
  zone(name, x, z, r = 5.5) { this.zones.push({ name, x, z, r }); }
  /** Spawn row facing the map centre. */
  spawnRow(team, z, xs, yaw) { for (const x of xs) this.spawn(team, x, z, yaw); }
  spawnCol(team, x, zs, yaw) { for (const z of zs) this.spawn(team, x, z, yaw); }
}

/* =========================================================================== */
export const MAPS = {
  /* ------------------------------ THE YARD ------------------------------- */
  yard: {
    id: 'yard', name: 'The Yard', size: '80 x 64', desc: 'Symmetric shipping-container compound: central sniper watchtower, side catwalks, forklift cover and tight CQB cross-lanes.',
    theme: { sky: [0x4f86c6, 0xc7dcee], fog: [0xbcd3e6, 40, 190], sun: { color: 0xfff1d6, i: 2.0, dir: [0.45, 0.85, 0.3] }, hemi: { sky: 0xcfe4ff, ground: 0x6d6f73, i: 0.85 }, ground: { tex: 'asphalt', color: 0x9aa0a8, tile: 6 } },
    build(k) {
      k.perimeter(-40, 40, -32, 32, 5, { tex: 'concrete', color: 0x7b828b, tile: 4 });
      // central watchtower
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 4.1, 0, sz * 4.1, 0.8, 4.0, 0.8, { mat: 'metal', tex: 'steel', color: 0x707882 });
      k.platform(0, 4.0, 0, 10, 10);
      k.rail(-5, -4.965, 5, -4.965, 4.0); k.rail(-5, 4.965, 5, 4.965, 4.0);
      k.rail(-4.965, -5, -4.965, -1.8, 4.0); k.rail(-4.965, 1.8, -4.965, 5, 4.0); k.rail(4.965, -5, 4.965, -1.8, 4.0); k.rail(4.965, 1.8, 4.965, 5, 4.0);
      k.stairs(13, 0, '-x', 16, 3, 0); k.stairs(-13, 0, '+x', 16, 3, 0);
      k.box(0, 4.0, 0, 3, 1.0, 1.0, { mat: 'wood', tex: 'wood', color: 0x9b7448, tile: 1.2 }); // sniper cover
      for (const s of [1, -1]) {
        k.container(s * 24, s * 9, 'x', CONTAINER_COLORS[s > 0 ? 0 : 1]);
        k.container(s * 24, s * 9, 'x', CONTAINER_COLORS[2], 1, { color: 0x3f7f4c });
        k.container(s * 14, s * 19, 'z', CONTAINER_COLORS[3]);
        k.container(s * 30, s * 21, 'x', CONTAINER_COLORS[s > 0 ? 4 : 0]);
        k.container(s * 9, s * 24.5, 'x', CONTAINER_COLORS[5]);
        k.forklift(s * 7, s * 14, 0);
        k.crate(s * 4, s * 8, 1.0, 0); k.crate(s * 5.3, s * 8, 1.0, 0); k.crate(s * 16.5, s * 2, 1.1); k.crate(s * 18, s * 3.1, 1.1);
        k.box(s * 0, 0, s * 20, 6, 1.0, 0.7, { tex: 'concrete', color: 0x9a9d9f, tile: 2 });
        k.box(s * 11, 0, s * 5, 0.7, 1.0, 5, { tex: 'concrete', color: 0x9a9d9f, tile: 2 });
        k.catwalk(s * 34, -12, s * 34, 12, 3.0, 3); k.stairs(s * 34, s > 0 ? -18 : 18, s > 0 ? '+z' : '-z', 12, 3, 0);
        k.crate(s * 34, s * 4, 1.0, 3.0);
        k.spawnRow(s > 0 ? 0 : 1, s * -27, [-12, -8, -4, 0, 4, 8, 12].map((x) => x * s), s > 0 ? Math.PI : 0);
      }
      k.zone('Alpha', -26, -2); k.zone('Bravo', 0, 0, 6); k.zone('Charlie', 26, 2);
    },
  },

  /* -------------------------------- DEPOT -------------------------------- */
  depot: {
    id: 'depot', name: 'Depot', size: '60 x 44', desc: 'Freight warehouse with skylight beams, stacked cargo, steel walkways, crouch-through vents and thin partitions you can shoot through.',
    theme: { sky: [0x1e2228, 0x3a414a], fog: [0x2c323a, 20, 110], sun: { color: 0xfff0d0, i: 2.6, dir: [0.28, 0.9, 0.18] }, hemi: { sky: 0xb9c3d0, ground: 0x4a4a48, i: 0.75 }, ground: { tex: 'concrete', color: 0x8c9096, tile: 4 }, exposure: 1.05 },
    build(k) {
      k.perimeter(-30, 30, -22, 22, 10, { tex: 'concrete', color: 0x8d9299, tile: 4 });
      for (let x0 = -30; x0 < 30; x0 += 8) {
        k.box(x0 + 2.5, 10, 0, 5, 0.5, 46, { mat: 'metal', tex: 'steel', color: 0x4d535b });
        k.deco({ k: 'beam', x: x0 + 6.3, y: 5.2, z: 0, w: 46, h: 10.5, ry: Math.PI / 2, rz: 0.35, opacity: 0.045 });
        k.deco({ k: 'beam', x: x0 + 6.8, y: 5.2, z: 0, w: 46, h: 10.5, ry: Math.PI / 2, rz: 0.35, opacity: 0.035 });
      }
      for (const x of [-20, -7, 7, 20]) for (const z of [-12, 12]) k.light(x, 8.2, z, 0xffe2b0, 14, 28);
      for (const s of [1, -1]) {
        // elevated walkways
        k.catwalk(-20, s * 17, 20, s * 17, 3.5, 3);
        k.stairs(s > 0 ? -27 : 27, s * 17, s > 0 ? '+x' : '-x', 14, 3, 0);
        // cargo stacks
        for (const [x, z] of [[-14, 5], [14, 5], [-6, 11], [8, 9], [0, 4], [-21, -2], [21, -2]]) {
          k.crate(s * x, s * z, 1.5, 0); k.crate(s * x + 1.5, s * z, 1.5, 0); k.crate(s * x + 0.4, s * z + 0.2, 1.4, 1.5);
        }
        k.container(s * 11, s * -13, 'x', CONTAINER_COLORS[s > 0 ? 1 : 3]);
        // crouch-through ventilation duct (interior 1.4m high)
        k.box(s * 0, 0, s * -7.8, 16, 1.5, 0.12, { mat: 'metal', tex: 'steel', color: 0x8d949c }); k.box(s * 0, 0, s * -9.4, 16, 1.5, 0.12, { mat: 'metal', tex: 'steel', color: 0x8d949c });
        k.box(s * 0, 1.4, s * -8.6, 16, 0.12, 1.8, { mat: 'metal', tex: 'steel', color: 0x8d949c });
        // thin partitions: wood (wallbang-able) and sheet metal
        k.box(s * -12, 0, s * -4, 0.14, 3.2, 8, { mat: 'wood', tex: 'wood', color: 0xa57f50, tile: 1.6 });
        k.box(s * 14, 0, s * -4, 0.08, 3.0, 7, { mat: 'metal', tex: 'steel', color: 0x93999f });
        k.forklift(s * 24, s * 8, 1);
        k.spawnCol(s > 0 ? 0 : 1, s * -26.5, [-14, -9, -4, 1, 6, 11].map((z) => z * s), s > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
      k.zone('Alpha', -15, 0); k.zone('Bravo', 0, 0, 6); k.zone('Charlie', 15, 0);
    },
  },

  /* ------------------------------- OUTPOST ------------------------------- */
  outpost: {
    id: 'outpost', name: 'Outpost', size: '90 x 90', desc: 'Arid radar compound: reinforced bunkers, a climbable comms tower, a radar roof deck, sandbag lines and long open sightlines.',
    theme: { sky: [0x3f8ad8, 0xf0dcc0], fog: [0xe3d3b8, 70, 260], sun: { color: 0xffe9c2, i: 2.4, dir: [0.5, 0.75, 0.35] }, hemi: { sky: 0xdce8ff, ground: 0xa89570, i: 0.8 }, ground: { tex: 'sand', color: 0xe0cba0, tile: 8 } },
    build(k) {
      k.perimeter(-45, 45, -45, 45, 3.2, { tex: 'concrete', color: 0xb2a58c, tile: 4 });
      // central radar building with doorways on every side
      const wall = { tex: 'concrete', color: 0xaaa497, tile: 3 };
      for (const sz of [-1, 1]) { k.box(-4.5 , 0, sz * 5, 5, 4.5, 0.6, wall); k.box(4.5, 0, sz * 5, 5, 4.5, 0.6, wall); k.box(0, 3.2, sz * 5, 4, 1.3, 0.6, wall); }
      for (const sx of [-1, 1]) { k.box(sx * 7, 0, -3, 0.6, 4.5, 4, wall); k.box(sx * 7, 0, 3, 0.6, 4.5, 4, wall); k.box(sx * 7, 3.2, 0, 0.6, 1.3, 3, wall); }
      k.box(0, 4.5, 0, 16.4, 0.4, 11.6, { tex: 'concrete', color: 0xa39d90, tile: 3 });
      k.stairs(17, -8, '-x', 18, 2.6, 0); k.box(8.1, 3.4, -8, 1, 1.1, 2.6, { solid: false, color: 0x6c6c6c });
      k.box(-3, 4.9, 0, 2, 1.0, 1.4, { mat: 'metal', tex: 'steel', color: 0x707780 });
      k.deco({ k: 'cyl', x: 0, y: 4.9, z: 0, r: 0.35, h: 3, color: 0x8b9199, metal: 0.5 });
      k.deco({ k: 'cyl', x: 0, y: 7.5, z: 0.3, r: 3.2, r2: 0.4, h: 0.9, color: 0xe8ecef, metal: 0.4, seg: 18, rx: 1.0 });
      // comms tower (point-symmetric pair)
      for (const s of [1, -1]) {
        const tx = s * 27, tz = s * -22;
        for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) k.box(tx + dx, 0, tz + dz, 0.5, 5, 0.5, { mat: 'metal', tex: 'steel', color: 0x848b94 });
        k.platform(tx, 5, tz, 6, 6); k.rail(tx - 3, tz - 2.965, tx + 3, tz - 2.965, 5); k.rail(tx - 3, tz + 2.965, tx + 3, tz + 2.965, 5); k.rail(tx - 2.965, tz - 3, tx - 2.965, tz + 3, 5);
        k.stairs(tx + 3, tz, '+x', 20, 2.4, 0);
        k.deco({ k: 'cyl', x: tx, y: 5, z: tz, r: 0.12, h: 9, color: 0xc9ced4, metal: 0.6, seg: 6 });
        // corner bunkers
        const bx = s * 32, bz = s * 31;
        k.box(bx - 3.6, 0, bz, 0.7, 3.2, 8, wall); k.box(bx + 3.6, 0, bz, 0.7, 3.2, 8, wall); k.box(bx, 0, bz + s * -3.8, 7.5, 3.2, 0.7, wall);
        k.box(bx, 3.2, bz, 8, 0.4, 8.2, wall);
        for (const [dx, dz] of [[-6, 4], [6, -4], [-8, -2]]) k.box(bx + dx * s, 0, bz + dz * s - s * 5, 3, 1.0, 0.8, { mat: 'sand', tex: 'sand', color: 0xb99d6a, tile: 1.5 });
        // sandbag lines
        for (const [x, z, w, d] of [[s * 12, s * -18, 4, 0.9], [s * 18, s * -12, 0.9, 4], [s * 5, s * 16, 5, 0.9], [s * -12, s * 22, 4, 0.9], [s * 20, s * 20, 4, 0.9], [s * -20, s * -8, 0.9, 5]])
          k.box(x, 0, z, w, 1.0, d, { mat: 'sand', tex: 'sand', color: 0xb99d6a, tile: 1.5 });
        k.crate(s * 8, s * 14, 1.1); k.crate(s * -8, s * -15, 1.1); k.crate(s * 22, s * 4, 1.2);
        k.spawnRow(s > 0 ? 0 : 1, s * -40, [-14, -9, -4, 1, 6, 11].map((x) => x * s), s > 0 ? Math.PI : 0);
      }
      k.zone('Alpha', -26, 0); k.zone('Bravo', 0, 0, 6); k.zone('Charlie', 26, 0);
    },
  },

  /* ------------------------------ NEON HARBOR ----------------------------- */
  neon: {
    id: 'neon', name: 'Neon Harbor', size: '80 x 68', desc: 'Rain-slicked container port at midnight: glowing signs, puddle reflections, gantry cranes and narrow lanes between stacks.',
    theme: { night: true, neon: 0xff2fa8, sky: [0x02030a, 0x1a0e3a], fog: [0x0b0820, 8, 95], sun: { color: 0x7a6aff, i: 0.3, dir: [0.3, 0.9, 0.4] }, hemi: { sky: 0x3a2f78, ground: 0x0a0814, i: 0.55 }, ground: { tex: 'asphalt', color: 0x35383f, rough: 0.35, metal: 0.25, tile: 6 }, exposure: 1.15 },
    build(k) {
      const rng = seededRng(77);
      k.perimeter(-40, 40, -34, 34, 4.5, { tex: 'concrete', color: 0x3c3f4a, tile: 4 });
      for (let j = 0; j < 4; j++) {
        const z0 = 3.15 + 6.35 * j;
        for (const s of [1, -1]) for (let i = 0; i < 5; i++) {
          const x = -32.4 + i * 16.2 + (j % 2) * 8.1; if (x > 34 || x < -34) continue;
          const col = CONTAINER_COLORS[(i + j + (s > 0 ? 0 : 3)) % 6];
          k.container(x, s * z0, 'x', col);
          if ((i + j + (s > 0 ? 0 : 1)) % 3 === 0) k.container(x, s * z0, 'x', CONTAINER_COLORS[(i * 2 + j) % 6], 1);
        }
      }
      // gantry cranes
      for (const s of [1, -1]) {
        const cx = s * 30, cz = s * 27;
        for (const [dx, dz] of [[-6, -2], [6, -2], [-6, 2], [6, 2]]) k.box(cx + dx, 0, cz + dz, 0.9, 16, 0.9, { mat: 'metal', tex: 'steel', color: 0xc24a2a });
        k.box(cx, 16, cz - 2, 13, 1, 1, { mat: 'metal', tex: 'steel', color: 0xc24a2a }); k.box(cx, 16, cz + 2, 13, 1, 1, { mat: 'metal', tex: 'steel', color: 0xc24a2a });
        k.box(cx, 16.2, cz, 22, 1.2, 1.4, { solid: false, color: 0xc24a2a, mat: 'metal' });
        k.light(cx, 15, cz, 0xff2fa8, 18, 26);
      }
      // neon signage + lights
      const cols = [0x00f5d4, 0xff2fa8, 0xffe14a, 0x6a7bff];
      for (let i = 0; i < 6; i++) {
        const x = -30 + i * 12, c = cols[i % 4];
        k.sign(x, 3.4, 0, 2.6, 0.5, 0.1, c, 2.6);
        if (i % 2 === 0) k.light(x, 3.2, 0, c, 14, 20);
        k.sign(x + 3, 3.6, s2(i) * 9.5 - 1.3 * s2(i), 0.1, 0.6, 2.4, cols[(i + 1) % 4], 2.2);
      }
      function s2(i) { return i % 2 ? 1 : -1; }
      for (let i = 0; i < 14; i++) k.deco({ k: 'puddle', x: (rng() - 0.5) * 70, z: (rng() - 0.5) * 56, w: 2 + rng() * 4, d: 2 + rng() * 3, color: 0x0c1220, em: cols[i % 4] });
      for (const s of [1, -1]) {
        k.crate(s * 6, s * 1.5, 1.1); k.box(s * -16, 0, s * 0.5, 2.2, 1.0, 0.9, { tex: 'concrete', color: 0x7b7f86 });
        k.spawnRow(s > 0 ? 0 : 1, s * -29, [-14, -9, -4, 1, 6, 11].map((x) => x * s), s > 0 ? Math.PI : 0);
      }
      k.zone('Alpha', -24, 0); k.zone('Bravo', 0, 0, 6); k.zone('Charlie', 24, 0);
    },
  },

  /* ------------------------------ CYBER GRID ------------------------------ */
  cyber: {
    id: 'cyber', name: 'Cyber Grid', size: '60 x 60', desc: 'Minimalist simulation arena: glowing blocks, raised decks, jump pads and clean sightlines for pure mechanical duels.',
    theme: { night: true, neon: 0x00f5d4, sky: [0x040612, 0x101a3a], fog: [0x080c1c, 20, 140], sun: { color: 0x9ad6ff, i: 0.7, dir: [0.4, 0.8, 0.3] }, hemi: { sky: 0x5c7cc8, ground: 0x10142a, i: 0.85 }, ground: { tex: 'grid', color: 0x2a3550, tile: 4, rough: 0.5, metal: 0.3 }, exposure: 1.1 },
    build(k) {
      const blk = (c, e) => ({ color: c, em: e, emI: 0.9, rough: 0.5, tex: null, tile: 4 });
      k.perimeter(-30, 30, -30, 30, 6, blk(0x0d1424, 0x0b5c6e));
      k.box(0, 0, 0, 3, 7, 3, blk(0x10182c, 0x00f5d4));
      for (const s of [1, -1]) {
        k.box(s * 10, 0, s * 10, 4, 2.2, 4, blk(0x12182e, 0xff2fa8)); k.box(s * 10, 0, s * -10, 4, 2.2, 4, blk(0x12182e, 0xff2fa8));
        k.box(0, 0, s * 15, 12, 1.2, 0.6, blk(0x101a30, 0x00f5d4)); k.box(s * 15, 0, 0, 0.6, 1.2, 12, blk(0x101a30, 0x00f5d4));
        k.platform(s * 23, 3, s * 23, 8, 8, blk(0x131b34, 0x3a6aff)); k.stairs(s * 13, s * 23, s > 0 ? '+x' : '-x', 12, 3, 0, blk(0x182244, 0x2f4fb0));
        k.rail(s * 19, s * 19, s * 27, s * 19, 3); k.rail(s * 19, s * 27, s * 27, s * 27, 3); k.rail(s * 27, s * 19, s * 27, s * 27, 3);
        k.pad(s * 16, s * -16, 3, 3, 15.5); k.pad(s * 6, s * 6, 2.4, 2.4, 13);
        k.box(s * 22, 0, s * -4, 3, 3, 3, blk(0x131b34, 0x9dff3a));
        k.spawnRow(s > 0 ? 0 : 1, s * -27, [-12, -8, -4, 0, 4, 8, 12].map((x) => x * s), s > 0 ? Math.PI : 0);
        k.light(s * 20, 8, s * 20, 0x3a6aff, 16, 30);
      }
      k.light(0, 9, 0, 0x00f5d4, 14, 36);
      k.zone('Alpha', -18, -4); k.zone('Bravo', 0, 5, 5); k.zone('Charlie', 18, 4);
    },
  },
};

export const MAP_LIST = Object.values(MAPS);

/** Build the world, spawns, zones and nav graph for a map id. */
export function loadMap(id) {
  const def = MAPS[id] || MAPS.yard;
  const world = new World();
  const kit = new Kit(world);
  world.groundMat = def.theme.ground.tex === 'sand' ? 'sand' : 'concrete';
  def.build(kit);
  world.mapDef = def; world.spawns = kit.spawns; world.zones = kit.zones;
  const seeds = kit.spawns.ffa.map((s) => ({ x: s.x, y: 0, z: s.z }));
  world.nav = new NavGraph(world, seeds);
  return world;
}
