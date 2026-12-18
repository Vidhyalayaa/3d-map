import { ARCHETYPE_INDEX, type NepaliArchetype, type NepaliArchetypeId } from './nepaliCast';

/**
 * REALISM ROUND 86 — characters close-up uplift, all 12 cast
 * archetypes (round 66 gave hoodieYouth alone a close-up pass;
 * this round brings every archetype to that standard and beyond).
 *
 * Higgsfield is NOT available (no connector/skill) — this is an
 * in-engine procedural uplift only; no Runway/Krea/FLUX asset is
 * used or claimed. Parametric everyday dressing only: no invented
 * names, logos, insignia or text (police badge stays a plain disc).
 *
 * This module is pure (no THREE state): per-archetype realism
 * profiles (face/hair/clothing/gait/greeting) plus the seeded
 * per-instance variation that makes neighbours differ — skin tone,
 * hair colour/style, build, accent colour, glasses/watch/bangle
 * variants and gait phase all derive deterministically from the
 * spawn index, consuming no shared RNG stream.
 */

export type GreetStyle = 'wave' | 'namaste' | 'nod' | 'beckon';

export interface CastProfile {
  /** Face detail scale (children read rounder/larger-eyed). */
  faceScale: number;
  browThick: number;
  /** Lip tone (parametric, age/sex appropriate, never cosmetic-bright). */
  lip: string;
  wrinkles: boolean;
  /** Extra chest stoop in the pose layer (elders), radians. */
  stoop: number;
  /** Arm-swing multiplier in the gait polish (police restrained, children loose). */
  armSwing: number;
  /** Vertical bounce multiplier (children springy, elders flat). */
  bounce: number;
  /** Breaths per second at rest. */
  breathRate: number;
  greet: GreetStyle;
  /** Clothing detail tokens implemented in humanModel (QC audit). */
  clothing: readonly string[];
  /** Seeded-variant accessories this archetype may wear. */
  variants: readonly string[];
}

