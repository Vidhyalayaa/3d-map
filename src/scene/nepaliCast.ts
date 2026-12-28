/**
 * OVERHAUL PHASE 2 — the Mahendranagar cast.
 *
 * FUry's Nepali realistic character sheet is the binding cast
 * reference: hoodie youth, woman in a red kurta, student with a
 * backpack, schoolgirl in uniform with a tie, elderly man in a
 * Dhaka topi and vest, elderly woman in a shawl, worker, boy in
 * a sports jersey, girl in a floral dress, police officer and
 * street vendor/shopkeeper. These are fictional everyday
 * archetypes — parametric clothing/age dressing only, never a
 * real person's identity, business, uniform insignia or sign.
 *
 * This module is deliberately pure (no THREE scene state) so the
 * cast assignment, interaction and camera rules are unit-testable
 * and shared by the rigged PeopleManager cast, the instanced
 * Traffic pedestrians and the player.
 */

export type NepaliArchetypeId =
  | 'hoodieYouth'
  | 'kurtaWoman'
  | 'studentBoy'
  | 'schoolgirl'
  | 'elderTopi'
  | 'elderShawl'
  | 'worker'
  | 'jerseyBoy'
  | 'floralGirl'
  | 'police'
  | 'vendor'
  | 'shopkeeper';

export type CastContext =
  | 'street' | 'park' | 'station' | 'office' | 'education'
  | 'residential' | 'shopfront' | 'group' | 'seated' | 'travel';

export type GestureKind = 'none' | 'talk' | 'listen' | 'phone' | 'vendor' | 'greet' | 'carry'; // ROUND 99: 'listen' = conversation turn-taking

export interface NepaliArchetype {
  id: NepaliArchetypeId;
  /** Short human label for prompts/QC; never a personal name. */
  label: string;
  age: 'child' | 'youth' | 'adult' | 'older';
  female: boolean;
  /** Nominal standing height in metres. */
  height: number;
  /** Width/build multiplier around the shared rig. */
  build: number;
  /** Cruise-speed multiplier (elders/children amble, youth stride). */
  speed: number;
  /** Everyday clothing colours (parametric dressing). */
  tops: readonly string[];
  bottoms: readonly string[];
  hair: 'short' | 'ponytail' | 'bun' | 'greyShort' | 'greyBun' | 'covered';
  accessory: 'hood' | 'kurta' | 'backpack' | 'uniform' | 'topiVest' | 'shawl' | 'none' | 'jersey' | 'dress' | 'police' | 'apron' | 'phone';
  gesture: GestureKind;
  greetings: readonly string[];
}

