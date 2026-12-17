/**
 * Renderer.js — Three.js WebGLRenderer wrapper: scene graph, dynamic sun + shadows,
 * static map meshes merged per material, sky, fog, weather, viewmodel pass, lobby
 * showcase scenes and the 4 switchable world styles.
 */
import * as THREE from 'three';
import { Style, Tex, disposeTree } from './ProceduralAssets.js';

/** Time-of-day / weather presets. null → use the map's own look. */
const ENVS = {
  day: null,
  sunset: { sky: [0x35456f, 0xffa070], fog: [0xff9f6e, 24, 150], sun: { color: 0xffa05a, i: 1.9, dir: [-0.8, 0.32, -0.5] }, hemi: { sky: 0xffb88a, ground: 0x4a3a3a, i: 0.65 } },
  fog: { sky: [0x858d95, 0xb9c1c9], fog: [0xaab2ba, 4, 58], sun: { color: 0xdde3ea, i: 0.55, dir: [0.4, 0.9, 0.3] }, hemi: { sky: 0xb8c0c8, ground: 0x666a6e, i: 1.0 } },
  night: { sky: [0x02030a, 0x0b1126], fog: [0x070a14, 8, 105], sun: { color: 0x6a7fc0, i: 0.22, dir: [0.3, 0.9, 0.4] }, hemi: { sky: 0x1a2440, ground: 0x0a0a10, i: 0.42 }, dark: true },
  rain: { sky: [0x46505a, 0x7a858f], fog: [0x6c7680, 6, 85], sun: { color: 0xb0bac4, i: 0.65, dir: [0.3, 0.9, 0.2] }, hemi: { sky: 0x9aa4ae, ground: 0x4a4e52, i: 0.9 }, rain: true },
  snow: { sky: [0xa9b8c9, 0xe8f0f7], fog: [0xdbe4ec, 8, 95], sun: { color: 0xf2f6fb, i: 1.1, dir: [0.4, 0.8, 0.3] }, hemi: { sky: 0xdfe8f2, ground: 0x9aa4b0, i: 0.95 }, snow: true, whiten: true },
};
const SYNTH_ENV = { sky: [0x14052e, 0x4a1068], fog: [0x1c0638, 12, 130], sun: { color: 0xff5fd2, i: 0.55, dir: [0.4, 0.8, 0.3] }, hemi: { sky: 0x6a3a9a, ground: 0x120520, i: 0.7 } };

/* ---- box merging --------------------------------------------------------- */
const FACE = [
  (b) => [[b.maxX, b.minY, b.maxZ], [b.maxX, b.minY, b.minZ], [b.maxX, b.maxY, b.minZ], [b.maxX, b.maxY, b.maxZ]],
  (b) => [[b.minX, b.minY, b.minZ], [b.minX, b.minY, b.maxZ], [b.minX, b.maxY, b.maxZ], [b.minX, b.maxY, b.minZ]],
  (b) => [[b.minX, b.maxY, b.maxZ], [b.maxX, b.maxY, b.maxZ], [b.maxX, b.maxY, b.minZ], [b.minX, b.maxY, b.minZ]],
  (b) => [[b.minX, b.minY, b.minZ], [b.maxX, b.minY, b.minZ], [b.maxX, b.minY, b.maxZ], [b.minX, b.minY, b.maxZ]],
  (b) => [[b.minX, b.minY, b.maxZ], [b.maxX, b.minY, b.maxZ], [b.maxX, b.maxY, b.maxZ], [b.minX, b.maxY, b.maxZ]],
  (b) => [[b.maxX, b.minY, b.minZ], [b.minX, b.minY, b.minZ], [b.minX, b.maxY, b.minZ], [b.maxX, b.maxY, b.minZ]],
];
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const UVAX = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]];