export const CAST_PROFILES: Record<NepaliArchetypeId, CastProfile> = {
  hoodieYouth: {
    faceScale: 1, browThick: 1, lip: '#8a5548', wrinkles: false,
    stoop: 0, armSwing: 1, bounce: 1, breathRate: 0.25, greet: 'wave',
    clothing: ['hood', 'ribbed collar', 'zip tape+teeth+pull', 'drawstrings+aglets', 'shoulder/side seams', 'kangaroo pocket stitch', 'hem band', 'jeans pocket stitch+fly seam', 'ribbed cuffs'],
    variants: ['watch', 'hair fringe/side-part/crop'],
  },
  kurtaWoman: {
    faceScale: 0.96, browThick: 0.8, lip: '#9a4a44', wrinkles: false,
    stoop: 0.01, armSwing: 0.85, bounce: 0.8, breathRate: 0.24, greet: 'namaste',
    clothing: ['kurta flare+hem border', 'side-slit shading', 'embroidered placket dots', 'neckline trim', 'dupatta drape+border+fringe', 'sleeve cuffs', 'salwar fold strips', 'shopping bag handles/flap/clasp'],
    variants: ['bangles', 'earrings', 'bindi', 'necklace', 'ponytail length/tie colour'],
  },
  studentBoy: {
    faceScale: 0.98, browThick: 0.9, lip: '#8a5548', wrinkles: false,
    stoop: 0.02, armSwing: 1.05, bounce: 1.05, breathRate: 0.26, greet: 'wave',
    clothing: ['shirt collar', 'button placket+buttons', 'chest pocket', 'sleeve cuffs', 'backpack straps/zip/front pocket/bottle pocket+bottle', 'trouser crease+pockets'],
    variants: ['glasses', 'watch', 'hair fringe/side-part/crop'],
  },
  schoolgirl: {
    faceScale: 1.02, browThick: 0.7, lip: '#96504a', wrinkles: false,
    stoop: 0, armSwing: 0.95, bounce: 1.1, breathRate: 0.28, greet: 'wave',
    clothing: ['uniform collar', 'tie knot/blade/tip stripe', 'shirt buttons', 'skirt pleats+hem band', 'school bag straps/zip/flap'],
    variants: ['hair ribbon', 'ponytail length/tie colour', 'bangles'],
  },
  elderTopi: {
    faceScale: 0.98, browThick: 1.1, lip: '#7d4f42', wrinkles: true,
    stoop: 0.05, armSwing: 0.6, bounce: 0.4, breathRate: 0.2, greet: 'namaste',
    clothing: ['Dhaka topi patterned bands (colour only)', 'daura cross-over panel+ties', 'vest buttons/pocket/seams', 'suruwal drawstring+fold strips', 'shirt cuffs'],
    variants: ['glasses', 'grey moustache', 'prayer beads'],
  },
  elderShawl: {
    faceScale: 0.96, browThick: 0.8, lip: '#7d4a40', wrinkles: true,
    stoop: 0.06, armSwing: 0.55, bounce: 0.35, breathRate: 0.2, greet: 'namaste',
    clothing: ['shawl/sari drape+border+fringe', 'shoulder border', 'blouse sleeve cuffs', 'sari pleats+border hem', 'shopping bag handles/flap'],
    variants: ['bangles', 'earrings', 'bindi', 'grey bun+hairpin'],
  },
  worker: {
    faceScale: 1, browThick: 1.1, lip: '#85503f', wrinkles: false,
    stoop: 0.02, armSwing: 1, bounce: 0.85, breathRate: 0.25, greet: 'nod',
    clothing: ['jacket collar+zip', 'chest pocket flaps', 'shoulder seams', 'cuffs', 'belt+plain buckle', 'jeans pockets/crease', 'work bag straps/flap'],
    variants: ['watch', 'glasses', 'towel over shoulder'],
  },
  jerseyBoy: {
    faceScale: 1.12, browThick: 0.7, lip: '#96504a', wrinkles: false,
    stoop: 0, armSwing: 1.2, bounce: 1.5, breathRate: 0.32, greet: 'wave',
    clothing: ['jersey V collar', 'sleeve bands', 'chest band+side panels', 'shorts hem bands', 'wristband'],
    variants: ['hair fringe/crop', 'wristband colour'],
  },
  floralGirl: {
    faceScale: 1.12, browThick: 0.65, lip: '#9a554c', wrinkles: false,
    stoop: 0, armSwing: 1.1, bounce: 1.4, breathRate: 0.32, greet: 'wave',
    clothing: ['dress bodice seams', 'floral pattern dots on skirt', 'sash+sash bow', 'puff sleeve cuffs', 'hem lace band'],
    variants: ['hair clips/ribbon', 'ponytail length/tie colour', 'bangles'],
  },
  police: {
    faceScale: 1, browThick: 1.05, lip: '#85503f', wrinkles: false,
    stoop: -0.02, armSwing: 0.7, bounce: 0.7, breathRate: 0.23, greet: 'nod',
    clothing: ['cap band+brim', 'plain badge disc (no insignia/text)', 'plain epaulettes', 'chest pocket flaps+buttons', 'placket buttons', 'belt+plain buckle+pouch', 'trouser crease', 'whistle cord (plain)'],
    variants: ['watch', 'cap tilt'],
  },
  vendor: {
    faceScale: 1, browThick: 1.05, lip: '#85503f', wrinkles: false,
    stoop: 0.03, armSwing: 0.9, bounce: 0.8, breathRate: 0.25, greet: 'beckon',
    clothing: ['apron neck strap+waist ties', 'apron pocket divisions+stitch', 'shirt collar+buttons', 'rolled cuffs', 'trouser pockets', 'waist pouch (plain)'],
    variants: ['towel over shoulder', 'watch', 'hair fringe/crop'],
  },
  shopkeeper: {
    faceScale: 1, browThick: 1, lip: '#8a5548', wrinkles: false,
    stoop: 0.01, armSwing: 0.85, bounce: 0.8, breathRate: 0.24, greet: 'namaste',
    clothing: ['shirt collar+buttons', 'chest pocket+plain pen', 'sleeve cuffs', 'belt+plain buckle', 'trouser crease+pockets', 'phone screen/edge/camera dot'],
    variants: ['glasses', 'watch', 'moustache'],
  },
};

