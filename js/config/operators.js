/**
 * operators.js — 12 operator classes.
 * Passive ids are interpreted by Combatant / Player / BotAI:
 *   sprintAds, scout, heavy, regen, tech, steady, lethal2, silent, objResist, fireImmune, seeUlt, acrobat
 * Tactical ids → Combatant.useTactical(); ultimate ids → Combatant.useUltimate().
 */
export const OPERATORS = [
  {
    id: 'vanguard', name: 'Vanguard', role: 'Assault', hp: 100, armor: 50, speed: 1.0, hitbox: 1.0, visor: 0x88c0d0, accent: 0x5e81ac, pref: ['ar'],
    passive: { id: 'sprintAds', text: 'Faster ADS after sprinting' },
    tactical: { id: 'flash', name: 'M84 Flashbang', cd: 18, desc: 'Blinds and deafens.' },
    ultimate: { id: 'overdrive', name: 'Overdrive', dur: 10, desc: '+35% fire rate and reload speed for 10s.' },
  },
  {
    id: 'recon', name: 'Recon', role: 'Scout', hp: 100, armor: 25, speed: 1.0, hitbox: 0.97, visor: 0xa3be8c, accent: 0x6b8f5a, pref: ['smg', 'dmr'],
    passive: { id: 'scout', text: '+15% sprint speed, wider minimap' },
    tactical: { id: 'sonar', name: 'Sonar Pulse Dart', cd: 22, desc: 'Highlights enemies through walls.' },
    ultimate: { id: 'cloak', name: 'Phantom Cloak', dur: 8, desc: '85% optical camouflage for 8s.' },
  },
  {
    id: 'juggernaut', name: 'Juggernaut', role: 'Heavy', hp: 150, armor: 100, speed: 0.9, hitbox: 1.12, visor: 0xd08770, accent: 0x8a4b36, pref: ['lmg', 'shotgun'],
    passive: { id: 'heavy', text: '-30% explosive damage, reduced flinch' },
    tactical: { id: 'barricade', name: 'Deployable Riot Barricade', cd: 28, desc: 'Destructible steel cover.' },
    ultimate: { id: 'titan', name: 'Titan Exo-Plating', dur: 15, desc: '+125 temporary overshield.' },
  },
  {
    id: 'medic', name: 'Medic', role: 'Support', hp: 100, armor: 50, speed: 1.0, hitbox: 1.0, visor: 0xebcb8b, accent: 0xc9a85c, pref: ['smg', 'ar'],
    passive: { id: 'regen', text: 'Regenerates HP 2x faster out of combat' },
    tactical: { id: 'beacon', name: 'Biotic Healing Beacon', cd: 30, desc: 'Area heal zone.' },
    ultimate: { id: 'nanosurge', name: 'Nano-Surge', dur: 6, desc: 'Instant full heal + speed boost for nearby allies.' },
  },
  {
    id: 'engineer', name: 'Engineer', role: 'Tech', hp: 100, armor: 75, speed: 0.98, hitbox: 1.0, visor: 0xb48ead, accent: 0x7c5e82, pref: ['ar', 'smg'],
    passive: { id: 'tech', text: 'Repairs deployables, spots traps through walls' },
    tactical: { id: 'turret', name: 'Auto-Tracking Mini-Turret', cd: 35, desc: 'Suppresses lanes.' },
    ultimate: { id: 'emp', name: 'EMP Shockwave', dur: 6, desc: 'Destroys enemy deployables and scrambles HUDs.' },
  },
  {
    id: 'marksman', name: 'Marksman', role: 'Sniper', hp: 100, armor: 25, speed: 0.98, hitbox: 0.98, visor: 0xeceff4, accent: 0x9aa4b4, pref: ['sniper', 'dmr'],
    passive: { id: 'steady', text: 'Zero scope sway when crouched, faster bolt cycle' },
    tactical: { id: 'tripwire', name: 'Laser Tripwire Mine', cd: 25, desc: 'Detonates when crossed.' },
    ultimate: { id: 'railpiercer', name: 'Rail-Piercer Rounds', dur: 10, desc: 'Highlights targets and doubles wallbang power.' },
  },
  {
    id: 'breacher', name: 'Breacher', role: 'Demolition', hp: 110, armor: 50, speed: 0.98, hitbox: 1.03, visor: 0xff9e4a, accent: 0xb86a24, pref: ['shotgun', 'ar'],
    passive: { id: 'lethal2', text: 'Carries +1 extra lethal grenade' },
    tactical: { id: 'c4', name: 'Remote C4 Satchel', cd: 25, desc: 'Throw, then detonate on command (press again).' },
    ultimate: { id: 'cluster', name: 'Cluster Barrage', dur: 5, desc: 'Mini-mortar shells rain on the target area.' },
  },
  {
    id: 'shadow', name: 'Shadow', role: 'Infiltrator', hp: 100, armor: 25, speed: 1.02, hitbox: 0.96, visor: 0x7a7f9a, accent: 0x4c566a, pref: ['smg'],
    passive: { id: 'silent', text: 'Completely silent footsteps while walking and crouching' },
    tactical: { id: 'smoke', name: 'Volumetric Smoke Grenade', cd: 22, desc: 'Blocks line of sight and turrets.' },
    ultimate: { id: 'phase', name: 'Phase Blink', dur: 1, desc: 'Instant 8m directional teleport dash.' },
  },
  {
    id: 'sentinel', name: 'Sentinel', role: 'Defender', hp: 110, armor: 75, speed: 0.96, hitbox: 1.04, visor: 0x81a1c1, accent: 0x4e6c92, pref: ['ar', 'dmr'],
    passive: { id: 'objResist', text: '+25% damage resistance inside objective zones' },
    tactical: { id: 'cryo', name: 'Cryo-Stasis Trap', cd: 26, desc: 'Slows enemy movement and turn speed.' },
    ultimate: { id: 'aegis', name: 'Aegis Dome Shield', dur: 10, desc: 'Blocks incoming bullets from outside.' },
  },
  {
    id: 'pyro', name: 'Pyro', role: 'Area Denial', hp: 110, armor: 50, speed: 0.98, hitbox: 1.03, visor: 0xff6a3d, accent: 0xb53f1d, pref: ['shotgun', 'smg'],
    passive: { id: 'fireImmune', text: 'Immune to fire damage' },
    tactical: { id: 'molotov', name: 'Incendiary Molotov', cd: 24, desc: 'Creates a burning floor hazard.' },
    ultimate: { id: 'dragon', name: "Dragon's Breath", dur: 10, desc: 'Adds incendiary damage-over-time to your weapon.' },
  },
  {
    id: 'hacker', name: 'Hacker', role: 'Cyber', hp: 100, armor: 50, speed: 1.0, hitbox: 1.0, visor: 0x39ff9a, accent: 0x1f9a5e, pref: ['smg', 'ar'],
    passive: { id: 'seeUlt', text: 'Sees enemy ultimate charge % above heads' },
    tactical: { id: 'jammer', name: 'Disruptor Jammer', cd: 26, desc: 'Disables enemy minimap and radar.' },
    ultimate: { id: 'hijack', name: 'System Hijack', dur: 3, desc: 'Converts nearby enemy turrets and traps to friendly.' },
  },
  {
    id: 'striker', name: 'Striker', role: 'Mobility', hp: 100, armor: 25, speed: 1.03, hitbox: 0.98, visor: 0xff5fa2, accent: 0xb53a6c, pref: ['smg', 'ar'],
    passive: { id: 'acrobat', text: 'Double-jump and extended tactical slide' },
    tactical: { id: 'grapple', name: 'Kinetic Grappling Hook', cd: 12, desc: 'Launches you toward the surface you aim at.' },
    ultimate: { id: 'akimbo', name: 'Akimbo Frenzy', dur: 10, desc: 'Dual-wield high-fire-rate SMGs for 10s.' },
  },
];

export const OPERATOR_MAP = Object.fromEntries(OPERATORS.map((o) => [o.id, o]));
export const TEAMS = [
  { id: 0, key: 'cobalt', name: 'Cobalt', color: 0x4c8dff, css: '#4c8dff' },
  { id: 1, key: 'crimson', name: 'Crimson', color: 0xe0414b, css: '#e0414b' },
];
