/**
 * ROUND 80 — complete game systems (Master Directive §15).
 *
 * Pure logic, no THREE/DOM state: settings + input remapping,
 * character profile, missions/objectives, world events,
 * progression/skills/stats, game-over recovery rules, menu
 * state machine, map projection math and save migration.
 * main.ts owns the DOM; explore.ts/CityScene.ts own the world.
 * Everything here is deterministic and unit-tested.
 *
 * Ground truth: mission/event targets are only ever real named
 * places passed in by the caller from the map data. This module
 * invents no business, person, festival or place name. Rewards,
 * fees and XP are gameplay values, recorded as such.
 */

import { NEPALI_CAST, type NepaliArchetypeId } from './nepaliCast';
import { CHARACTER_MODELS, type CharacterModel } from './characterModels';
import type { QualityPreset } from './qualityPresets';
import type { ColorMode } from './colorMode';

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

// ---------- Settings + input remapping ----------

/** Remappable actions. Defaults are the pre-R80 hardcoded keys. */
export type InputAction =
  | 'forward' | 'back' | 'left' | 'right'
  | 'interact' | 'vehicle' | 'engine' | 'camera'
  | 'errand' | 'inventory' | 'map' | 'missions' | 'pause';

export const INPUT_ACTIONS: readonly { id: InputAction; label: string }[] = [
  { id: 'forward', label: 'Move / throttle forward' },
  { id: 'back', label: 'Move / brake backward' },
  { id: 'left', label: 'Move / steer left' },
  { id: 'right', label: 'Move / steer right' },
  { id: 'interact', label: 'Interact / greet (hold: search)' },
  { id: 'vehicle', label: 'Get in / out of vehicle' },
  { id: 'engine', label: 'Engine start / stop' },
  { id: 'camera', label: 'Camera view' },
  { id: 'errand', label: 'Errand (delivery / taxi)' },
  { id: 'inventory', label: 'Inventory & save' },
  { id: 'map', label: 'Full-screen map' },
  { id: 'missions', label: 'Missions journal' },
  { id: 'pause', label: 'Pause menu' },
];

export const DEFAULT_BINDINGS: Record<InputAction, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  interact: 'KeyE', vehicle: 'KeyF', engine: 'KeyG', camera: 'KeyC',
  errand: 'KeyT', inventory: 'KeyI', map: 'KeyN', missions: 'F2',
  pause: 'Escape',
};

/** Canonical explore.ts code each action translates to. Actions
 *  handled in main.ts (inventory/map/missions/pause) map to
 *  themselves and are never forwarded into explore. */
export const ACTION_CANONICAL: Record<InputAction, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  interact: 'KeyE', vehicle: 'KeyF', engine: 'KeyG', camera: 'KeyC',
  errand: 'KeyT', inventory: 'KeyI', map: 'KeyN', missions: 'F2',
  pause: 'Escape',
};

export interface GameSettings {
  quality: QualityPreset;
  colorMode: ColorMode;
  /** Walk/base field of view, degrees. */
  fov: number;
  /** Render-resolution multiplier on top of the quality preset. */
  renderScale: number;
  shadows: boolean;
  /** Audio: effective = master × channel; defaults keep the
   *  pre-R80 ambient/effects levels exactly (master 1). There is
   *  no music system in the world, so no music slider is faked. */
  masterVolume: number;
  effectsVolume: number;
  ambientVolume: number;
  muted: boolean;
  cameraSensitivity: number;
  invertY: boolean;
  hudVisible: boolean;
  /** Subtitle/prompt text scale (explore status + help lines). */
  promptScale: number;
  minimapRotating: boolean;
  bindings: Record<InputAction, string>;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'high', colorMode: 'color', fov: 65, renderScale: 1,
  shadows: true, masterVolume: 1, effectsVolume: 0.5,
  ambientVolume: 0.5, muted: false, cameraSensitivity: 1,
  invertY: false, hudVisible: true, promptScale: 1,
  minimapRotating: false, bindings: { ...DEFAULT_BINDINGS },
};

const QUALITIES: QualityPreset[] = ['low', 'medium', 'high', 'ultra', 'auto'];
const COLOR_MODES: ColorMode[] = ['color', 'mono', 'real'];
const CODE_RE = /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])|Arrow(Up|Down|Left|Right)|Space|Escape|Enter|Tab|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Minus|Equal|Backquote)$/;

export function isBindableCode(code: string): boolean {
  return CODE_RE.test(code);
}

/** Validate persisted settings; anything unusable falls back to
 *  defaults field by field. Duplicate bindings in a corrupt save
 *  resolve to the first action keeping the key, later actions
 *  revert to their default (or stay unbound-safe). */