/** R86 audit inventory: every archetype + the helmeted rider. */
export const CAST_AUDIT_R86: readonly string[] = [
  'hoodieYouth', 'kurtaWoman', 'studentBoy', 'schoolgirl', 'elderTopi',
  'elderShawl', 'worker', 'jerseyBoy', 'floralGirl', 'police', 'vendor',
  'shopkeeper', 'helmetedRider',
];

/**
 * Skin-tone ramp: absolute hex for authored face/hand detail plus
 * the multiplier applied to the rig's own skin material, paired so
 * authored detail and body skin stay in the same warm family.
 * Lightest first; every entry is a plausible local skin tone.
 */
export const SKIN_RAMP: readonly { hex: string; mul: string }[] = [
  { hex: '#c98f66', mul: '#ffffff' },
  { hex: '#bd845c', mul: '#f0d7b8' },
  { hex: '#b07a52', mul: '#e3bc8f' },
  { hex: '#9c6a44', mul: '#cb9a68' },
  { hex: '#855637', mul: '#a9764a' },
];

const HAIR_YOUNG = ['#17120e', '#1e150f', '#241a12', '#2e2016', '#17120e'] as const;
const HAIR_GREY = ['#a49a8c', '#b8b2a6', '#8f867a', '#c4beb2'] as const;
/** Accent colours for ties/ribbons/bangles/bags — plain, no logos. */
export const ACCENT_COLOURS = ['#b91c2e', '#176b5d', '#d9a441', '#7c3aed', '#2563eb', '#e8e2d4', '#9d2c4a', '#0f766e'] as const;

const hash01 = (n: number) => {
  let x = Math.imul((n | 0) + 1, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519) >>> 0;
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
};

export interface CastVariation {
  skinHex: string;
  skinMul: string;
  hairHex: string;
  /** 0 fringe, 1 side-part, 2 crop (short hair); ponytail length class otherwise. */
  hairStyle: number;
  /** Height scale jitter around the archetype height. */
  heightScale: number;
  /** Width/build scale jitter around the archetype build. */
  buildScale: number;
  accent: string;
  glasses: boolean;
  watch: boolean;
  bangles: boolean;
  bindi: boolean;
  moustache: boolean;
  towel: boolean;
  beads: boolean;
  necklace: boolean;
  /** ROUND 112 jaw stubble (adult/older men only; ~45% seeded). */
  stubble: boolean;
  /** Gait/idle phase offset (seconds) so neighbours never sync. */
  phase: number;
}

/**
 * Seeded per-instance variation. Deterministic in (archetype, seed);
 * consecutive spawn seeds differ in several fields at once, so two
 * neighbours of the same archetype never read as clones at 2 m.
 * Age gates are respected: children never get glasses/moustache,
 * elders always read grey, bindi/bangles only where the profile
 * lists them.
 */
export function castVariation(a: NepaliArchetype, seed: number): CastVariation {
  // R88 QA: unknown/null archetype (corrupt save cast) crashed on
  // profile.variants; fall back to the hoodieYouth profile, and
  // normalize a non-finite seed instead of hashing Infinity.
  const arch = a && CAST_PROFILES[a.id] ? a : null;
  const safeSeed = Number.isFinite(seed) ? seed : 0;
  const s = Math.floor(Math.abs(safeSeed)) * 12 + (arch ? (ARCHETYPE_INDEX.get(arch.id) ?? 0) : 0) * 7919;
  const h = (salt: number) => hash01(s * 17 + salt * 1013);
  const profile = arch ? CAST_PROFILES[arch.id] : CAST_PROFILES.hoodieYouth;
  const has = (token: string) => profile.variants.some((v) => v.includes(token));
  const skin = SKIN_RAMP[Math.min(SKIN_RAMP.length - 1, Math.floor(h(1) * SKIN_RAMP.length))];
  const hairPool = arch?.age === 'older' ? HAIR_GREY : HAIR_YOUNG;
  const child = arch?.age === 'child';
  return {
    skinHex: skin.hex,
    skinMul: skin.mul,
    hairHex: hairPool[Math.floor(h(2) * hairPool.length) % hairPool.length],
    hairStyle: Math.floor(h(3) * 3) % 3,
    heightScale: child ? 0.97 + h(4) * 0.06 : 0.96 + h(4) * 0.08,
    buildScale: 0.93 + h(5) * 0.14,
    accent: ACCENT_COLOURS[Math.floor(h(6) * ACCENT_COLOURS.length) % ACCENT_COLOURS.length],
    glasses: has('glasses') && !child && h(7) < 0.3,
    watch: has('watch') && h(8) < 0.45,
    bangles: has('bangles') && h(9) < 0.65,
    bindi: has('bindi') && h(10) < 0.55,
    moustache: has('moustache') && !child && h(11) < 0.5,
    towel: has('towel') && h(12) < 0.4,
    beads: has('beads') && h(14) < 0.5,
    necklace: has('necklace') && h(15) < 0.5,
    // ROUND 112: salt 16 — earlier fields byte-identical.
    stubble: !!arch && !arch.female && (arch.age === 'adult' || arch.age === 'older') && h(16) < 0.45,
    phase: h(13) * 1.33,
  };
}

