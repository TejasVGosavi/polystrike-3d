/**
 * HUD.js — in-match interface. DOM widgets (scores, vitals, ammo, abilities, killfeed, banners,
 * scoreboard) plus one 2D overlay canvas for the crosshair, hit markers, damage numbers,
 * world markers, damage direction arcs and the sniper scope. Themes are CSS variables
 * (see themes.css) selected through <html data-hud>.
 */
import * as THREE from 'three';
import { TEAMS } from '../config/operators.js';
import { WEAPONS } from '../config/weapons.js';

const _v = new THREE.Vector3();
const DEG = Math.PI / 180;
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class HUD {
  constructor(game, root) {
    this.game = game; this.root = root;
    root.innerHTML = `
      <canvas id="hud-canvas"></canvas>
      <div id="fx-flash"></div><div id="fx-hurt"></div><div id="fx-lowhp"></div>
      <div id="top-bar"><div class="board" id="board-a"></div><div id="timer-box"><div id="timer">0:00</div><div id="mode-name"></div></div><div class="board" id="board-b"></div></div>
      <div id="objective"></div>
      <div id="telemetry"></div>
      <div id="killfeed"></div>
      <div id="toasts"></div>
      <div id="banner"><div class="b-title"></div><div class="b-sub"></div></div>
      <div id="countdown"></div>
      <div id="killbanner"></div>
      <div id="bl">
        <canvas id="minimap" width="190" height="190"></canvas>
        <div id="vitals">
          <div class="op-line"><span id="op-name"></span><span id="hp-num"></span></div>
          <div class="bar hp"><i id="hp-bar"></i><i id="shield-bar"></i></div>
          <div class="bar armor"><i id="armor-bar"></i></div>
        </div>
      </div>
      <div id="br">
        <div id="wpn-name"></div>
        <div id="ammo"><span id="ammo-cur">0</span><span id="ammo-res">/ 0</span></div>
        <div id="wpn-meta"></div>
        <div id="gren"></div>
      </div>
      <div id="abilities">
        <div class="ab" id="ab-tac"><div class="ab-fill"></div><b>T</b><span class="ab-name"></span></div>
        <div class="ab" id="ab-ult"><div class="ab-fill"></div><b>X</b><span class="ab-name"></span></div>
      </div>
      <div id="deathscreen"><div class="ds-title">ELIMINATED</div><div class="ds-sub"></div><div class="ds-timer"></div></div>
      <div id="scoreboard"></div>`;
    this.q = (id) => root.querySelector('#' + id);
    this.canvas = this.q('hud-canvas'); this.ctx = this.canvas.getContext('2d');
    this.mini = this.q('minimap'); this.mctx = this.mini.getContext('2d');
    this.el = {};
    for (const id of ['fx-flash', 'fx-hurt', 'fx-lowhp', 'board-a', 'board-b', 'timer', 'mode-name', 'objective', 'telemetry', 'killfeed', 'toasts', 'banner', 'countdown', 'killbanner', 'op-name', 'hp-num', 'hp-bar', 'shield-bar', 'armor-bar', 'wpn-name', 'ammo-cur', 'ammo-res', 'wpn-meta', 'gren', 'ab-tac', 'ab-ult', 'deathscreen', 'scoreboard']) this.el[id] = this.q(id);
    this.txt = {};
    this.kick = 0; this.hit = null; this.dmgNums = []; this.hurt = []; this.fps = 60; this.fpsAcc = 0; this.fpsN = 0; this.slow = 0; this.sbT = 0;
    this.deathEnd = 0; this.mapCanvas = null; this.mapKey = null; this.bannerT = 0; this.cdT = 0; this.kbT = 0; this.lowAcc = 0;
    this.ac = new AbortController();
    window.addEventListener('resize', () => this.resize(), { signal: this.ac.signal });
    this.resize();
  }

  /* ------------------------------------------------------------------- misc */
  setText(id, t) { if (this.txt[id] !== t) { this.txt[id] = t; this.el[id].textContent = t; } }
  setHTML(id, h) { if (this.txt[id] !== h) { this.txt[id] = h; this.el[id].innerHTML = h; } }
  setVisible(v) { this.root.classList.toggle('hidden', !v); }
  applyTheme(id) { document.documentElement.dataset.hud = id; }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5), w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr); this.canvas.height = Math.floor(h * dpr); this.dpr = dpr; this.W = w; this.H = h;
  }
  reset() {
    this.kick = 0; this.hit = null; this.dmgNums.length = 0; this.hurt.length = 0; this.mapCanvas = null; this.mapKey = null; this.txt = {};
    this.el.killfeed.innerHTML = ''; this.el.toasts.innerHTML = ''; this.el.banner.classList.remove('show'); this.el.countdown.textContent = '';
    this.el.killbanner.classList.remove('show'); this.hideDeathScreen(); this.el.scoreboard.classList.remove('show');
    this.el['fx-flash'].style.opacity = 0; this.el['fx-hurt'].style.opacity = 0; this.el['fx-lowhp'].style.opacity = 0;
    this.game.canvas.style.filter = ''; this.filterKey = '';
  }
  dispose() { this.ac.abort(); this.root.innerHTML = ''; }

  /* ---------------------------------------------------------- event hooks */
  crossKick(rv) { this.kick = Math.min(16, this.kick + 2 + rv * 2); }
  hitmarker(head, kill) { this.hit = { t: 0, head, kill }; }
  flash() { /* intensity is read from player.flashAmt every frame */ }
  grenadeThrown() {}
  abilityUsed(kind, id) { const el = kind === 'ultimate' ? this.el['ab-ult'] : this.el['ab-tac']; el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
  damageFrom(pos, dmg) {
    this.hurt.push({ x: pos ? pos.x : null, z: pos ? pos.z : null, t: 0, d: Math.min(1, dmg / 40) });
    if (this.hurt.length > 8) this.hurt.shift();
  }
  damageNumber(pos, v, head) { this.dmgNums.push({ p: pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z), v: Math.round(v), head, t: 0, dx: (Math.random() - 0.5) * 30 }); if (this.dmgNums.length > 16) this.dmgNums.shift(); }
  toast(text) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = text; this.el.toasts.appendChild(d);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3100);
  }
  banner(title, sub, secs = 2.4) {
    const b = this.el.banner; b.querySelector('.b-title').textContent = title; b.querySelector('.b-sub').textContent = sub || '';
    b.classList.add('show'); this.bannerT = secs;
  }
  countdownNumber(n) { const c = this.el.countdown; c.textContent = n > 0 ? n : 'GO'; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); this.cdT = n > 0 ? 1.1 : 0.7; }
  killBanner(name, head, streak) {
    const k = this.el.killbanner; const names = { 3: 'TRIPLE STREAK', 5: 'RAMPAGE', 7: 'DOMINATING', 10: 'UNSTOPPABLE' };
    k.innerHTML = `<div class="kb-main">ELIMINATED <b>${esc(name)}</b></div><div class="kb-sub">${head ? 'HEADSHOT ' : ''}${names[streak] || (streak > 1 ? streak + ' KILL STREAK' : '')}</div>`;
    k.classList.remove('show'); void k.offsetWidth; k.classList.add('show'); this.kbT = 1.8;
  }
  killfeed(e) {
    const f = this.el.killfeed, me = this.game.player, d = document.createElement('div'); d.className = 'kf';
    const col = (c) => (c ? (this.game.match && this.game.match.teams && c.team <= 1 ? TEAMS[c.team].css : c.isPlayer ? 'var(--accent)' : 'var(--text)') : 'var(--text)');
    const who = (c) => `<span style="color:${col(c)}">${esc(c.name)}</span>`;
    if (e.killer === me || e.victim === me) d.classList.add('mine');
    d.innerHTML = `${e.killer ? who(e.killer) : ''}<span class="kf-w">${e.melee ? '🗡' : '▸'} ${esc(e.weapon)}${e.wall ? ' ⟂' : ''}${e.head ? ' ◉' : ''}</span>${who(e.victim)}`;
    f.appendChild(d); while (f.children.length > 6) f.firstChild.remove();
    setTimeout(() => d.classList.add('out'), 5200); setTimeout(() => d.remove(), 5800);
  }
  deathScreen(killer, weapon, delay) {
    const d = this.el.deathscreen; d.classList.add('show');
    d.querySelector('.ds-sub').textContent = killer ? `by ${killer.name} with ${weapon}` : `(${weapon})`;
    this.deathEnd = this.game.time + delay;
  }
  hideDeathScreen() { this.el.deathscreen.classList.remove('show'); }

  /* ----------------------------------------------------------------- frame */
  update(dt) {
    const g = this.game, me = g.player, m = g.match; if (!me || !m) return;
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc >= 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    this.kick *= Math.pow(0.002, dt);
    if (this.hit) { this.hit.t += dt; if (this.hit.t > 0.28) this.hit = null; }
    for (const n of this.dmgNums) n.t += dt; this.dmgNums = this.dmgNums.filter((n) => n.t < 0.9);
    for (const h of this.hurt) h.t += dt; this.hurt = this.hurt.filter((h) => h.t < 1.6);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el.banner.classList.remove('show'); }
    if (this.cdT > 0) { this.cdT -= dt; if (this.cdT <= 0) this.el.countdown.textContent = ''; }
    // full-screen effects
    this.el['fx-flash'].style.opacity = me.flashAmt > 0.01 ? Math.min(1, me.flashAmt * 1.3).toFixed(2) : '0';
    this.el['fx-hurt'].style.opacity = (Math.min(1, me.hurtT * 1.4)).toFixed(2);
    const low = me.alive && me.hp < me.maxHp * 0.3; this.lowAcc += dt;
    this.el['fx-lowhp'].style.opacity = low ? (0.35 + 0.25 * Math.sin(this.lowAcc * 6)).toFixed(2) : '0';
    const fk = me.thermal ? 'thermal' : me.nvg ? 'nvg' : '';
    if (fk !== this.filterKey) { this.filterKey = fk; g.canvas.style.filter = fk === 'nvg' ? 'brightness(1.8) contrast(1.15) grayscale(1) sepia(1) hue-rotate(58deg) saturate(3.2)' : fk === 'thermal' ? 'grayscale(0.85) contrast(1.35) brightness(1.15) sepia(0.25) hue-rotate(-18deg) saturate(1.8)' : ''; }
    this.slow -= dt;
    if (this.slow <= 0) { this.slow = 0.08; this.updateWidgets(me, m); }
    if (!me.alive && g.time < this.deathEnd) this.el.deathscreen.querySelector('.ds-timer').textContent = `Respawn in ${Math.max(0, Math.ceil(this.deathEnd - g.time))}`;
    else if (!me.alive && this.deathEnd) this.el.deathscreen.querySelector('.ds-timer').textContent = 'Respawning…';
    const showSb = me.down.has('scoreboard');
    if (showSb) { this.sbT -= dt; if (this.sbT <= 0 || !this.el.scoreboard.classList.contains('show')) { this.sbT = 0.3; this.renderScoreboard(); } }
    this.el.scoreboard.classList.toggle('show', showSb);
    this.drawMinimap(me);
    this.drawOverlay(me, m);
  }

  updateWidgets(me, m) {
    const g = this.game, info = m.hudInfo(), st = g.settings;
    this.setText('timer', info.timeLeft >= 0 ? fmtTime(info.timeLeft) : '∞'); this.setText('mode-name', info.mode);
    const board = (b) => b ? `<span class="sw" style="background:${b.color}"></span><b>${esc(b.label)}</b><span class="val">${b.val}</span><span class="lim">/${b.limit}</span><div class="pbar"><i style="width:${Math.min(100, b.val / b.limit * 100)}%;background:${b.color}"></i></div>` : '';
    this.setHTML('board-a', board(info.boards[0])); this.setHTML('board-b', board(info.boards[1]));
    let obj = info.objective;
    if (m.sandbox) { const r = m.rangeReadout(); obj = `DPS ${r.dps.toFixed(0)}  |  Last TTK ${r.ttk != null ? r.ttk.toFixed(2) + 's' : '-'}  |  Dummies down ${r.kills}  |  RPG on slot 5`; }
    this.setText('objective', obj);
    this.el.telemetry.classList.toggle('hidden', !st.hud.telemetry);
    if (st.hud.telemetry) this.setText('telemetry', `${this.fps} FPS   ${me.ping} ms   ${Math.hypot(me.vel.x, me.vel.z).toFixed(1)} m/s`);
    // vitals
    this.setText('op-name', me.op.name.toUpperCase()); this.setText('hp-num', String(Math.max(0, Math.ceil(me.hp))));
    this.el['hp-bar'].style.width = Math.max(0, me.hp / me.maxHp * 100).toFixed(1) + '%';
    this.el['shield-bar'].style.width = Math.min(100, me.shield / me.maxHp * 100).toFixed(1) + '%';
    this.el['armor-bar'].style.width = me.maxArmor ? Math.max(0, me.armor / me.maxArmor * 100).toFixed(1) + '%' : '0%';
    // weapon
    const ws = me.weapon;
    if (ws) {
      const inf = g.mutators.has('infinite');
      this.setText('wpn-name', ws.def.name.toUpperCase());
      this.setText('ammo-cur', ws.usesAmmo ? String(ws.ammo) : '—'); this.setText('ammo-res', ws.usesAmmo ? '/ ' + (inf ? '∞' : ws.reserve) : '');
      const mode = ws.st.mode === 'switch' ? (ws.semi ? 'SEMI' : 'AUTO') : ws.st.mode.toUpperCase();
      const sk = ws.skin; const stt = sk && sk.statTrak && ws.def.cat !== 'rpg' ? `  |  STATTRAK ${ws.kills}` : '';
      this.setText('wpn-meta', `${ws.usesAmmo ? mode : 'MELEE'}${ws.reloading ? '  |  RELOADING' : ''}${stt}`);
      this.el['ammo-cur'].classList.toggle('low', ws.usesAmmo && ws.ammo <= Math.max(1, ws.st.mag * 0.25));
    }
    this.setHTML('gren', '<span class="gl">LETHAL</span>' + '<i></i>'.repeat(Math.max(0, me.grenades)) + (me.grenades === 0 ? '<em>0</em>' : '') );
    // abilities
    const tac = me.op.tactical, ult = me.op.ultimate;
    const tacR = me.tacCd > 0 ? 1 - me.tacCd / tac.cd : 1;
    this.setTile('ab-tac', tac.name, tacR, me.tacCd > 0 ? Math.ceil(me.tacCd) + 's' : 'READY', tacR >= 1);
    const ultR = me.ult / 100, active = me.has('overdrive') || me.has('cloak') || me.has('titan') || me.has('rail') || me.has('dragon') || me.has('akimbo');
    this.setTile('ab-ult', ult.name, ultR, ultR >= 1 ? 'READY' : Math.floor(me.ult) + '%', ultR >= 1, active);
  }
  setTile(id, name, frac, label, ready, active) {
    const el = this.el[id], key = id + name; el.querySelector('.ab-name').textContent = `${name}  ${label}`;
    el.querySelector('.ab-fill').style.transform = `scaleY(${Math.max(0, Math.min(1, frac)).toFixed(3)})`;
    el.classList.toggle('ready', !!ready); el.classList.toggle('active', !!active);
  }

  renderScoreboard() {
    const g = this.game, m = g.match, rows = g.combatants.filter((c) => c.isCombatant && !(m.sandbox && c.isBot));
    const head = '<tr><th></th><th>Operator</th><th>Score</th><th>K</th><th>D</th><th>A</th><th>Ping</th></tr>';
    const row = (c) => `<tr class="${c.isPlayer ? 'me' : ''}${c.alive ? '' : ' dead'}"><td class="sw-cell"><span class="sw" style="background:${m.teams && c.team <= 1 ? TEAMS[c.team].css : '#9aa'}"></span></td><td>${esc(c.name)}</td><td>${Math.round(c.score + c.obj * 25)}</td><td>${c.kills}</td><td>${c.deaths}</td><td>${c.assists}</td><td>${c.isPlayer ? c.ping : c.ping}</td></tr>`;
    let html = `<div class="sb-title">${esc(m.mode.name)}</div>`;
    if (m.teams) {
      for (const t of [g.player.team, 1 - g.player.team]) {
        const list = rows.filter((c) => c.team === t).sort((a, b) => b.score - a.score);
        html += `<div class="sb-team" style="border-color:${TEAMS[t].css}"><div class="sb-th" style="color:${TEAMS[t].css}">${TEAMS[t].name} - ${m.scores[t]}</div><table>${head}${list.map(row).join('')}</table></div>`;
      }
    } else html += `<div class="sb-team"><table>${head}${rows.sort((a, b) => b.score - a.score).map(row).join('')}</table></div>`;
    this.el.scoreboard.innerHTML = html;
  }

  /* --------------------------------------------------------------- minimap */
  buildMapCache() {
    const w = this.game.world, b = w.bounds, ppm = 3;
    const cw = Math.min(1400, Math.ceil((b.maxX - b.minX) * ppm)), ch = Math.min(1400, Math.ceil((b.maxZ - b.minZ) * ppm));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d');
    x.fillStyle = 'rgba(255,255,255,0.04)'; x.fillRect(0, 0, cw, ch);
    const sx = cw / (b.maxX - b.minX), sz = ch / (b.maxZ - b.minZ);
    for (const s of w.solids) {
      if (s.ghost) continue;
      const h = s.maxY - s.minY, top = s.maxY;
      x.fillStyle = top > 3.2 ? 'rgba(180,195,215,0.55)' : top > 1.2 ? 'rgba(130,145,165,0.5)' : 'rgba(95,108,125,0.45)';
      if (s.transparent) x.fillStyle = 'rgba(136,192,208,0.25)';
      if (h < 0.3 && top < 0.6) continue;
      x.fillRect((s.minX - b.minX) * sx, (s.minZ - b.minZ) * sz, Math.max(1, (s.maxX - s.minX) * sx), Math.max(1, (s.maxZ - s.minZ) * sz));
    }
    this.mapCanvas = c; this.mapSX = sx; this.mapSZ = sz; this.mapKey = this.game.world;
  }

  drawMinimap(me) {
    const g = this.game, ctx = this.mctx, S = this.mini.width, R = S / 2, rot = g.settings.hud.rotatingMinimap, w = g.world;
    if (this.mapKey !== w) this.buildMapCache();
    const b = w.bounds, ppm = 2.1, now = g.time;
    ctx.clearRect(0, 0, S, S);
    ctx.save(); ctx.beginPath(); ctx.arc(R, R, R - 2, 0, 6.2832); ctx.clip();
    ctx.fillStyle = 'rgba(8,12,18,0.62)'; ctx.fillRect(0, 0, S, S);
    ctx.translate(R, R); if (rot) ctx.rotate(me.yaw);
    ctx.translate(-me.pos.x * ppm, -me.pos.z * ppm);
    ctx.drawImage(this.mapCanvas, b.minX * ppm, b.minZ * ppm, (b.maxX - b.minX) * ppm, (b.maxZ - b.minZ) * ppm);
    const m = g.match;
    for (const z of m.zones) { if (z.active === false) continue; const col = '#' + m.zoneColor(z).toString(16).padStart(6, '0'); ctx.strokeStyle = col; ctx.fillStyle = col + '44'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(z.x * ppm, z.z * ppm, z.r * ppm, 0, 6.2832); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.save(); ctx.translate(z.x * ppm, z.z * ppm); if (rot) ctx.rotate(-me.yaw); ctx.fillText(z.name[0], 0, 0); ctx.restore(); }
    for (const p of g.pings) if (p.team === me.team && p.until > now) { ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(p.x * ppm, p.z * ppm, 4, 0, 6.2832); ctx.fill(); }
    for (const c of g.combatants) {
      if (c === me || !c.alive || (m.sandbox && c.isBot)) continue;
      const ally = !g.isEnemy(me, c);
      const seen = ally || c.has('sonar') || (now - c.lastLoudShot < 1.6 && !(c.weapon && c.weapon.st.suppressed));
      if (!seen) continue;
      ctx.fillStyle = ally ? '#4c8dff' : '#ff4d5a'; ctx.beginPath(); ctx.arc(c.pos.x * ppm, c.pos.z * ppm, 4, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(c.pos.x * ppm, c.pos.z * ppm); ctx.lineTo(c.pos.x * ppm - Math.sin(c.yaw) * 9, c.pos.z * ppm - Math.cos(c.yaw) * 9); ctx.stroke();
    }
    ctx.restore();
    // self arrow + rim
    ctx.save(); ctx.translate(R, R); if (!rot) ctx.rotate(-me.yaw); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(R, R, R - 2, 0, 6.2832); ctx.stroke();
  }

  /* --------------------------------------------------------------- overlay */
  project(x, y, z, cam) { _v.set(x, y, z).project(cam); if (_v.z > 1 || _v.z < -1) return null; return { x: (_v.x * 0.5 + 0.5) * this.W, y: (-_v.y * 0.5 + 0.5) * this.H, d: 0 }; }

  drawOverlay(me, m) {
    const g = this.game, ctx = this.ctx, W = this.W, H = this.H, cam = g.renderer.camera, cx = W / 2, cy = H / 2, cfg = g.settings.crosshair;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!me.alive) { return; }
    // world markers
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const now = g.time;
    for (const p of g.pings) {
      if (p.until < now || p.team !== me.team) continue;
      const s = this.project(p.x, p.y + 0.6, p.z, cam); if (!s) continue; const d = Math.hypot(p.x - me.pos.x, p.z - me.pos.z);
      this.diamond(ctx, s.x, s.y, '#ffd23f'); ctx.fillStyle = '#ffd23f'; ctx.fillText(`${d.toFixed(0)}m`, s.x, s.y + 20);
    }
    for (const z of m.zones) {
      if (z.active === false) continue; const s = this.project(z.x, z.y + 3, z.z, cam); if (!s) continue;
      const col = '#' + m.zoneColor(z).toString(16).padStart(6, '0'), d = Math.hypot(z.x - me.pos.x, z.z - me.pos.z);
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(s.x, s.y, 13, 0, 6.2832); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '700 14px system-ui, sans-serif'; ctx.fillText(z.name[0], s.x, s.y + 0.5); ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = col; ctx.fillText(`${d.toFixed(0)}m`, s.x, s.y + 24);
    }
    for (const c of g.combatants) {
      if (c === me || !c.alive || (m.sandbox && c.isBot)) continue;
      const ally = !g.isEnemy(me, c), sonar = c.has('sonar');
      if (!ally && !sonar) continue;
      const d = Math.hypot(c.pos.x - me.pos.x, c.pos.z - me.pos.z); if (ally && d > 45) continue;
      const s = this.project(c.pos.x, c.pos.y + c.body.height + 0.45, c.pos.z, cam); if (!s) continue;
      const col = ally ? '#6fa8ff' : '#ffd34d'; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(s.x - 5, s.y - 5); ctx.lineTo(s.x + 5, s.y - 5); ctx.lineTo(s.x, s.y + 3); ctx.closePath(); ctx.fill();
      ctx.font = '600 11px system-ui, sans-serif'; ctx.fillStyle = col; ctx.fillText(c.name, s.x, s.y - 14);
    }
    // damage numbers
    ctx.font = '800 16px system-ui, sans-serif';
    for (const n of this.dmgNums) { const s = this.project(n.p.x, n.p.y + n.t * 0.8, n.p.z, cam); if (!s) continue; ctx.globalAlpha = 1 - n.t / 0.9; ctx.fillStyle = n.head ? '#ffd23f' : '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3; ctx.strokeText(n.v, s.x + n.dx * n.t, s.y); ctx.fillText(n.v, s.x + n.dx * n.t, s.y); }
    ctx.globalAlpha = 1;
    // damage direction arcs
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    for (const h of this.hurt) {
      if (h.x === null) continue; const dx = h.x - me.pos.x, dz = h.z - me.pos.z, th = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz) - Math.PI / 2, a = Math.max(0, 1 - h.t / 1.6);
      ctx.strokeStyle = `rgba(255,60,70,${(0.85 * a).toFixed(2)})`; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, Math.min(W, H) * 0.2, th - 0.28, th + 0.28); ctx.stroke();
    }
    // scope
    if (me.scoped) this.drawScope(ctx, W, H, me);
    // crosshair
    const fade = me.scoped ? 0 : 1 - Math.min(1, me.adsAmt * 1.6);
    if (fade > 0.02 && me.weapon && me.cookStart < 0) this.drawCrosshair(ctx, cx, cy, cfg, me, cam, fade);
    // hitmarker
    if (this.hit) {
      const k = this.hit.t / 0.28, a = 1 - k, o = 7 + k * 5, l = 8;
      ctx.strokeStyle = this.hit.kill ? `rgba(255,60,60,${a})` : this.hit.head ? `rgba(255,210,63,${a})` : `rgba(255,255,255,${a})`; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.beginPath(); ctx.moveTo(cx + sx * o, cy + sy * o); ctx.lineTo(cx + sx * (o + l), cy + sy * (o + l)); ctx.stroke(); }
    }
    // cook indicator
    if (me.cookStart >= 0) { const k = Math.min(1, (g.time - me.cookStart) / 3.4); ctx.strokeStyle = k > 0.75 ? '#ff4d4d' : '#ffd23f'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, 26, -Math.PI / 2, -Math.PI / 2 + 6.2832 * k); ctx.stroke(); }
    // breath bar for scopes
    if (me.scoped && me.breathLeft < 3) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(cx - 40, cy + H * 0.36, 80 * (me.breathLeft / 3), 3); }
  }

  diamond(ctx, x, y, col) { ctx.strokeStyle = col; ctx.fillStyle = col + '55'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y - 11); ctx.lineTo(x + 9, y); ctx.lineTo(x, y + 11); ctx.lineTo(x - 9, y); ctx.closePath(); ctx.fill(); ctx.stroke(); }

  drawCrosshair(ctx, cx, cy, c, me, cam, fade) {
    let gap = c.gap;
    if (c.dynamic) { const px = Math.tan(me.crossSpread * DEG) / Math.tan(cam.fov * DEG / 2) * (this.H / 2); gap += Math.min(60, px) + this.kick * 0.6; }
    ctx.globalAlpha = c.alpha * fade; const t = c.thickness, L = c.length;
    const draw = (fn, col, w) => { ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w; ctx.lineCap = 'butt'; fn(); };
    const shape = () => {
      if (c.style === 'cross' || c.style === 'chevron') {
        ctx.beginPath();
        if (c.style === 'cross') { ctx.moveTo(cx - gap - L, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + L, cy); ctx.moveTo(cx, cy - gap - L); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + L); }
        else { ctx.moveTo(cx - L, cy + gap + L); ctx.lineTo(cx, cy + gap); ctx.lineTo(cx + L, cy + gap + L); }
        ctx.stroke();
      } else if (c.style === 'circle') { ctx.beginPath(); ctx.arc(cx, cy, gap + L * 0.5, 0, 6.2832); ctx.stroke(); }
    };
    if (c.outline) draw(shape, 'rgba(0,0,0,0.85)', t + 2);
    draw(shape, c.color, t);
    if (c.dot || c.style === 'dot') { if (c.outline) { ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.beginPath(); ctx.arc(cx, cy, t + 1.2, 0, 6.2832); ctx.fill(); } ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.3, t * 0.7), 0, 6.2832); ctx.fill(); }
    ctx.globalAlpha = 1;
  }

  drawScope(ctx, W, H, me) {
    const r = H * 0.46, cx = W / 2, cy = H / 2;
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(cx, cy, r, 0, 6.2832, true); ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(0,0,0,0.92)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx - r * 0.12, cy); ctx.moveTo(cx + r * 0.12, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy - r * 0.12); ctx.moveTo(cx, cy + r * 0.12); ctx.lineTo(cx, cy + r); ctx.stroke();
    ctx.fillStyle = '#000'; for (let i = 1; i <= 4; i++) { const o = i * r * 0.1 + r * 0.12; for (const [x, y] of [[cx + o, cy], [cx - o, cy], [cx, cy + o], [cx, cy - o]]) ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
    if (Array.isArray(me.weapon.st.zoom)) { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`${me.scopeZoom.toFixed(1)}x`, cx + r * 0.62, cy + r * 0.68); }
  }
}