export function sanitizeSettings(raw: unknown): GameSettings {
  const s: GameSettings = { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_BINDINGS } };
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Partial<GameSettings>;
  if (r.quality && QUALITIES.includes(r.quality)) s.quality = r.quality;
  if (r.colorMode && COLOR_MODES.includes(r.colorMode)) s.colorMode = r.colorMode;
  s.fov = num(r.fov, s.fov, 45, 90);
  s.renderScale = num(r.renderScale, 1, 0.5, 1.5);
  s.shadows = r.shadows !== false;
  s.masterVolume = num(r.masterVolume, 1, 0, 1);
  s.effectsVolume = num(r.effectsVolume, 0.5, 0, 1);
  s.ambientVolume = num(r.ambientVolume, 0.5, 0, 1);
  s.muted = r.muted === true;
  s.cameraSensitivity = num(r.cameraSensitivity, 1, 0.3, 2.5);
  s.invertY = r.invertY === true;
  s.hudVisible = r.hudVisible !== false;
  s.promptScale = num(r.promptScale, 1, 0.8, 1.6);
  s.minimapRotating = r.minimapRotating === true;
  if (r.bindings && typeof r.bindings === 'object') {
    const used = new Map<string, InputAction>();
    for (const { id } of INPUT_ACTIONS) {
      const code = (r.bindings as Record<string, unknown>)[id];
      if (typeof code === 'string' && isBindableCode(code) && !used.has(code)) {
        s.bindings[id] = code;
        used.set(code, id);
      }
    }
    // A default kept above may collide with an earlier custom
    // binding; the custom one wins and the default reverts only
    // if its own default is free, else it takes the first free
    // fallback so every action stays reachable.
    const taken = new Set(Object.values(s.bindings));
    if (taken.size !== INPUT_ACTIONS.length) {
      const seen = new Set<string>();
      for (const { id } of INPUT_ACTIONS) {
        if (!seen.has(s.bindings[id])) { seen.add(s.bindings[id]); continue; }
        const fallback = ['KeyU', 'KeyO', 'KeyL', 'KeyK', 'KeyH', 'KeyV', 'KeyB', 'KeyX', 'KeyZ', 'KeyM']
          .find((c) => !seen.has(c) && !taken.has(c));
        if (fallback) { s.bindings[id] = fallback; seen.add(fallback); taken.add(fallback); }
      }
    }
  }
  return s;
}

/** Migrate pre-R80 separate preferences (quality / colour / sound
 *  volume keys) into settings on first R80 load. */
export function migrateLegacySettings(legacy: {
  quality?: string | null; colorMode?: string | null; soundVolume?: number | null;
}): GameSettings {
  const s = sanitizeSettings(null);
  if (legacy.quality && QUALITIES.includes(legacy.quality as QualityPreset)) {
    s.quality = legacy.quality as QualityPreset;
  }
  if (legacy.colorMode && COLOR_MODES.includes(legacy.colorMode as ColorMode)) {
    s.colorMode = legacy.colorMode as ColorMode;
  }
  if (typeof legacy.soundVolume === 'number' && Number.isFinite(legacy.soundVolume)) {
    s.effectsVolume = clamp(legacy.soundVolume, 0, 1);
    s.ambientVolume = clamp(legacy.soundVolume, 0, 1);
  }
  return s;
}

export interface RemapResult {
  ok: boolean;
  settings: GameSettings;
  /** Action already using the key, when refused. */
  conflict?: InputAction;
  reason?: string;
}

/** Rebind one action. Conflicts are refused (never silently
 *  swapped or duplicated) so the player decides. */
export function remapBinding(
  settings: GameSettings, action: InputAction, code: string,
): RemapResult {
  if (!isBindableCode(code)) {
    return { ok: false, settings, reason: 'That key cannot be bound.' };
  }
  for (const { id } of INPUT_ACTIONS) {
    if (id !== action && settings.bindings[id] === code) {
      return { ok: false, settings, conflict: id, reason: `Already used by “${INPUT_ACTIONS.find((a) => a.id === id)!.label}”.` };
    }
  }
  return {
    ok: true,
    settings: { ...settings, bindings: { ...settings.bindings, [action]: code } },
  };
}

export function resetBindings(settings: GameSettings): GameSettings {
  return { ...settings, bindings: { ...DEFAULT_BINDINGS } };
}

/** Physical code → canonical explore code translation table.
 *  Identity bindings are omitted. Main-only actions are omitted
 *  (main.ts matches them directly), except pause/Escape which
 *  explore must not treat as exit while menus own it. */
export function exploreKeyRemap(settings: GameSettings): Map<string, string> {
  const map = new Map<string, string>();
  for (const { id } of INPUT_ACTIONS) {
    if (id === 'inventory' || id === 'map' || id === 'missions' || id === 'pause') continue;
    const physical = settings.bindings[id];
    const canonical = ACTION_CANONICAL[id];
    if (physical !== canonical) map.set(physical, canonical);
  }
  return map;
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return {
    Escape: 'Esc', Space: 'Space', ArrowUp: '↑', ArrowDown: '↓',
    ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift', ShiftRight: 'Shift',
    ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt',
    BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-',
    Equal: '=', Backquote: '`', Enter: 'Enter', Tab: 'Tab',
  }[code] ?? code;
}