/**
 * ROUND 93 — seeded "life" variation: the micro-behaviour that
 * stops neighbours reading as clones in close-up. Blink rhythm,
 * gaze-wander seed, gait asymmetry (everyone favours a side a
 * little), idle weight-shift period, talk rate, per-hand finger
 * curl, hair volume and cloth-fold phase all derive from the
 * same (archetype, seed) pair as castVariation, consuming no
 * shared RNG stream. Pure and deterministic.
 */
export interface LifeVariation {
  /** Seconds between blinks (2.6–5.2; children a touch faster). */
  blinkPeriod: number;
  /** Blink clock offset, seconds. */
  blinkPhase: number;
  /** Occasional double-blink (about a third of people). */
  doubleBlink: boolean;
  /** Seed for stepped gaze targets (look-around holds). */
  gazeSeed: number;
  /** Gait asymmetry −1..1: sign = favoured side, |x| small. */
  asym: number;
  /** Idle weight-shift period, seconds (7–14). */
  shiftPeriod: number;
  /** Talk-gesture rate multiplier (0.8–1.25). */
  talkRate: number;
  /** Resting finger curl per hand, 0..1 (hands never match). */
  handCurlL: number;
  handCurlR: number;
  /** Hair volume scale jitter (0.85–1.2). */
  hairVolume: number;
  /** Cloth drape-fold phase so neighbours' folds differ. */
  foldPhase: number;
  /** ROUND 99 posture: personal stoop offset, radians (profile
   * stoop was identical for every neighbour of an archetype). */
  stoopJitter: number;
  /** ROUND 99 posture: resting head tilt (roll), radians. */
  headTilt: number;
  /** ROUND 99 posture: one shoulder carried lower, radians. */
  shoulderDrop: number;
  /** ROUND 99 age: 0 = full hair colour, 1 = fully grey. Adults
   * grey gradually, elders mostly grey, children/youth never. */
  greyMix: number;
  /** ROUND 99 age: gait bounce scale (elders flatter). */
  bounceScale: number;
  /** ROUND 99 idle fidget seed (occasional head/arm adjust). */
  fidgetSeed: number;
  /** ROUND 99 cloth sun-fade amount 0..0.22 (worn, not new). */
  fadeAmt: number;
}

/**
 * ROUND 99 — blend a hair hex toward grey by `mix` (ageing).
 * Pure, hostile-safe: bad hex/mix returns the input unchanged
 * (or a safe dark brown for a non-string).
 */
