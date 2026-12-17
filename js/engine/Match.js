/**
 * Match.js — one running match: spawns the player and bots, owns respawns, scoring and win
 * conditions for every mode (TDM, FFA, Domination, Hardpoint, Gun Game, Sniper & Knife,
 * Sidearm Showdown, Firing Range) and builds the post-match results (MVP / podium).
 */
import * as THREE from 'three';
import { MODES, DIFFICULTIES } from '../config/modes.js';
import { WEAPONS, GUN_GAME_LADDER, primaries, secondaries } from '../config/weapons.js';
import { OPERATORS, OPERATOR_MAP, TEAMS } from '../config/operators.js';
import { defaultSelection } from '../config/attachments.js';
import { DEFAULT_SKIN } from '../config/themes.js';
import { Player } from '../entities/Player.js';
import { BotAI } from '../entities/BotAI.js';

const CALLSIGNS = ['Viper', 'Ghost', 'Rook', 'Nova', 'Echo', 'Havoc', 'Raven', 'Tango', 'Blitz', 'Cipher', 'Dagger', 'Falcon', 'Gizmo', 'Hex', 'Iron', 'Jinx', 'Kilo', 'Lynx', 'Mako', 'Onyx', 'Pike', 'Quill', 'Reaper', 'Sable', 'Talon', 'Umbra', 'Volt', 'Wraith', 'Xeno', 'Yeti', 'Zephyr', 'Arrow', 'Bishop', 'Crash', 'Drift'];
const TIME_LIMIT = { tdm: 600, ffa: 600, dom: 720, hp: 720, gg: 900, sniper: 600, sidearm: 600, range: 0 };
const FFA_TEAM = 100;
const SOURCE_NAMES = { c4: 'C4', cluster: 'Cluster strike', fire: 'Fire', frag: 'Frag grenade', molotov: 'Molotov', tripwire: 'Tripwire mine', turret: 'Sentry turret', rocket: 'RPG-7', unknown: 'the environment' };
const nameOf = (id, wdef) => (wdef ? wdef.name : (SOURCE_NAMES[id] || id));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const BOT_PRIMARY_CATS = ['ar', 'ar', 'ar', 'smg', 'smg', 'lmg', 'shotgun', 'dmr', 'sniper'];

export class Match {
  constructor(game, cfg) {
    this.game = game; this.cfg = cfg; this.mode = MODES[cfg.mode] || MODES.tdm;
    this.teams = !!this.mode.teams; this.sandbox = !!this.mode.sandbox;
    this.countdown = 3.4; this.elapsed = 0; this.ended = false; this.result = null;
    this.timeLimit = TIME_LIMIT[this.mode.id] || 0; this.timeLeft = this.timeLimit;
    this.scores = [0, 0]; this.limit = cfg.scoreLimit || this.mode.defLimit;
    this.firstBlood = false; this.zones = []; this.zoneMeshes = []; this.hpIdx = 0; this.hpUntil = 0; this.hpOrder = [];
    this.tick = 0; this.rangeEvents = []; this.rangeKills = 0; this.log = [];
    this.player = null; this.bots = [];
  }

  /* ----------------------------------------------------------------- setup */
  start() {
    const g = this.game, cfg = this.cfg, prof = g.profile.profile, w = g.world;
    const myTeam = this.teams ? cfg.team : FFA_TEAM;
    const op = OPERATOR_MAP[prof.operator] || OPERATORS[0];
    const player = this.player = new Player(g, { id: 0, name: prof.name, team: myTeam, op });
    player.setLoadout(this.playerLoadout());
    for (const k in player.slots) if (player.slots[k]) player.slots[k].kills = g.profile.killsWith(player.slots[k].def.id);
    g.combatants.push(player); g.player = player;

    const diff = DIFFICULTIES[Math.max(0, Math.min(4, cfg.difficulty))];
    const names = shuffle([...CALLSIGNS]), ops = shuffle([...OPERATORS]);
    const n = this.sandbox ? 0 : cfg.bots;
    for (let i = 0; i < n; i++) {
      let team = FFA_TEAM + 1 + i;
      if (this.teams) { team = i % 2 === 0 ? 1 - myTeam : myTeam; }       // first bot is an enemy; teams end up balanced (player + bots)
      const o = ops[i % ops.length];
      const color = this.teams ? TEAMS[team].color : new THREE.Color().setHSL((i * 0.137) % 1, 0.65, 0.55).getHex();
      const b = new BotAI(g, { id: i + 1, name: names[i % names.length] + (i >= names.length ? i : ''), team, op: o, diff, color });
      b.setLoadout(this.botLoadout(o));
      this.bots.push(b); g.combatants.push(b);
    }
    if (this.sandbox) this.buildRange(diff);
    if (this.mode.zones) this.buildZones();
    for (const c of g.combatants) this.spawn(c, true);
    g.freeze = !this.sandbox; this.countdown = this.sandbox ? 0 : 3.4; g.matchActive = this.sandbox;
    g.hud.banner(this.mode.name.toUpperCase(), this.mode.desc, 2.6);
    g.sound.ui('start');
  }

