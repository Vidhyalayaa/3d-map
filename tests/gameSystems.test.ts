import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_MODEL, DEFAULT_BINDINGS, DEFAULT_SETTINGS, MISSION_DEFS,
  acceptMission, characterLabel, completeMission, exploreKeyRemap,
  failMission, freshGameState, freshMission, freshProgression, keyLabel,
  levelForXp, mapToWorld, menuTransition, migrateLegacySettings,
  objectiveMet, objectiveText, pickMissionTarget, recoveryFor, remapBinding,
  resetBindings, restoreGameState, sanitizeCharacter, sanitizeSettings,
  scheduleEvent, skillLevel, skillRewardBonus, swimPaceFactor, tickEvent,
  tickMissions, titleForLevel, unlocksForLevel, waypointInfo, worldPausedFor,
  worldToMap, xpForLevel,
  type MenuState, type MissionPlace, type Observation,
} from '../src/scene/gameSystems';
import { NEPALI_CAST } from '../src/scene/nepaliCast';
import { parseSave, serializeSave, type SaveGame } from '../src/scene/damage';

const places: MissionPlace[] = [
  { name: 'Real Temple', kind: 'temple', x: 100, z: 0 },
  { name: 'Far Temple', kind: 'temple', x: 900, z: 0 },
  { name: 'Town Park', kind: 'park', x: -200, z: 50 },
  { name: 'Main Market', kind: 'market', x: 300, z: 300 },
  { name: 'Bus Park', kind: 'bus', x: 400, z: -100 },
  { name: 'District Office', kind: 'office', x: 50, z: 50 },
];
const obs = (patch: Partial<Observation> = {}): Observation => ({
  mode: 'walk', x: 0, z: 0, altitude: 0, errandsDone: 0, repairs: 0,
  given: 0, traded: 0, ownership: 'none', swimming: false,
  distanceM: 0, mapOpened: false, inventoryOpened: false, ...patch,
});

describe('Round 80 settings + remapping', () => {
  it('defaults keep pre-R80 keys and audio levels', () => {
    expect(DEFAULT_SETTINGS.bindings).toEqual(DEFAULT_BINDINGS);
    expect(DEFAULT_SETTINGS.masterVolume).toBe(1);
    expect(DEFAULT_SETTINGS.ambientVolume).toBe(0.5);
    expect(DEFAULT_SETTINGS.effectsVolume).toBe(0.5);
    expect(DEFAULT_SETTINGS.fov).toBe(65);
  });

  it('sanitizes corrupt settings field by field, bindings stay unique', () => {
    const s = sanitizeSettings({
      quality: 'banana', colorMode: 'mono', fov: 500, renderScale: 9,
      masterVolume: -2, cameraSensitivity: 'x', muted: true,
      bindings: { forward: 'KeyI', inventory: 'KeyI', back: 'Nope', left: 'KeyA' },
    });
    expect(s.quality).toBe('high');
    expect(s.colorMode).toBe('mono');
    expect(s.fov).toBe(90);
    expect(s.renderScale).toBe(1.5);
    expect(s.masterVolume).toBe(0);
    expect(s.cameraSensitivity).toBe(1);
    expect(s.muted).toBe(true);
    const codes = Object.values(s.bindings);
    expect(new Set(codes).size).toBe(codes.length);
    expect(s.bindings.forward).toBe('KeyI'); // first claim wins
    expect(s.bindings.inventory).not.toBe('KeyI');
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('junk')).toEqual(DEFAULT_SETTINGS);
  });

  it('migrates legacy quality/colour/sound preferences', () => {
    const s = migrateLegacySettings({ quality: 'low', colorMode: 'real', soundVolume: 0.8 });
    expect(s.quality).toBe('low');
    expect(s.colorMode).toBe('real');
    expect(s.ambientVolume).toBe(0.8);
    expect(s.effectsVolume).toBe(0.8);
    expect(s.masterVolume).toBe(1);
    expect(migrateLegacySettings({ quality: 'x' }).quality).toBe('high');
  });

  it('remap refuses conflicts, accepts free keys, resets', () => {
    const conflict = remapBinding(DEFAULT_SETTINGS, 'forward', 'KeyS');
    expect(conflict.ok).toBe(false);
    expect(conflict.conflict).toBe('back');
    expect(conflict.settings.bindings.forward).toBe('KeyW');
    const ok = remapBinding(DEFAULT_SETTINGS, 'forward', 'ArrowUp');
    expect(ok.ok).toBe(true);
    expect(ok.settings.bindings.forward).toBe('ArrowUp');
    expect(remapBinding(DEFAULT_SETTINGS, 'forward', 'F13').ok).toBe(false);
    expect(resetBindings(ok.settings).bindings).toEqual(DEFAULT_BINDINGS);
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Escape')).toBe('Esc');
  });

  it('explore remap translates only explore actions', () => {
    const s = sanitizeSettings({
      bindings: { ...DEFAULT_BINDINGS, forward: 'KeyU', inventory: 'KeyO', map: 'KeyL' },
    });
    const map = exploreKeyRemap(s);
    expect(map.get('KeyU')).toBe('KeyW');
    expect(map.has('KeyO')).toBe(false); // inventory is main-owned
    expect(map.has('KeyL')).toBe(false); // map is main-owned
    expect(exploreKeyRemap(DEFAULT_SETTINGS).size).toBe(0);
  });
});

