/**
 * main.js — boots the game and owns the state machine:
 *   LOBBY → PLAYING ⇄ PAUSED → POSTMATCH → LOBBY
 * Everything created for a match (world, effects, bots, deployables, listeners, meshes) is
 * released in cleanupMatch(), so restarts and map switches do not leak.
 */
import * as THREE from 'three';
import { Renderer } from './engine/Renderer.js';
import { Effects } from './engine/Effects.js';
import { Ballistics } from './engine/Ballistics.js';
import { Projectiles } from './entities/Projectile.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { Progression } from './ui/Progression.js';
import { HUD } from './ui/HUD.js';
import { LobbyUI } from './ui/LobbyUI.js';
import { CustomizerUI } from './ui/CustomizerUI.js';
import { Match } from './engine/Match.js';
import { Style } from './engine/ProceduralAssets.js';
import { loadMap } from './config/maps.js';
import { MODES } from './config/modes.js';
import { TEAMS } from './config/operators.js';
import { h, clear, chips } from './ui/dom.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.profile = new Progression();
    this.sound = new SoundEngine();
    this.renderer = new Renderer(this.canvas);
    this.state = 'LOBBY'; this.time = 0; this.last = performance.now();
    this.world = null; this.match = null; this.fx = null; this.ballistics = null; this.projectiles = null; this.player = null;
    this.combatants = []; this.deployables = []; this.domes = []; this.pings = []; this.mutators = new Set(); this.timers = [];
    this.moveMult = 1; this.gravityMult = 1; this.freeze = false; this.matchActive = false; this.isFriendlyFire = false; this.pathTokens = 4; this.teamHighlight = false;
    this.ac = new AbortController();
    this.hud = new HUD(this, document.getElementById('hud'));
    this.lobby = new LobbyUI(this, document.getElementById('lobby'));
    this.pauseCust = new CustomizerUI(this, { rerender: () => this.renderPause() });
    this.pauseSection = 'crosshair';
    this.profile.onEvent = (ev) => this.toast(ev.text);
    this.bindGlobal();
    this.resize();
    this.applySettings();
    this.lobby.show();
    document.getElementById('boot').classList.add('hidden');
    requestAnimationFrame((t) => this.frame(t));
  }

  get settings() { return this.profile.profile.settings; }
  isPlaying() { return this.state === 'PLAYING'; }
  isEnemy(a, b) { return a !== b && (a.team !== b.team || this.isFriendlyFire); }
  schedule(delay, fn) { this.timers.push({ at: this.time + delay, fn }); }
  addPing(p) { this.pings.push(p); if (this.pings.length > 12) this.pings.shift(); }
  onKill(victim, killer, info) { if (this.match) this.match.onKill(victim, killer, info || {}); }
  botGoal(bot) { return this.match ? this.match.botGoal(bot) : null; }
  onExplosion(pos, radius) {
    const p = this.player; if (!p || !p.alive) return;
    const d = Math.hypot(p.pos.x - pos.x, p.pos.y - pos.y, p.pos.z - pos.z);
    if (d < radius * 3.2) p.shake = Math.min(0.9, p.shake + (1 - d / (radius * 3.2)) * 0.9);
  }
  toast(text) {
    const root = document.getElementById('gtoasts'), d = h('div', { class: 'toast' }, text);
    root.append(d); while (root.children.length > 3) root.firstChild.remove();
    setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3100);
  }

  /* ---------------------------------------------------------------- global */
  bindGlobal() {
    const o = { signal: this.ac.signal };
    window.addEventListener('resize', () => this.resize(), o);
    window.addEventListener('beforeunload', () => this.profile.flush(), o);
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'PLAYING') this.pause(); }, o);
    window.addEventListener('blur', () => { if (this.state === 'PLAYING') this.pause(); }, o);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') { if (this.state === 'PLAYING') { this.pause(); e.preventDefault(); } else if (this.state === 'PAUSED' && !this.pauseCust.capturing) { this.resume(); } }
    }, o);
    this.canvas.addEventListener('mousedown', () => { if (this.state === 'PLAYING' && this.player && !this.player.locked && !this.player.useDrag) this.player.requestLock(); }, o);
    window.addEventListener('error', (e) => { (window.__errors = window.__errors || []).push(String(e.message)); }, o);
    window.addEventListener('unhandledrejection', (e) => { (window.__errors = window.__errors || []).push(String(e.reason)); }, o);
  }

  resize() {
    const w = window.innerWidth, h2 = window.innerHeight;
    this.renderer.resize(w, h2);
  }

  applySettings() {
    const s = this.settings;
    this.sound.setVolume(s.audio.master, s.audio.sfx);
    this.hud.applyTheme(s.hudTheme);
    this.renderer.setShadowQuality(s.shadows);
    if (Style.current !== s.worldStyle) { this.renderer.setStyle(s.worldStyle); this.restyleActors(); }
    if (this.player) this.player.rebuildKeymap();
    if (this.player && this.player.vm) this.player.refreshVM();
  }

  restyleActors() {
    for (const c of this.combatants) if (c.isBot) { c.char.restyle(); c.refreshGun(); }
    if (this.lobby && this.lobby.holder) { this.lobby.showKind === 'operator' ? this.lobby.showOperator(this.profile.profile.operator) : this.lobby.showWeapon(this.lobby.selWeapon); }
  }

  /* ----------------------------------------------------------------- match */
  startMatch() {
    this.cleanupMatch();
    const cfg = clone(this.profile.profile.match), mode = MODES[cfg.mode];
    if (!mode || mode.disabled) { this.toast('That mode is not available yet.'); return; }
    this.sound.resume();
    const world = this.world = loadMap(cfg.map);
    const r = this.renderer;
    r.buildMap(world, world.mapDef);
    r.setStyle(this.settings.worldStyle);
    r.setEnvironment(world.mapDef.theme, cfg.mutators.environment);
    this.mutators = new Set(cfg.mutators.combat);
    this.isFriendlyFire = this.mutators.has('ff');
    const gm = cfg.mutators.gravity;
    world.gravity = 22; this.gravityMult = gm === 'moon' ? 0.4 : 1; this.moveMult = gm === 'hyper' ? 1.35 : 1;
    this.fx = new Effects(r.scene, world);
    this.ballistics = new Ballistics(this);
    this.projectiles = new Projectiles(this);
    this.time = 0; this.timers.length = 0; this.freeze = false; this.matchActive = false;
    this.match = new Match(this, cfg);
    this.match.start();
    this.state = 'PLAYING';
    r.showVM = true;
    this.hud.reset(); this.hud.setVisible(true); this.hud.applyTheme(this.settings.hudTheme);
    this.lobby.hide();
    document.getElementById('post').classList.add('hidden'); document.getElementById('pause').classList.add('hidden');
    this.player.requestLock();
    this.last = performance.now();
  }

  cleanupMatch() {
    if (this.match) { this.match.dispose(); this.match = null; }
    for (const d of this.deployables) { try { d.destroy(); } catch (e) { /* already gone */ } }
    this.deployables.length = 0;
    for (const dm of this.domes) { if (dm.mesh) { this.renderer.scene.remove(dm.mesh); dm.mesh.geometry.dispose(); dm.mesh.material.dispose(); } }
    this.domes.length = 0;
    if (this.projectiles) { this.projectiles.clear(); this.projectiles = null; }
    if (this.ballistics) { this.ballistics.clear(); this.ballistics = null; }
    if (this.fx) { this.fx.dispose(); this.fx = null; }
    this.renderer.clearMap();
    this.combatants.length = 0; this.pings.length = 0; this.timers.length = 0; this.player = null; this.world = null;
    this.renderer.showVM = false; this.canvas.style.filter = '';
    this.hud.reset();
    this.sound.stopAll();
  }

  pause() {
    if (this.state !== 'PLAYING') return;
    this.state = 'PAUSED';
    if (this.player) this.player.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    this.renderPause(); document.getElementById('pause').classList.remove('hidden');
  }
  onPointerUnlocked() { if (this.state === 'PLAYING') this.pause(); }
  resume() {
    if (this.state !== 'PAUSED') return;
    document.getElementById('pause').classList.add('hidden');
    this.pauseCust.capturing && this.pauseCust.capturing();
    this.state = 'PLAYING'; this.last = performance.now();
    if (this.player) this.player.requestLock();
    this.sound.resume();
  }
  quitToLobby() {
    document.getElementById('pause').classList.add('hidden'); document.getElementById('post').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    this.cleanupMatch(); this.hud.setVisible(false);
    this.state = 'LOBBY'; this.lobby.show();
  }

  renderPause() {
    const root = document.getElementById('pause'); clear(root);
    const sections = [['crosshair', 'Crosshair'], ['viewmodel', 'Viewmodel'], ['keys', 'Keys'], ['video', 'Video / HUD'], ['audio', 'Audio']];
    const m = this.match;
    root.append(h('div', { class: 'pause-box' },
      h('h2', null, 'PAUSED'), h('div', { class: 'hint' }, m ? `${m.mode.name} - ${this.world ? this.world.mapDef.name : ''}` : ''),
      h('div', { class: 'row btns' }, h('button', { class: 'btn big', onclick: () => this.resume() }, 'RESUME'),
        h('button', { class: 'btn', onclick: () => { this.cleanupAndRestart(); } }, 'RESTART MATCH'),
        h('button', { class: 'btn danger', onclick: () => this.quitToLobby() }, 'QUIT TO LOBBY')),
      chips(sections.map(([id, name]) => ({ id, name })), this.pauseSection, (v) => { this.pauseSection = v; this.renderPause(); }, 'subtabs'),
      h('div', { class: 'panel' }, this.pauseCust.build(this.pauseSection))));
  }
  cleanupAndRestart() { document.getElementById('pause').classList.add('hidden'); this.startMatch(); }

  onMatchEnded(result) {
    this.freeze = true; this.matchActive = false;
    this.schedule(1.4, () => {
      if (this.state !== 'PLAYING') return;
      this.state = 'POSTMATCH';
      if (document.pointerLockElement) document.exitPointerLock();
      this.showPost(result);
    });
    this.hud.banner(result.winLabel, result.mode, 3);
  }

  showPost(res) {
    const root = document.getElementById('post'); clear(root);
    const me = this.player, rows = res.rows, top = rows.slice(0, 3), mvp = res.mvp;
    const teamsMode = this.match.teams, colorOf = (r) => (teamsMode && r.team <= 1 ? TEAMS[r.team].css : '#8fa3b8');
    const podium = h('div', { class: 'podium' }, [1, 0, 2].map((i) => {
      const r = top[i]; if (!r) return h('div', { class: 'step empty' });
      return h('div', { class: 'step s' + (i + 1) }, h('div', { class: 'who' }, r.c === mvp ? h('span', { class: 'mvp' }, '★ MVP') : null, h('b', { style: { color: colorOf(r) } }, r.name), h('span', null, `${Math.round(r.score)} pts  -  ${r.kills}/${r.deaths}`)), h('div', { class: 'block' }, String(i + 1)));
    }));
    const lp = this.profile.levelProgress();
    root.append(h('div', { class: 'post-box' },
      h('h1', { class: res.won ? 'win' : 'lose' }, res.winLabel), h('div', { class: 'hint' }, res.mode + (res.mvp ? `  -  MVP: ${res.mvp.name}` : '')),
      podium,
      h('table', { class: 'results' }, h('thead', null, h('tr', null, ['#', 'Operator', 'Score', 'K', 'D', 'A', 'HS'].map((t) => h('th', null, t)))),
        h('tbody', null, rows.map((r, i) => h('tr', { class: r.isPlayer ? 'me' : '' }, h('td', null, String(i + 1)), h('td', { style: { color: colorOf(r) } }, r.name), h('td', null, String(Math.round(r.score))), h('td', null, String(r.kills)), h('td', null, String(r.deaths)), h('td', null, String(r.assists)), h('td', null, String(r.hs)))))),
      h('div', { class: 'xp-line' }, h('b', null, `+${res.xp} XP`), h('span', null, `Level ${lp.level}`), h('div', { class: 'xpbar' }, h('i', { style: { width: (lp.frac * 100).toFixed(1) + '%' } }))),
      h('div', { class: 'row btns' }, h('button', { class: 'btn big', onclick: () => { root.classList.add('hidden'); this.startMatch(); } }, 'PLAY AGAIN'), h('button', { class: 'btn', onclick: () => this.quitToLobby() }, 'BACK TO LOBBY'))));
    root.classList.remove('hidden');
  }

  /* ------------------------------------------------------------------ loop */
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000; this.last = now; if (!(dt > 0)) dt = 0.016; dt = Math.min(dt, 1 / 30);
    try {
      if (this.state === 'LOBBY') this.lobby.frame(dt);
      else if (this.state === 'PLAYING' || this.state === 'POSTMATCH') this.tick(dt);
      else if (this.state === 'PAUSED' && this.player) this.renderer.render(0, this.time, this.player.pos);
    } catch (e) { (window.__errors = window.__errors || []).push('frame: ' + (e && e.stack || e)); if (window.__errors.length < 3) console.error(e); }
  }

  tick(dt) {
    this.time += dt; this.pathTokens = 4;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i].at <= this.time) { const t = this.timers.splice(i, 1)[0]; t.fn(); }
    const me = this.player; if (!me) return;
    this.match.update(dt);
    if (this.state === 'PLAYING') me.update(dt);
    for (const c of this.combatants) if (c.isBot) c.update(dt);
    this.projectiles.update(dt); this.ballistics.update(dt);
    for (let i = this.deployables.length - 1; i >= 0; i--) { const d = this.deployables[i]; d.update(dt); if (!d.alive) this.deployables.splice(i, 1); }
    for (let i = this.domes.length - 1; i >= 0; i--) { const dm = this.domes[i]; if (dm.until < this.time) { this.renderer.scene.remove(dm.mesh); dm.mesh.geometry.dispose(); dm.mesh.material.dispose(); this.domes.splice(i, 1); } }
    for (let i = this.pings.length - 1; i >= 0; i--) if (this.pings[i].until < this.time) this.pings.splice(i, 1);
    this.world.update && this.world.update(dt);
    this.fx.update(dt);
    this.hud.update(dt);
    this.sound.setListener(this.renderer.camera.position, me.alive ? me.yaw : me.yaw, me.pitch);
    this.renderer.render(dt, this.time, me.pos);
  }
}

let game = null;
export function boot() {
  game = new Game();
  window.__game = game;
  return game;
}
boot();