function mergeBoxes(list) {
  const pos = [], nor = [], uv = [], idx = [];
  let vi = 0;
  for (const b of list) {
    for (let f = 0; f < 6; f++) {
      if (f === 3 && b.minY <= 0.001) continue; // hidden underside on the floor
      const c = FACE[f](b), n = NORMALS[f], [ua, va] = UVAX[f];
      for (const p of c) { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); uv.push(p[ua] / b.tile, p[va] / b.tile); }
      idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function gradientTexture(top, bottom) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const ctx = c.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#' + new THREE.Color(top).getHexString()); g.addColorStop(0.5, '#' + new THREE.Color(bottom).getHexString()); g.addColorStop(1, '#' + new THREE.Color(bottom).getHexString());
  ctx.fillStyle = g; ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.outputColorSpace = THREE.SRGBColorSpace; this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.0;
    this.gl.autoClear = false;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.gl.setPixelRatio(this.pixelRatio);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(100, 1, 0.05, 420);
    this.scene.add(this.camera);
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.vmScene.add(this.vmCamera);
    this.vmHemi = new THREE.HemisphereLight(0xffffff, 0x445066, 1.0); this.vmSun = new THREE.DirectionalLight(0xffffff, 1.4); this.vmSun.position.set(0.5, 1, 0.8);
    this.vmScene.add(this.vmHemi, this.vmSun);

    this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 1; sc.far = 260;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.05;
    this.setShadowQuality(2);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 0.8); this.scene.add(this.hemi);
    this.sunDir = new THREE.Vector3(0.4, 0.9, 0.3).normalize();

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(380, 16, 12), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -10; this.sky.frustumCulled = false; this.sky.userData.shared = false; this.scene.add(this.sky);

    this.mapGroup = new THREE.Group(); this.scene.add(this.mapGroup);
    this.pointLights = [];
    this.weather = null; this.envInfo = { dark: false };
    this._env = null; this._theme = null; this._envId = 'day';
    this.showVM = true;
  }

  resize(w, h) {
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
    this.w = w; this.h = h;
  }

  setShadowQuality(level) {
    this.sun.castShadow = level > 0;
    const s = level >= 2 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.mapSize.set(s, s); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
  }

  /* ------------------------------------------------------------------ map */
  buildMap(world, mapDef) {
    this.clearMap();
    const groups = new Map();
    for (const b of world.boxes) {
      if (!b.visual || b.dynamic) continue;
      const s = b.spec, key = [s.c, s.tex, s.rough, s.metal, s.em, s.emI, s.opacity, b.tile, b.transparent ? 1 : 0].join('|');
      let g = groups.get(key); if (!g) groups.set(key, (g = { spec: { ...s, glass: b.transparent && s.opacity < 1 }, list: [] }));
      g.list.push(b);
    }
    for (const g of groups.values()) {
      const mesh = new THREE.Mesh(mergeBoxes(g.list), Style.mat(g.spec));
      mesh.userData.spec = g.spec; mesh.castShadow = !(g.spec.opacity < 1); mesh.receiveShadow = true;
      this.mapGroup.add(mesh);
      Style.decorate(mesh, { outline: false, wire: true });
    }
    // ground
    const bd = world.bounds, gw = bd.maxX - bd.minX + 6, gd = bd.maxZ - bd.minZ + 6, th = mapDef.theme.ground;
    const gg = new THREE.PlaneGeometry(gw, gd); gg.rotateX(-Math.PI / 2);
    const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * gw) / (th.tile || 5), (uv.getY(i) * gd) / (th.tile || 5));
    const gspec = { c: th.color, tex: th.tex, rough: th.rough ?? 0.9, metal: th.metal ?? 0 };
    this.ground = new THREE.Mesh(gg, Style.mat(gspec)); this.ground.userData.spec = gspec; this.ground.receiveShadow = true;
    this.ground.position.set((bd.minX + bd.maxX) / 2, 0, (bd.minZ + bd.maxZ) / 2);
    this.mapGroup.add(this.ground); this._groundBase = th.color;
    Style.decorate(this.ground, { outline: false, wire: false });
    // decorations (visual only)
    for (const d of world.decos || []) this._deco(d);
    // lights (cap for performance)
    for (const l of (world.lights || []).slice(0, 8)) {
      const pl = new THREE.PointLight(l.color, l.i, l.dist, 2); pl.position.set(l.x, l.y, l.z); this.mapGroup.add(pl); this.pointLights.push(pl);
    }
    Style.setNeon(mapDef.theme.neon || 0x00f5d4);
    Style.apply(this.mapGroup);
  }

  _deco(d) {
    let m;
    if (d.k === 'beam') {
      m = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), new THREE.MeshBasicMaterial({ color: d.color || 0xfff2cc, transparent: true, opacity: d.opacity ?? 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.position.set(d.x, d.y, d.z); m.rotation.set(d.rx || 0, d.ry || 0, d.rz || 0);
    } else if (d.k === 'puddle') {
      m = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: d.color || 0x101822, roughness: 0.05, metalness: 0.9, emissive: d.em || 0x000000, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 }));
      m.position.set(d.x, 0.012, d.z); m.receiveShadow = true;
    } else if (d.k === 'cyl') {
      const spec = { c: d.color, tex: d.tex, rough: 0.7, metal: d.metal ?? 0.3, em: d.em, emI: d.emI };
      m = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r2 ?? d.r, d.h, d.seg || 12), Style.mat(spec)); m.userData.spec = spec;
      m.position.set(d.x, d.y + d.h / 2, d.z); m.castShadow = true; m.receiveShadow = true; if (d.rz) m.rotation.z = d.rz; if (d.rx) m.rotation.x = d.rx;
      Style.decorate(m, { outline: false, wire: true });
    } else if (d.k === 'water') {
      const bd = d.bounds;
      m = new THREE.Mesh(new THREE.PlaneGeometry(bd.w, bd.d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: d.color || 0x0a2a44, roughness: 0.1, metalness: 0.6, emissive: 0x041a30 }));
      m.position.set(bd.x, d.y, bd.z);
    } else if (d.k === 'glow') {
      m = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.soft('soft'), color: d.color, transparent: true, opacity: d.opacity ?? 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.position.set(d.x, d.y, d.z); m.scale.setScalar(d.size || 3);
    }
    if (m) this.mapGroup.add(m);
  }

  clearMap() {
    for (const o of [...this.mapGroup.children]) {
      this.mapGroup.remove(o);
      o.traverse((c) => { if (c.geometry && !c.geometry.userData.shared) { c.geometry.dispose(); if (c.geometry.userData.edges) c.geometry.userData.edges.dispose(); } if (c.material && c.userData.deco) c.material.dispose(); if (c.isMesh && c.material && !c.userData.spec && c.material.dispose) c.material.dispose(); });
    }
    for (const pl of this.pointLights) pl.dispose && pl.dispose();
    this.pointLights.length = 0; this.ground = null;
    if (this.weather) { this.scene.remove(this.weather.obj); this.weather.obj.geometry.dispose(); this.weather.obj.material.dispose(); this.weather = null; }
  }

  /* ----------------------------------------------------------- environment */
  setEnvironment(theme, envId) {
    this._theme = theme; this._envId = envId;
    let e = ENVS[envId] || null;
    if (Style.current === 'synth') e = SYNTH_ENV;
    const t = e || theme;
    const sky = t.sky, fog = t.fog, sun = t.sun, hemi = t.hemi;
    if (this.sky.material.map) this.sky.material.map.dispose();
    this.sky.material.map = gradientTexture(sky[0], sky[1]); this.sky.material.needsUpdate = true;
    this.scene.fog = new THREE.Fog(fog[0], fog[1], fog[2]);
    this.sun.color.setHex(sun.color); this.sun.intensity = sun.i;
    this.sunDir.set(sun.dir[0], sun.dir[1], sun.dir[2]).normalize();
    this.hemi.color.setHex(hemi.sky); this.hemi.groundColor.setHex(hemi.ground); this.hemi.intensity = hemi.i;
    this.vmHemi.color.setHex(hemi.sky); this.vmHemi.groundColor.setHex(hemi.ground); this.vmHemi.intensity = Math.max(0.5, hemi.i * 1.2);
    this.vmSun.color.setHex(sun.color); this.vmSun.intensity = Math.max(0.5, sun.i * 0.9);
    const dark = !!(e && e.dark) || !!theme.night;
    this.envInfo = { dark, rain: !!(e && e.rain), snow: !!(e && e.snow) };
    this.gl.toneMappingExposure = theme.exposure || 1.0;
    if (this.ground) {
      const c = new THREE.Color(this._groundBase); if (e && e.whiten) c.lerp(new THREE.Color(0xf4f8fc), 0.8);
      this.ground.userData.spec = { ...this.ground.userData.spec, c: c.getHex() }; Style.apply(this.ground);
    }
    for (const pl of this.pointLights) pl.visible = true;
    // weather particles
    if (this.weather) { this.scene.remove(this.weather.obj); this.weather.obj.geometry.dispose(); this.weather.obj.material.dispose(); this.weather = null; }
    if (this.envInfo.rain) this._makeRain(); else if (this.envInfo.snow) this._makeSnow();
    return this.envInfo;
  }

  /** Re-evaluate environment after a world-style change (synthwave overrides sky). */
  setStyle(id) {
    Style.set(id);
    Style.apply(this.scene); Style.apply(this.vmScene);
    if (this._theme) this.setEnvironment(this._theme, this._envId);
  }

  _makeRain() {
    const n = 2600, pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; pos.set([x, y, z, x - 0.06, y + 0.7, z - 0.03], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const obj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xb4c4d4, transparent: true, opacity: 0.35, fog: true }));
    obj.frustumCulled = false; this.scene.add(obj);
    this.weather = { obj, kind: 'rain', n, speed: 36 };
  }
  _makeSnow() {
    const n = 1800, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 60, Math.random() * 28, (Math.random() - 0.5) * 60], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const obj = new THREE.Points(g, new THREE.PointsMaterial({ map: Tex.soft('soft'), color: 0xffffff, size: 0.16, transparent: true, depthWrite: false, opacity: 0.9 }));
    obj.frustumCulled = false; this.scene.add(obj);
    this.weather = { obj, kind: 'snow', n, speed: 2.2 };
  }
  _updateWeather(dt, t) {
    const w = this.weather; if (!w) return;
    const cam = this.camera.position, p = w.obj.geometry.attributes.position, a = p.array;
    if (w.kind === 'rain') {
      for (let i = 0; i < w.n; i++) {
        const k = i * 6; let y = a[k + 1] - w.speed * dt;
        if (y < cam.y - 8) { a[k] = cam.x + (Math.random() - 0.5) * 60; y = cam.y + 22 + Math.random() * 6; a[k + 2] = cam.z + (Math.random() - 0.5) * 60; }
        const dx = a[k + 3] - a[k], dz = a[k + 5] - a[k + 2]; a[k + 1] = y; a[k + 3] = a[k] + dx; a[k + 4] = y + 0.7; a[k + 5] = a[k + 2] + dz;
        if (Math.abs(a[k] - cam.x) > 30) { a[k] = cam.x - Math.sign(a[k] - cam.x) * 29; a[k + 3] = a[k] - 0.06; }
        if (Math.abs(a[k + 2] - cam.z) > 30) { a[k + 2] = cam.z - Math.sign(a[k + 2] - cam.z) * 29; a[k + 5] = a[k + 2] - 0.03; }
      }
    } else {
      for (let i = 0; i < w.n; i++) {
        const k = i * 3; a[k + 1] -= w.speed * dt; a[k] += Math.sin(t * 0.7 + i) * 0.4 * dt;
        if (a[k + 1] < cam.y - 8) { a[k + 1] = cam.y + 20 + Math.random() * 6; a[k] = cam.x + (Math.random() - 0.5) * 60; a[k + 2] = cam.z + (Math.random() - 0.5) * 60; }
        if (Math.abs(a[k] - cam.x) > 30) a[k] = cam.x - Math.sign(a[k] - cam.x) * 29;
        if (Math.abs(a[k + 2] - cam.z) > 30) a[k + 2] = cam.z - Math.sign(a[k + 2] - cam.z) * 29;
      }
    }
    p.needsUpdate = true;
  }

  /* ----------------------------------------------------------------- frame */
  render(dt, t, focus) {
    const gl = this.gl;
    if (focus) {
      this.sun.position.copy(focus).addScaledVector(this.sunDir, 110);
      this.sun.target.position.copy(focus); this.sun.target.updateMatrixWorld();
    }
    this.sky.position.copy(this.camera.position);
    this._updateWeather(dt, t);
    gl.setScissorTest(false); gl.setViewport(0, 0, this.w, this.h);
    gl.setClearColor(0x000000, 1); gl.clear();
    gl.render(this.scene, this.camera);
    if (this.showVM) { gl.clearDepth(); gl.render(this.vmScene, this.vmCamera); }
  }

  /* ------------------------------------------------------- lobby showcase */
  createShowcase() {
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
    scene.fog = new THREE.Fog(0x0d1118, 6, 16);
    scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a2230, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.1); key.position.set(2, 3, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(0x88c0d0, 1.4); rim.position.set(-3, 1.5, -2); scene.add(rim);
    const pivot = new THREE.Group(); scene.add(pivot);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.6, metalness: 0.4 }));
    floor.position.y = -0.55; scene.add(floor);
    cam.position.set(0, 0.15, 2.3); cam.lookAt(0, 0.05, 0);
    return { scene, camera: cam, pivot, floor, floorY: -0.55 };
  }

  renderShowcase(sc, rect, dt = 0) {
    const gl = this.gl, W = this.w, H = this.h;
    gl.setScissorTest(false); gl.setViewport(0, 0, W, H); gl.setClearColor(0x0a0d13, 1); gl.clear();
    if (!rect || rect.width < 4) return;
    const x = rect.left, y = H - rect.bottom;
    gl.setViewport(x, y, rect.width, rect.height); gl.setScissor(x, y, rect.width, rect.height); gl.setScissorTest(true);
    gl.setClearColor(0x0d1118, 1); gl.clear();
    sc.camera.aspect = rect.width / rect.height; sc.camera.updateProjectionMatrix();
    gl.render(sc.scene, sc.camera);
    gl.setScissorTest(false); gl.setViewport(0, 0, W, H);
  }

  dispose() {
    this.clearMap();
    this.gl.dispose();
  }
}

export { disposeTree };