export const NEPALI_CAST: readonly NepaliArchetype[] = [
  {
    id: 'hoodieYouth', label: 'young man in a hoodie', age: 'youth', female: false,
    height: 1.70, build: 0.96, speed: 1.05,
    tops: ['#252a30', '#334155', '#5b3a29', '#274156'], bottoms: ['#23272e', '#2d3748', '#3d3428'],
    hair: 'short', accessory: 'hood', gesture: 'phone',
    greetings: ['Namaste! Nice day for a walk.', 'Namaste. The streets are lively today.', 'Hello! Heading through town?'],
  },
  {
    id: 'kurtaWoman', label: 'woman in a kurta', age: 'adult', female: true,
    height: 1.62, build: 0.98, speed: 0.96,
    tops: ['#b91c2e', '#9d2c4a', '#176b5d', '#7c3aed'], bottoms: ['#efe6d2', '#8f1d2c', '#334155', '#5b2333'],
    hair: 'ponytail', accessory: 'kurta', gesture: 'carry',
    greetings: ['Namaste! Welcome to Mahendranagar.', 'Namaste. Take care crossing the road.', 'Hello! The bazaar is busy today.'],
  },
  {
    id: 'studentBoy', label: 'student with a backpack', age: 'youth', female: false,
    height: 1.68, build: 0.92, speed: 1.08,
    tops: ['#f1f5f9', '#dbeafe', '#fef3c7'], bottoms: ['#1f2937', '#334155', '#2d3138'],
    hair: 'short', accessory: 'backpack', gesture: 'carry',
    greetings: ['Namaste! I am heading to class.', 'Hello! Do you need directions?', 'Namaste. Campus is that way if you are looking for it.'],
  },
  {
    id: 'schoolgirl', label: 'schoolgirl in uniform', age: 'youth', female: true,
    height: 1.56, build: 0.90, speed: 1.02,
    tops: ['#f8fafc', '#e0f2fe'], bottoms: ['#1e3a5f', '#243447'],
    hair: 'ponytail', accessory: 'uniform', gesture: 'carry',
    greetings: ['Namaste!', 'Hello! I am on my way home.', 'Namaste. Please walk safely.'],
  },
  {
    id: 'elderTopi', label: 'elderly man in a Dhaka topi', age: 'older', female: false,
    height: 1.65, build: 0.94, speed: 0.72,
    tops: ['#e7e0cf', '#d6cdb8', '#cbd5e1'], bottoms: ['#6b6257', '#57534e', '#44403c'],
    hair: 'covered', accessory: 'topiVest', gesture: 'talk',
    greetings: ['Namaste, babu. Walk slowly and enjoy the town.', 'Namaste. Our Mahendranagar is peaceful today.', 'Hello. Mind the motorbikes at the chowk.'],
  },
  {
    id: 'elderShawl', label: 'elderly woman in a shawl', age: 'older', female: true,
    height: 1.54, build: 0.98, speed: 0.68,
    tops: ['#6d213c', '#7f1d3a', '#5b2a4a'], bottoms: ['#7a4a2b', '#6b3f2a', '#4a3728'],
    hair: 'greyBun', accessory: 'shawl', gesture: 'carry',
    greetings: ['Namaste. Take care on the road.', 'Namaste, nani. It is a good day.', 'Hello. Walk safely.'],
  },
  {
    id: 'worker', label: 'worker in a jacket', age: 'adult', female: false,
    height: 1.74, build: 1.04, speed: 1.0,
    tops: ['#2f3e46', '#374151', '#4a3728', '#1f3a5f'], bottoms: ['#2d4a6b', '#374151', '#3d3428'],
    hair: 'short', accessory: 'none', gesture: 'talk',
    greetings: ['Namaste! Busy day in town.', 'Hello. Need a hand finding the way?', 'Namaste. The road is clear ahead.'],
  },
  {
    id: 'jerseyBoy', label: 'boy in a sports jersey', age: 'child', female: false,
    height: 1.38, build: 0.88, speed: 1.12,
    tops: ['#2563eb', '#dc2626', '#059669'], bottoms: ['#1f2937', '#111827'],
    hair: 'short', accessory: 'jersey', gesture: 'talk',
    greetings: ['Namaste! Are you going to the ground?', 'Hello! I am going to play.', 'Namaste! Watch me run.'],
  },
  {
    id: 'floralGirl', label: 'girl in a floral dress', age: 'child', female: true,
    height: 1.32, build: 0.88, speed: 1.0,
    tops: ['#ec7fa5', '#f59e0b', '#38bdf8'], bottoms: ['#ec7fa5', '#f59e0b', '#38bdf8'],
    hair: 'ponytail', accessory: 'dress', gesture: 'talk',
    greetings: ['Namaste!', 'Hello! I am walking with my family.', 'Namaste. The flowers are pretty today.'],
  },
  {
    id: 'police', label: 'police officer', age: 'adult', female: false,
    height: 1.76, build: 1.02, speed: 0.94,
    tops: ['#173a6b', '#1d4e89'], bottoms: ['#142f57', '#173a6b'],
    hair: 'covered', accessory: 'police', gesture: 'talk',
    greetings: ['Namaste. Please cross carefully.', 'Namaste. Keep to the footpath where you can.', 'Hello. Tell me if you need directions.'],
  },
  {
    id: 'vendor', label: 'street vendor', age: 'adult', female: false,
    height: 1.70, build: 1.0, speed: 0.9,
    tops: ['#8a5a3b', '#6b705c', '#7b2d26'], bottoms: ['#3d3428', '#2d3138'],
    hair: 'short', accessory: 'apron', gesture: 'vendor',
    greetings: ['Namaste! Fresh things here today.', 'Hello! Come, have a look.', 'Namaste. The market is lively.'],
  },
  {
    id: 'shopkeeper', label: 'shopkeeper', age: 'adult', female: false,
    height: 1.72, build: 1.0, speed: 0.9,
    tops: ['#d9a441', '#efe6d0', '#7fb3d5'], bottoms: ['#3a2e2a', '#2f3e46'],
    hair: 'short', accessory: 'phone', gesture: 'phone',
    greetings: ['Namaste! Welcome.', 'Hello! Looking for something in town?', 'Namaste. The bazaar has everything nearby.'],
  },
];

export const ARCHETYPE_BY_ID = new Map(NEPALI_CAST.map((a) => [a.id, a]));

/** The two player characters offered in the lobby (the city crowd still
 *  uses the whole cast). Each gets the extra close-up detail pass. */
export const PLAYABLE_ARCHETYPES = ['hoodieYouth', 'kurtaWoman'] as const satisfies readonly NepaliArchetypeId[];

