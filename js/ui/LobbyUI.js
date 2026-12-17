/**
 * LobbyUI.js — the main menu: match setup (mode, map, bots, difficulty, mutators), operator
 * select, the armory / gunsmith (5 attachment slots + live stat bars on a rotating 3D
 * showcase) and the customization tabs.
 */
import * as THREE from 'three';
import { h, clear, chips, selectRow, slider, toggle } from './dom.js';
import { CustomizerUI } from './CustomizerUI.js';
import { MODES, DIFFICULTIES } from '../config/modes.js';
import { MAP_LIST } from '../config/maps.js';
import { OPERATORS, OPERATOR_MAP, TEAMS } from '../config/operators.js';
import { WEAPONS, WEAPON_LIST, CATEGORIES } from '../config/weapons.js';
import { ATTACHMENTS, SLOTS, SLOT_NAMES, computeStats } from '../config/attachments.js';
import { buildWeaponModel, buildCharacter, Style, disposeTree } from '../engine/ProceduralAssets.js';
import { MASTERY } from './Progression.js';

const TABS = [['play', 'PLAY'], ['operator', 'OPERATOR'], ['armory', 'ARMORY'], ['customize', 'CUSTOMIZE'], ['settings', 'SETTINGS'], ['profile', 'PROFILE']];
const css6 = (n) => '#' + n.toString(16).padStart(6, '0');
const COMBAT_MUT = [['headshots', 'Headshots only'], ['instagib', 'One-shot one-kill'], ['vampire', 'Vampire (+25 HP on kill)'], ['infinite', 'Infinite ammo'], ['ff', 'Friendly fire']];

export class LobbyUI {
  constructor(game, root) {
    this.game = game; this.root = root; this.tab = 'play'; this.sub = 'crosshair'; this.slot = 'primary'; this.cat = 'all'; this.selWeapon = null; this.rotY = 0.5; this.drag = null;
    this.sc = null; this.holder = null; this.showKind = null; this.visible = false; this.bg = 0;
    this.ac = new AbortController();
    this.cust = new CustomizerUI(game, { onPreview: (id) => this.showWeapon(id), rerender: () => this.render() });
    root.innerHTML = '';
    this.header = h('header', { class: 'lb-head' });
    this.body = h('div', { class: 'lb-body' });
    this.showEl = h('aside', { id: 'showcase', class: 'showcase' }, h('div', { class: 'show-label' }, ''), h('div', { class: 'show-hint' }, 'Drag to rotate'));
    this.main = h('main', { class: 'lb-main' }, this.body, this.showEl);
    root.append(this.header, this.main, h('footer', { class: 'lb-foot' }, 'Click inside the game to capture the mouse  -  Esc pauses  -  All meshes, textures and sounds are generated procedurally'));
    this.bindShowcase();
  }

  /* ------------------------------------------------------------- lifecycle */
  show() { this.visible = true; this.root.classList.remove('hidden'); this.render(); this.game.renderer.gl.setClearColor(0x0a0d13, 1); }
  hide() { this.visible = false; this.root.classList.add('hidden'); this.cust.dispose && this.cust.capturing && this.cust.capturing(); }
  dispose() { this.ac.abort(); this.disposeHolder(); this.cust.dispose(); }