describe('Round 80 character', () => {
  it('all 12 cast archetypes map to a rigged model', () => {
    expect(NEPALI_CAST).toHaveLength(12);
    for (const a of NEPALI_CAST) expect(ARCHETYPE_MODEL[a.id]).toBeTruthy();
  });
  it('sanitizes name/archetype/colours', () => {
    const c = sanitizeCharacter({ name: '  Sita  ', archetype: 'kurtaWoman', top: '#b91c2e', trousers: 'red' });
    expect(c).toEqual({ name: 'Sita', archetype: 'kurtaWoman', top: '#b91c2e', trousers: null });
    expect(characterLabel(c)).toBe('Sita');
    expect(sanitizeCharacter({ archetype: 'alien' }).archetype).toBe('hoodieYouth');
    expect(characterLabel(sanitizeCharacter(null))).toContain('hoodie');
  });
});

describe('Round 80 progression', () => {
  it('level curve, skills, unlocks, titles', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(300)).toBe(3);
    expect(skillLevel(0)).toBe(1);
    expect(skillLevel(60)).toBe(2);
    expect(skillLevel(99999)).toBe(10);
    expect(skillRewardBonus(0)).toBe(1);
    expect(skillRewardBonus(120)).toBeCloseTo(1.06);
    expect(swimPaceFactor(0)).toBe(1);
    expect(swimPaceFactor(540)).toBeCloseTo(1.18);
    expect(unlocksForLevel(1)).not.toContain('Aircraft missions');
    expect(unlocksForLevel(2)).toContain('Aircraft missions');
    expect(titleForLevel(1)).toBe('New arrival');
  });
});