/** Map any saved character onto one of the two playable ones. */
export function playableArchetype(id: string | null | undefined): NepaliArchetypeId {
  if ((PLAYABLE_ARCHETYPES as readonly string[]).includes(id ?? '')) return id as NepaliArchetypeId;
  return ARCHETYPE_BY_ID.get(id as NepaliArchetypeId)?.female ? 'kurtaWoman' : 'hoodieYouth';
}
export const ARCHETYPE_INDEX = new Map(NEPALI_CAST.map((a, i) => [a.id, i]));

/** Context pools: who plausibly appears where (parametric dressing). */
export const CAST_POOLS: Record<CastContext, readonly NepaliArchetypeId[]> = {
  street: ['hoodieYouth', 'kurtaWoman', 'studentBoy', 'worker', 'elderTopi', 'elderShawl', 'shopkeeper', 'vendor', 'schoolgirl', 'jerseyBoy'],
  park: ['elderTopi', 'elderShawl', 'kurtaWoman', 'hoodieYouth', 'jerseyBoy', 'floralGirl', 'studentBoy', 'worker'],
  station: ['worker', 'kurtaWoman', 'studentBoy', 'elderTopi', 'hoodieYouth', 'vendor', 'elderShawl', 'shopkeeper'],
  office: ['worker', 'police', 'kurtaWoman', 'studentBoy', 'elderTopi', 'shopkeeper', 'hoodieYouth'],
  education: ['studentBoy', 'schoolgirl', 'hoodieYouth', 'kurtaWoman', 'worker', 'elderTopi', 'jerseyBoy'],
  residential: ['kurtaWoman', 'elderShawl', 'elderTopi', 'hoodieYouth', 'floralGirl', 'jerseyBoy', 'worker', 'studentBoy', 'schoolgirl'],
  shopfront: ['shopkeeper', 'vendor', 'kurtaWoman', 'worker', 'hoodieYouth', 'elderTopi', 'studentBoy'],
  group: ['hoodieYouth', 'kurtaWoman', 'worker', 'elderTopi', 'studentBoy', 'shopkeeper', 'elderShawl'],
  seated: ['elderTopi', 'elderShawl', 'kurtaWoman', 'worker', 'studentBoy', 'hoodieYouth'],
  travel: ['worker', 'kurtaWoman', 'hoodieYouth', 'elderTopi', 'studentBoy', 'vendor', 'elderShawl'],
};

const hash01 = (n: number) => {
  let x = Math.imul(n + 1, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
};

/**
 * Pick the next archetype for a spawn sequence. The recent window
 * is excluded, so the same character never repeats inside one
 * visible group/area (the spec's no-duplicate rule); the choice
 * is deterministic for a given index + context.
 */
export function chooseArchetype(
  context: CastContext,
  index: number,
  recent: readonly NepaliArchetypeId[] = [],
): NepaliArchetype {
  const pool = CAST_POOLS[context];
  const banned = new Set(recent.slice(-Math.min(6, pool.length - 1)));
  const allowed = pool.filter((id) => !banned.has(id));
  const choices = allowed.length ? allowed : pool;
  const pick = choices[Math.floor(hash01(index * 31 + context.length * 101) * choices.length) % choices.length];
  return ARCHETYPE_BY_ID.get(pick)!;
}

/** A whole spawn sequence with the no-duplicate window enforced. */
export function castSequence(context: CastContext, count: number, offset = 0): NepaliArchetype[] {
  const out: NepaliArchetype[] = [];
  for (let i = 0; i < count; i++) out.push(chooseArchetype(context, offset + i, out.map((a) => a.id)));
  return out;
}

export function archetypeColour(a: NepaliArchetype, index: number): { top: string; bottom: string } {
  return {
    top: a.tops[Math.floor(hash01(index * 17 + 3) * a.tops.length) % a.tops.length],
    bottom: a.bottoms[Math.floor(hash01(index * 23 + 7) * a.bottoms.length) % a.bottoms.length],
  };
}

export interface PlaceHint { name: string; x: number; z: number }

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/** Compass word for a world offset (scene -Z is north). */
export function compassFor(dx: number, dz: number): string {
  const ang = Math.atan2(dx, -dz); // 0 = north, clockwise
  const i = Math.round(((ang * 180 / Math.PI) + 360) / 45) % 8;
  return COMPASS[i];
}

/**
 * Contextual greeting: the archetype's own varied line, plus a
 * direction hint only when a real named place from the data is
 * nearby (never an invented business or landmark).
 */
export function greetingFor(
  a: NepaliArchetype,
  seed: number,
  from: { x: number; z: number },
  places: readonly PlaceHint[] = [],
): string {
  const line = a.greetings[Math.floor(hash01(Math.floor(seed * 1000) + a.id.length) * a.greetings.length) % a.greetings.length];
  const hint = placeHintFor(from, places);
  return hint ? `${line} ${hint}` : line;
}

/**
 * Direction hint to the nearest real named place in the data
 * (25–450 m), or null. Stage 7: shared by greetingFor and the
 * context-aware greeting composer (cityLife) so the hint rule
 * lives in exactly one place. Never an invented place.
 */
export function placeHintFor(
  from: { x: number; z: number },
  places: readonly PlaceHint[] = [],
): string | null {
  let best: PlaceHint | null = null;
  let bestD = Infinity;
  for (const p of places) {
    if (!p.name || p.name.trim().length < 2) continue;
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d >= 25 && d < bestD) { best = p; bestD = d; }
  }
  if (!best || bestD > 450) return null;
  const dist = bestD < 100 ? `${Math.round(bestD / 10) * 10} metres` : `${Math.round(bestD / 50) * 50} metres`;
  return `${best.name.trim()} is about ${dist} to the ${compassFor(best.x - from.x, best.z - from.z)}.`;
}