// ---------- Character profile ----------

export interface CharacterProfile {
  name: string;
  archetype: NepaliArchetypeId;
  /** Clothing colour variants (hex) or null = archetype default. */
  top: string | null;
  trousers: string | null;
}

export const DEFAULT_CHARACTER: CharacterProfile = {
  name: '', archetype: 'hoodieYouth', top: null, trousers: null,
};

/** Nearest existing rigged model per cast archetype (the cast
 *  dressing — topi/kurta/uniform/apron — rides on top). */
export const ARCHETYPE_MODEL: Record<NepaliArchetypeId, CharacterModel> = {
  hoodieYouth: 'hoodie', kurtaWoman: 'woman-casual', studentBoy: 'casual',
  schoolgirl: 'woman-casual', elderTopi: 'farmer', elderShawl: 'woman-dress',
  worker: 'worker', jerseyBoy: 'casual', floralGirl: 'woman-dress',
  police: 'businessman', vendor: 'casual', shopkeeper: 'businessman',
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeCharacter(raw: unknown): CharacterProfile {
  const c = { ...DEFAULT_CHARACTER };
  if (!raw || typeof raw !== 'object') return c;
  const r = raw as Partial<CharacterProfile>;
  c.name = str(r.name, 24);
  if (r.archetype && NEPALI_CAST.some((a) => a.id === r.archetype)) {
    c.archetype = r.archetype;
  }
  c.top = typeof r.top === 'string' && HEX_RE.test(r.top) ? r.top : null;
  c.trousers = typeof r.trousers === 'string' && HEX_RE.test(r.trousers) ? r.trousers : null;
  return c;
}

export function characterLabel(c: CharacterProfile): string {
  const arch = NEPALI_CAST.find((a) => a.id === c.archetype);
  return c.name || arch?.label || 'Traveller';
}

// ---------- Progression ----------

export type SkillId = 'driving' | 'flying' | 'swimming' | 'trading';
export const SKILLS: readonly { id: SkillId; label: string; effect: string }[] = [
  { id: 'driving', label: 'Driving', effect: 'Driving mission rewards grow with level' },
  { id: 'flying', label: 'Flying', effect: 'Flying mission rewards grow with level' },
  { id: 'swimming', label: 'Swimming', effect: 'Swim a little faster; swim rewards grow' },
  { id: 'trading', label: 'Trading', effect: 'Trading mission rewards grow with level' },
];

export interface Progression {
  xp: number;
  skills: Record<SkillId, number>; // skill XP each
}

export const freshProgression = (): Progression => ({
  xp: 0, skills: { driving: 0, flying: 0, swimming: 0, trading: 0 },
});

/** Level curve: level n needs 100·n·(n−1)/2 cumulative XP. */
export const xpForLevel = (level: number) => 50 * Math.max(1, level) * (Math.max(1, level) - 1);
export function levelForXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp && level < 50) level++;
  return level;
}
export const skillLevel = (skillXp: number) =>
  Math.min(10, 1 + Math.floor(Math.max(0, Number.isFinite(skillXp) ? skillXp : 0) / 60));

/** Small believable reward bonus: +3% per skill level above 1. */
export const skillRewardBonus = (skillXp: number) => 1 + (skillLevel(skillXp) - 1) * 0.03;
/** Swim pace factor from swimming skill: 1.00–1.18. */
export const swimPaceFactor = (skillXp: number) => 1 + (skillLevel(skillXp) - 1) * 0.02;

/** Unlocks never lock existing free-roam fun (helicopter, jet,
 *  vehicles stay usable); they open mission tiers and titles. */
export function unlocksForLevel(level: number): string[] {
  const out = ['Errand missions', 'Landmark visits'];
  if (level >= 2) out.push('Aircraft missions');
  if (level >= 3) out.push('Helicopter missions', 'Long delivery missions');
  if (level >= 5) out.push('Mahakali swim challenge');
  return out;
}
export const titleForLevel = (level: number) =>
  level >= 8 ? 'Kanchanpur veteran' : level >= 5 ? 'Seasoned traveller'
    : level >= 3 ? 'Known face in town' : level >= 2 ? 'Finding your way' : 'New arrival';

export interface PlayerStats {
  distanceM: number;
  missionsDone: number;
  moneyEarned: number;
  timePlayedS: number;
  recoveries: number;
}
export const freshStats = (): PlayerStats => ({
  distanceM: 0, missionsDone: 0, moneyEarned: 0, timePlayedS: 0, recoveries: 0,
});

// ---------- Missions ----------