  playerLoadout() {
    const p = this.game.profile, lo = p.profile.loadout, f = this.mode.force;
    let prim = lo.primary, sec = lo.secondary, mel = lo.melee;
    if (this.mode.id === 'gg') { prim = this.mode.ladder[0]; sec = null; mel = 'karambit'; }
    if (f) {
      if (f.primary === null) prim = null; else if (f.primary && !f.primary.includes(prim)) prim = f.primary[0];
      if (f.secondary === null) sec = null; else if (f.secondary && !f.secondary.includes(sec)) sec = f.secondary[0];
      if (f.melee) mel = f.melee;
    }
    const entry = (id) => id ? p.loadoutEntry(id) : null;
    const o = { primary: entry(prim), secondary: entry(sec), melee: entry(mel), special: null };
    if (this.mode.id === 'gg') { o.primary = this.ggEntry(0).primary; o.secondary = this.ggEntry(0).secondary; o.melee = { id: 'karambit', sel: defaultSelection(WEAPONS.karambit), skin: p.getSkin('karambit') }; }
    if (this.sandbox) o.special = { id: 'rpg7', sel: defaultSelection(WEAPONS.rpg7), skin: p.getSkin('rpg7') };
    return o;
  }

  ggEntry(tier) {
    const id = this.mode.ladder[Math.min(tier, this.mode.ladder.length - 1)], d = WEAPONS[id], e = { id, sel: defaultSelection(d), skin: this.game.profile.getSkin(id) };
    return { primary: d.slot === 'primary' ? e : null, secondary: d.slot === 'secondary' ? e : null, melee: d.slot === 'melee' ? e : null };
  }

  botLoadout(op) {
    const f = this.mode.force, mk = (id) => id ? { id, sel: defaultSelection(WEAPONS[id]), skin: null } : null;
    let prim, sec, mel = 'karambit';
    if (this.mode.id === 'gg') { const e = this.ggEntry(0); return { primary: e.primary, secondary: e.secondary, melee: mk('karambit'), special: null }; }
    const cats = op.pref && op.pref.length ? op.pref : BOT_PRIMARY_CATS;
    const pool = primaries().filter((w) => cats.includes(w.cat) && w.id !== 'rpg7');
    prim = (pool.length && Math.random() < 0.75 ? pick(pool) : pick(primaries().filter((w) => w.id !== 'rpg7'))).id;
    sec = pick(secondaries()).id;
    if (f) { if (f.primary === null) prim = null; else if (f.primary) prim = pick(f.primary); if (f.secondary === null) sec = null; else if (f.secondary) sec = pick(f.secondary); if (f.melee) mel = f.melee; }
    return { primary: mk(prim), secondary: mk(sec), melee: mk(mel), special: null };
  }

  buildRange(diff) {
    const g = this.game, w = g.world, sp = w.spawns[0][0] || { x: 0, z: 0 };
    const spots = [...w.spawns.ffa].filter((s) => Math.hypot(s.x - sp.x, s.z - sp.z) > 8).sort((a, b) => Math.hypot(a.x - sp.x, a.z - sp.z) - Math.hypot(b.x - sp.x, b.z - sp.z));
    const picks = [];
    const want = [0, 0.18, 0.4, 0.62, 0.8, 0.95, 1];
    for (const f of want) if (spots.length) picks.push(spots[Math.min(spots.length - 1, Math.floor(f * (spots.length - 1)))]);
    const ops = shuffle([...OPERATORS]);
    picks.forEach((s, i) => {
      const strafe = i % 2 === 1;
      const b = new BotAI(g, { id: 100 + i, name: (strafe ? 'Strafer ' : 'Dummy ') + (i + 1), team: 200 + i, op: ops[i % ops.length], diff, color: 0xffb454, aiMode: strafe ? 'strafe' : 'dummy' });
      b.setLoadout(this.botLoadout(ops[i % ops.length])); b.dummySpawn = { x: s.x, z: s.z, yaw: Math.atan2(-(sp.x - s.x), -(sp.z - s.z)) };
      this.bots.push(b); g.combatants.push(b);
    });
  }

