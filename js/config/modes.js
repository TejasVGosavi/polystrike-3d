/** modes.js — game modes, bot difficulty tiers and match mutators. */
import { GUN_GAME_LADDER } from './weapons.js';

export const MODES = {
  tdm: { id: 'tdm', name: 'Team Deathmatch', teams: true, limits: [25, 50, 100, 150], defLimit: 50, respawn: 3, desc: 'Cobalt vs Crimson. First squad to the elimination target wins.' },
  ffa: { id: 'ffa', name: 'Free-For-All', teams: false, limits: [15, 25, 50, 75], defLimit: 25, respawn: 3, desc: 'Every operator for themselves.' },
  dom: { id: 'dom', name: 'Domination', teams: true, zones: 3, pointsToWin: 200, respawn: 4, limits: [200], defLimit: 200, desc: 'Hold Alpha, Bravo and Charlie to reach 200 sector points.' },
  hp: { id: 'hp', name: 'Hardpoint', teams: true, zones: 1, rotate: 60, pointsToWin: 200, respawn: 4, limits: [200], defLimit: 200, desc: 'One rotating zone that moves every 60 seconds.' },
  gg: { id: 'gg', name: 'Gun Game', teams: false, respawn: 0.8, ladder: GUN_GAME_LADDER, limits: [18], defLimit: 18, desc: '18 weapon tiers. Finish with the Karambit.' },
  sniper: { id: 'sniper', name: 'Sniper & Knife Only', teams: true, limits: [25, 50, 100], defLimit: 25, respawn: 3, force: { primary: ['awp', 'kar98k', 'm110'], secondary: null, melee: 'karambit' }, desc: 'Precision rifles and knives only.' },
  sidearm: { id: 'sidearm', name: 'Sidearm Showdown', teams: true, limits: [25, 50, 100], defLimit: 25, respawn: 2.5, force: { primary: null, secondary: ['glock18', 'deagle', 'usps', 'revolver'], melee: 'karambit' }, desc: 'Pistols only.' },
  range: { id: 'range', name: 'Firing Range & Aim Lab', teams: false, sandbox: true, limits: [0], defLimit: 0, respawn: 1, desc: 'Static and strafing dummies, recoil spray wall, DPS/TTK readout, flick grid, parkour.' },
  snd: { id: 'snd', name: 'Search & Defuse', disabled: true, note: 'Next round', teams: true, limits: [0], defLimit: 0, desc: 'Buy phase, Spike plant and defuse. Planned for the next build round.' },
};

export const DIFFICULTIES = [
  { id: 0, name: 'Recruit', react: 0.85, track: 70, err: 6.0, burst: [3, 6], strafe: 0.05, vision: 45, dmgMult: 0.6 },
  { id: 1, name: 'Regular', react: 0.55, track: 110, err: 3.6, burst: [4, 8], strafe: 0.25, vision: 55, dmgMult: 0.8 },
  { id: 2, name: 'Hardened', react: 0.35, track: 170, err: 2.3, burst: [5, 10], strafe: 0.45, vision: 65, dmgMult: 1.0 },
  { id: 3, name: 'Veteran', react: 0.22, track: 260, err: 1.4, burst: [6, 12], strafe: 0.65, vision: 80, dmgMult: 1.0 },
  { id: 4, name: 'Nightmare', react: 0.12, track: 420, err: 0.7, burst: [8, 16], strafe: 0.85, vision: 100, dmgMult: 1.1 },
];

export const MUTATORS = {
  gravity: [
    { id: 'normal', name: 'Standard Gravity' },
    { id: 'moon', name: 'Moon Low-Gravity (0.45x)' },
    { id: 'hyper', name: 'Hyper-Speed (1.35x movement)' },
  ],
  combat: [
    { id: 'headshots', name: 'Headshots Only' },
    { id: 'instagib', name: 'One-Shot One-Kill' },
    { id: 'vampire', name: 'Vampire (+25 HP on kill)' },
    { id: 'infinite', name: 'Infinite Ammo / No Reload' },
    { id: 'ff', name: 'Friendly Fire' },
  ],
  environment: [
    { id: 'day', name: 'Clear Daylight' },
    { id: 'sunset', name: 'Golden Hour Sunset' },
    { id: 'fog', name: 'Overcast Fog' },
    { id: 'night', name: 'Midnight Tactical (flashlights, NVG)' },
    { id: 'rain', name: 'Heavy Rain' },
    { id: 'snow', name: 'Alpine Snowfall' },
  ],
};

export const DEFAULT_MATCH = {
  mode: 'tdm', map: 'yard', bots: 11, difficulty: 2, team: 0, scoreLimit: 50,
  mutators: { gravity: 'normal', combat: [], environment: 'day' },
};