export type ObjectiveKind =
  | 'walk-distance' | 'open-map' | 'open-inventory' | 'errand'
  | 'visit' | 'swim' | 'fly-helicopter' | 'fly-aircraft'
  | 'give' | 'repair' | 'own-vehicle' | 'trade';

export interface MissionDef {
  id: string;
  title: string;
  /** Objective text; `{place}` is filled with the real target name. */
  objective: string;
  kind: ObjectiveKind;
  /** Life-place kind for visit targets (real POIs only). */
  placeKind?: string;
  rewardRs: number;
  rewardXp: number;
  skill?: SkillId;
  skillXp: number;
  requiresLevel: number;
  /** Optional countdown once accepted (seconds, game time). */
  timeLimitS?: number;
  tutorial?: boolean;
  /** Tutorial chain order; a step unlocks when the previous is done. */
  tutorialStep?: number;
}

export const MISSION_DEFS: readonly MissionDef[] = [
  // Tutorial / first-steps chain.
  { id: 'tut-walk', title: 'First steps', objective: 'Walk 40 m around Mahendranagar', kind: 'walk-distance', rewardRs: 0, rewardXp: 20, skillXp: 0, requiresLevel: 1, tutorial: true, tutorialStep: 0 },
  { id: 'tut-map', title: 'Know the town', objective: 'Open the full-screen map', kind: 'open-map', rewardRs: 0, rewardXp: 20, skillXp: 0, requiresLevel: 1, tutorial: true, tutorialStep: 1 },
  { id: 'tut-pack', title: 'Check your pack', objective: 'Open your inventory', kind: 'open-inventory', rewardRs: 0, rewardXp: 20, skillXp: 0, requiresLevel: 1, tutorial: true, tutorialStep: 2 },
  { id: 'tut-errand', title: 'Earn your first rupees', objective: 'Complete a delivery or taxi errand (press the errand key)', kind: 'errand', rewardRs: 100, rewardXp: 40, skill: 'driving', skillXp: 20, requiresLevel: 1, tutorial: true, tutorialStep: 3 },
  // Standing missions from existing systems only.
  { id: 'delivery-run', title: 'Delivery run', objective: 'Complete a delivery or taxi errand', kind: 'errand', rewardRs: 150, rewardXp: 50, skill: 'driving', skillXp: 30, requiresLevel: 1 },
  { id: 'visit-temple', title: 'Visit a temple', objective: 'Visit {place}', kind: 'visit', placeKind: 'temple', rewardRs: 50, rewardXp: 40, skillXp: 0, requiresLevel: 1 },
  { id: 'visit-park', title: 'Green break', objective: 'Visit {place}', kind: 'visit', placeKind: 'park', rewardRs: 50, rewardXp: 40, skillXp: 0, requiresLevel: 1 },
  { id: 'visit-market', title: 'Market day', objective: 'Visit {place}', kind: 'visit', placeKind: 'market', rewardRs: 60, rewardXp: 40, skill: 'trading', skillXp: 15, requiresLevel: 1 },
  { id: 'visit-bus', title: 'Bus park run', objective: 'Visit {place}', kind: 'visit', placeKind: 'bus', rewardRs: 60, rewardXp: 40, skill: 'driving', skillXp: 15, requiresLevel: 1 },
  { id: 'help-neighbour', title: 'Help a neighbour', objective: 'Give food, drink or Rs 50 to a person (M / Shift+M)', kind: 'give', rewardRs: 0, rewardXp: 60, skillXp: 0, requiresLevel: 1 },
  { id: 'repair-vehicle', title: 'Back on the road', objective: 'Repair a damaged vehicle (R, stopped)', kind: 'repair', rewardRs: 100, rewardXp: 50, skill: 'driving', skillXp: 25, requiresLevel: 1 },
  { id: 'own-vehicle', title: 'Your own wheels', objective: 'Buy or rent a vehicle at a workshop (O, then Enter)', kind: 'own-vehicle', rewardRs: 200, rewardXp: 80, skill: 'driving', skillXp: 30, requiresLevel: 1 },
  { id: 'trade-goods', title: 'Small trade', objective: 'Buy or sell goods at a shop counter (J, then Enter)', kind: 'trade', rewardRs: 80, rewardXp: 50, skill: 'trading', skillXp: 30, requiresLevel: 1 },
  { id: 'swim-mahakali', title: 'Mahakali swim', objective: 'Swim in the river or a pond', kind: 'swim', rewardRs: 120, rewardXp: 70, skill: 'swimming', skillXp: 40, requiresLevel: 1 },
  { id: 'fly-aircraft', title: 'First flight', objective: 'Take an aircraft above 40 m from the airstrip', kind: 'fly-aircraft', rewardRs: 300, rewardXp: 100, skill: 'flying', skillXp: 50, requiresLevel: 2 },
  { id: 'fly-helicopter', title: 'Over the rooftops', objective: 'Take the helicopter above 40 m', kind: 'fly-helicopter', rewardRs: 300, rewardXp: 100, skill: 'flying', skillXp: 50, requiresLevel: 3 },
  { id: 'long-delivery', title: 'Long haul', objective: 'Complete an errand within 8 minutes of accepting', kind: 'errand', rewardRs: 400, rewardXp: 120, skill: 'driving', skillXp: 60, requiresLevel: 3, timeLimitS: 480 },
];