  buildZones() {
    const g = this.game, defs = g.world.zones || [], scene = g.renderer.scene;
    const use = this.mode.id === 'hp' ? defs : defs.slice(0, this.mode.zones);
    this.zones = use.map((z, i) => ({ ...z, i, y: g.world.groundAt(z.x, z.z, 1, 0.5), owner: -1, progress: 0, contested: false, present: [0, 0] }));
    for (const z of this.zones) {
      const col = new THREE.Color(0xdddddd);
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(z.r, z.r, 7, 28, 1, true), mat); pillar.position.set(z.x, z.y + 3.5, z.z);
      const rmat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(z.r - 0.25, z.r, 48).rotateX(-Math.PI / 2), rmat); ring.position.set(z.x, z.y + 0.06, z.z);
      const fill = new THREE.Mesh(new THREE.CircleGeometry(z.r - 0.25, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.1, depthWrite: false })); fill.position.set(z.x, z.y + 0.05, z.z);
      scene.add(pillar, ring, fill);
      this.zoneMeshes.push({ pillar, ring, fill, mats: [mat, rmat, fill.material] });
    }
    if (this.mode.id === 'hp') { this.hpOrder = shuffle(this.zones.map((z) => z.i)); this.hpIdx = 0; this.hpUntil = this.mode.rotate; }
  }

  /* ----------------------------------------------------------------- spawn */
  pickSpawn(c) {
    const g = this.game, w = g.world, list = this.teams && c.team <= 1 ? w.spawns[c.team] : w.spawns.ffa;
    if (!list || !list.length) return { x: 0, z: 0, yaw: 0 };
    let best = list[0], bs = -1;
    for (const s of list) {
      let minFoe = 60, blocked = false;
      for (const o of g.combatants) {
        if (o === c || !o.alive) continue;
        const d = Math.hypot(o.pos.x - s.x, o.pos.z - s.z);
        if (d < 2.2) { blocked = true; break; }
        if (g.isEnemy(c, o) && d < minFoe) minFoe = d;
      }
      if (blocked) continue;
      const score = minFoe + Math.random() * 9;
      if (score > bs) { bs = score; best = s; }
    }
    return best;
  }
  spawn(c, first) {
    const g = this.game;
    let sp = c.dummySpawn || this.pickSpawn(c);
    if (c === this.player && this.sandbox) sp = { ...g.world.spawns[0][0], y: 0 };
    c.respawn({ x: sp.x, y: g.world.groundAt(sp.x, sp.z, 2, 0.4), z: sp.z, yaw: sp.yaw });
    if (c.dummySpawn) c.invulnUntil = 0;
    if (this.mode.id === 'gg') this.applyGunGame(c, true);
    if (c.isBot) c.thinkT = Math.random() * 0.4;
    c.respawnAt = 0;
  }

  /* ------------------------------------------------------------- gun game */
  applyGunGame(c, quiet) {
    const tier = c.ggTier || 0, e = this.ggEntry(tier), p = this.game.profile;
    const cur = c.weapon && c.weapon.def.id;
    c.setLoadout({ primary: e.primary, secondary: e.secondary, melee: e.melee || { id: 'karambit', sel: defaultSelection(WEAPONS.karambit), skin: c.isPlayer ? p.getSkin('karambit') : null }, special: null });
    if (c.isPlayer && !quiet) { c.onSwitch(); }
    if (c.isPlayer && quiet) c.refreshVM && c.vm && c.refreshVM();
  }

  /* ----------------------------------------------------------------- kills */
  onKill(victim, killer, info) {
    const g = this.game, player = this.player, melee = !!(killer && killer.weapon && killer.weapon.isMelee);
    const wid = info && info.weapon ? info.weapon : (killer && killer.weapon ? killer.weapon.def.id : 'unknown');
    const wdef = WEAPONS[wid];
    const suicide = !killer || killer === victim;
    const sameTeam = killer && killer !== victim && this.teams && killer.team === victim.team;
    victim.respawnAt = g.time + (this.sandbox ? 1.2 : this.mode.respawn);
    if (victim.isBot && victim.aiMode !== 'normal') victim.respawnAt = g.time + 1.4;
    if (!this.ended && !this.sandbox) {
      if (killer && !suicide) {
        killer.kills++; killer.streak++; killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
        killer.score += 100 + (info.head ? 50 : 0); killer.addUlt(8);
        if (killer.weapon) killer.weapon.kills++;
        if (g.mutators.has('vampire')) killer.heal(25);
        for (const a of info.assisters || []) { a.assists++; a.score += 40; }
        if (killer === player) {
          g.profile.recordKill(wid, !!info.head, melee || (wdef && wdef.cat === 'melee'), killer.streak);
          g.sound.killConfirm(killer.streak); g.hud.killBanner(victim.name, !!info.head, killer.streak);
        }
        if (!this.firstBlood) { this.firstBlood = true; killer.firstBlood = true; g.hud.toast(`FIRST BLOOD - ${killer.name}`); }
      } else if (suicide) { victim.score = Math.max(0, victim.score - 50); }
      if (victim === player) { g.profile.recordDeath(); g.hud.deathScreen(killer && !suicide ? killer : null, nameOf(wid, wdef), victim.respawnAt - g.time); }
      // mode scoring
      if (this.mode.id === 'tdm' || this.mode.id === 'sniper' || this.mode.id === 'sidearm') { if (killer && !suicide && !sameTeam) this.scores[killer.team] += 1; }
      else if (this.mode.id === 'ffa') { /* score = kills */ }
      else if (this.mode.id === 'gg' && killer && !suicide) {
        if (melee && victim.ggTier > 0) { victim.ggTier--; this.applyGunGame(victim, true); }
        killer.ggTier = (killer.ggTier || 0) + 1;
        if (killer.ggTier >= this.mode.ladder.length) { killer.ggWon = true; this.end(killer); return; }
        this.applyGunGame(killer, false);
        if (killer === player) g.hud.toast(`TIER ${killer.ggTier + 1}/${this.mode.ladder.length}: ${WEAPONS[this.mode.ladder[killer.ggTier]].name.toUpperCase()}`);
      }
    } else if (this.sandbox && killer === player && victim !== player) { this.rangeKills++; g.sound.killConfirm(1); }
    g.hud.killfeed({ killer: suicide ? null : killer, victim, weapon: nameOf(wid, wdef), head: !!info.head, wall: !!info.wall, melee });
    if (victim === player && this.sandbox) g.hud.deathScreen(null, 'practice', victim.respawnAt - g.time);
    this.checkWin();
  }

  /* ------------------------------------------------------------- win logic */
  scoreOf(team) { return this.scores[team] || 0; }
  checkWin() {
    if (this.ended || this.sandbox) return;
    const g = this.game, id = this.mode.id;
    if (id === 'ffa') { let top = null; for (const c of g.combatants) if (!top || c.kills > top.kills) top = c; if (top && top.kills >= this.limit) this.end(top); }
    else if (id === 'gg') { /* handled on kill */ }
    else for (const t of [0, 1]) if (this.scores[t] >= this.limit) this.end(t);
  }

  /** winner: team index (0/1), a combatant (FFA) or 'draw' */
  end(winner) {
    if (this.ended) return;
    const g = this.game; this.ended = true; g.matchActive = false;
    const all = g.combatants.filter((c) => c.isCombatant);
    const rows = all.map((c) => ({ c, name: c.name, team: c.team, kills: c.kills, deaths: c.deaths, assists: c.assists, score: c.score + c.obj * 25, obj: c.obj, hs: c.headshots, isPlayer: c.isPlayer, tier: c.ggTier || 0, op: c.op }))
      .sort((a, b) => b.score - a.score || b.kills - a.kills);
    let won = false, winLabel = 'DRAW', winnerRow = null;
    if (this.teams) {
      if (winner === 'draw') winLabel = 'DRAW';
      else { won = winner === this.player.team; winLabel = TEAMS[winner].name.toUpperCase() + ' WINS'; winnerRow = rows.find((r) => r.team === winner); }
    } else {
      const wc = winner && winner.isCombatant ? winner : null;
      if (wc) { won = wc === this.player; winLabel = (wc.isPlayer ? 'YOU WIN' : wc.name.toUpperCase() + ' WINS'); winnerRow = rows.find((r) => r.c === wc); }
    }
    const mvpRow = this.teams ? (winner === 'draw' ? rows[0] : rows.find((r) => r.team === winner)) : (winnerRow || rows[0]);
    const mvp = mvpRow ? mvpRow.c : null;
    const me = this.player, xp = Math.round(me.kills * 12 + me.assists * 5 + me.headshots * 4 + me.obj * 8 + (won ? 150 : 40));
    this.result = { rows, won, winLabel, mvp, xp, mode: this.mode.name, winner, ggTier: me.ggTier || 0 };
    g.profile.recordMatch({ won, mvp: mvp === me, gg: this.mode.id === 'gg' && winner === me, xp });
    g.sound.ui(won ? 'victory' : 'defeat');
    g.onMatchEnded(this.result);
  }

  /* ------------------------------------------------------------ bot goals */
  botGoal(bot) {
    const id = this.mode.id; if (!this.zones.length || this.ended) return null;
    if (id === 'hp') return this.zones[this.hpOrder[this.hpIdx]] || null;
    if (id === 'dom') {
      if (!bot.goalZone || this.game.time > bot.goalZoneUntil) {
        const open = this.zones.filter((z) => z.owner !== bot.team);
        const pool = open.length && Math.random() < 0.75 ? open : this.zones;
        bot.goalZone = pool[(bot.id + Math.floor(Math.random() * 3)) % pool.length]; bot.goalZoneUntil = this.game.time + 12 + Math.random() * 10;
      }
      return bot.goalZone;
    }
    return null;
  }

  zoneColor(z) { if (z.contested) return 0xffd23f; if (z.owner < 0) return 0xdddddd; return TEAMS[z.owner].color; }

  /* ---------------------------------------------------------------- update */
  update(dt) {
    const g = this.game;
    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown); this.countdown -= dt; const after = Math.ceil(Math.max(0, this.countdown));
      if (after !== before && after > 0) { g.sound.ui('countdown'); g.hud.countdownNumber(after); }
      if (this.countdown <= 0) { g.freeze = false; g.matchActive = true; g.hud.countdownNumber(0); g.sound.ui('zone'); }
    }
    if (!this.ended && g.matchActive) {
      this.elapsed += dt;
      if (this.timeLimit) {
        this.timeLeft = Math.max(0, this.timeLimit - this.elapsed);
        if (this.timeLeft <= 0) this.timeUp();
      }
      if (this.zones.length) this.updateZones(dt);
    }
    // respawns
    if (!this.ended) for (const c of g.combatants) {
      if (!c.alive && c.respawnAt > 0 && g.time >= c.respawnAt && (g.matchActive || this.sandbox)) { this.spawn(c); if (c === this.player) g.hud.hideDeathScreen(); }
    }
  }

  timeUp() {
    const g = this.game, id = this.mode.id;
    if (id === 'ffa') { let top = null, tie = false; for (const c of g.combatants) { if (!top || c.kills > top.kills) { top = c; tie = false; } else if (c.kills === top.kills) tie = true; } this.end(tie ? 'draw' : top); }
    else if (id === 'gg') { let top = null; for (const c of g.combatants) if (!top || (c.ggTier || 0) > (top.ggTier || 0) || ((c.ggTier || 0) === (top.ggTier || 0) && c.kills > top.kills)) top = c; this.end(top); }
    else this.end(this.scores[0] === this.scores[1] ? 'draw' : this.scores[0] > this.scores[1] ? 0 : 1);
  }

  updateZones(dt) {
    const g = this.game, id = this.mode.id, now = g.time;
    for (const c of g.combatants) c.inObjective = false;
    if (id === 'hp') {
      this.hpUntil -= dt;
      if (this.hpUntil <= 0) { this.hpIdx = (this.hpIdx + 1) % this.hpOrder.length; this.hpUntil = this.mode.rotate; g.hud.toast('HARDPOINT MOVED'); g.sound.ui('zone'); }
    }
    for (const z of this.zones) {
      const active = id === 'dom' || this.hpOrder[this.hpIdx] === z.i;
      z.active = active; z.present[0] = z.present[1] = 0;
      if (!active) continue;
      for (const c of g.combatants) {
        if (!c.alive || c.team > 1) continue;
        if (Math.hypot(c.pos.x - z.x, c.pos.z - z.z) < z.r && Math.abs(c.pos.y - z.y) < 3.5) { z.present[c.team]++; c.inObjective = true; }
      }
      const p0 = z.present[0], p1 = z.present[1];
      z.contested = p0 > 0 && p1 > 0;
      if (id === 'dom') {
        if (!z.contested && (p0 || p1)) {
          const t = p0 ? 0 : 1, n = Math.min(3, p0 || p1), tgt = t === 0 ? 1 : -1, rate = 0.22 * n * dt;
          if (z.owner !== t) { z.progress += tgt * rate; if (Math.abs(z.progress) >= 1) { z.progress = tgt; z.owner = t; this.onCapture(z, t); } }
          else z.progress = Math.max(-1, Math.min(1, z.progress + tgt * rate));
        }
        if (z.owner >= 0) { z.acc = (z.acc || 0) + dt; if (z.acc >= 2) { z.acc = 0; this.scores[z.owner] += 1; if (this.scores[z.owner] >= this.limit) this.end(z.owner); } }
      } else if (id === 'hp') {
        z.owner = p0 && !p1 ? 0 : p1 && !p0 ? 1 : -1;
        if (z.owner >= 0) { z.acc = (z.acc || 0) + dt; if (z.acc >= 1) { z.acc = 0; this.scores[z.owner] += 1; for (const c of g.combatants) if (c.inObjective && c.team === z.owner) c.obj += 0.2; if (this.scores[z.owner] >= this.limit) this.end(z.owner); } }
      }
    }
    // visuals
    this.zoneMeshes.forEach((m, i) => {
      const z = this.zones[i], vis = z.active !== false, col = this.zoneColor(z);
      m.pillar.visible = m.ring.visible = m.fill.visible = vis;
      for (const mt of m.mats) mt.color.setHex(col);
      m.mats[0].opacity = 0.1 + 0.05 * Math.sin(now * 3 + i);
    });
  }

  onCapture(z, team) {
    const g = this.game;
    for (const c of g.combatants) if (c.alive && c.team === team && c.inObjective) { c.obj += 1; c.score += 50; }
    const mine = this.player && this.player.team === team;
    g.hud.toast(`${z.name.toUpperCase()} CAPTURED - ${TEAMS[team].name.toUpperCase()}`);
    g.sound.ui(mine ? 'zone' : 'click');
  }

  /* ---------------------------------------------------------- HUD / ranges */
  hudInfo() {
    const me = this.player, id = this.mode.id;
    const info = { mode: this.mode.name, id, timeLeft: this.timeLimit ? this.timeLeft : -1, countdown: this.countdown, boards: [], objective: '' };
    if (this.teams) {
      const mine = me.team, theirs = 1 - mine;
      info.boards.push({ label: TEAMS[mine].name, color: TEAMS[mine].css, val: this.scores[mine], limit: this.limit, mine: true });
      info.boards.push({ label: TEAMS[theirs].name, color: TEAMS[theirs].css, val: this.scores[theirs], limit: this.limit });
    } else if (id === 'gg') {
      info.boards.push({ label: 'Your tier', color: '#ffd23f', val: (me.ggTier || 0) + 1, limit: this.mode.ladder.length, mine: true });
    } else if (!this.sandbox) {
      let top = null; for (const c of this.game.combatants) if (c !== me && (!top || c.kills > top.kills)) top = c;
      info.boards.push({ label: 'You', color: '#88C0D0', val: me.kills, limit: this.limit, mine: true });
      if (top) info.boards.push({ label: top.name, color: '#e0414b', val: top.kills, limit: this.limit });
    }
    if (id === 'hp') info.objective = `Zone moves in ${Math.ceil(Math.max(0, this.hpUntil))}s`;
    if (this.sandbox) info.objective = `Dummies down: ${this.rangeKills}`;
    return info;
  }

  onPlayerDealt(target, res) {
    if (!this.sandbox) return;
    this.rangeEvents.push({ t: this.game.time, dmg: res.dealt, killed: res.killed, target });
    if (this.rangeEvents.length > 120) this.rangeEvents.shift();
  }
  rangeReadout() {
    const t = this.game.time, recent = this.rangeEvents.filter((e) => t - e.t < 3);
    const dps = recent.reduce((s, e) => s + e.dmg, 0) / 3;
    const kills = this.rangeEvents.filter((e) => e.killed).slice(-1)[0];
    let ttk = null;
    if (kills) { const first = this.rangeEvents.find((e) => e.target === kills.target && kills.t - e.t < 6); ttk = first ? kills.t - first.t : null; }
    return { dps, ttk, kills: this.rangeKills };
  }

  /* --------------------------------------------------------------- cleanup */
  dispose() {
    const g = this.game, scene = g.renderer.scene;
    for (const m of this.zoneMeshes) for (const o of [m.pillar, m.ring, m.fill]) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
    this.zoneMeshes.length = 0;
    for (const b of this.bots) b.dispose();
    if (this.player) this.player.dispose();
    this.bots.length = 0; this.player = null;
  }
}
