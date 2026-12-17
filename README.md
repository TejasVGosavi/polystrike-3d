# Polystrike 3D

A procedural low-poly tactical FPS that runs entirely in the browser. Three.js (WebGL2), Canvas 2D and the Web Audio API only. Every mesh, texture, weapon rig and sound is generated in code, so there are no image, model or audio files.

## Run it

ES modules do not load from `file://`, so serve the folder over HTTP:

```
cd polystrike-3d
python3 -m http.server 8000
# open http://localhost:8000
```

Three.js 0.160.0 loads from unpkg first, then jsDelivr, then the bundled `vendor/three.module.js`, so the game also works offline.

## Controls (rebindable under Customize > Keys)

| Action | Key |
|---|---|
| Move / sprint | W A S D / Left Shift |
| Crouch / slide | C (press C while sprinting to slide) |
| Jump / mantle | Space |
| Fire / ADS | Left mouse / Right mouse |
| Scope zoom / breath hold | Mouse wheel / Shift while scoped |
| Reload / weapon slots | R / 1-5 |
| Tactical ability | T |
| Ultimate | X |
| Lean | Q / E |
| Grenade (hold to cook) | G or 4 |
| Ping | Z or middle mouse |
| Fire mode (where supported) | B |
| Night vision | N |
| Inspect | F |
| Scoreboard | Tab |
| Pause | Esc |

If the browser refuses pointer lock (for example inside an embedded frame), the game falls back to mouse movement inside the window and the arrow keys.

## What is in this build

- Modes: Team Deathmatch, Free-for-All, Domination, Hardpoint, Gun Game (18 tiers ending on the knife), Sniper and Knife, Sidearm Showdown, Firing Range. Search and Defuse is listed as coming next.
- Maps: Yard, Depot, Outpost, Neon Harbor, Cyber Grid.
- 12 operators, each with a passive, a tactical and an ultimate.
- 20 weapons (assault rifles, SMGs, snipers, DMR, shotguns, LMGs, pistols, a revolver, the Karambit, and an RPG that is Firing Range only), a five-slot gunsmith, 10 camos, a paint mixer and StatTrak counters.
- Bot AI with five difficulty tiers: vision cone, hearing, reaction delay, cover, A* pathing, objectives.
- Movement: slide, mantle, lean, acrobat double jump, bunny hop.
- Five HUD themes, four world render styles, crosshair builder, viewmodel and FOV settings, telemetry bar, minimap.
- Progression with XP levels, weapon mastery, achievements, scoreboard and MVP podium. Saved in `localStorage`, with JSON export and import.

## Not in this build yet

Maps Metro, Skyline and Bunker 09, Search and Defuse, the aim-lab flick grid and parkour range, and touch controls.

## Layout

```
index.html            boot screen, WebGL2 check, Three.js source probing
css/core.css          layout and components
css/themes.css        the five HUD themes (CSS variables on <html data-hud>)
vendor/               bundled Three.js 0.160.0
js/main.js            Game: state machine and frame loop
js/config/            weapons, attachments, operators, modes, maps, themes
js/engine/            Renderer, Physics, Ballistics, Effects, Match, ProceduralAssets
js/entities/          Player, BotAI, Combatant, Weapon, Projectile, Deployable
js/audio/             SoundEngine (procedural spatial audio)
js/ui/                LobbyUI, HUD, CustomizerUI, Progression, dom helpers
```
