/**
 * Effects.js — pooled visual effects: GPU point-sprite particles (sparks, smoke, fire, dust),
 * bullet tracers, bullet-hole decals, brass shell casings, explosion fireballs and a
 * small pool of dynamic flash lights. Everything is allocated once and recycled, so there is
 * nothing to leak between matches (call clear()).
 */
import * as THREE from 'three';
import { Tex } from './ProceduralAssets.js';

const VERT = `
attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vColor;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0);
  float near = smoothstep(0.35, 2.2, -mv.z);   // fade particles that are almost on the lens instead of filling the screen
  vColor = vec4(aColor.rgb, aColor.a * near);
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), uScale * 0.9); gl_Position = projectionMatrix * mv; }`;
const FRAG = `
uniform sampler2D map; varying vec4 vColor;
void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vColor.rgb * t.rgb, t.a * vColor.a); if (gl_FragColor.a < 0.004) discard; }`;

class Particles {
  constructor(scene, max, blending, gravity, drag) {
    this.max = max; this.gravity = gravity; this.drag = drag; this.cursor = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: Tex.soft('soft') }, uScale: { value: 600 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b;
  }
  update(dt) {
    const { pos, vel, col, size, life, maxLife } = this;
    const dr = Math.pow(this.drag, dt * 60);
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt;
      if (life[i] <= 0) { size[i] = 0; continue; }
      const k = 1 - life[i] / maxLife[i];
      vel[i * 3] *= dr; vel[i * 3 + 1] = vel[i * 3 + 1] * dr + this.gravity * dt; vel[i * 3 + 2] *= dr;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < 0.02 && this.gravity < 0) { pos[i * 3 + 1] = 0.02; vel[i * 3 + 1] *= -0.3; }
      size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      col[i * 4 + 3] = this.a0[i] * (1 - k) * (k < 0.1 ? k * 10 : 1);
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.size.fill(0); this.geo.attributes.aSize.needsUpdate = true; }
  dispose() { this.points.parent && this.points.parent.remove(this.points); this.geo.dispose(); this.mat.dispose(); }
}

const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;