describe('Round 80 missions', () => {
  it('visit target is the nearest real place of the kind', () => {
    expect(pickMissionTarget(places, 'temple', { x: 0, z: 0 })?.name).toBe('Real Temple');
    expect(pickMissionTarget(places, 'hospital', { x: 0, z: 0 })).toBeNull();
    expect(pickMissionTarget([{ name: 'x', kind: 'temple', x: 0, z: 0 }], 'temple', { x: 0, z: 0 })).toBeNull();
  });

  it('accept gates: level, tutorial order, missing place', () => {
    const g = freshGameState();
    expect(acceptMission(g.missions, 'fly-aircraft', 1, places, obs()).ok).toBe(false);
    expect(acceptMission(g.missions, 'fly-aircraft', 2, places, obs()).ok).toBe(true);
    expect(acceptMission(g.missions, 'tut-map', 1, places, obs()).ok).toBe(false);
    expect(acceptMission(g.missions, 'visit-temple', 1, [], obs()).ok).toBe(false);
    expect(acceptMission(g.missions, 'nope', 9, places, obs()).ok).toBe(false);
  });

  it('tutorial chain completes in order with rewards', () => {
    const g = freshGameState();
    const prog = freshProgression();
    expect(acceptMission(g.missions, 'tut-walk', 1, places, obs()).ok).toBe(true);
    const walk = g.missions.find((m) => m.defId === 'tut-walk')!;
    expect(completeMission(walk, obs({ distanceM: 39 }), prog)).toBeNull();
    const reward = completeMission(walk, obs({ distanceM: 40 }), prog);
    expect(reward?.xp).toBe(20);
    expect(walk.state).toBe('done');
    expect(acceptMission(g.missions, 'tut-map', 1, places, obs()).ok).toBe(true);
    const map = g.missions.find((m) => m.defId === 'tut-map')!;
    expect(completeMission(map, obs({ mapOpened: true }), prog)?.xp).toBe(20);
  });

  it('counter missions use accept-time baselines; repeatable', () => {
    const g = freshGameState();
    acceptMission(g.missions, 'delivery-run', 1, places, obs({ errandsDone: 3 }));
    const m = g.missions.find((x) => x.defId === 'delivery-run')!;
    expect(completeMission(m, obs({ errandsDone: 3 }), freshProgression())).toBeNull();
    const reward = completeMission(m, obs({ errandsDone: 4 }), freshProgression());
    expect(reward?.rs).toBe(150);
    expect(m.state).toBe('available');
    expect(m.completions).toBe(1);
  });

  it('visit/swim/fly/give/repair/own/trade objectives', () => {
    const g = freshGameState();
    acceptMission(g.missions, 'visit-temple', 1, places, obs());
    const visit = g.missions.find((m) => m.defId === 'visit-temple')!;
    expect(objectiveText(MISSION_DEFS.find((d) => d.id === 'visit-temple')!, visit))
      .toContain('Real Temple');
    expect(objectiveMet(MISSION_DEFS.find((d) => d.id === 'visit-temple')!, visit, obs({ x: 80 }))).toBe(true);
    expect(objectiveMet(MISSION_DEFS.find((d) => d.id === 'visit-temple')!, visit, obs({ x: 0 }))).toBe(false);
    const swim = freshMission('swim-mahakali'); swim.state = 'active';
    expect(objectiveMet(MISSION_DEFS.find((d) => d.id === 'swim-mahakali')!, swim, obs({ swimming: true }))).toBe(true);
    const fly = freshMission('fly-helicopter'); fly.state = 'active';
    const flyDef = MISSION_DEFS.find((d) => d.id === 'fly-helicopter')!;
    expect(objectiveMet(flyDef, fly, obs({ mode: 'helicopter', altitude: 39 }))).toBe(false);
    expect(objectiveMet(flyDef, fly, obs({ mode: 'helicopter', altitude: 40 }))).toBe(true);
    expect(objectiveMet(flyDef, fly, obs({ mode: 'jet', altitude: 90 }))).toBe(false);
  });

  it('timed mission fails on timeout and can be abandoned', () => {
    const g = freshGameState();
    acceptMission(g.missions, 'long-delivery', 3, places, obs());
    const m = g.missions.find((x) => x.defId === 'long-delivery')!;
    expect(m.timeLeftS).toBe(480);
    expect(tickMissions(g.missions, 479)).toHaveLength(0);
    expect(tickMissions(g.missions, 2)).toHaveLength(1);
    expect(m.state).toBe('failed');
    acceptMission(g.missions, 'delivery-run', 1, places, obs());
    const d = g.missions.find((x) => x.defId === 'delivery-run')!;
    expect(failMission(d)).toBe(true);
    expect(failMission(d)).toBe(false);
  });

  it('skill bonus scales rupee rewards', () => {
    const g = freshGameState();
    const prog = freshProgression();
    prog.skills.driving = 120; // level 3 -> +6%
    acceptMission(g.missions, 'delivery-run', 1, places, obs());
    const m = g.missions.find((x) => x.defId === 'delivery-run')!;
    expect(completeMission(m, obs({ errandsDone: 1 }), prog)?.rs).toBe(160);
  });
});