/** Interaction prompt is contextual: only inside talking range. */
export const TALK_RANGE = 3.2;
export const NOTICE_RANGE = 6.5;
export function talkPrompt(a: NepaliArchetype, distance: number): string | null {
  if (!Number.isFinite(distance) || distance > TALK_RANGE) return null;
  return `E — greet the ${a.label} · Namaste (they may share directions)`;
}

/** Shortest signed angle from `from` to `to`, in (-π, π]. */
export function angleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Head yaw for an NPC noticing the player: full look inside
 * NOTICE_RANGE, fading out with distance, clamped to a natural
 * neck range. `bodyYaw`/`toPlayerYaw` use the scene convention
 * (forward = -sin(yaw), -cos(yaw)).
 */
export function noticeHeadYaw(bodyYaw: number, toPlayerYaw: number, distance: number): number {
  if (!Number.isFinite(distance) || distance > NOTICE_RANGE) return 0;
  const strength = Math.min(1, Math.max(0, (NOTICE_RANGE - distance) / 3));
  return Math.max(-0.75, Math.min(0.75, angleDelta(bodyYaw, toPlayerYaw) * strength));
}

/**
 * Sidestep target (metres, signed lateral) for a walker whose
 * path the player is standing on: step to the side with more
 * room, scaled by closeness. 0 when the player is not in the way.
 */
export function playerAvoidOffset(
  walker: { x: number; z: number },
  heading: { x: number; z: number },
  player: { x: number; z: number },
): number {
  const rx = player.x - walker.x, rz = player.z - walker.z;
  const ahead = rx * heading.x + rz * heading.z;
  if (ahead <= 0.1 || ahead > 3.2) return 0;
  const lateral = rx * -heading.z + rz * heading.x;
  if (Math.abs(lateral) > 0.85) return 0;
  const side = lateral > 0.08 ? -1 : lateral < -0.08 ? 1 : 1; // step right when dead ahead
  return side * 0.65 * Math.min(1, (3.2 - ahead) / 2.2 + 0.35);
}

/** Circle-vs-circle body collision (player vs NPC / prop). */
export function circlesCollide(
  ax: number, az: number, ar: number,
  bx: number, bz: number, br: number,
): boolean {
  const dx = ax - bx, dz = az - bz, r = ar + br;
  return dx * dx + dz * dz < r * r;
}

/** First-person eye height: below the crown, above the shoulders. */
export const PLAYER_HEIGHT = 1.72;
export const EYE_HEIGHT = 1.60;
export const CROUCH_EYE_HEIGHT = 1.12;

/**
 * Eye Y for first person: breathing at rest, a soft stride bob
 * while moving, lowered when crouched, plus jump height. All
 * amplitudes are centimetre-scale — grounded, no shake.
 */
export function eyeHeightFor(opts: {
  time: number;
  speed: number;
  phase: number;
  crouched?: boolean;
  jumpY?: number;
}): number {
  const base = opts.crouched ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
  const moving = Math.min(1, Math.max(0, opts.speed) / 2);
  const breath = Math.sin(opts.time * 1.55) * 0.006 * (1 - moving);
  const bob = Math.abs(Math.sin(opts.phase)) * 0.028 * moving;
  return base + breath + bob + Math.max(0, opts.jumpY ?? 0);
}

/** Simple grounded jump: returns [height, verticalVelocity]. */
export function jumpStep(y: number, vy: number, dt: number): [number, number] {
  if (dt <= 0) return [Math.max(0, y), vy];
  let nextVy = vy - 9.81 * dt;
  let nextY = y + nextVy * dt;
  if (nextY <= 0) { nextY = 0; nextVy = 0; }
  return [nextY, nextVy];
}
export const JUMP_VELOCITY = 3.4;
