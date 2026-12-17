/**
 * CustomizerUI.js — settings panels shared by the lobby and the pause menu:
 * crosshair builder (live preview + share code), viewmodel / FOV / sensitivity, weapon camo +
 * paint studio, key bindings, video / audio / HUD options and profile import / export.
 */
import { h, clear, slider, toggle, selectRow, colorRow, chips, prettyKey } from './dom.js';
import { HUD_THEMES, WORLD_STYLES, CAMOS, seededRng } from '../config/themes.js';
import { WEAPONS } from '../config/weapons.js';
import { DEFAULT_KEYS, KEY_LABELS } from '../entities/Player.js';
import { encodeCrosshair, decodeCrosshair, DEFAULT_SETTINGS, ACHIEVEMENTS, sanitizeSettings } from './Progression.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

export class CustomizerUI {
  /** opts.onPreview(weaponId) — lobby-only hook that shows the weapon in the 3D showcase. */
  constructor(game, opts = {}) {
    this.game = game; this.opts = opts; this.ac = new AbortController(); this.capturing = null; this.skinWeapon = null;
  }
  get settings() { return this.game.settings; }
  get profile() { return this.game.profile; }
  changed(live = true) { this.profile.save(); if (live) this.game.applySettings(); }

  build(section) {
    switch (section) {
      case 'crosshair': return this.crosshair();
      case 'viewmodel': return this.viewmodel();
      case 'camo': return this.camo();
      case 'keys': return this.keys();
      case 'video': return this.video();
      case 'audio': return this.audio();
      case 'data': return this.data();
      default: return h('div');
    }
  }