describe('Round 80 world events', () => {
  it('rain warning and police patrol take priority', () => {
    const rain = scheduleEvent({ hour: 10, rain: 0.8, wantedLevel: 0, seed: 1, places, player: { x: 0, z: 0 } });
    expect(rain?.kind).toBe('rain-warning');
    const police = scheduleEvent({ hour: 10, rain: 0, wantedLevel: 2, seed: 1, places, player: { x: 0, z: 0 } });
    expect(police?.kind).toBe('police-patrol');
    expect(police?.placeName).toBe('District Office');
  });
  it('busy hour / bus / gathering use real places, generic labels', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const e = scheduleEvent({ hour: 9, rain: 0, wantedLevel: 0, seed, places, player: { x: 0, z: 0 } });
      if (e) {
        seen.add(e.kind);
        expect(e.title).not.toMatch(/festival|dashain|tihar/i);
        if (e.placeName) expect(places.some((p) => p.name === e.placeName)).toBe(true);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(scheduleEvent({ hour: 3, rain: 0, wantedLevel: 0, seed: 999, places: [], player: { x: 0, z: 0 } }))
      .toBeNull();
  });
  it('event visit and expiry', () => {
    const e = scheduleEvent({ hour: 9, rain: 0, wantedLevel: 0, seed: 3, places, player: { x: 0, z: 0 } })!;
    if (e.x !== null && e.z !== null) {
      expect(tickEvent(e, 1, { x: e.x, z: e.z })).toBe('visited');
    }
    e.timeLeftS = 5;
    expect(tickEvent(e, 6, { x: 9999, z: 9999 })).toBe('expired');
  });
});

describe('Round 80 recovery + menu + map math', () => {
  it('recovery destinations, fees capped by wallet, time advance', () => {
    expect(recoveryFor('crash', 10000)).toMatchObject({ destination: 'hospital', fee: 400, hoursAdvance: 2 });
    expect(recoveryFor('explosion', 100).fee).toBe(100);
    expect(recoveryFor('arrest', 10000, 750)).toMatchObject({ destination: 'police', fee: 750, hoursAdvance: 1 });
    expect(recoveryFor('hard-landing', 0).fee).toBe(0);
  });
  it('menu machine pauses world and returns correctly', () => {
    let s: MenuState = { screen: 'none', returnTo: 'none', slotMode: 'load' };
    expect(worldPausedFor(s)).toBe(false);
    s = menuTransition(s, { type: 'open-pause' });
    expect(s.screen).toBe('pause');
    expect(worldPausedFor(s)).toBe(true);
    s = menuTransition(s, { type: 'open', screen: 'settings' });
    expect(s).toMatchObject({ screen: 'settings', returnTo: 'pause' });
    s = menuTransition(s, { type: 'back' });
    expect(s.screen).toBe('pause');
    s = menuTransition(s, { type: 'quit-to-main' });
    expect(s.screen).toBe('main');
    s = menuTransition(s, { type: 'open', screen: 'credits' });
    s = menuTransition(s, { type: 'back' });
    expect(s.screen).toBe('main');
    s = menuTransition(s, { type: 'resume' });
    expect(s.screen).toBe('none');
  });
  it('map projection round-trips; waypoint bearing is true north based', () => {
    const view = { centreX: 100, centreZ: -50, scale: 0.25, width: 720, height: 520 };
    const [px, py] = worldToMap(view, 300, 150);
    expect(mapToWorld(view, px, py)).toEqual([300, 150]);
    expect(waypointInfo({ x: 0, z: 0 }, { x: 0, z: -100 }))
      .toEqual({ distanceM: 100, bearingDeg: 0 }); // north = -Z
    expect(waypointInfo({ x: 0, z: 0 }, { x: 100, z: 0 }).bearingDeg).toBe(90);
    expect(waypointInfo({ x: 0, z: 0 }, { x: 0, z: 100 }).bearingDeg).toBe(180);
  });
});