  bindShowcase() {
    const el = this.showEl, o = { signal: this.ac.signal };
    el.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, r: this.rotY }; try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }, o);
    el.addEventListener('pointermove', (e) => { if (this.drag) this.rotY = this.drag.r + (e.clientX - this.drag.x) * 0.012; }, o);
    el.addEventListener('pointerup', () => { this.drag = null; }, o);
    el.addEventListener('pointercancel', () => { this.drag = null; }, o);
  }

  /* ----------------------------------------------------------------- frame */
  frame(dt) {
    const r = this.game.renderer;
    if (!this.sc) this.sc = r.createShowcase();
    let rect = null;
    if (this.visible && this.showKind) { rect = this.showEl.getBoundingClientRect(); if (rect.width < 8 || rect.height < 8) rect = null; }
    if (this.holder && !this.drag) this.rotY += dt * 0.35;
    if (this.holder) { this.sc.pivot.rotation.y = this.rotY; if (this.charRig) this.charRig.animate(0, dt, 0, 0); }
    r.renderShowcase(this.sc, rect, dt);
  }

  disposeHolder() {
    if (this.holder) { this.sc && this.sc.pivot.remove(this.holder); disposeTree(this.holder); this.holder = null; this.charRig = null; }
  }
  ensureSC() { if (!this.sc) this.sc = this.game.renderer.createShowcase(); }

  showWeapon(id) {
    this.ensureSC(); this.disposeHolder();
    const p = this.game.profile, def = WEAPONS[id]; if (!def) return;
    const m = buildWeaponModel(def, p.getSelection(id), p.getSkin(id)); m.setKills(p.killsWith(id));
    const holder = new THREE.Group(); holder.add(m.group); Style.apply(holder);
    const box = new THREE.Box3().setFromObject(holder), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    m.group.position.sub(c); const s = Math.min(1.6, 0.8 / Math.max(size.x, size.z, 0.3)); holder.scale.setScalar(s);
    holder.rotation.y = Math.PI / 2;
    this.sc.pivot.add(holder); this.holder = holder; this.showKind = 'weapon'; this.selWeapon = id;
    this.sc.camera.position.set(0, 0.15, 2.3); this.sc.camera.lookAt(0, 0.05, 0); this.sc.floor.position.y = -0.55;
    this.showEl.querySelector('.show-label').textContent = def.name.toUpperCase();
  }

  showOperator(id) {
    this.ensureSC(); this.disposeHolder();
    const op = OPERATOR_MAP[id] || OPERATORS[0], rig = buildCharacter(op, TEAMS[0].color, 'show' + op.id);
    const holder = new THREE.Group(); holder.add(rig.group); rig.group.position.y = -0.9; Style.apply(holder);
    this.sc.pivot.add(holder); this.holder = holder; this.charRig = rig; this.showKind = 'operator'; this.rotY = 0.4;
    this.sc.camera.position.set(0, 0.3, 4.9); this.sc.camera.lookAt(0, 0.0, 0); this.sc.floor.position.y = -0.92;
    this.showEl.querySelector('.show-label').textContent = op.name.toUpperCase() + '  -  ' + op.role.toUpperCase();
  }

  /* ---------------------------------------------------------------- render */
  render() {
    const g = this.game, p = g.profile;
    clear(this.header);
    const lp = p.levelProgress(), name = h('input', { class: 'name-input', value: p.profile.name, maxlength: 16, spellcheck: 'false' });
    name.onchange = () => { p.profile.name = (name.value.replace(/[^\w \-.]/g, '').trim() || 'Operator').slice(0, 16); name.value = p.profile.name; p.save(); };
    this.header.append(
      h('div', { class: 'logo' }, h('span', null, 'POLY'), 'STRIKE', h('em', null, '3D')),
      h('nav', { class: 'tabs' }, TABS.map(([id, label]) => h('button', { class: 'tab' + (id === this.tab ? ' on' : ''), type: 'button', onclick: () => { g.sound.ui('click'); this.tab = id; this.render(); } }, label))),
      h('div', { class: 'who' }, name, h('div', { class: 'lvl' }, h('b', null, 'LV ' + lp.level), h('div', { class: 'xpbar' }, h('i', { style: { width: (lp.frac * 100).toFixed(1) + '%' } })))));
    clear(this.body);
    const wantShow = this.tab === 'operator' || this.tab === 'armory' || (this.tab === 'customize' && this.sub === 'camo');
    this.main.classList.toggle('no-show', !wantShow); this.showEl.classList.toggle('hidden', !wantShow);
    if (!wantShow) this.showKind = null;
    const fn = { play: 'renderPlay', operator: 'renderOperator', armory: 'renderArmory', customize: 'renderCustomize', settings: 'renderSettings', profile: 'renderProfile' }[this.tab];
    this[fn](this.body);
    if (wantShow) requestAnimationFrame(() => {});
  }

  /* ------------------------------------------------------------------ PLAY */
  renderPlay(el) {
    const g = this.game, p = g.profile, m = p.profile.match, mode = MODES[m.mode];
    const modeList = h('div', { class: 'cards modes' }, Object.values(MODES).map((md) => {
      const b = h('button', { class: 'card mode' + (md.id === m.mode ? ' on' : ''), type: 'button', disabled: !!md.disabled },
        h('b', null, md.name), h('span', null, md.desc), md.disabled ? h('em', { class: 'badge' }, md.note) : null);
      b.onclick = () => {
        m.mode = md.id; if (md.limits && !md.limits.includes(m.scoreLimit)) m.scoreLimit = md.defLimit;
        if (md.sandbox) m.bots = 0; else if (m.bots === 0) m.bots = 11; p.save(); g.sound.ui('click'); this.render();
      };
      return b;
    }));
    const mapGrid = h('div', { class: 'cards maps' }, MAP_LIST.map((mp) => {
      const t = mp.theme, a = css6(t.sky[0]), b2 = css6(t.sky[1]), gr = css6(t.ground.color || 0x555555);
      const bt = h('button', { class: 'card map' + (mp.id === m.map ? ' on' : ''), type: 'button' },
        h('div', { class: 'thumb', style: { background: `linear-gradient(180deg, ${a} 0%, ${b2} 55%, ${gr} 56%, ${gr} 100%)` } }, h('i', null, mp.size)),
        h('b', null, mp.name), h('span', null, mp.desc));
      bt.onclick = () => { m.map = mp.id; p.save(); g.sound.ui('click'); this.render(); };
      return bt;
    }));
    const sandbox = !!mode.sandbox, gg = mode.id === 'gg';
    const opts = h('div', { class: 'opts' },
      sandbox ? null : slider('Bots', m.bots, 0, 23, 1, (v) => { m.bots = v; p.save(); }),
      sandbox ? h('div', { class: 'hint' }, 'Range: static and strafing dummies, DPS / TTK readout, and the RPG on slot 5.') : null,
      sandbox ? null : h('div', { class: 'optrow' }, h('span', { class: 'lbl' }, 'Bot difficulty'), chips(DIFFICULTIES.map((d) => ({ id: d.id, name: d.name })), m.difficulty, (v) => { m.difficulty = +v; p.save(); })),
      mode.teams && !sandbox ? h('div', { class: 'optrow' }, h('span', { class: 'lbl' }, 'Your team'), chips(TEAMS.map((t) => ({ id: t.id, name: t.name })), m.team, (v) => { m.team = +v; p.save(); })) : null,
      !sandbox && !gg && mode.limits && mode.limits.length > 1 ? h('div', { class: 'optrow' }, h('span', { class: 'lbl' }, mode.pointsToWin ? 'Points to win' : 'Score limit'), chips(mode.limits.map((l) => ({ id: l, name: String(l) })), m.scoreLimit, (v) => { m.scoreLimit = +v; p.save(); })) : null,
      h('div', { class: 'optrow' }, h('span', { class: 'lbl' }, 'Gravity'), chips([{ id: 'normal', name: 'Normal' }, { id: 'moon', name: 'Moon (0.4g)' }, { id: 'hyper', name: 'Hyper-speed' }], m.mutators.gravity, (v) => { m.mutators.gravity = v; p.save(); })),
      selectRow('Time / weather', m.mutators.environment, [{ id: 'day', name: 'Clear daylight' }, { id: 'sunset', name: 'Golden hour' }, { id: 'fog', name: 'Overcast fog' }, { id: 'night', name: 'Midnight (flashlight + NVG)' }, { id: 'rain', name: 'Heavy rain' }, { id: 'snow', name: 'Snowfall' }], (v) => { m.mutators.environment = v; p.save(); }),
      h('div', { class: 'sub' }, 'Combat mutators'),
      h('div', { class: 'mut-grid' }, COMBAT_MUT.map(([id, name]) => toggle(name, m.mutators.combat.includes(id), (on) => { const s = new Set(m.mutators.combat); on ? s.add(id) : s.delete(id); m.mutators.combat = [...s]; p.save(); }))));
    const lo = p.profile.loadout, op = OPERATOR_MAP[p.profile.operator];
    const summary = h('div', { class: 'summary' },
      h('div', null, h('span', null, 'Operator'), h('b', null, op.name), h('button', { class: 'link', onclick: () => { this.tab = 'operator'; this.render(); } }, 'change')),
      h('div', null, h('span', null, 'Loadout'), h('b', null, [lo.primary, lo.secondary, lo.melee].map((id) => WEAPONS[id].name).join('  /  ')), h('button', { class: 'link', onclick: () => { this.tab = 'armory'; this.render(); } }, 'edit')),
      mode.force ? h('div', { class: 'hint' }, `${mode.name} overrides your loadout with its allowed weapons.`) : null,
      gg ? h('div', { class: 'hint' }, 'Gun Game cycles an 18-tier ladder; a knife kill demotes your victim.') : null);
    const start = h('button', { class: 'btn big start', type: 'button', onclick: () => { g.sound.resume(); g.startMatch(); } }, mode.sandbox ? 'ENTER RANGE' : 'START MATCH');
    el.append(h('div', { class: 'play-grid' },
      h('section', { class: 'col' }, h('h3', null, 'Game mode'), modeList),
      h('section', { class: 'col' }, h('h3', null, 'Map'), mapGrid),
      h('section', { class: 'col' }, h('h3', null, 'Match setup'), opts, summary, start)));
  }

  /* -------------------------------------------------------------- OPERATOR */
  renderOperator(el) {
    const p = this.game.profile, cur = p.profile.operator;
    const bar = (v, max) => h('i', { class: 'pip' }, h('u', { style: { width: Math.min(100, v / max * 100) + '%' } }));
    const card = (op) => {
      const b = h('button', { class: 'card op' + (op.id === cur ? ' on' : ''), type: 'button' },
        h('div', { class: 'op-head' }, h('b', null, op.name), h('span', { class: 'role' }, op.role), h('span', { class: 'dot', style: { background: css6(op.accent) } })),
        h('div', { class: 'op-stats' }, h('label', null, 'HP', bar(op.hp, 180)), h('label', null, 'Armor', bar(op.armor, 100)), h('label', null, 'Speed', bar(op.speed - 0.6, 0.6))),
        h('div', { class: 'op-ab' }, h('p', null, h('em', null, 'Passive'), ' ', op.passive.text), h('p', null, h('em', null, 'Tactical (T)'), ' ', op.tactical.name, ' - ', op.tactical.desc), h('p', null, h('em', null, 'Ultimate (X)'), ' ', op.ultimate.name, ' - ', op.ultimate.desc)));
      b.onclick = () => { p.setOperator(op.id); this.game.sound.ui('click'); this.showOperator(op.id); this.render(); };
      return b;
    };
    el.append(h('div', { class: 'cards ops' }, OPERATORS.map(card)));
    this.showOperator(cur);
  }

  /* ----------------------------------------------------------------- ARMORY */
  renderArmory(el) {
    const p = this.game.profile, slot = this.slot, lo = p.profile.loadout;
    const cats = slot === 'melee' ? [] : CATEGORIES.filter((c) => WEAPON_LIST.some((w) => w.slot === slot && w.cat === c.id));
    const list = WEAPON_LIST.filter((w) => w.slot === slot && (this.cat === 'all' || w.cat === this.cat));
    const slotChips = chips([{ id: 'primary', name: 'Primary' }, { id: 'secondary', name: 'Secondary' }, { id: 'melee', name: 'Melee' }], slot, (v) => { this.slot = v; this.cat = 'all'; this.selWeapon = lo[v]; this.render(); });
    const catChips = cats.length ? chips([{ id: 'all', name: 'All' }, ...cats.map((c) => ({ id: c.id, name: c.name }))], this.cat, (v) => { this.cat = v; this.render(); }) : null;
    const equipped = lo[slot];
    if (!this.selWeapon || WEAPONS[this.selWeapon].slot !== slot) this.selWeapon = equipped;
    const grid = h('div', { class: 'cards weapons' }, list.map((w) => {
      const tier = p.mastery(w.id);
      const b = h('button', { class: 'card wpn' + (w.id === this.selWeapon ? ' on' : '') + (w.id === equipped ? ' eq' : ''), type: 'button' },
        h('b', null, w.name), h('span', null, w.desc || ''), h('div', { class: 'pips' }, MASTERY.map((_, i) => h('i', { class: i < tier ? 'f' : '' }))), w.id === equipped ? h('em', { class: 'badge' }, 'EQUIPPED') : null);
      b.onclick = () => { this.selWeapon = w.id; p.setLoadoutSlot(slot, w.id); this.game.sound.ui('click'); this.render(); };
      return b;
    }));
    const def = WEAPONS[this.selWeapon], detail = h('div', { class: 'detail' });
    if (def) {
      const sel = p.getSelection(def.id), st = computeStats(def, sel);
      detail.append(h('h3', null, def.name), h('p', { class: 'hint' }, `${def.desc || ''}  Kills: ${p.killsWith(def.id)}  -  Mastery ${p.mastery(def.id)}/5`));
      if (st.bars) {
        const bars = h('div', { class: 'bars' });
        const paint = (s) => { clear(bars); for (const [k, v] of Object.entries(s.bars)) bars.append(h('div', { class: 'barrow' }, h('span', null, k), h('div', { class: 'bar' }, h('i', { style: { width: v + '%' } })), h('b', null, v))); };
        paint(st); detail.append(bars);
        const sl = h('div', { class: 'slots' });
        for (const s of SLOTS) {
          const opts = Object.entries(ATTACHMENTS[s]).map(([id, a]) => ({ id, name: a.name }));
          const desc = h('div', { class: 'hint' }, (ATTACHMENTS[s][sel[s]] || {}).desc || '');
          sl.append(h('div', { class: 'slot' }, selectRow(SLOT_NAMES[s], sel[s], opts, (v) => { sel[s] = v; p.setSelection(def.id, sel); desc.textContent = (ATTACHMENTS[s][v] || {}).desc || ''; paint(computeStats(def, p.getSelection(def.id))); this.showWeapon(def.id); }), desc));
        }
        detail.append(sl);
      } else detail.append(h('div', { class: 'hint' }, 'This weapon has no attachment slots.'));
      detail.append(h('div', { class: 'hint' }, 'Camo, paint and StatTrak are in CUSTOMIZE.'));
    }
    el.append(h('div', { class: 'armory' }, h('div', { class: 'arm-top' }, slotChips, catChips), h('div', { class: 'arm-body' }, grid, detail)));
    if (def) this.showWeapon(def.id);
  }

  /* ------------------------------------------------------------- CUSTOMIZE */
  renderCustomize(el) {
    const subs = [['crosshair', 'Crosshair'], ['viewmodel', 'Viewmodel & FOV'], ['camo', 'Camo & paint'], ['keys', 'Key bindings']];
    el.append(chips(subs.map(([id, name]) => ({ id, name })), this.sub, (v) => { this.sub = v; this.render(); }, 'subtabs'));
    const panel = this.cust.build(this.sub); el.append(h('div', { class: 'panel' }, panel));
    if (this.sub === 'camo') this.showWeapon(this.cust.skinWeapon || this.game.profile.profile.loadout.primary);
  }
  renderSettings(el) { el.append(h('div', { class: 'two' }, h('div', { class: 'panel' }, h('h3', null, 'Video & HUD'), this.cust.build('video')), h('div', { class: 'panel' }, h('h3', null, 'Audio'), this.cust.build('audio')))); }
  renderProfile(el) { el.append(h('div', { class: 'panel wide' }, h('h3', null, 'Operator profile'), this.cust.build('data'))); }
}