  /* ------------------------------------------------------------ crosshair */
  crosshair(root) {
    const c = this.settings.crosshair; root = root || h('div', { class: 'panel-body xh' }); clear(root);
    const cv = h('canvas', { width: 220, height: 160, class: 'xh-preview' });
    const draw = () => {
      const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, cx = W / 2, cy = H / 2;
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#2b3442'); g.addColorStop(1, '#4a5668'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; for (let x = 0; x < W; x += 20) ctx.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 20) ctx.fillRect(0, y, W, 1);
      const L = c.length, gap = c.gap, t = c.thickness; ctx.globalAlpha = c.alpha;
      const shape = () => {
        ctx.beginPath();
        if (c.style === 'cross') { ctx.moveTo(cx - gap - L, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + L, cy); ctx.moveTo(cx, cy - gap - L); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + L); }
        else if (c.style === 'chevron') { ctx.moveTo(cx - L, cy + gap + L); ctx.lineTo(cx, cy + gap); ctx.lineTo(cx + L, cy + gap + L); }
        else if (c.style === 'circle') ctx.arc(cx, cy, gap + L * 0.5, 0, 6.2832);
        ctx.stroke();
      };
      ctx.lineCap = 'butt';
      if (c.outline) { ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = t + 2; shape(); }
      ctx.strokeStyle = c.color; ctx.lineWidth = t; shape();
      if (c.dot || c.style === 'dot') { if (c.outline) { ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.beginPath(); ctx.arc(cx, cy, t + 1.2, 0, 6.2832); ctx.fill(); } ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(cx, cy, Math.max(1.3, t * 0.7), 0, 6.2832); ctx.fill(); }
      ctx.globalAlpha = 1;
    };
    const set = (k) => (v) => { c[k] = v; draw(); this.changed(false); };
    const code = h('input', { type: 'text', class: 'xh-code', placeholder: 'Paste a PS1- crosshair code', spellcheck: 'false' });
    code.value = encodeCrosshair(c);
    const note = h('div', { class: 'hint' }, 'Dynamic crosshair widens with movement and recoil. Color follows your choice, not the HUD theme.');
    const sync = () => { code.value = encodeCrosshair(c); };
    const rebuild = () => this.crosshair(root);
    root.append(
      h('div', { class: 'xh-top' }, cv, h('div', { class: 'xh-col' },
        chips([{ id: 'cross', name: 'Cross' }, { id: 'circle', name: 'Circle' }, { id: 'dot', name: 'Dot' }, { id: 'chevron', name: 'Chevron' }], c.style, (v) => { c.style = v; draw(); this.changed(false); sync(); }),
        colorRow('Color', c.color, (v) => { c.color = v; draw(); this.changed(false); sync(); }))),
      slider('Length', c.length, 0, 30, 1, (v) => { set('length')(v); sync(); }),
      slider('Thickness', c.thickness, 1, 8, 1, (v) => { set('thickness')(v); sync(); }),
      slider('Center gap', c.gap, 0, 24, 1, (v) => { set('gap')(v); sync(); }),
      slider('Opacity', c.alpha, 0.1, 1, 0.05, (v) => { set('alpha')(v); sync(); }, (v) => Math.round(v * 100) + '%'),
      toggle('Center dot', c.dot, (v) => { set('dot')(v); sync(); }), toggle('Outline', c.outline, (v) => { set('outline')(v); sync(); }), toggle('Dynamic spread', c.dynamic, (v) => { set('dynamic')(v); sync(); }),
      h('div', { class: 'row code-row' }, code,
        h('button', { class: 'btn small', onclick: () => { const d = decodeCrosshair(code.value); if (!d) { this.game.toast('That is not a valid crosshair code.'); return; } Object.assign(c, d); this.changed(false); rebuild(); this.game.toast('Crosshair imported.'); } }, 'Import'),
        h('button', { class: 'btn small', onclick: () => { code.select(); try { navigator.clipboard.writeText(code.value); this.game.toast('Crosshair code copied.'); } catch (e) { this.game.toast('Select the code and copy it manually.'); } } }, 'Copy')),
      note);
    draw();
    return root;
  }

  /* ------------------------------------------------------------ viewmodel */
  viewmodel() {
    const s = this.settings, v = s.viewmodel;
    return h('div', { class: 'panel-body' },
      slider('Field of view (horizontal)', s.fov, 75, 120, 1, (x) => { s.fov = x; this.changed(); }, (x) => x + '°'),
      slider('Mouse sensitivity', s.sens, 0.1, 5, 0.05, (x) => { s.sens = x; this.changed(); }, (x) => x.toFixed(2)),
      h('div', { class: 'sub' }, 'Viewmodel'),
      slider('Offset X', v.x, -0.3, 0.3, 0.01, (x) => { v.x = x; this.changed(); }, (x) => x.toFixed(2)),
      slider('Offset Y', v.y, -0.3, 0.3, 0.01, (x) => { v.y = x; this.changed(); }, (x) => x.toFixed(2)),
      slider('Offset Z', v.z, -0.3, 0.3, 0.01, (x) => { v.z = x; this.changed(); }, (x) => x.toFixed(2)),
      slider('Weapon bob', v.bob, 0, 2, 0.05, (x) => { v.bob = x; this.changed(); }, (x) => Math.round(x * 100) + '%'),
      toggle('Left-handed viewmodel', v.leftHanded, (x) => { v.leftHanded = x; this.changed(); }),
      h('button', { class: 'btn small', onclick: () => { Object.assign(v, DEFAULT_SETTINGS.viewmodel); s.fov = DEFAULT_SETTINGS.fov; this.changed(); this.game.toast('Viewmodel reset.'); this.opts.rerender && this.opts.rerender(); } }, 'Reset viewmodel'));
  }

  /* ------------------------------------------------------- camo / paint */
  camo(root) {
    const p = this.profile, lo = p.profile.loadout, ids = [lo.primary, lo.secondary, lo.melee].filter((id) => id && WEAPONS[id] && WEAPONS[id].cat !== 'rpg');
    if (!this.skinWeapon || !ids.includes(this.skinWeapon)) this.skinWeapon = ids[0];
    const id = this.skinWeapon, skin = p.getSkin(id); root = root || h('div', { class: 'panel-body' }); clear(root);
    const save = () => { p.setSkin(id, skin); this.opts.onPreview && this.opts.onPreview(id); };
    const swatches = h('div', { class: 'camo-grid' });
    const mk = (camo) => {
      const cv = h('canvas', { width: 72, height: 72 }), x = cv.getContext('2d');
      if (camo) { try { camo.draw(x, 72, camo.pal, seededRng(camo.id.length * 4099 + 17)); } catch (e) { x.fillStyle = '#556'; x.fillRect(0, 0, 72, 72); } } else { x.fillStyle = '#2d3139'; x.fillRect(0, 0, 72, 72); x.strokeStyle = '#88c0d0'; x.beginPath(); x.moveTo(8, 64); x.lineTo(64, 8); x.stroke(); }
      const b = h('button', { class: 'camo' + ((camo ? camo.id : 'none') === skin.camo ? ' on' : ''), type: 'button', title: camo ? camo.name : 'No camo' }, cv, h('span', null, camo ? camo.name.replace(/ Camo$/, '') : 'None'));
      b.onclick = () => { skin.camo = camo ? camo.id : 'none'; skin.usePaint = false; save(); for (const s of swatches.children) s.classList.remove('on'); b.classList.add('on'); paintToggle.querySelector('input').checked = false; };
      return b;
    };
    swatches.append(mk(null), ...CAMOS.map(mk));
    const paintToggle = toggle('Use custom paint (overrides camo)', skin.usePaint, (v) => { skin.usePaint = v; save(); });
    const pt = skin.paint;
    root.append(
      selectRow('Weapon', id, ids.map((w) => ({ id: w, name: WEAPONS[w].name })), (v) => { this.skinWeapon = v; this.opts.onPreview && this.opts.onPreview(v); this.camo(root); }),
      h('div', { class: 'sub' }, 'Camouflage'), swatches,
      h('div', { class: 'sub' }, 'Paint mixer'), paintToggle,
      colorRow('Primary', pt.primary, (v) => { pt.primary = v; skin.usePaint = true; paintToggle.querySelector('input').checked = true; save(); }),
      colorRow('Secondary', pt.secondary, (v) => { pt.secondary = v; skin.usePaint = true; paintToggle.querySelector('input').checked = true; save(); }),
      colorRow('Accent', pt.accent, (v) => { pt.accent = v; skin.usePaint = true; paintToggle.querySelector('input').checked = true; save(); }),
      slider('Metallic', pt.metallic, 0, 1, 0.05, (v) => { pt.metallic = v; save(); }, (v) => Math.round(v * 100) + '%'),
      slider('Roughness', pt.roughness, 0, 1, 0.05, (v) => { pt.roughness = v; save(); }, (v) => Math.round(v * 100) + '%'),
      toggle('StatTrak kill counter', skin.statTrak, (v) => { skin.statTrak = v; save(); }),
      h('div', { class: 'hint' }, `Kills with this weapon: ${p.killsWith(id)}. Mastery tier ${p.mastery(id)}/5.`));
    return root;
  }

  /* ------------------------------------------------------------- key binds */
  keys() {
    const s = this.settings, root = h('div', { class: 'panel-body keys' });
    const cur = () => ({ ...DEFAULT_KEYS, ...s.keybinds });
    const render = () => {
      clear(root); const kb = cur();
      root.append(h('div', { class: 'hint' }, 'Click a binding, then press the new key. Backspace unbinds, Esc cancels. Mouse: Left fire, Right aim, Middle ping, Wheel switch weapon / scope zoom.'));
      const grid = h('div', { class: 'key-grid' });
      for (const [a, label] of Object.entries(KEY_LABELS)) {
        const b = h('button', { class: 'keybtn', type: 'button' }, prettyKey(kb[a]));
        b.onclick = () => this.capture(a, b, render);
        grid.append(h('div', { class: 'keyrow' }, h('span', { class: 'lbl' }, label), b));
      }
      root.append(grid, h('button', { class: 'btn small', onclick: () => { s.keybinds = {}; this.changed(); render(); } }, 'Reset all to defaults'));
    };
    render();
    return root;
  }

  capture(action, btn, done) {
    if (this.capturing) this.capturing();
    btn.textContent = 'Press a key…'; btn.classList.add('listening');
    const ac = new AbortController();
    const stop = () => { ac.abort(); this.capturing = null; };
    this.capturing = stop;
    window.addEventListener('keydown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === 'Escape') { stop(); done(); return; }
      const s = this.settings, kb = { ...DEFAULT_KEYS, ...s.keybinds };
      if (e.code === 'Backspace' || e.code === 'Delete') s.keybinds[action] = '';
      else { for (const k of Object.keys(kb)) if (k !== action && kb[k] === e.code) s.keybinds[k] = ''; s.keybinds[action] = e.code; }
      stop(); this.changed(); done();
    }, { capture: true, signal: ac.signal });
  }

  /* --------------------------------------------------------- video / audio */
  video() {
    const s = this.settings;
    return h('div', { class: 'panel-body' },
      selectRow('HUD theme', s.hudTheme, HUD_THEMES, (v) => { s.hudTheme = v; this.changed(); }),
      selectRow('World render style', s.worldStyle, WORLD_STYLES, (v) => { s.worldStyle = v; this.changed(); }),
      selectRow('Shadow quality', String(s.shadows), [{ id: '0', name: 'Off' }, { id: '1', name: 'Low' }, { id: '2', name: 'High' }], (v) => { s.shadows = parseInt(v, 10); this.changed(); }),
      toggle('Rotating minimap', s.hud.rotatingMinimap, (v) => { s.hud.rotatingMinimap = v; this.changed(); }),
      toggle('Floating damage numbers', s.hud.damageNumbers, (v) => { s.hud.damageNumbers = v; this.changed(); }),
      toggle('Telemetry bar (FPS / ping / speed)', s.hud.telemetry, (v) => { s.hud.telemetry = v; this.changed(); }));
  }
  audio() {
    const s = this.settings;
    return h('div', { class: 'panel-body' },
      slider('Master volume', s.audio.master, 0, 1, 0.05, (v) => { s.audio.master = v; this.changed(); }, (v) => Math.round(v * 100) + '%'),
      slider('Effects volume', s.audio.sfx, 0, 1, 0.05, (v) => { s.audio.sfx = v; this.changed(); }, (v) => Math.round(v * 100) + '%'),
      h('button', { class: 'btn small', onclick: () => { this.game.sound.resume(); this.game.sound.gunshot(WEAPONS.m4a1, { local: true }); } }, 'Test sound'));
  }

  /* ------------------------------------------------------------------ data */
  data() {
    const p = this.profile, pr = p.profile, root = h('div', { class: 'panel-body' });
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'hidden' });
    file.onchange = () => {
      const f = file.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => { const res = p.importJSON(String(r.result)); if (res.ok) { this.game.applySettings(); this.game.toast('Profile imported.'); this.opts.rerender && this.opts.rerender(); } else this.game.toast(res.error); };
      r.readAsText(f); file.value = '';
    };
    const box = h('textarea', { class: 'backup', rows: 5, spellcheck: false, placeholder: 'Backup text appears here after Export. Paste a backup here and press Import text to restore it.' });
    const resetBtn = h('button', { class: 'btn danger' }, 'Reset progress');
    let armed = 0;
    resetBtn.onclick = () => {
      if (!armed) { armed = setTimeout(() => { armed = 0; resetBtn.textContent = 'Reset progress'; }, 3500); resetBtn.textContent = 'Click again to erase everything'; return; }
      clearTimeout(armed); armed = 0; p.reset(); this.game.applySettings(); this.opts.rerender && this.opts.rerender();
    };
    const t = pr.totals, acc = t.shots ? Math.round(t.hits / t.shots * 100) : 0;
    root.append(
      h('div', { class: 'stat-grid' }, ...[['Level', pr.level], ['Matches', t.matches], ['Wins', t.wins], ['Eliminations', t.kills], ['Deaths', t.deaths], ['K/D', t.deaths ? (t.kills / t.deaths).toFixed(2) : t.kills], ['Headshots', t.headshots], ['Accuracy', acc + '%'], ['Best streak', t.bestStreak]].map(([k, v]) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, k)))),
      h('div', { class: 'sub' }, 'Achievements'),
      h('div', { class: 'ach' }, ACHIEVEMENTS.map((a) => h('div', { class: 'ach-item' + (pr.achievements[a.id] ? ' got' : '') }, h('b', null, a.name), h('span', null, a.desc)))),
      h('div', { class: 'sub' }, 'Profile data'),
      h('div', { class: 'row btns' },
        h('button', { class: 'btn', onclick: () => {
          try { const blob = new Blob([p.exportJSON()], { type: 'application/json' }), a = h('a', { href: URL.createObjectURL(blob), download: 'polystrike-profile.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); } catch (e) { /* downloads can be blocked in embedded viewers */ }
          box.value = p.exportJSON(); box.select(); this.game.toast('Backup text is in the box below - copy it, or use the file that was saved.');
        } }, 'Export profile (JSON)'),
        h('button', { class: 'btn', onclick: () => file.click() }, 'Import profile file'), file,
        resetBtn),
      box,
      h('div', { class: 'row btns' },
        h('button', { class: 'btn small', onclick: () => { box.select(); try { navigator.clipboard.writeText(box.value); this.game.toast('Backup copied.'); } catch (e) { this.game.toast('Select the text and copy it manually.'); } } }, 'Copy text'),
        h('button', { class: 'btn small', onclick: () => { const res = p.importJSON(box.value); if (res.ok) { this.game.applySettings(); this.game.toast('Profile imported.'); this.opts.rerender && this.opts.rerender(); } else this.game.toast(res.error || 'That is not a Polystrike backup.'); } }, 'Import text')),
      h('div', { class: 'hint' }, 'Your profile is stored in this browser (localStorage). Export a backup to move it between devices.'));
    return root;
  }

  dispose() { if (this.capturing) this.capturing(); this.ac.abort(); }
}