describe('Round 80 save migration', () => {
  it('old saves without game state migrate to defaults', () => {
    const g = restoreGameState(null);
    expect(g.missions).toHaveLength(MISSION_DEFS.length);
    expect(g.trackedMissionId).toBe('tut-walk');
    expect(restoreGameState('junk').progression.xp).toBe(0);
    const oldSave: SaveGame = {
      version: 1, savedAt: 1, player: { x: 1, z: 2, yaw: 0, mode: 'walk' },
      vehicle: null, interiors: null, inventory: [], wallet: 500,
      wantedHeat: 0, hour: 12, greetings: [], errand: null,
      stats: { errandsDone: 0, repairs: 0, explosions: 0 },
    };
    const parsed = parseSave(serializeSave(oldSave));
    expect(parsed).not.toBeNull();
    expect(restoreGameState(parsed!.game).character.archetype).toBe('hoodieYouth');
  });
  it('game state round-trips and corrupt fields are bounded', () => {
    const g = freshGameState();
    g.character = { name: 'Sita', archetype: 'kurtaWoman', top: '#b91c2e', trousers: null };
    g.progression.xp = 250;
    g.progression.skills.driving = 90;
    g.stats.distanceM = 12345;
    g.waypoint = { x: 10, z: -20, name: 'Bus Park' };
    const restored = restoreGameState(JSON.parse(JSON.stringify(g)));
    expect(restored.character.name).toBe('Sita');
    expect(restored.progression.xp).toBe(250);
    expect(restored.waypoint?.name).toBe('Bus Park');
    const corrupt = restoreGameState({
      progression: { xp: -5, skills: { driving: 'x' } },
      missions: [{ defId: 'visit-temple', state: 'active', targetX: null, targetZ: null },
        { defId: 'alien', state: 'active' }],
      waypoint: { x: 1e9, z: 0, name: 'Far' },
      trackedMissionId: 'alien',
    });
    expect(corrupt.progression.xp).toBe(0);
    expect(corrupt.missions.find((m) => m.defId === 'visit-temple')?.state).toBe('available');
    expect(corrupt.waypoint?.x).toBe(30000);
    expect(corrupt.trackedMissionId).toBeNull();
  });
});

describe('Explore integration (Round 80)', () => {
  it('Escape asks for pause, uiPaused freezes keys, remap + respawn work', async () => {
    const { vi } = await import('vitest');
    const { PerspectiveCamera, Scene, Vector3 } = await import('three');
    const { Explore } = await import('../src/scene/explore');
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(),
      { querySelector: () => null, hidden: false }));
    try {
      const camera = new PerspectiveCamera();
      const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as never;
      const canvas = Object.assign(new EventTarget(),
        { setAttribute: vi.fn(), focus: vi.fn() }) as unknown as HTMLCanvasElement;
      const explore = new Explore(camera, controls, new Scene(), canvas);
      const data = {
        bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 },
        roads: [], buildings: [],
      } as never;
      const key = (code: string, type: 'keydown' | 'keyup' = 'keydown') => {
        const ev = new Event(type);
        Object.assign(ev, { code, preventDefault: () => undefined, repeat: false, shiftKey: false });
        window.dispatchEvent(ev);
      };
      explore.start('walk', data);
      explore.update(0.1);
      // Escape -> pause request, mode stays walk (no exit).
      let pauses = 0;
      explore.onPauseRequest = () => { pauses++; };
      key('Escape');
      expect(pauses).toBe(1);
      expect(explore.mode).toBe('walk');
      // While the menu is open, movement keys are ignored.
      explore.uiPaused = true;
      const before = explore.position!.clone();
      key('KeyW');
      for (let i = 0; i < 30; i++) explore.update(0); // CityScene feeds dt=0
      expect(explore.position!.distanceTo(before)).toBe(0);
      key('KeyW', 'keyup');
      explore.uiPaused = false;
      // Remapped forward (U acts as W) moves the player.
      explore.keyRemap = new Map([['KeyU', 'KeyW']]);
      const start = explore.position!.clone();
      key('KeyU');
      for (let i = 0; i < 60; i++) explore.update(1 / 60);
      key('KeyU', 'keyup');
      expect(explore.position!.distanceTo(start)).toBeGreaterThan(0.5);
      // Character archetype + recovery respawn.
      explore.setPlayerArchetype('elderTopi', 'farmer');
      expect(explore.playerArchetype).toBe('elderTopi');
      explore.respawnAt(120, -80, 'You wake up at the hospital, unhurt.');
      expect(explore.mode).toBe('walk');
      expect(explore.position!.x).toBeCloseTo(120);
      expect(explore.position!.z).toBeCloseTo(-80);
      expect(explore.status).toMatch(/wake up/);
      // Save snapshot carries the game field slot for CityScene.
      const save = explore.snapshotSave(12, []);
      expect(save.game).toBeNull();
      explore.dispose();
    } finally { vi.unstubAllGlobals(); }
  });
});