export class Effects {
  constructor(scene, world) {
    this.scene = scene; this.world = world; this.onShell = null;
    this.sparks = new Particles(scene, 500, THREE.AdditiveBlending, -9, 0.97);
    this.smoke = new Particles(scene, 700, THREE.NormalBlending, 0.15, 0.985);
    this.fire = new Particles(scene, 400, THREE.AdditiveBlending, 1.8, 0.98);
    this.dust = new Particles(scene, 250, THREE.NormalBlending, -0.5, 0.95);
    // tracers
    this.tracers = [];
    const tgeo = new THREE.BoxGeometry(0.014, 0.014, 1); tgeo.translate(0, 0, -0.5); tgeo.userData.shared = true;
    for (let i = 0; i < 48; i++) { const m = new THREE.Mesh(tgeo, new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); m.visible = false; m.frustumCulled = false; scene.add(m); this.tracers.push({ m, life: 0 }); }
    this._tc = 0;
    // decals
    this.decals = [];
    const dgeo = new THREE.PlaneGeometry(0.17, 0.17); dgeo.userData.shared = true;
    const dmat = new THREE.MeshBasicMaterial({ map: Tex.soft('hole'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    for (let i = 0; i < 140; i++) { const m = new THREE.Mesh(dgeo, dmat); m.visible = false; scene.add(m); this.decals.push(m); }
    this._dc = 0;
    // shells
    this.shells = [];
    const sgeo = new THREE.BoxGeometry(0.012, 0.012, 0.04); sgeo.userData.shared = true;
    const smat = new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 0.9, roughness: 0.35 });
    for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(sgeo, smat); m.visible = false; scene.add(m); this.shells.push({ m, v: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, bounces: 0 }); }
    this._sc = 0;
    // fireballs
    this.balls = [];
    for (let i = 0; i < 8; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: Tex.soft('soft'), color: 0xffa040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.visible = false; scene.add(s); this.balls.push({ s, life: 0, max: 0.4, size: 4 }); }
    this._bc = 0;
    // flash lights
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffc070, 0, 22, 2); l.visible = false; scene.add(l); this.lights.push({ l, life: 0, max: 0.1, i: 0 }); }
    this._lc = 0;
    // persistent clouds / patches
    this.clouds = []; this.patches = [];
    this._tmp = new THREE.Vector3();
  }

  setScale(height, fovDeg) {
    const s = height / (2 * Math.tan((fovDeg * Math.PI) / 360));
    for (const p of [this.sparks, this.smoke, this.fire, this.dust]) p.mat.uniforms.uScale.value = s;
  }

  tracer(from, to, color = 0xffe9a8, width = 1) {
    const t = this.tracers[this._tc++ % this.tracers.length];
    const len = from.distanceTo(to);
    if (len < 0.5) return;
    t.m.position.copy(from); t.m.lookAt(to); t.m.scale.set(width, width, Math.min(len, 40));
    t.m.material.color.setHex(color); t.m.material.opacity = 0.9; t.m.visible = true; t.life = 0.08;
  }

  decal(point, n) {
    const m = this.decals[this._dc++ % this.decals.length];
    m.position.copy(point).addScaledVector(n, 0.012); this._tmp.copy(point).add(n); m.lookAt(this._tmp);
    m.rotateZ(Math.random() * 6.28); m.scale.setScalar(0.7 + Math.random() * 0.6); m.visible = true;
  }

  /** Bullet impact: decal + spark/dust burst coloured by surface. */
  impact(point, n, mat, decal = true) {
    if (decal && mat !== 'flesh') this.decal(point, n);
    const metal = mat === 'metal', col = metal ? [1, 0.8, 0.4] : mat === 'wood' ? [0.8, 0.6, 0.35] : mat === 'sand' ? [0.85, 0.75, 0.5] : [0.8, 0.8, 0.78];
    const k = metal ? 7 : 4;
    for (let i = 0; i < k; i++) this.sparks.spawn(point.x, point.y, point.z, n.x * 2.5 + rnd(2.2), n.y * 2.5 + rnd(2.2) + 1, n.z * 2.5 + rnd(2.2), 0.25 + Math.random() * 0.25, 0.05, 0.02, col[0], col[1], col[2], 1);
    if (!metal) this.dust.spawn(point.x, point.y, point.z, n.x * 0.6 + rnd(0.3), n.y * 0.6 + rnd(0.3), n.z * 0.6 + rnd(0.3), 0.55, 0.12, 0.4, 0.7, 0.7, 0.68, 0.35);
  }

  blood(point, n) { for (let i = 0; i < 6; i++) this.sparks.spawn(point.x, point.y, point.z, n.x * 2 + rnd(2), n.y * 2 + rnd(2), n.z * 2 + rnd(2), 0.35, 0.07, 0.03, 0.9, 0.12, 0.1, 1); }

  burst(point, n, count, rgb, speed = 4) { for (let i = 0; i < count; i++) this.sparks.spawn(point.x, point.y, point.z, n.x * speed * Math.random() + rnd(speed * 0.6), n.y * speed * Math.random() + rnd(speed * 0.6) + 1, n.z * speed * Math.random() + rnd(speed * 0.6), 0.3 + Math.random() * 0.5, 0.07, 0.02, rgb[0], rgb[1], rgb[2], 1); }

  shell(pos, vel) {
    const s = this.shells[this._sc++ % this.shells.length];
    s.m.position.copy(pos); s.v.copy(vel); s.spin.set(rnd(18), rnd(18), rnd(18)); s.life = 2.5; s.bounces = 0; s.m.visible = true;
  }

  flashLight(pos, color = 0xffc070, intensity = 3, dur = 0.06) {
    const f = this.lights[this._lc++ % this.lights.length];
    f.l.position.copy(pos); f.l.color.setHex(color); f.i = intensity; f.max = dur; f.life = dur; f.l.visible = true;
  }

  explosion(pos, size = 1) {
    const b = this.balls[this._bc++ % this.balls.length];
    b.s.position.copy(pos); b.size = 5 * size; b.life = b.max = 0.45; b.s.visible = true;
    for (let i = 0; i < 26 * size; i++) this.sparks.spawn(pos.x, pos.y + 0.3, pos.z, rnd(8 * size), Math.random() * 7 * size + 1, rnd(8 * size), 0.4 + Math.random() * 0.6, 0.12, 0.03, 1, 0.65, 0.2, 1);
    for (let i = 0; i < 14 * size; i++) this.smoke.spawn(pos.x + rnd(0.8), pos.y + 0.4 + Math.random(), pos.z + rnd(0.8), rnd(2), Math.random() * 2, rnd(2), 1.6 + Math.random(), 1.2, 3.4, 0.25, 0.24, 0.23, 0.6);
    this.flashLight(this._tmp.set(pos.x, pos.y + 1, pos.z), 0xff9a40, 8 * size, 0.25);
  }

  /** Persistent smoke volume (also registered in world.smokes by the caller). */
  smokeCloud(x, y, z, r, seconds) { this.clouds.push({ x, y, z, r, until: performance.now() / 1000 + seconds, acc: 0 }); }
  /** Persistent fire patch. */
  firePatch(x, y, z, r, seconds) { const p = { x, y, z, r, until: performance.now() / 1000 + seconds, acc: 0 }; this.patches.push(p); return p; }

  update(dt) {
    const now = performance.now() / 1000;
    this.sparks.update(dt); this.smoke.update(dt); this.fire.update(dt); this.dust.update(dt);
    for (const t of this.tracers) if (t.life > 0) { t.life -= dt; t.m.material.opacity = Math.max(0, t.life / 0.08) * 0.9; if (t.life <= 0) t.m.visible = false; }
    for (const s of this.shells) {
      if (s.life <= 0) continue;
      s.life -= dt; s.v.y -= 14 * dt; s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt; s.m.rotation.z += s.spin.z * dt;
      const g = this.world.groundAt(s.m.position.x, s.m.position.z, s.m.position.y + 0.15, 0.0);
      if (s.m.position.y < g + 0.01) {
        s.m.position.y = g + 0.01;
        if (s.bounces < 3 && Math.abs(s.v.y) > 0.8) { s.v.y *= -0.38; s.v.x *= 0.6; s.v.z *= 0.6; s.bounces++; if (this.onShell) this.onShell(s.m.position); }
        else { s.v.set(0, 0, 0); s.spin.set(0, 0, 0); }
      }
      if (s.life <= 0) s.m.visible = false;
    }
    for (const b of this.balls) if (b.life > 0) { b.life -= dt; const k = 1 - b.life / b.max; b.s.scale.setScalar(b.size * (0.3 + k)); b.s.material.opacity = Math.max(0, 1 - k); if (b.life <= 0) b.s.visible = false; }
    for (const f of this.lights) if (f.life > 0) { f.life -= dt; f.l.intensity = f.i * Math.max(0, f.life / f.max); if (f.life <= 0) { f.l.visible = false; f.l.intensity = 0; } }
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      if (now > c.until + 4) { this.clouds.splice(i, 1); continue; }
      if (now > c.until) continue;
      c.acc += dt * 38;
      while (c.acc > 1) { c.acc--; const a = Math.random() * 6.28, rr = Math.cbrt(Math.random()) * c.r * 0.8; this.smoke.spawn(c.x + Math.cos(a) * rr, c.y + Math.random() * c.r * 0.7, c.z + Math.sin(a) * rr, rnd(0.25), rnd(0.12), rnd(0.25), 3.2, c.r * 0.55, c.r * 0.8, 0.72, 0.74, 0.77, 0.55); }
    }
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i];
      if (now > p.until) { this.patches.splice(i, 1); continue; }
      p.acc += dt * 60;
      while (p.acc > 1) { p.acc--; const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * p.r; this.fire.spawn(p.x + Math.cos(a) * rr, p.y + 0.05, p.z + Math.sin(a) * rr, rnd(0.2), 1.2 + Math.random(), rnd(0.2), 0.6 + Math.random() * 0.4, 0.5, 0.15, 1, 0.55 + Math.random() * 0.2, 0.15, 0.9); }
    }
  }

  clear() {
    for (const p of [this.sparks, this.smoke, this.fire, this.dust]) p.clear();
    for (const t of this.tracers) { t.life = 0; t.m.visible = false; }
    for (const d of this.decals) d.visible = false;
    for (const s of this.shells) { s.life = 0; s.m.visible = false; }
    for (const b of this.balls) { b.life = 0; b.s.visible = false; }
    for (const f of this.lights) { f.life = 0; f.l.visible = false; }
    this.clouds.length = 0; this.patches.length = 0;
  }

  dispose() {
    for (const p of [this.sparks, this.smoke, this.fire, this.dust]) p.dispose();
    const rm = (o) => { o.parent && o.parent.remove(o); };
    this.tracers.forEach((t) => { rm(t.m); t.m.material.dispose(); }); this.tracers[0] && this.tracers[0].m.geometry.dispose();
    this.decals.forEach(rm); this.decals[0] && (this.decals[0].geometry.dispose(), this.decals[0].material.dispose());
    this.shells.forEach((s) => rm(s.m)); this.shells[0] && (this.shells[0].m.geometry.dispose(), this.shells[0].m.material.dispose());
    this.balls.forEach((b) => { rm(b.s); b.s.material.dispose(); });
    this.lights.forEach((f) => { rm(f.l); f.l.dispose && f.l.dispose(); });
  }
}