export function greyBlendHex(hex: string, mix: number): string {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return '#1e150f';
  const m = Number.isFinite(mix) ? Math.min(1, Math.max(0, mix)) : 0;
  if (m === 0) return hex;
  const grey = [0xb8, 0xb2, 0xa6];
  const rgb = [1, 3, 5].map((i, j) =>
    Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - m) + grey[j] * m));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function lifeVariation(a: NepaliArchetype, seed: number): LifeVariation {
  const arch = a && CAST_PROFILES[a.id] ? a : null;
  const safeSeed = Number.isFinite(seed) ? seed : 0;
  const s = Math.floor(Math.abs(safeSeed)) * 12 + (arch ? (ARCHETYPE_INDEX.get(arch.id) ?? 0) : 0) * 7919;
  const h = (salt: number) => hash01(s * 17 + salt * 1013);
  const child = arch?.age === 'child';
  const older = arch?.age === 'older';
  const adult = arch?.age === 'adult';
  return {
    blinkPeriod: (child ? 2.2 : 2.6) + h(21) * 2.6,
    blinkPhase: h(22) * 5,
    doubleBlink: h(23) < 0.34,
    gazeSeed: Math.floor(h(24) * 100000),
    asym: (h(25) * 2 - 1) * 0.85,
    shiftPeriod: 7 + h(26) * 7,
    talkRate: 0.8 + h(27) * 0.45,
    handCurlL: 0.25 + h(28) * 0.55,
    handCurlR: 0.25 + h(29) * 0.55,
    hairVolume: 0.85 + h(30) * 0.35,
    foldPhase: h(31) * Math.PI * 2,
    // ROUND 99 posture/age/fidget/fade (salts 32+; earlier fields
    // byte-identical so existing neighbours keep their identity).
    stoopJitter: (h(32) * 2 - 1) * (child ? 0.008 : older ? 0.03 : 0.02),
    headTilt: (h(33) * 2 - 1) * 0.045,
    shoulderDrop: (h(34) * 2 - 1) * 0.05,
    greyMix: older ? 0.55 + h(35) * 0.45 : adult ? h(35) * h(35) * 0.42 : 0,
    bounceScale: older ? 0.78 + h(36) * 0.22 : 0.88 + h(36) * 0.27,
    fidgetSeed: Math.floor(h(37) * 100000),
    fadeAmt: h(38) * 0.22,
  };
}

/**
 * ROUND 109 — seeded face/hand proportion variation. Audit gap:
 * R86–R99 authored rich face/hand detail, but every neighbour of
 * an archetype shared the identical nose width, lip fullness,
 * brow weight, cheek/chin form, ear size and finger lengths
 * (only skin/hair/accessory/phase differed), and the skin-pore /
 * hair-strand shader noise is sampled in bind object space, so
 * every clone of a rig carried the identical pore/strand pattern.
 * These seeded scales (same hash family, salts 41+, no shared RNG
 * stream, earlier fields byte-identical) make neighbours differ
 * in the features themselves. Ranges are deliberately narrow —
 * everyday human variation, never caricature; children narrower.
 */
export interface FaceVariation {
  /** Nose bridge/base/alae width scale. */
  noseW: number;
  /** Lip width scale. */
  lipW: number;
  /** Lip fullness (thickness) scale. */
  lipFull: number;
  /** Brow thickness/length scale (on top of profile browThick). */
  browScale: number;
  /** Cheek shading fullness scale. */
  cheek: number;
  /** Chin projection scale. */
  chin: number;
  /** Ear size scale. */
  earScale: number;
  /** Eye-feature spacing offset, metres at k=1 (brow/lid/lash x). */
  eyeGap: number;
  /** Per-finger length jitter (index..little), L then R hand. */
  fingerJitterL: readonly number[];
  fingerJitterR: readonly number[];
  /** Shader noise seed offsets so pore/strand patterns de-clone. */
  skinSeed: number;
  hairSeed: number;
}

export function faceVariation(a: NepaliArchetype, seed: number): FaceVariation {
  const arch = a && CAST_PROFILES[a.id] ? a : null;
  const safeSeed = Number.isFinite(seed) ? seed : 0;
  const s = Math.floor(Math.abs(safeSeed)) * 12 + (arch ? (ARCHETYPE_INDEX.get(arch.id) ?? 0) : 0) * 7919;
  const h = (salt: number) => hash01(s * 17 + salt * 1013);
  const child = arch?.age === 'child';
  const spread = child ? 0.55 : 1; // children: softer variation
  const around = (salt: number, amt: number) => 1 + (h(salt) * 2 - 1) * amt * spread;
  const fingers = (base: number) => [0, 1, 2, 3].map((i) => around(base + i, 0.07));
  return {
    noseW: around(41, 0.16),
    lipW: around(42, 0.13),
    lipFull: around(43, 0.22),
    browScale: around(44, child ? 0.1 : 0.28),
    cheek: around(45, 0.25),
    chin: around(46, 0.2),
    earScale: around(47, 0.14),
    eyeGap: (h(48) * 2 - 1) * 0.0022 * spread,
    fingerJitterL: fingers(49),
    fingerJitterR: fingers(53),
    skinSeed: h(57) * 37.7,
    hairSeed: h(58) * 53.3,
  };
}