export const missionDef = (id: string) => MISSION_DEFS.find((d) => d.id === id) ?? null;

export interface MissionPlace { name: string; kind: string; x: number; z: number }

export type MissionStateKind = 'available' | 'active' | 'done' | 'failed';
export interface MissionState {
  defId: string;
  state: MissionStateKind;
  targetName: string | null;
  targetX: number | null;
  targetZ: number | null;
  /** Counter snapshot at accept time (errands, repairs, …). */
  baseline: number;
  /** Walk-distance snapshot at accept time. */
  baselineDistance: number;
  timeLeftS: number | null;
  completions: number;
}

export const freshMission = (defId: string): MissionState => ({
  defId, state: 'available', targetName: null, targetX: null, targetZ: null,
  baseline: 0, baselineDistance: 0, timeLeftS: null, completions: 0,
});

/** Nearest real place of a kind (never invented; null when the
 *  loaded data has none — the mission then cannot be accepted). */
export function pickMissionTarget(
  places: readonly MissionPlace[], kind: string, player: { x: number; z: number },
): MissionPlace | null {
  let best: MissionPlace | null = null;
  let bestD = Infinity;
  for (const p of places) {
    if (p.kind !== kind || p.name.trim().length < 2) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const d = Math.hypot(p.x - player.x, p.z - player.z);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** What the world looks like right now, for objective checks. */
export interface Observation {
  mode: string;
  x: number; z: number; altitude: number;
  errandsDone: number;
  repairs: number;
  given: number;
  traded: number;
  ownership: string;
  swimming: boolean;
  distanceM: number;
  mapOpened: boolean;
  inventoryOpened: boolean;
}

export function objectiveMet(
  def: MissionDef, m: MissionState, obs: Observation,
): boolean {
  switch (def.kind) {
    case 'walk-distance': return obs.distanceM - m.baselineDistance >= 40;
    case 'open-map': return obs.mapOpened;
    case 'open-inventory': return obs.inventoryOpened;
    case 'errand': return obs.errandsDone > m.baseline;
    case 'visit':
      return m.targetX !== null && m.targetZ !== null
        && Math.hypot(obs.x - m.targetX, obs.z - m.targetZ) <= 30;
    case 'swim': return obs.swimming;
    case 'fly-helicopter': return obs.mode === 'helicopter' && obs.altitude >= 40;
    case 'fly-aircraft': return obs.mode === 'jet' && obs.altitude >= 40;
    case 'give': return obs.given > m.baseline;
    case 'repair': return obs.repairs > m.baseline;
    case 'own-vehicle': return obs.ownership === 'owned' || obs.ownership === 'rented';
    case 'trade': return obs.traded > m.baseline;
  }
}

function counterFor(def: MissionDef, obs: Observation): number {
  switch (def.kind) {
    case 'errand': return obs.errandsDone;
    case 'repair': return obs.repairs;
    case 'give': return obs.given;
    case 'trade': return obs.traded;
    default: return 0;
  }
}

export interface AcceptResult { ok: boolean; reason?: string }

/** Accept a mission: level gate, tutorial order, real target
 *  resolution for visits. Mutates the mission state on success. */
export function acceptMission(
  missions: MissionState[], defId: string, level: number,
  places: readonly MissionPlace[], obs: Observation,
): AcceptResult {
  const def = missionDef(defId);
  const m = missions.find((x) => x.defId === defId);
  if (!def || !m) return { ok: false, reason: 'Unknown mission.' };
  if (m.state === 'active') return { ok: false, reason: 'Already active — it is in your journal.' };
  if (level < def.requiresLevel) {
    return { ok: false, reason: `Needs level ${def.requiresLevel} (you are level ${level}). Free roam is never locked.` };
  }
  if (def.tutorial && def.tutorialStep !== undefined && def.tutorialStep > 0) {
    const prev = MISSION_DEFS.find((d) => d.tutorial && d.tutorialStep === def.tutorialStep! - 1);
    const prevState = prev && missions.find((x) => x.defId === prev.id);
    if (!prevState || prevState.state !== 'done') {
      return { ok: false, reason: 'Finish the previous first-steps mission first.' };
    }
  }
  if (def.kind === 'visit') {
    const target = pickMissionTarget(places, def.placeKind ?? '', obs);
    if (!target) return { ok: false, reason: 'No such named place is loaded nearby yet — travel a little and retry.' };
    m.targetName = target.name; m.targetX = target.x; m.targetZ = target.z;
  } else {
    m.targetName = null; m.targetX = null; m.targetZ = null;
  }
  m.state = 'active';
  m.baseline = counterFor(def, obs);
  m.baselineDistance = obs.distanceM;
  m.timeLeftS = def.timeLimitS ?? null;
  return { ok: true };
}

export function objectiveText(def: MissionDef, m: MissionState): string {
  return def.objective.replace('{place}', m.targetName ?? 'the marked place');
}

export interface MissionReward { rs: number; xp: number; skill?: SkillId; skillXp: number }

/** Complete an active mission if its objective is met. Reward
 *  rupees scale with the relevant skill. Repeatable missions
 *  return to available; tutorial steps stay done. */
export function completeMission(
  m: MissionState, obs: Observation, progression: Progression,
): MissionReward | null {
  const def = missionDef(m.defId);
  if (!def || m.state !== 'active' || !objectiveMet(def, m, obs)) return null;
  const bonus = def.skill ? skillRewardBonus(progression.skills[def.skill]) : 1;
  const reward: MissionReward = {
    rs: Math.round(def.rewardRs * bonus / 10) * 10,
    xp: def.rewardXp, skill: def.skill, skillXp: def.skillXp,
  };
  m.completions++;
  m.state = def.tutorial ? 'done' : 'available';
  m.timeLeftS = null;
  m.targetName = null; m.targetX = null; m.targetZ = null;
  return reward;
}

/** Abandon / fail an active mission (journal button or timer). */
export function failMission(m: MissionState): boolean {
  if (m.state !== 'active') return false;
  const def = missionDef(m.defId);
  m.state = def?.tutorial ? 'available' : 'failed';
  m.timeLeftS = null;
  return true;
}

/** Tick mission timers; returns missions that just timed out. */
export function tickMissions(missions: MissionState[], dt: number): MissionState[] {
  const failed: MissionState[] = [];
  if (!Number.isFinite(dt) || dt <= 0) return failed;
  for (const m of missions) {
    if (m.state !== 'active' || m.timeLeftS === null) continue;
    m.timeLeftS -= dt;
    if (m.timeLeftS <= 0 && failMission(m)) failed.push(m);
  }
  return failed;
}

// ---------- World events ----------

export type EventKind = 'market-busy' | 'bus-arrival' | 'rain-warning' | 'police-patrol' | 'gathering';

export interface WorldEvent {
  kind: EventKind;
  title: string;
  detail: string;
  placeName: string | null;
  x: number | null;
  z: number | null;
  /** Seconds until the event ends. */
  timeLeftS: number;
  rewardXp: number;
}

/** Schedule an event from the world clock + weather + real
 *  places. Deterministic for a given seed so tests can pin it;
 *  the caller passes a changing seed. Gatherings are generic —
 *  no festival name or date is ever claimed. */
export function scheduleEvent(input: {
  hour: number; rain: number; wantedLevel: number; seed: number;
  places: readonly MissionPlace[]; player: { x: number; z: number };
}): WorldEvent | null {
  const { hour, rain, wantedLevel, seed, places, player } = input;
  const roll = ((Math.imul(seed + 1, 2654435761) >>> 0) / 4294967296);
  const at = (kind: string) => pickMissionTarget(places, kind, player);
  if (rain > 0.45) {
    return {
      kind: 'rain-warning', title: 'Heavy rain over Mahendranagar',
      detail: 'Roads are wet and grip is lower. Ride carefully.',
      placeName: null, x: null, z: null, timeLeftS: 240, rewardXp: 10,
    };
  }
  if (wantedLevel > 0) {
    const office = at('office');
    return {
      kind: 'police-patrol', title: 'Police patrol nearby',
      detail: 'Stop for the patrol to settle the fine, or lose them quietly.',
      placeName: office?.name ?? null, x: office?.x ?? null, z: office?.z ?? null,
      timeLeftS: 300, rewardXp: 10,
    };
  }
  const busyHour = (hour >= 8 && hour < 11) || (hour >= 16 && hour < 19.5);
  if (busyHour && roll < 0.55) {
    const market = at('market') ?? at('shop');
    if (market) return {
      kind: 'market-busy', title: `Busy hour at ${market.name}`,
      detail: 'Shoppers are out. Visit the market while it is lively.',
      placeName: market.name, x: market.x, z: market.z, timeLeftS: 420, rewardXp: 25,
    };
  }
  if (roll < 0.4) {
    const bus = at('bus');
    if (bus) return {
      kind: 'bus-arrival', title: `Bus arriving at ${bus.name}`,
      detail: 'Passengers are getting on and off. Head over to see it.',
      placeName: bus.name, x: bus.x, z: bus.z, timeLeftS: 300, rewardXp: 25,
    };
  }
  if (roll < 0.7 && hour >= 6 && hour < 20) {
    const spot = at('temple') ?? at('park');
    if (spot) return {
      kind: 'gathering', title: `People gathering at ${spot.name}`,
      detail: 'A small crowd has gathered. Go and say namaste.',
      placeName: spot.name, x: spot.x, z: spot.z, timeLeftS: 420, rewardXp: 25,
    };
  }
  return null;
}

/** Tick an active event; 'visited' when the player reaches its
 *  place, 'expired' when time runs out, else null. */
export function tickEvent(
  event: WorldEvent, dt: number, player: { x: number; z: number },
): 'visited' | 'expired' | null {
  if (event.x !== null && event.z !== null
    && Math.hypot(player.x - event.x, player.z - event.z) <= 35) return 'visited';
  event.timeLeftS -= Math.max(0, dt);
  return event.timeLeftS <= 0 ? 'expired' : null;
}

// ---------- Game over / recovery ----------

export type RecoveryKind = 'crash' | 'explosion' | 'hard-landing' | 'arrest';

export interface Recovery {
  destination: 'hospital' | 'police';
  /** Rupees charged (never more than the wallet holds). */
  fee: number;
  hoursAdvance: number;
  headline: string;
  detail: string;
}

/** Unified incapacitation rules. Nobody is ever harmed: the
 *  player wakes unhurt at a real hospital, or settles at the
 *  police station. Fees are gameplay values. */
export function recoveryFor(kind: RecoveryKind, wallet: number, wantedFine = 0): Recovery {
  // Round 84 QA: NaN wallet/fine produced a NaN fee.
  const safeWallet = Number.isFinite(wallet) ? wallet : 0;
  const pay = (fee: number) => Math.max(0, Math.min(
    Math.round(Number.isFinite(fee) ? fee : 0), Math.max(0, Math.round(safeWallet))));
  switch (kind) {
    case 'arrest':
      return {
        destination: 'police', fee: pay(wantedFine), hoursAdvance: 1,
        headline: 'Taken to the police station',
        detail: 'The fine is settled and the heat is cleared. Your vehicle stays where you left it — the waypoint marks it.',
      };
    case 'explosion':
      return {
        destination: 'hospital', fee: pay(500), hoursAdvance: 3,
        headline: 'You wake up at the hospital',
        detail: 'Unhurt, thankfully. The wreck stays where it burned — repair it there (R) when you return.',
      };
    case 'hard-landing':
      return {
        destination: 'hospital', fee: pay(400), hoursAdvance: 2,
        headline: 'Hard landing — hospital check',
        detail: 'You walk away unhurt after a check-up. The aircraft stays at the strip for repair.',
      };
    case 'crash':
      return {
        destination: 'hospital', fee: pay(400), hoursAdvance: 2,
        headline: 'You wake up at the hospital',
        detail: 'Unhurt. Your vehicle stays where the crash happened — the waypoint marks it.',
      };
  }
}

// ---------- Menu state machine ----------

export type MenuScreen =
  | 'none' | 'main' | 'pause' | 'settings' | 'character'
  | 'map' | 'missions' | 'help' | 'credits' | 'slots' | 'recovery';

export interface MenuState {
  screen: MenuScreen;
  /** Where Back returns to (settings from main vs pause, …). */
  returnTo: MenuScreen;
  /** Slots screen purpose. */
  slotMode: 'save' | 'load' | 'new';
}

/** The world simulation runs only when no menu screen is open. */
export const worldPausedFor = (s: MenuState) => s.screen !== 'none';

export type MenuAction =
  | { type: 'open-main' } | { type: 'open-pause' } | { type: 'resume' }
  | { type: 'open'; screen: Exclude<MenuScreen, 'none' | 'main' | 'pause'>; slotMode?: MenuState['slotMode'] }
  | { type: 'back' } | { type: 'quit-to-main' } | { type: 'close' };

export function menuTransition(state: MenuState, action: MenuAction): MenuState {
  switch (action.type) {
    case 'open-main': return { screen: 'main', returnTo: 'main', slotMode: state.slotMode };
    case 'open-pause':
      return state.screen === 'none'
        ? { screen: 'pause', returnTo: 'pause', slotMode: state.slotMode } : state;
    case 'resume': case 'close':
      return { screen: 'none', returnTo: 'none', slotMode: state.slotMode };
    case 'open':
      return {
        screen: action.screen,
        returnTo: state.screen === 'none' ? 'pause' : state.screen,
        slotMode: action.slotMode ?? state.slotMode,
      };
    case 'back':
      return state.returnTo === 'none' || state.returnTo === state.screen
        ? { screen: 'none', returnTo: 'none', slotMode: state.slotMode }
        : { screen: state.returnTo, returnTo: state.returnTo, slotMode: state.slotMode };
    case 'quit-to-main': return { screen: 'main', returnTo: 'main', slotMode: state.slotMode };
    // Round 84 QA: unknown action (tampered UI cast) returned
    // undefined and crashed the menu renderer; stay put instead.
    default: return state;
  }
}

// ---------- Map math ----------

export interface MapView2D {
  /** World metres at canvas centre. */
  centreX: number; centreZ: number;
  /** Pixels per metre. */
  scale: number;
  width: number; height: number;
}

export function worldToMap(view: MapView2D, x: number, z: number): [number, number] {
  return [
    view.width / 2 + (x - view.centreX) * view.scale,
    view.height / 2 + (z - view.centreZ) * view.scale,
  ];
}
export function mapToWorld(view: MapView2D, px: number, py: number): [number, number] {
  return [
    view.centreX + (px - view.width / 2) / view.scale,
    view.centreZ + (py - view.height / 2) / view.scale,
  ];
}

/** Distance + true bearing (deg, clockwise from north; scene
 *  +X east, +Z south) from player to a waypoint. */
export function waypointInfo(
  player: { x: number; z: number }, target: { x: number; z: number },
): { distanceM: number; bearingDeg: number } {
  const dx = target.x - player.x, dz = target.z - player.z;
  return {
    distanceM: Math.hypot(dx, dz),
    bearingDeg: ((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360,
  };
}

// ---------- Save migration ----------

export interface GameSaveState {
  version: 1;
  character: CharacterProfile;
  progression: Progression;
  stats: PlayerStats;
  missions: MissionState[];
  trackedMissionId: string | null;
  waypoint: { x: number; z: number; name: string } | null;
}

export function freshGameState(): GameSaveState {
  return {
    version: 1,
    character: { ...DEFAULT_CHARACTER },
    progression: freshProgression(),
    stats: freshStats(),
    missions: MISSION_DEFS.map((d) => freshMission(d.id)),
    trackedMissionId: 'tut-walk',
    waypoint: null,
  };
}

/** Restore R80 game state from a save slot. Old saves (no game
 *  field) and corrupt values migrate to fresh defaults field by
 *  field — an old save always loads. */
export function restoreGameState(raw: unknown): GameSaveState {
  const g = freshGameState();
  if (!raw || typeof raw !== 'object') return g;
  const r = raw as Partial<GameSaveState>;
  g.character = sanitizeCharacter(r.character);
  if (r.progression && typeof r.progression === 'object') {
    g.progression.xp = num(r.progression.xp, 0, 0, 1e7);
    for (const { id } of SKILLS) {
      g.progression.skills[id] = num(r.progression.skills?.[id], 0, 0, 1e6);
    }
  }
  if (r.stats && typeof r.stats === 'object') {
    g.stats.distanceM = num(r.stats.distanceM, 0, 0, 1e9);
    g.stats.missionsDone = Math.floor(num(r.stats.missionsDone, 0, 0, 1e6));
    g.stats.moneyEarned = num(r.stats.moneyEarned, 0, 0, 1e9);
    g.stats.timePlayedS = num(r.stats.timePlayedS, 0, 0, 1e9);
    g.stats.recoveries = Math.floor(num(r.stats.recoveries, 0, 0, 1e6));
  }
  if (Array.isArray(r.missions)) {
    for (const saved of r.missions) {
      if (!saved || typeof saved !== 'object') continue;
      const m = g.missions.find((x) => x.defId === (saved as MissionState).defId);
      if (!m) continue;
      const s = saved as MissionState;
      m.state = ['available', 'active', 'done', 'failed'].includes(s.state) ? s.state : 'available';
      m.targetName = typeof s.targetName === 'string' ? s.targetName.slice(0, 80) : null;
      m.targetX = typeof s.targetX === 'number' && Number.isFinite(s.targetX) ? clamp(s.targetX, -30000, 30000) : null;
      m.targetZ = typeof s.targetZ === 'number' && Number.isFinite(s.targetZ) ? clamp(s.targetZ, -30000, 30000) : null;
      m.baseline = num(s.baseline, 0, 0, 1e6);
      m.baselineDistance = num(s.baselineDistance, 0, 0, 1e9);
      m.timeLeftS = typeof s.timeLeftS === 'number' && Number.isFinite(s.timeLeftS)
        ? clamp(s.timeLeftS, 0, 86400) : null;
      m.completions = Math.floor(num(s.completions, 0, 0, 1e6));
      if (m.state === 'active' && missionDef(m.defId)?.kind === 'visit'
        && (m.targetX === null || m.targetZ === null)) m.state = 'available';
    }
  }
  g.trackedMissionId = typeof r.trackedMissionId === 'string'
    && missionDef(r.trackedMissionId) ? r.trackedMissionId : null;
  if (r.waypoint && Number.isFinite(r.waypoint.x) && Number.isFinite(r.waypoint.z)) {
    g.waypoint = {
      x: clamp(r.waypoint.x, -30000, 30000), z: clamp(r.waypoint.z, -30000, 30000),
      name: str(r.waypoint.name, 80) || 'Waypoint',
    };
  }
  return g;
}

export { CHARACTER_MODELS };
