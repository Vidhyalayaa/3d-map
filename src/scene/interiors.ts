import * as THREE from 'three';
import type { Building } from '../data/types';
import { hashString } from '../data/rand';
import { LEVEL_H } from '../data/buildings';
import { minAreaRect, polygonArea } from './roofs';
import type { XZ } from './geometry';
import { ARCHETYPE_BY_ID, archetypeColour, type NepaliArchetypeId } from './nepaliCast';
import { npcDoorAllowed, occupantPresent } from './npcLife';
import {
  INTERIOR_KIND_ID, applyInteriorDetail, classifyInteriorKind, clockHands,
  createTvScreen, interiorHash, type InteriorKindName, type InteriorPaletteLike,
} from './interiorRealism';

/**
 * OVERHAUL PHASE 4 (§8 enterable buildings, §9 doors/keys/access,
 * §10 interior life, §11 interactive objects).
 *
 * Every enterable building gets a real interior generated from its
 * own footprint rectangle + archetype/kind: rooms partition the
 * actual width/depth, floors follow the building height, furniture
 * and occupants are placed per room, and the layout is hash-varied
 * so no two buildings are generic-identical. Layouts are parametric
 * dressing derived from real footprints — never surveyed interiors,
 * never invented business names or sign text. Interiors exist only
 * for the entered/near building (created on door open, disposed
 * when the player leaves the area), so the city-wide cost outside
 * is zero and the Smoothness systems are untouched.
 *
 * Local frame: origin at the footprint-rect centre, +z toward the
 * street front (door wall at z = +depth/2), x along the frontage.
 */

export type InteriorKind = 'house' | 'shop' | 'restaurant' | 'office' | 'school' | 'hospital';

export interface EnterableBuilding {
  id: string;
  kind: InteriorKind;
  /** Real mapped name when the data has one (never invented). */
  name?: string;
  cx: number;
  cz: number;
  /** Rotation so local +z faces the street front. */
  yaw: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  /** Door centre in local x (front wall z = depth/2). */
  doorX: number;
  /** Door centre in world coords + outward normal. */
  door: { x: number; z: number; outX: number; outZ: number };
  locked: boolean;
  keyId: string;
  hash: number;
}

const RETAIL = new Set(['retail', 'commercial', 'shop', 'supermarket', 'kiosk', 'mall', 'department_store', 'convenience', 'market']);

/** Interior kind from data kind/tags/archetype/name; null = not enterable. */
export function classifyInterior(b: Building): InteriorKind | null {
  const kind = (b.kind || '').toLowerCase();
  const name = (b.name || '').toLowerCase();
  const amenity = (b.tags?.amenity || '').toLowerCase();
  const shop = (b.tags?.shop || '').toLowerCase();
  if (['temple', 'church', 'cathedral', 'chapel', 'pagoda', 'shrine', 'mosque', 'religious', 'industrial', 'warehouse', 'shed', 'garage', 'stadium', 'grandstand', 'train_station', 'transportation'].includes(kind)) return null;
  if (b.archetype === 'temple' || b.archetype === 'church' || b.archetype === 'industrial') return null;
  if (kind === 'hospital' || amenity === 'hospital' || amenity === 'clinic' || /hospital|clinic|health post/.test(name)) return 'hospital';
  if (['school', 'university', 'college', 'kindergarten'].includes(kind) || amenity === 'school' || /school|college|campus|vidyalaya/.test(name)) return 'school';
  if (amenity === 'restaurant' || amenity === 'cafe' || amenity === 'fast_food' || /restaurant|hotel|cafe|khaja|bhojanalaya/.test(name)) return 'restaurant';
  if (RETAIL.has(kind) || shop || b.archetype === 'shophouse') return 'shop';
  if (b.archetype === 'office' || b.archetype === 'civic' || ['office', 'government', 'public', 'civic', 'townhall', 'library', 'police', 'fire_station'].includes(kind)) return 'office';
  return 'house';
}

/**
 * Derive the enterable record for a building from its projected
 * outer ring. `roadDistance` picks the street front (the rect side
 * nearest a road), mirroring the facade detailing pass.
 */
export function deriveEnterable(
  b: Building,
  ring: XZ[],
  roadDistance?: (x: number, z: number) => number,
): EnterableBuilding | null {
  if (b.isPart || b.minHeight > 0.5 || ring.length < 3) return null;
  const kind = classifyInterior(b);
  if (!kind) return null;
  const area = polygonArea(ring);
  if (area < 24 || area > 2600 || b.height < 2.6) return null;
  const rect = minAreaRect(ring);
  if (rect.short < 3.6 || rect.long < 4) return null;
  const fill = area / Math.max(rect.area, 1e-6);
  if (fill < 0.62) return null; // L-shaped/complex: interior would not match footprint
  const hash = hashString(b.id);
  const [c0, c1, c2, c3] = rect.corners;
  const sides: [XZ, XZ][] = [[c0, c1], [c1, c2], [c2, c3], [c3, c0]];
  const mid = (s: [XZ, XZ]): XZ => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
  let front = sides[0];
  let bestD = Infinity;
  for (const s of sides) {
    const m = mid(s);
    const d = roadDistance ? roadDistance(m[0], m[1]) : 0;
    // Prefer the long frontage when distances are comparable (shops/houses front the street).
    const len = Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]);
    const score = d - Math.min(len, 14) * 0.12;
    if (score < bestD) { bestD = score; front = s; }
  }
  const m = mid(front);
  const width = Math.hypot(front[1][0] - front[0][0], front[1][1] - front[0][1]);
  const depth = rect.area / Math.max(width, 1e-6);
  if (width < 3.6 || depth < 3.6) return null;
  // Outward normal: away from rect centre.
  let outX = m[0] - rect.centre[0];
  let outZ = m[1] - rect.centre[1];
  const ol = Math.hypot(outX, outZ) || 1;
  outX /= ol; outZ /= ol;
  const yaw = Math.atan2(outX, outZ);
  const doorX = ((hash % 41) / 40 - 0.5) * Math.max(0, width - 3.2) * 0.7;
  // World door point: centre + rotated local (doorX, depth/2).
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const door = {
    x: rect.centre[0] + doorX * cos + (depth / 2) * sin,
    z: rect.centre[1] - doorX * sin + (depth / 2) * cos,
    outX, outZ,
  };
  const floors = Math.max(1, Math.min(3, Math.round(b.height / LEVEL_H)));
  // A few houses/offices are locked; their key is discoverable nearby.
  const locked = (kind === 'house' || kind === 'office') && hash % 6 === 0;
  return {
    id: b.id, kind, name: b.name, cx: rect.centre[0], cz: rect.centre[1],
    yaw, width, depth, height: b.height, floors, doorX, door,
    locked, keyId: `key:${b.id}`, hash,
  };
}

export function toLocal(eb: EnterableBuilding, x: number, z: number): { x: number; z: number } {
  const dx = x - eb.cx, dz = z - eb.cz;
  const cos = Math.cos(eb.yaw), sin = Math.sin(eb.yaw);
  return { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
}

export function toWorld(eb: EnterableBuilding, lx: number, lz: number): { x: number; z: number } {
  const cos = Math.cos(eb.yaw), sin = Math.sin(eb.yaw);
  return { x: eb.cx + lx * cos + lz * sin, z: eb.cz - lx * sin + lz * cos };
}

// ------------------------------------------------------------------
// Layout generation (pure, deterministic from the building hash)
// ------------------------------------------------------------------

export type InteractKind = 'sit' | 'tv' | 'fan' | 'lamp' | 'cupboard' | 'fridge' | 'tap' | 'buy' | 'sleep';

export interface InteriorItem {
  id: string;
  type: string;
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  floor: number;
  solid: boolean;
  interact?: InteractKind;
  label?: string;
}

export interface InteriorRoom { name: string; x0: number; z0: number; x1: number; z1: number; floor: number }
export interface WallSeg { x0: number; z0: number; x1: number; z1: number; floor: number; gapAt?: number; gapW?: number }

export interface InteriorOccupant {
  archetype: NepaliArchetypeId;
  role: string;
  x: number;
  z: number;
  yaw: number;
  floor: number;
  activity: 'counter' | 'browse' | 'sitTv' | 'cook' | 'study' | 'wait' | 'desk' | 'teach' | 'rest';
  line: string;
}

export interface InteriorLayout {
  rooms: InteriorRoom[];
  walls: WallSeg[];
  items: InteriorItem[];
  occupants: InteriorOccupant[];
  palette: { wall: string; accent: string; floor: string; curtain: string; sofa: string; wood: string };
  mirror: boolean;
}

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALLS = ['#f3e9d2', '#eef0e4', '#f6e3d3', '#e8eef2', '#f1e6ee', '#e6f0e2'];
const ACCENTS = ['#b91c2e', '#176b5d', '#1d4e89', '#b45309', '#6d28d9', '#9d2c4a'];
const FLOORS = ['#c9b18c', '#b7a6a0', '#a8b0a4', '#c4a484'];
const CURTAINS = ['#b91c2e', '#176b5d', '#d97706', '#2563eb', '#7c3aed'];
const SOFAS = ['#7c4a2d', '#5b3a29', '#33526b', '#6d213c', '#3f5a3a'];

export function layoutInterior(eb: EnterableBuilding): InteriorLayout {
  const r = rng(eb.hash * 2654435761);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(r() * arr.length) % arr.length];
  const W = eb.width, D = eb.depth;
  const hx = W / 2 - 0.35, hz = D / 2 - 0.35;
  const mirror = r() < 0.5;
  const sx = mirror ? -1 : 1;
  const palette = {
    wall: pick(WALLS), accent: pick(ACCENTS),
    floor: pick(FLOORS), curtain: pick(CURTAINS),
    sofa: pick(SOFAS), wood: pick(['#6b4a2f', '#7a5a3a', '#5a3d28']),
  };
  const rooms: InteriorRoom[] = [];
  const walls: WallSeg[] = [];
  const items: InteriorItem[] = [];
  const occupants: InteriorOccupant[] = [];
  let n = 0;
  const add = (type: string, x: number, z: number, yaw: number, w: number, d: number,
    opts: Partial<InteriorItem> = {}) => {
    // Keep the entry corridor clear so the door never opens into furniture.
    if ((opts.floor ?? 0) === 0 && z > hz - 1.6 && Math.abs(x - eb.doorX) < 1.0) x += x < eb.doorX ? -1.2 : 1.2;
    x = THREE.MathUtils.clamp(x, -hx + w / 2, hx - w / 2);
    z = THREE.MathUtils.clamp(z, -hz + d / 2, hz - d / 2);
    items.push({ id: `${type}-${n++}`, type, x, z, yaw, w, d, floor: 0, solid: true, ...opts });
  };
  const room = (name: string, x0: number, z0: number, x1: number, z1: number, floor = 0) =>
    rooms.push({ name, x0, z0, x1, z1, floor });
  const wall = (x0: number, z0: number, x1: number, z1: number, gapAt?: number, floor = 0) =>
    walls.push({ x0, z0, x1, z1, floor, gapAt, gapW: gapAt === undefined ? undefined : 0.95 });

  const fanLamp = (x: number, z: number, floor = 0) => {
    add('fan', x, z, 0, 1.2, 1.2, { floor, solid: false, interact: 'fan', label: 'ceiling fan' });
    add('lamp', x + 0.9, z, 0, 0.3, 0.3, { floor, solid: false, interact: 'lamp', label: 'light switch' });
  };
  const plant = (x: number, z: number, floor = 0) => add('plant', x, z, r() * 3, 0.45, 0.45, { floor });

  if (eb.kind === 'house') {
    const splitZ = hz - Math.max(2.6, D * 0.42);
    room('sitting room', -hx, splitZ, hx, hz);
    room('kitchen', sx > 0 ? -hx : 0, -hz, sx > 0 ? 0 : hx, splitZ);
    room('bedroom', sx > 0 ? 0 : -hx, -hz, sx > 0 ? hx : 0, splitZ);
    wall(-hx, splitZ, hx, splitZ, eb.doorX * 0.4);
    wall(0, -hz, 0, splitZ, -hz + 1.2);
    // Sitting room: sofa facing TV, table, chairs, rug, cupboard.
    const sofaX = -sx * hx * 0.45;
    add('sofa', sofaX, splitZ + 1.0, Math.PI, 2.0, 0.9, { interact: 'sit', label: 'sofa' });
    add('rug', sofaX, splitZ + 2.0, 0, 2.4, 1.6, { solid: false });
    add('table', sofaX, splitZ + 2.0, 0, 1.1, 0.6);
    add('tv', sofaX, hz - 0.45, Math.PI, 1.25, 0.4, { interact: 'tv', label: 'television' });
    add('chair', sx * (hx - 0.55), splitZ + 1.1, -sx * Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
    add('cupboard', sx * (hx - 0.4), hz - 1.1, -sx * Math.PI / 2, 0.5, 1.2, { interact: 'cupboard', label: 'cupboard' });
    add('shoeRack', eb.doorX + (eb.doorX > 0 ? -1.3 : 1.3), hz - 0.35, 0, 0.9, 0.35);
    plant(-sx * (hx - 0.5), hz - 0.6);
    fanLamp(0, (splitZ + hz) / 2);
    // Kitchen: counter run, stove, sink+tap, fridge, water jar, dining table.
    const kx = sx > 0 ? -hx + 0.4 : hx - 0.4;
    add('kitchenCounter', kx, -hz + 1.6, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0.65, 3.0);
    add('stove', kx, -hz + 0.8, 0, 0.6, 0.6);
    add('tap', kx, -hz + 2.5, 0, 0.55, 0.55, { interact: 'tap', label: 'water tap' });
    add('fridge', sx > 0 ? -0.65 : 0.65, -hz + 0.45, 0, 0.75, 0.7, { interact: 'fridge', label: 'fridge' });
    add('waterJar', kx + sx * 0.75, -hz + 0.45, 0, 0.45, 0.45);
    add('gasCylinder', kx + sx * 0.7, -hz + 1.25, 0, 0.35, 0.35);
    add('diningTable', sx > 0 ? -hx / 2 : hx / 2, splitZ - 1.1, 0, 1.2, 0.8);
    add('chair', (sx > 0 ? -hx / 2 : hx / 2) - 0.85, splitZ - 1.1, Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
    add('chair', (sx > 0 ? -hx / 2 : hx / 2) + 0.85, splitZ - 1.1, -Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
    // Bedroom: bed, wardrobe, study desk.
    const bx = sx > 0 ? hx - 1.0 : -hx + 1.0;
    add('bed', bx, -hz + 1.25, 0, 1.5, 2.1, { interact: 'sleep', label: 'bed' });
    add('wardrobe', sx > 0 ? 0.55 : -0.55, -hz + 0.4, 0, 1.1, 0.6, { interact: 'cupboard', label: 'wardrobe' });
    add('desk', sx > 0 ? hx - 0.5 : -hx + 0.5, splitZ - 0.9, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0.6, 1.2);
    add('chair', sx > 0 ? hx - 1.15 : -hx + 1.15, splitZ - 0.9, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
    fanLamp(sx * hx / 2, -hz + 1.6);
    occupants.push(
      { archetype: pick(['kurtaWoman', 'elderShawl'] as const), role: 'family member', x: sofaX - 0.45, z: splitZ + 1.0, yaw: 0, floor: 0, activity: 'sitTv', line: 'Namaste! Come in, sit down. The television is on.' },
      { archetype: pick(['elderTopi', 'worker', 'hoodieYouth'] as const), role: 'family member', x: sofaX + 0.5, z: splitZ + 1.0, yaw: 0, floor: 0, activity: 'sitTv', line: 'Namaste. Welcome to our home.' },
      { archetype: 'kurtaWoman', role: 'cook', x: kx + sx * 0.85, z: -hz + 1.5, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2, floor: 0, activity: 'cook', line: 'Namaste! Tea is almost ready.' },
    );
    if (W > 9) occupants.push({ archetype: 'studentBoy', role: 'student', x: sx > 0 ? hx - 1.15 : -hx + 1.15, z: splitZ - 0.9, yaw: sx > 0 ? Math.PI / 2 : -Math.PI / 2, floor: 0, activity: 'study', line: 'Namaste! I am finishing my homework.' });
  } else if (eb.kind === 'shop' || eb.kind === 'restaurant') {
    const backZ = -hz + Math.max(1.8, D * 0.28);
    room(eb.kind === 'shop' ? 'shop floor' : 'dining room', -hx, backZ, hx, hz);
    room(eb.kind === 'shop' ? 'store room' : 'kitchen', -hx, -hz, hx, backZ);
    wall(-hx, backZ, hx, backZ, sx * hx * 0.55);
    if (eb.kind === 'shop') {
      add('counter', 0, backZ + 1.15, 0, Math.min(W - 2.2, 4.6), 0.75, { interact: 'buy', label: 'shop counter' });
      const shelfRows = Math.max(2, Math.min(4, Math.floor(W / 3)));
      for (let i = 0; i < shelfRows; i++) {
        const x = -hx + 0.45 + i * ((W - 1.6) / Math.max(1, shelfRows - 1 || 1));
        if (Math.abs(x - eb.doorX) < 1.1) continue;
        add('shelf', x, hz - 1.5, Math.PI / 2, 0.5, 2.2);
      }
      add('shelf', -hx + 0.4, (backZ + hz) / 2, Math.PI / 2, 0.5, Math.max(1.6, D * 0.4));
      add('shelf', hx - 0.4, (backZ + hz) / 2, Math.PI / 2, 0.5, Math.max(1.6, D * 0.4));
      add('fridge', hx - 0.6, backZ + 0.55, 0, 0.8, 0.7, { interact: 'fridge', label: 'drinks fridge' });
      add('crate', -hx + 0.7, hz - 0.6, 0.3, 0.7, 0.7);
      add('crate', -hx + 1.45, hz - 0.55, -0.2, 0.7, 0.7);
      add('stool', sx * (hx - 0.8), backZ + 0.55, 0, 0.45, 0.45, { interact: 'sit', label: 'stool' });
      occupants.push(
        { archetype: 'shopkeeper', role: 'shopkeeper', x: 0.4, z: backZ + 0.45, yaw: 0, floor: 0, activity: 'counter', line: 'Namaste! Welcome. Rice, tea, soap — tell me what you need.' },
        { archetype: pick(['kurtaWoman', 'worker', 'hoodieYouth'] as const), role: 'customer', x: -hx * 0.4, z: hz - 2.3, yaw: Math.PI, floor: 0, activity: 'browse', line: 'Namaste. I am just looking for a few things.' },
        // ROUND 82: counter queue — a second customer waits behind
        // the counter line (queueSlot spacing from npcLife).
        { archetype: pick(['elderShawl', 'kurtaWoman', 'worker'] as const), role: 'customer', x: 0.4, z: backZ + 2.05, yaw: Math.PI, floor: 0, activity: 'wait', line: 'Namaste. I am waiting for my turn at the counter.' },
      );
    } else {
      const tables = Math.max(2, Math.min(6, Math.floor((W * D) / 22)));
      for (let i = 0; i < tables; i++) {
        const x = -hx + 1.4 + (i % 3) * Math.max(2.2, (W - 2.8) / 2);
        const z = hz - 1.6 - Math.floor(i / 3) * 2.4;
        if (z < backZ + 1.2) break;
        add('diningTable', x, z, 0, 1.1, 0.8);
        add('chair', x - 0.85, z, Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
        add('chair', x + 0.85, z, -Math.PI / 2, 0.5, 0.5, { interact: 'sit', label: 'chair' });
      }
      add('counter', sx * (hx - 1.2), backZ + 0.7, 0, 2.0, 0.7, { interact: 'buy', label: 'counter' });
      add('kitchenCounter', 0, -hz + 0.45, 0, Math.min(W - 2, 5), 0.65);
      add('stove', -hx + 0.8, -hz + 0.5, 0, 0.7, 0.6);
      add('tap', hx - 0.8, -hz + 0.5, 0, 0.55, 0.55, { interact: 'tap', label: 'water tap' });
      add('fridge', hx - 0.6, backZ - 0.55, 0, 0.8, 0.7, { interact: 'fridge', label: 'fridge' });
      occupants.push(
        { archetype: 'vendor', role: 'cook', x: 0.6, z: -hz + 1.25, yaw: 0, floor: 0, activity: 'cook', line: 'Namaste! Dal bhat is hot and ready.' },
        { archetype: pick(['worker', 'hoodieYouth'] as const), role: 'customer', x: -hx + 0.55, z: hz - 1.6, yaw: Math.PI / 2, floor: 0, activity: 'sitTv', line: 'Namaste. The food here is good.' },
        { archetype: 'kurtaWoman', role: 'server', x: sx * (hx - 1.2), z: backZ + 1.5, yaw: 0, floor: 0, activity: 'counter', line: 'Namaste! Please sit, I will bring the menu.' },
      );
    }
    plant(hx - 0.55, hz - 0.55);
    fanLamp(0, (backZ + hz) / 2);
  } else if (eb.kind === 'office') {
    const cabinX = sx * hx * 0.35;
    room('office', -hx, -hz, hx, hz);
    room('cabin', sx > 0 ? cabinX : -hx, -hz, sx > 0 ? hx : cabinX, -hz + Math.max(2.4, D * 0.4));
    wall(cabinX, -hz, cabinX, -hz + Math.max(2.4, D * 0.4), -hz + 1.1);
    wall(sx > 0 ? cabinX : -hx, -hz + Math.max(2.4, D * 0.4), sx > 0 ? hx : cabinX, -hz + Math.max(2.4, D * 0.4));
    const desks = Math.max(2, Math.min(6, Math.floor((W * D) / 26)));
    for (let i = 0; i < desks; i++) {
      const x = -hx + 1.5 + (i % 3) * Math.max(2.4, (W - 3) / 2);
      const z = hz - 2.0 - Math.floor(i / 3) * 2.6;
      if (z < -hz + 1.4) break;
      add('desk', x, z, Math.PI, 1.4, 0.7);
      add('chair', x, z - 0.75, 0, 0.5, 0.5, { interact: 'sit', label: 'office chair' });
    }
    add('cupboard', -sx * (hx - 0.4), -hz + 1.4, sx * Math.PI / 2, 0.5, 1.6, { interact: 'cupboard', label: 'file cupboard' });
    add('bench', -hx + 1.2, hz - 0.55, 0, 1.8, 0.5, { interact: 'sit', label: 'waiting bench' });
    add('waterJar', hx - 0.6, hz - 0.6, 0, 0.45, 0.45);
    plant(-hx + 0.55, hz - 0.55);
    fanLamp(0, 0);
    occupants.push(
      { archetype: pick(['worker', 'shopkeeper'] as const), role: 'clerk', x: -hx + 1.5, z: hz - 2.75, yaw: 0, floor: 0, activity: 'desk', line: 'Namaste. Please wait a moment, I will check the file.' },
      { archetype: pick(['kurtaWoman', 'elderTopi'] as const), role: 'visitor', x: -hx + 0.8, z: hz - 0.55, yaw: Math.PI, floor: 0, activity: 'wait', line: 'Namaste. I am waiting for my turn.' },
    );
  } else if (eb.kind === 'school') {
    room('classroom', -hx, -hz, hx, hz);
    add('board', 0, -hz + 0.25, 0, Math.min(W - 2.4, 4.2), 0.18);
    add('desk', 0, -hz + 1.15, 0, 1.3, 0.65);
    const cols = Math.max(2, Math.min(4, Math.floor(W / 2.6)));
    const rows = Math.max(2, Math.min(5, Math.floor(D / 1.7)));
    for (let cxi = 0; cxi < cols; cxi++) for (let rz = 0; rz < rows; rz++) {
      const x = -hx + 1.3 + cxi * ((W - 2.6) / Math.max(1, cols - 1));
      const z = -hz + 2.4 + rz * 1.55;
      if (z > hz - 0.9) continue;
      add('schoolDesk', x, z, Math.PI, 1.15, 0.55);
      add('chair', x, z + 0.55, Math.PI, 0.45, 0.45, { interact: 'sit', label: 'bench' });
    }
    add('cupboard', hx - 0.4, -hz + 1.2, -Math.PI / 2, 0.5, 1.4, { interact: 'cupboard', label: 'book cupboard' });
    plant(-hx + 0.55, hz - 0.55);
    fanLamp(0, 0);
    occupants.push(
      { archetype: pick(['kurtaWoman', 'worker'] as const), role: 'teacher', x: 0.8, z: -hz + 1.15, yaw: 0, floor: 0, activity: 'teach', line: 'Namaste. Class is going on, please come in quietly.' },
      { archetype: 'studentBoy', role: 'student', x: -hx + 1.3, z: -hz + 2.95, yaw: Math.PI, floor: 0, activity: 'study', line: 'Namaste, sir/miss is teaching.' },
      { archetype: 'schoolgirl', role: 'student', x: hx - 1.3, z: -hz + 2.95, yaw: Math.PI, floor: 0, activity: 'study', line: 'Namaste!' },
    );
  } else { // hospital
    const backZ = -hz + Math.max(2.2, D * 0.36);
    room('waiting area', -hx, backZ, hx, hz);
    room('ward', -hx, -hz, hx, backZ);
    wall(-hx, backZ, hx, backZ, sx * hx * 0.4);
    add('counter', sx * (hx - 1.4), backZ + 0.75, 0, 2.4, 0.7, { interact: 'buy', label: 'reception counter' });
    for (let i = 0; i < 3; i++) add('bench', -hx + 1.3 + i * 2.1, hz - 0.6, 0, 1.8, 0.5, { interact: 'sit', label: 'waiting bench' });
    const beds = Math.max(2, Math.min(5, Math.floor(W / 2.6)));
    for (let i = 0; i < beds; i++) {
      const x = -hx + 1.1 + i * ((W - 2.2) / Math.max(1, beds - 1));
      add('hospitalBed', x, -hz + 1.35, 0, 0.95, 2.1, { interact: 'sleep', label: 'ward bed' });
      add('sideTable', x + 0.75, -hz + 0.55, 0, 0.45, 0.45);
    }
    add('cupboard', hx - 0.4, backZ - 0.9, -Math.PI / 2, 0.5, 1.3, { interact: 'cupboard', label: 'medicine cupboard' });
    add('tap', -hx + 0.55, backZ - 0.55, 0, 0.55, 0.55, { interact: 'tap', label: 'wash basin' });
    plant(-hx + 0.55, hz - 0.55);
    fanLamp(0, (backZ + hz) / 2);
    occupants.push(
      { archetype: 'kurtaWoman', role: 'health worker', x: sx * (hx - 1.4), z: backZ + 0.15, yaw: 0, floor: 0, activity: 'counter', line: 'Namaste. Please take a seat, the doctor will see you.' },
      { archetype: pick(['elderShawl', 'elderTopi'] as const), role: 'visitor', x: -hx + 1.0, z: hz - 0.6, yaw: Math.PI, floor: 0, activity: 'wait', line: 'Namaste. We are waiting for the check-up.' },
    );
  }

  // Upper floors: bedrooms/desks reached by the stair along the side wall.
  for (let f = 1; f < eb.floors; f++) {
    room(eb.kind === 'house' ? `bedroom ${f + 1}` : `floor ${f + 1}`, -hx, -hz, hx, hz, f);
    const bx = sx > 0 ? hx - 1.0 : -hx + 1.0;
    if (eb.kind === 'house') {
      add('bed', bx, -hz + 1.25, 0, 1.5, 2.1, { floor: f, interact: 'sleep', label: 'bed' });
      add('wardrobe', -bx * 0.6, -hz + 0.4, 0, 1.2, 0.6, { floor: f, interact: 'cupboard', label: 'wardrobe' });
      add('desk', -sx * (hx - 0.5), hz - 1.2, sx * Math.PI / 2, 0.6, 1.2, { floor: f });
      add('sofa', 0, hz - 1.0, Math.PI, 1.9, 0.9, { floor: f, interact: 'sit', label: 'sofa' });
    } else {
      for (let i = 0; i < 3; i++) {
        add('desk', -hx + 1.6 + i * Math.max(2.4, (W - 3.2) / 2), 0, Math.PI, 1.4, 0.7, { floor: f });
        add('chair', -hx + 1.6 + i * Math.max(2.4, (W - 3.2) / 2), -0.75, 0, 0.5, 0.5, { floor: f, interact: 'sit', label: 'chair' });
      }
      add('cupboard', sx * (hx - 0.4), -hz + 1.2, -sx * Math.PI / 2, 0.5, 1.4, { floor: f, interact: 'cupboard', label: 'cupboard' });
    }
    fanLamp(0, 0, f);
    plant(-hx + 0.55, hz - 0.55, f);
  }
  return { rooms, walls, items, occupants, palette, mirror };
}

// ------------------------------------------------------------------
/**
 * AAA STAGE 5 / A7 (round 67) — building-door swing timing.
 * Replaces the old exponential damp (fast start, long creep,
 * collision unlocked the instant E was pressed) with a timed,
 * eased swing: a short handle/latch pause, ease-in-out travel,
 * and a soft latch at the end of closing (no slam, no overshoot
 * through the frame). The doorway is only passable once the
 * panel has actually swung clear (passable()), so entry/exit
 * can never clip through a still-closed-looking door. A locked
 * attempt rattles the panel a few degrees and settles shut —
 * visible feedback alongside the locked prompt/sound. If the
 * player stands in the swing arc the swing holds instead of
 * pushing through them (update's `blocked` argument).
 */
export const DOOR_OPEN_ANGLE = 1.85;
export const DOOR_PASSABLE_ANGLE = 1.0;
const DOOR_OPEN_TIME = 0.8;
const DOOR_CLOSE_TIME = 0.62;
const DOOR_LATCH_PAUSE = 0.09;
const easeInOut = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

export class DoorSwing {
  angle = 0;
  private from = 0;
  private to = 0;
  private t = 1;
  private duration = DOOR_OPEN_TIME;
  private pause = 0;
  private rattleT = 0;

  constructor(open = false) {
    this.angle = this.from = this.to = open ? DOOR_OPEN_ANGLE : 0;
  }

  get moving(): boolean { return this.t < 1 || this.pause > 0; }
  get targetOpen(): boolean { return this.to > 0; }
  /** True only when the panel has swung clear of the doorway. */
  passable(): boolean { return this.angle >= DOOR_PASSABLE_ANGLE; }

  setOpen(open: boolean): void {
    const target = open ? DOOR_OPEN_ANGLE : 0;
    if (target === this.to && this.moving) return;
    if (target === this.angle && !this.moving) { this.to = target; return; }
    this.from = this.angle;
    this.to = target;
    this.t = 0;
    // Full travel takes the full time; a reversal mid-swing
    // takes proportionally less, so speed stays believable.
    const frac = Math.abs(this.to - this.from) / DOOR_OPEN_ANGLE;
    this.duration = Math.max(0.12, (open ? DOOR_OPEN_TIME : DOOR_CLOSE_TIME) * frac);
    this.pause = DOOR_LATCH_PAUSE;
    this.rattleT = 0;
  }

  /** Locked-door feedback: a short decaying rattle, stays shut. */
  rattle(): void {
    if (this.to === 0 && !this.moving) this.rattleT = 0.45;
  }

  update(dt: number, blocked = false): number {
    if (!Number.isFinite(dt) || dt <= 0) return this.angle;
    if (this.rattleT > 0) {
      this.rattleT = Math.max(0, this.rattleT - dt);
      const k = this.rattleT / 0.45;
      this.angle = Math.abs(Math.sin(this.rattleT * 34)) * 0.045 * k;
      if (this.rattleT === 0) this.angle = 0;
      return this.angle;
    }
    if (this.pause > 0) { this.pause = Math.max(0, this.pause - dt); return this.angle; }
    if (this.t >= 1) return this.angle;
    // Player in the swing arc: hold the panel, never push/clip.
    if (blocked) return this.angle;
    this.t = Math.min(1, this.t + dt / this.duration);
    const k = easeInOut(this.t);
    this.angle = this.from + (this.to - this.from) * k;
    if (this.t >= 1) this.angle = this.to;
    return this.angle;
  }
}

// Persistent in-session state: doors, locks, keys, objects, wallet
// ------------------------------------------------------------------

export type DoorState = 'closed' | 'open' | 'locked';

interface BuildingState {
  door: DoorState;
  objects: Map<string, boolean>;
  visited: boolean;
}

export const SHOP_GOODS = [
  { name: 'rice (1 kg)', price: 95 }, { name: 'tea packet', price: 120 },
  { name: 'soap', price: 60 }, { name: 'biscuits', price: 40 },
  { name: 'cooking oil (1 l)', price: 210 }, { name: 'dal bhat plate', price: 180 },
] as const;

export class InteriorStore {
  private states = new Map<string, BuildingState>();
  readonly keys = new Set<string>();
  wallet = 500;
  private buyCount = 0;

  private state(eb: EnterableBuilding): BuildingState {
    let s = this.states.get(eb.id);
    if (!s) {
      s = { door: eb.locked ? 'locked' : 'closed', objects: new Map(), visited: false };
      this.states.set(eb.id, s);
    }
    return s;
  }

  doorState(eb: EnterableBuilding): DoorState { return this.state(eb).door; }
  visited(eb: EnterableBuilding): boolean { return this.state(eb).visited; }
  markVisited(eb: EnterableBuilding) { this.state(eb).visited = true; }
  hasKey(eb: EnterableBuilding): boolean { return this.keys.has(eb.keyId); }

  /** Where the discoverable key lies: by the door planter/step. */
  keySpot(eb: EnterableBuilding): { x: number; z: number } {
    return toWorld(eb, eb.doorX + 1.15, eb.depth / 2 + 0.55);
  }

  pickupKey(eb: EnterableBuilding): string {
    this.keys.add(eb.keyId);
    return 'Picked up a brass key from beside the door planter.';
  }

  /** E on the door. Returns the status line to show. */
  useDoor(eb: EnterableBuilding): string {
    const s = this.state(eb);
    if (s.door === 'locked') {
      if (this.hasKey(eb)) {
        s.door = 'open';
        return 'The brass key turns — door unlocked and open.';
      }
      return 'Locked. The key must be kept somewhere nearby…';
    }
    s.door = s.door === 'open' ? 'closed' : 'open';
    return s.door === 'open' ? 'Door opened.' : 'Door closed.';
  }

  /**
   * ROUND 82: an NPC uses this building's door (staff/resident/
   * customer by role + hour, npcLife.npcDoorAllowed). Opens the
   * shared door state so the existing DoorSwing animation plays
   * for anyone watching; returns false when not allowed (locked
   * to them / closed hours) — NPCs never break in.
   */
  npcUseDoor(eb: EnterableBuilding, role: 'staff' | 'resident' | 'customer' | 'visitor' | 'student', hour: number): boolean {
    const s = this.state(eb);
    if (!npcDoorAllowed({ locked: s.door === 'locked', buildingKind: eb.kind, role, hour })) return false;
    s.door = 'open';
    return true;
  }

  /** ROUND 82: NPC closes the door behind them (never locks the
   *  player in/out — only an open, unlocked door closes). */
  npcCloseDoor(eb: EnterableBuilding): void {
    const s = this.state(eb);
    if (s.door === 'open') s.door = 'closed';
  }

  lockDoor(eb: EnterableBuilding): string {
    const s = this.state(eb);
    if (!this.hasKey(eb)) return 'You need the key to lock this door.';
    s.door = 'locked';
    return 'Door locked with the brass key.';
  }

  objectOn(eb: EnterableBuilding, itemId: string): boolean {
    return this.state(eb).objects.get(itemId) ?? false;
  }

  toggleObject(eb: EnterableBuilding, item: InteriorItem): string {
    const s = this.state(eb);
    const on = !(s.objects.get(item.id) ?? false);
    s.objects.set(item.id, on);
    switch (item.interact) {
      case 'tv': return on ? 'Television on — a Nepali serial is playing.' : 'Television off.';
      case 'fan': return on ? 'Ceiling fan spinning.' : 'Ceiling fan slowing to a stop.';
      case 'lamp': return on ? 'Light on.' : 'Light off.';
      case 'cupboard': return on ? `${cap(item.label ?? 'cupboard')} opened — folded clothes and blankets inside.` : `${cap(item.label ?? 'cupboard')} closed.`;
      case 'fridge': return on ? 'Fridge opened — vegetables, milk and a water bottle inside.' : 'Fridge closed.';
      case 'tap': return on ? 'Tap running — clean water splashes into the basin.' : 'Tap closed.';
      default: return on ? 'Done.' : 'Done.';
    }
  }

  buy(eb: EnterableBuilding): string {
    const good = SHOP_GOODS[this.buyCount % SHOP_GOODS.length];
    if (this.wallet < good.price) return `Not enough money for ${good.name} (Rs ${good.price}). Wallet: Rs ${this.wallet}.`;
    this.wallet -= good.price;
    this.buyCount++;
    return eb.kind === 'restaurant'
      ? `Ordered ${good.name} — Rs ${good.price}. Wallet: Rs ${this.wallet}.`
      : `Bought ${good.name} — Rs ${good.price}. Wallet: Rs ${this.wallet}.`;
  }

  /** OVERHAUL PHASE 6 (§27): persistent snapshot — door/lock
   *  states, keys, object toggles, visited flags and wallet
   *  survive save/load and never reset on area/camera change. */
  serialize(): unknown {
    return {
      wallet: this.wallet,
      buyCount: this.buyCount,
      keys: [...this.keys],
      buildings: [...this.states.entries()].map(([id, s]) => ({
        id, door: s.door, visited: s.visited,
        objects: [...s.objects.entries()],
      })),
    };
  }

  restore(data: unknown): void {
    // Stage 8: a legacy/corrupt save with no interior snapshot must
    // RESET doors/keys/wallet, not silently keep the previous game.
    if (!data || typeof data !== 'object') { this.reset(); return; }
    const r = data as {
      wallet?: unknown; buyCount?: unknown; keys?: unknown;
      buildings?: { id?: unknown; door?: unknown; visited?: unknown; objects?: unknown }[];
    };
    this.wallet = typeof r.wallet === 'number' && Number.isFinite(r.wallet)
      ? Math.min(1e9, Math.max(0, r.wallet)) : 500;
    // Stage 8: NaN buyCount made SHOP_GOODS[NaN] undefined and buy() threw.
    this.buyCount = typeof r.buyCount === 'number' && Number.isFinite(r.buyCount)
      ? Math.min(1e6, Math.max(0, Math.floor(r.buyCount))) : 0;
    this.keys.clear();
    if (Array.isArray(r.keys)) {
      for (const k of r.keys.slice(0, 500)) if (typeof k === 'string') this.keys.add(k.slice(0, 120));
    }
    this.states.clear();
    if (Array.isArray(r.buildings)) {
      for (const b of r.buildings.slice(0, 2000)) {
        if (!b || typeof b !== 'object' || typeof b.id !== 'string') continue;
        const objects = new Map<string, boolean>();
        if (Array.isArray(b.objects)) {
          for (const pair of b.objects.slice(0, 200)) {
            if (Array.isArray(pair) && typeof pair[0] === 'string') {
              objects.set(pair[0].slice(0, 80), pair[1] === true);
            }
          }
        }
        this.states.set(b.id.slice(0, 160), {
          door: b.door === 'open' || b.door === 'locked' ? b.door : 'closed',
          visited: b.visited === true,
          objects,
        });
      }
    }
  }

  /** New game: forget doors/keys/objects, reset the wallet. */
  reset(): void {
    this.states.clear();
    this.keys.clear();
    this.wallet = 500;
    this.buyCount = 0;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function doorPrompt(eb: EnterableBuilding, store: InteriorStore, inside: boolean): string {
  const st = store.doorState(eb);
  const what = eb.name ? eb.name : eb.kind === 'house' ? 'house' : eb.kind;
  if (st === 'locked') return store.hasKey(eb) ? `E — unlock the ${what} door` : `Locked ${what} door`;
  if (st === 'open') return inside ? 'E — close the door' : `Walk in to enter the ${what} · E closes the door`;
  return `E — open the ${what} door`;
}

// ------------------------------------------------------------------
// Collision (pure): walls, partitions, furniture, stairs
// ------------------------------------------------------------------

export const FLOOR_H = 3.05;
/** Stair run along the -x wall: from z=stairZ0 (bottom) rising toward -z. */
export function stairRun(eb: EnterableBuilding) {
  const hz = eb.depth / 2 - 0.35;
  return { x: -eb.width / 2 + 0.85, z0: hz - 0.4, z1: Math.max(-hz + 0.4, hz - 4.6), w: 0.95 };
}

/** Ground height for a local point given the player's current floor band. */
export function interiorGroundY(eb: EnterableBuilding, lx: number, lz: number, currentY: number): number {
  if (eb.floors < 2) return 0;
  const s = stairRun(eb);
  const onStair = Math.abs(lx - s.x) < s.w / 2 + 0.25 && lz <= s.z0 + 0.3 && lz >= s.z1 - 0.3;
  const floor = Math.max(0, Math.min(eb.floors - 1, Math.round(currentY / FLOOR_H)));
  if (onStair) {
    const t = THREE.MathUtils.clamp((s.z0 - lz) / Math.max(0.1, s.z0 - s.z1), 0, 1);
    // Stage 8 bug: the old nearest-band base flipped a whole floor
    // mid-stair (ground target oscillated +3.05 m every other frame
    // around half height). Pick the flight whose height at this
    // point on the run is closest to the player's current height —
    // continuous climbing, descending and across landings.
    let base = 0, best = Infinity;
    for (let f = 0; f < eb.floors - 1; f++) {
      const d = Math.abs((f + t) * FLOOR_H - currentY);
      if (d < best) { best = d; base = f; }
    }
    return (base + t) * FLOOR_H;
  }
  return floor * FLOOR_H;
}

export function interiorCollides(
  eb: EnterableBuilding, layout: InteriorLayout,
  lx: number, lz: number, radius: number,
  doorOpen: boolean, groundY: number,
  doorAngle?: number,
): boolean {
  const hx = eb.width / 2 - 0.18, hz = eb.depth / 2 - 0.18;
  const floor = Math.max(0, Math.min(eb.floors - 1, Math.round(groundY / FLOOR_H)));
  const onStair = eb.floors > 1 && Math.abs(lx - stairRun(eb).x) < 0.85 && lz < hz;
  // Exterior walls (door gap on the front wall, ground floor only).
  if (Math.abs(lx) > hx - radius) return true;
  if (lz < -hz + radius) return true;
  if (lz > hz - radius) {
    // Stage 5: when the live swing angle is known, the doorway
    // only opens once the panel has swung clear of it.
    const throughDoor = floor === 0 && doorOpen
      && (doorAngle === undefined || doorAngle >= DOOR_PASSABLE_ANGLE)
      && Math.abs(lx - eb.doorX) < 0.52 - radius * 0.4;
    if (!throughDoor) return true;
  }
  // Stairwell hole guard on upper floors: only the stair strip is open.
  if (floor > 0 && !onStair) {
    const s = stairRun(eb);
    if (Math.abs(lx - s.x) < s.w / 2 + radius && lz > s.z1 - 0.4 && lz < s.z0 + 0.4 && groundY > FLOOR_H * floor - 0.4) {
      // beside the well is railed
      if (Math.abs(lx - s.x) > s.w / 2 - radius) return true;
    }
  }
  for (const w of layout.walls) {
    if (w.floor !== floor) continue;
    const dx = w.x1 - w.x0, dz = w.z1 - w.z0;
    const len2 = dx * dx + dz * dz || 1;
    const t = THREE.MathUtils.clamp(((lx - w.x0) * dx + (lz - w.z0) * dz) / len2, 0, 1);
    const px = w.x0 + dx * t, pz = w.z0 + dz * t;
    if (Math.hypot(lx - px, lz - pz) < radius + 0.06) {
      if (w.gapAt !== undefined) {
        const along = Math.abs(dx) > Math.abs(dz) ? lx : lz;
        if (Math.abs(along - w.gapAt) < (w.gapW ?? 0.95) / 2 - radius * 0.3) continue;
      }
      return true;
    }
  }
  for (const it of layout.items) {
    if (!it.solid || it.floor !== floor) continue;
    const cos = Math.cos(-it.yaw), sin = Math.sin(-it.yaw);
    const dx = lx - it.x, dz = lz - it.z;
    const px = dx * cos - dz * sin, pz = dx * sin + dz * cos;
    if (Math.abs(px) < it.w / 2 + radius * 0.8 && Math.abs(pz) < it.d / 2 + radius * 0.8) return true;
  }
  for (const o of layout.occupants) {
    if (o.floor !== floor) continue;
    if (Math.hypot(lx - o.x, lz - o.z) < radius + 0.30) return true;
  }
  return false;
}

// ------------------------------------------------------------------
// Geometry: static interior merged into ONE vertex-coloured mesh;
// only door/cupboard/fridge/fan/TV/occupants are dynamic nodes.
// ------------------------------------------------------------------

class BoxBatch {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  // ROUND 97: per-vertex local pos / half extents / material kind /
  // seed for the interior detail shader (interiorRealism.ts).
  private loc: number[] = [];
  private half: number[] = [];
  private kind: number[] = [];
  private seedAttr: number[] = [];
  private boxes = 0;
  private c = new THREE.Color();
  /** Palette for colour->kind classification (set by buildInterior). */
  palette: InteriorPaletteLike | null = null;

  constructor(private readonly seed = 0) {}

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, yaw = 0, kind?: InteriorKindName) {
    this.c.set(color);
    const kindId = INTERIOR_KIND_ID[classifyInteriorKind(color, this.palette, kind)];
    const boxSeed = interiorHash(this.seed, this.boxes++);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const faces: [number, number, number, number[][]][] = [
      [0, 1, 0, [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]],
      [0, -1, 0, [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]]],
      [0, 0, 1, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
      [0, 0, -1, [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
      [1, 0, 0, [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
      [-1, 0, 0, [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
    ];
    for (const [nx, ny, nz, corners] of faces) {
      const shade = ny === 1 ? 1 : ny === -1 ? 0.55 : nz !== 0 ? 0.86 : 0.74;
      const idx = [0, 1, 2, 0, 2, 3];
      for (const i of idx) {
        const [cx, cy, cz] = corners[i];
        const lx = cx * w / 2, lz = cz * d / 2;
        this.pos.push(x + lx * cos + lz * sin, y + cy * h / 2, z - lx * sin + lz * cos);
        this.nor.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
        this.col.push(this.c.r * shade, this.c.g * shade, this.c.b * shade);
        this.loc.push(lx, cy * h / 2, lz);
        this.half.push(w / 2, h / 2, d / 2);
        this.kind.push(kindId);
        this.seedAttr.push(boxSeed);
      }
    }
  }

  build(name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aIntLocal', new THREE.Float32BufferAttribute(this.loc, 3));
    g.setAttribute('aIntHalf', new THREE.Float32BufferAttribute(this.half, 3));
    g.setAttribute('aIntKind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute('aIntSeed', new THREE.Float32BufferAttribute(this.seedAttr, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    applyInteriorDetail(mat, this.seed);
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.receiveShadow = true;
    return m;
  }
}

const GOODS = ['#b91c2e', '#d97706', '#176b5d', '#2563eb', '#e7e0cf', '#7c3aed', '#059669', '#f59e0b'];
const BOOKS = ['#7f1d1d', '#1e3a5f', '#14532d', '#713f12', '#4a044e', '#e7e0cf'];

function furniture(batch: BoxBatch, it: InteriorItem, pal: InteriorLayout['palette'], seed: number) {
  const r = rng(seed + it.id.length * 131);
  const y0 = it.floor * FLOOR_H;
  const B = (dx: number, dy: number, dz: number, w: number, h: number, d: number, color: string, yaw = 0) => {
    const cos = Math.cos(it.yaw), sin = Math.sin(it.yaw);
    // ROUND 97: shelf/counter goods + books get the plain label-band
    // kind; wood/fabric/etc. classify from palette + colour.
    const hint = GOODS.includes(color) || BOOKS.includes(color) ? 'goods' as const : undefined;
    batch.box(it.x + dx * cos + dz * sin, y0 + dy, it.z - dx * sin + dz * cos, w, h, d, color, it.yaw + yaw, hint);
  };
  const wood = pal.wood, darkWood = '#4a3421';
  switch (it.type) {
    case 'sofa':
      B(0, 0.28, 0, it.w, 0.42, it.d, pal.sofa);
      B(0, 0.62, -it.d / 2 + 0.14, it.w, 0.62, 0.28, pal.sofa);
      B(-it.w / 2 + 0.14, 0.52, 0, 0.28, 0.55, it.d, pal.sofa);
      B(it.w / 2 - 0.14, 0.52, 0, 0.28, 0.55, it.d, pal.sofa);
      B(-it.w / 4, 0.52, 0.05, it.w / 2 - 0.2, 0.14, it.d - 0.35, pal.accent);
      B(it.w / 4, 0.52, 0.05, it.w / 2 - 0.2, 0.14, it.d - 0.35, '#e7e0cf');
      break;
    case 'chair': case 'stool':
      B(0, 0.45, 0, 0.46, 0.07, 0.44, wood);
      if (it.type === 'chair') B(0, 0.78, -0.2, 0.46, 0.62, 0.06, wood);
      for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]] as const)
        B(lx, 0.22, lz, 0.05, 0.45, 0.05, darkWood);
      break;
    case 'bench':
      B(0, 0.45, 0, it.w, 0.08, it.d, wood);
      B(0, 0.78, -it.d / 2 + 0.05, it.w, 0.5, 0.06, wood);
      B(-it.w / 2 + 0.1, 0.22, 0, 0.08, 0.45, it.d - 0.1, darkWood);
      B(it.w / 2 - 0.1, 0.22, 0, 0.08, 0.45, it.d - 0.1, darkWood);
      break;
    case 'table': case 'diningTable': case 'desk': case 'sideTable':
      B(0, it.type === 'sideTable' ? 0.55 : 0.74, 0, it.w, 0.06, it.d, wood);
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
        B(lx * (it.w / 2 - 0.07), 0.36, lz * (it.d / 2 - 0.07), 0.06, 0.72, 0.06, darkWood);
      if (it.type === 'desk') { B(-it.w / 4, 0.8, 0, 0.42, 0.04, 0.3, '#e7e0cf'); B(it.w / 4, 0.82, 0, 0.3, 0.1, 0.24, BOOKS[Math.floor(r() * 6)]); }
      if (it.type === 'diningTable') { B(0, 0.8, 0, 0.34, 0.05, 0.34, '#e8e3d5'); B(0.3, 0.82, 0.15, 0.12, 0.09, 0.12, '#b45309'); }
      break;
    case 'schoolDesk':
      B(0, 0.72, 0, it.w, 0.06, it.d, '#9a7b52');
      B(-it.w / 2 + 0.06, 0.36, 0, 0.06, 0.72, it.d - 0.08, '#5a4632');
      B(it.w / 2 - 0.06, 0.36, 0, 0.06, 0.72, it.d - 0.08, '#5a4632');
      B(-0.25, 0.78, 0, 0.34, 0.04, 0.26, '#f1f5f9');
      B(0.28, 0.79, 0, 0.26, 0.07, 0.2, BOOKS[Math.floor(r() * 6)]);
      break;
    case 'bed': case 'hospitalBed': {
      const frame = it.type === 'hospitalBed' ? '#9db3ba' : wood;
      B(0, 0.32, 0, it.w, 0.28, it.d, frame);
      B(0, 0.52, 0, it.w - 0.08, 0.16, it.d - 0.08, '#f3efe4');
      B(0, 0.56, it.d * 0.18, it.w - 0.1, 0.09, it.d * 0.58, it.type === 'hospitalBed' ? '#bcd3da' : pal.accent);
      B(0, 0.62, -it.d / 2 + 0.32, it.w * 0.55, 0.13, 0.42, '#ffffff');
      B(0, 0.62, -it.d / 2 + 0.05, it.w, 0.75, 0.09, frame);
      break;
    }
    case 'counter':
      B(0, 0.52, 0, it.w, 1.04, it.d, wood);
      B(0, 1.07, 0, it.w + 0.1, 0.06, it.d + 0.1, '#3d2b1a');
      B(-it.w / 2 + 0.5, 1.22, 0, 0.42, 0.24, 0.4, '#374151'); // till, no lettering
      for (let i = 0; i < Math.floor(it.w); i++) B(-it.w / 2 + 0.9 + i * 0.55, 1.2, 0.1, 0.3, 0.2, 0.3, GOODS[Math.floor(r() * GOODS.length)]);
      break;
    case 'shelf':
      for (let s = 0; s < 4; s++) {
        B(0, 0.35 + s * 0.52, 0, it.w, 0.05, it.d, wood);
        const jars = Math.floor(it.d / 0.34);
        for (let j = 0; j < jars; j++) {
          if (r() < 0.15) continue;
          B(0, 0.52 + s * 0.52, -it.d / 2 + 0.22 + j * 0.34, 0.3, 0.34, 0.26, GOODS[Math.floor(r() * GOODS.length)]);
        }
      }
      B(0, 1.05, -it.d / 2 + 0.04, it.w, 2.1, 0.07, darkWood);
      B(0, 1.05, it.d / 2 - 0.04, it.w, 2.1, 0.07, darkWood);
      break;
    case 'cupboard': case 'wardrobe':
      B(0, 1.0, 0, it.w, 2.0, it.d, wood); // carcass; doors are dynamic
      B(0, 2.04, 0, it.w + 0.06, 0.08, it.d + 0.06, darkWood);
      for (let s = 0; s < 3; s++) B(0, 0.45 + s * 0.55, 0.1, it.w - 0.25, 0.3, it.d - 0.35, GOODS[Math.floor(r() * GOODS.length)]);
      break;
    case 'fridge':
      B(0, 0.85, 0, it.w, 1.7, it.d, '#d7dde2');
      B(0, 1.15, 0.12, it.w - 0.18, 0.9, it.d - 0.3, '#eef4f2');
      B(-0.15, 0.85, 0.14, 0.18, 0.5, 0.2, '#7fb069');
      B(0.16, 0.7, 0.14, 0.16, 0.34, 0.18, '#e8e3d5');
      break;
    case 'kitchenCounter':
      B(0, 0.45, 0, it.w, 0.9, it.d, '#8a6a4a');
      B(0, 0.93, 0, it.w + 0.05, 0.06, it.d + 0.05, '#4b4f52');
      for (let i = 0; i < Math.floor(it.d > it.w ? it.d : it.w); i++) {
        const along = -Math.max(it.w, it.d) / 2 + 0.5 + i * 0.62;
        if (it.d > it.w) B(0, 1.06, along, 0.34, 0.2, 0.34, GOODS[Math.floor(r() * GOODS.length)]);
        else B(along, 1.06, 0, 0.34, 0.2, 0.34, GOODS[Math.floor(r() * GOODS.length)]);
      }
      break;
    case 'stove':
      B(0, 0.42, 0, it.w, 0.84, it.d, '#3a3f44');
      B(-0.14, 0.88, -0.12, 0.24, 0.05, 0.24, '#17191c');
      B(0.15, 0.88, 0.13, 0.2, 0.05, 0.2, '#17191c');
      B(-0.14, 1.02, -0.12, 0.3, 0.22, 0.3, '#8d99a3'); // pot
      break;
    case 'tap':
      B(0, 0.42, 0, it.w, 0.84, it.d, '#c8cfd4');
      B(0, 0.88, 0, it.w - 0.12, 0.08, it.d - 0.12, '#eef2f4');
      B(0, 1.08, -it.d / 2 + 0.1, 0.06, 0.34, 0.06, '#8d99a3');
      B(0, 1.24, -it.d / 2 + 0.24, 0.06, 0.06, 0.34, '#8d99a3');
      break;
    case 'waterJar':
      B(0, 0.3, 0, 0.42, 0.6, 0.42, '#9a5a34');
      B(0, 0.66, 0, 0.26, 0.14, 0.26, '#7c4526');
      break;
    case 'gasCylinder':
      B(0, 0.3, 0, 0.32, 0.6, 0.32, '#b91c2e');
      B(0, 0.66, 0, 0.14, 0.12, 0.14, '#7f1d1d');
      break;
    case 'tv':
      B(0, 0.3, 0, it.w, 0.55, it.d, wood);
      B(0, 1.12, 0, 1.15, 0.68, 0.07, '#101216');
      break;
    case 'rug':
      B(0, 0.03, 0, it.w, 0.035, it.d, pal.accent);
      B(0, 0.045, 0, it.w - 0.4, 0.02, it.d - 0.4, '#e7dcc3');
      break;
    case 'plant':
      B(0, 0.18, 0, 0.36, 0.36, 0.36, '#9a5a34');
      B(0, 0.62, 0, 0.5, 0.55, 0.5, '#3f6b35');
      B(0.12, 0.92, 0.08, 0.34, 0.4, 0.34, '#4d7d40');
      break;
    case 'crate':
      B(0, 0.28, 0, it.w, 0.56, it.d, '#8a6a4a');
      for (let i = 0; i < 6; i++) B(-0.2 + (i % 3) * 0.2, 0.62, -0.14 + Math.floor(i / 3) * 0.28, 0.17, 0.15, 0.17, i % 2 ? '#d97706' : '#7fb069');
      break;
    case 'shoeRack':
      B(0, 0.22, 0, it.w, 0.44, it.d, wood);
      for (let i = 0; i < 3; i++) B(-0.28 + i * 0.28, 0.5, 0, 0.2, 0.1, 0.28, GOODS[Math.floor(r() * GOODS.length)]);
      break;
    case 'board':
      B(0, 1.55, 0, it.w, 1.15, 0.07, '#23483a');
      B(0, 1.55, 0.05, it.w - 0.3, 0.85, 0.02, '#2c5a49');
      break;
    default:
      B(0, 0.4, 0, it.w, 0.8, it.d, wood);
  }
}

/** Low-mesh Phase-2 cast figure for interiors (~16 nodes). */
/**
 * ROUND 99 browse motion (pure): dwell at a shelf, walk to the
 * next, dwell — instead of the constant sine slide (feet glided
 * with no step bob, facing swinging continuously). 16 s cycle,
 * offset -1.1..1.1 m, `moving` 0..1 for step bob/facing.
 * Hostile-safe.
 */
export function browseMotion(time: number): { offset: number; moving: number } {
  if (!Number.isFinite(time)) return { offset: 0, moving: 0 };
  const cycle = 16;
  const t = ((time % cycle) + cycle) % cycle;
  const seg = (from: number, to: number, t0: number, t1: number) => {
    const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const s = f * f * (3 - 2 * f);
    return { offset: from + (to - from) * s, moving: Math.sin(f * Math.PI) };
  };
  if (t < 5) return { offset: -1.1, moving: 0 }; // dwell, browsing
  if (t < 8) return seg(-1.1, 1.1, 5, 8); // walk along the shelf
  if (t < 13) return { offset: 1.1, moving: 0 }; // dwell
  return seg(1.1, -1.1, 13, 16); // walk back
}

/** ROUND 99 occupant blink (pure): seeded period/phase, 0..1. */
export function occupantBlink(time: number, seed: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(seed)) return 0;
  const period = 2.8 + interiorHash(seed, 41) * 2.4;
  const local = (((time + interiorHash(seed, 43) * 5) % period) + period) % period;
  if (local > 0.32) return 0;
  return local < 0.09 ? local / 0.09 : local < 0.16 ? 1 : 1 - (local - 0.16) / 0.16;
}

function occupantFigure(o: InteriorOccupant, seed: number): THREE.Group {
  const a = ARCHETYPE_BY_ID.get(o.archetype)!;
  const { top, bottom } = archetypeColour(a, seed);
  const g = new THREE.Group();
  g.name = `occupant-${o.role}`;
  const batch = new BoxBatch(seed);
  const skin = ['#b07a4f', '#8d5524', '#c68863', '#a0663a'][seed % 4];
  const hairC = a.hair.startsWith('grey') ? '#c9c9c4' : '#1d150e';
  const seated = o.activity === 'sitTv' || o.activity === 'study' || o.activity === 'wait' || o.activity === 'desk';
  const hipY = seated ? 0.5 : 0.88;
  const s = a.height / 1.72;
  // Legs (bent when seated), torso, head, hair/accessory.
  if (seated) {
    batch.box(-0.11, 0.46, 0.22, 0.13, 0.13, 0.44, bottom, 0, 'fabric');
    batch.box(0.11, 0.46, 0.22, 0.13, 0.13, 0.44, bottom, 0, 'fabric');
    batch.box(-0.11, 0.22, 0.42, 0.11, 0.44, 0.11, bottom, 0, 'fabric');
    batch.box(0.11, 0.22, 0.42, 0.11, 0.44, 0.11, bottom, 0, 'fabric');
  } else {
    batch.box(-0.11, 0.44, 0, 0.14, 0.88, 0.15, bottom, 0, 'fabric');
    batch.box(0.11, 0.44, 0, 0.14, 0.88, 0.15, bottom, 0, 'fabric');
  }
  batch.box(-0.11, 0.035, seated ? 0.46 : 0.05, 0.12, 0.07, 0.26, '#3a332c');
  batch.box(0.11, 0.035, seated ? 0.46 : 0.05, 0.12, 0.07, 0.26, '#3a332c');
  if (a.accessory === 'kurta' || a.accessory === 'dress' || a.accessory === 'shawl') {
    batch.box(0, hipY + 0.18, 0, 0.42, 0.62, 0.3, top, 0, 'fabric'); // kurta/dress flare
  }
  batch.box(0, hipY + 0.34, 0, 0.4, 0.58, 0.24, top, 0, 'fabric');
  if (a.accessory === 'apron') batch.box(0, hipY + 0.26, 0.14, 0.34, 0.52, 0.04, '#e7e0cf', 0, 'fabric');
  if (a.accessory === 'uniform') batch.box(0, hipY + 0.42, 0.13, 0.09, 0.4, 0.03, '#7f1d1d', 0, 'fabric'); // tie
  if (a.accessory === 'backpack') batch.box(0, hipY + 0.36, -0.2, 0.34, 0.44, 0.16, '#334155', 0, 'fabric');
  if (a.accessory === 'topiVest') batch.box(0, hipY + 0.34, 0.13, 0.42, 0.56, 0.03, '#4a3b2c', 0, 'fabric'); // vest front
  const body = batch.build('occupant-body');
  g.add(body);
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, hipY + 0.72, 0);
  const hb = new BoxBatch(seed + 7);
  hb.box(0, 0.1, 0, 0.23, 0.27, 0.24, skin, 0, 'skin');
  // ROUND 97 face: eyes, brows, nose, lips, ears (heads were
  // featureless boxes). Seeded eye spacing keeps neighbours apart.
  const eyeX = 0.052 + interiorHash(seed, 11) * 0.01;
  for (const sx of [-1, 1] as const) {
    hb.box(sx * eyeX, 0.145, 0.122, 0.034, 0.026, 0.012, '#241a12');
    hb.box(sx * eyeX, 0.19, 0.122, 0.05, 0.013, 0.012, hairC, 0, 'hair');
    hb.box(sx * 0.122, 0.1, 0, 0.02, 0.07, 0.05, skin, 0, 'skin'); // ear
  }
  hb.box(0, 0.085, 0.132, 0.036, 0.07, 0.03, skin, 0, 'skin'); // nose
  hb.box(0, 0.012, 0.122, 0.056, 0.018, 0.012, '#9a5a4a', 0, 'skin'); // lips
  hb.box(0, 0.26, -0.02, 0.25, 0.1, 0.26, hairC, 0, 'hair');
  if (a.hair === 'ponytail') hb.box(0, 0.05, -0.17, 0.1, 0.34, 0.08, hairC, 0, 'hair');
  if (a.hair === 'bun' || a.hair === 'greyBun') hb.box(0, 0.3, -0.14, 0.13, 0.13, 0.13, hairC, 0, 'hair');
  if (a.accessory === 'topiVest') hb.box(0, 0.34, 0, 0.24, 0.13, 0.24, '#b98a5a', 0, 'fabric'); // Dhaka topi (plain pattern colour)
  if (a.accessory === 'police') { hb.box(0, 0.3, 0, 0.26, 0.09, 0.26, '#173a6b', 0, 'fabric'); hb.box(0, 0.26, 0.17, 0.24, 0.03, 0.12, '#10294d', 0, 'fabric'); }
  if (a.accessory === 'hood') hb.box(0, 0.14, -0.1, 0.3, 0.34, 0.14, top, 0, 'fabric');
  head.add(hb.build('occupant-head'));
  // ROUND 99 eyelids: separate skin boxes over the eyes, scaled
  // by occupantBlink in update (occupant eyes never blinked).
  const lidBatch = new BoxBatch(seed + 19);
  for (const sx of [-1, 1] as const) lidBatch.box(sx * eyeX, 0, 0, 0.038, 0.032, 0.014, skin, 0, 'skin');
  const eyelids = lidBatch.build('occupant-eyelids');
  eyelids.position.set(0, 0.145, 0.124);
  eyelids.visible = false;
  head.add(eyelids);
  g.add(head);
  for (const side of [-1, 1] as const) {
    const arm = new THREE.Group();
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    arm.position.set(side * 0.26, hipY + 0.56, 0);
    const ab = new BoxBatch(seed + (side < 0 ? 13 : 17));
    ab.box(0, -0.24, 0, 0.11, 0.5, 0.12, top, 0, 'fabric');
    ab.box(0, -0.54, 0, 0.1, 0.14, 0.1, skin, 0, 'skin');
    ab.box(-side * 0.055, -0.52, 0.03, 0.035, 0.09, 0.04, skin, 0, 'skin'); // thumb
    arm.add(ab.build('occupant-arm'));
    arm.rotation.z = side * 0.08;
    g.add(arm);
  }
  g.scale.setScalar(s);
  g.position.set(o.x, o.floor * FLOOR_H, o.z);
  g.rotation.y = o.yaw;
  g.userData.occupant = o;
  return g;
}

export interface InteriorGroup {
  group: THREE.Group;
  layout: InteriorLayout;
  /** Animate door/fan/TV/occupants; playerLocal null when outside. */
  update(dt: number, time: number, playerLocal: { x: number; z: number } | null, greeted: boolean, hour?: number): void;
  setDoorAngle(a: number): void;
  /** Live panel angle (radians) for doorway collision gating. */
  doorAngle(): number;
  /** Locked-door rattle feedback. */
  rattleDoor(): void;
  dispose(): void;
}

/** Door assembly only (frame, panel, handle, step, planter, key) for near buildings. */
export function createDoorAssembly(eb: EnterableBuilding, store: InteriorStore): InteriorGroup {
  const layout = layoutInterior(eb);
  return buildInterior(eb, layout, store, true);
}

export function createInteriorGroup(eb: EnterableBuilding, store: InteriorStore): InteriorGroup {
  const layout = layoutInterior(eb);
  return buildInterior(eb, layout, store, false);
}

function buildInterior(eb: EnterableBuilding, layout: InteriorLayout, store: InteriorStore, doorOnly: boolean): InteriorGroup {
  const group = new THREE.Group();
  group.name = `interior-${eb.id}`;
  group.position.set(eb.cx, 0, eb.cz);
  group.rotation.y = eb.yaw;
  const pal = layout.palette;
  const W = eb.width, D = eb.depth, hx = W / 2, hz = D / 2;
  const batch = new BoxBatch(eb.hash);
  batch.palette = pal;
  const dynamics: { update(dt: number, time: number, p: { x: number; z: number } | null, greeted: boolean): void; setHour?(hour: number): void }[] = [];

  // --- Door assembly on the front wall (always present when near) ---
  const doorPivot = new THREE.Group();
  doorPivot.name = 'building-door';
  doorPivot.position.set(eb.doorX - 0.5, 0, hz + 0.03);
  const doorBatch = new BoxBatch(eb.hash + 3);
  doorBatch.palette = pal;
  const doorColor = ['#5a3d28', '#1d4e89', '#176b5d', '#7f1d1d'][eb.hash % 4];
  // ROUND 97: inset panels were the exact door colour (invisible);
  // darker inset + wood grain/contact AO now read as real panels.
  const insetColor = `#${new THREE.Color(doorColor).multiplyScalar(0.78).getHexString()}`;
  doorBatch.box(0.5, 1.08, 0, 1.0, 2.16, 0.07, doorColor, 0, 'wood');
  doorBatch.box(0.5, 1.55, 0.05, 0.72, 0.8, 0.03, insetColor, 0, 'wood');
  doorBatch.box(0.5, 0.55, 0.05, 0.72, 0.7, 0.03, insetColor, 0, 'wood');
  doorBatch.box(0.88, 1.05, 0.09, 0.16, 0.05, 0.05, '#c9a227', 0, 'metal'); // handle
  doorBatch.box(0.88, 0.92, 0.07, 0.07, 0.12, 0.04, '#8a6d1f', 0, 'metal'); // lock plate
  doorPivot.add(doorBatch.build('door-panel'));
  group.add(doorPivot);
  // Frame, step, porch light, planter with plants (signboard/plant rule:
  // plain board only where the data names the place — no invented text).
  batch.box(eb.doorX - 0.58, 1.12, hz + 0.02, 0.14, 2.3, 0.16, '#e7e0cf', 0, 'plaster');
  batch.box(eb.doorX + 0.58, 1.12, hz + 0.02, 0.14, 2.3, 0.16, '#e7e0cf', 0, 'plaster');
  batch.box(eb.doorX, 2.32, hz + 0.02, 1.3, 0.16, 0.16, '#e7e0cf', 0, 'plaster');
  batch.box(eb.doorX, 0.07, hz + 0.42, 1.5, 0.14, 0.8, '#9a958c'); // step
  batch.box(eb.doorX + 0.85, 2.15, hz + 0.1, 0.16, 0.22, 0.12, '#f5d98b', 0, 'ceramic'); // porch lamp
  batch.box(eb.doorX + 1.15, 0.22, hz + 0.55, 0.62, 0.44, 0.5, '#9a5a34', 0, 'ceramic'); // planter
  batch.box(eb.doorX + 1.15, 0.62, hz + 0.55, 0.55, 0.42, 0.45, '#3f6b35', 0, 'leaf');
  batch.box(eb.doorX + 1.02, 0.9, hz + 0.48, 0.3, 0.3, 0.3, '#4d7d40', 0, 'leaf');
  batch.box(eb.doorX - 1.15, 0.22, hz + 0.55, 0.62, 0.44, 0.5, '#8a6a4a', 0, 'ceramic');
  batch.box(eb.doorX - 1.15, 0.6, hz + 0.55, 0.5, 0.4, 0.42, '#466f3a', 0, 'leaf');
  if (eb.kind === 'shop' || eb.kind === 'restaurant') {
    batch.box(eb.doorX, 2.62, hz + 0.09, Math.min(W - 1, 4.2), 0.5, 0.08, pal.accent, 0, 'plaster'); // plain signboard, no lettering
  }
  // Dark entry reveal behind the door so opening never shows a void;
  // fades as the player crosses (real interior takes over).
  const revealMat = new THREE.MeshBasicMaterial({ color: '#2a2118', transparent: true, opacity: 0.96 });
  const reveal = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.16), revealMat);
  reveal.name = 'door-reveal';
  reveal.position.set(eb.doorX, 1.08, hz - 0.06);
  reveal.rotation.y = Math.PI;
  group.add(reveal);
  // Discoverable key by the planter (locked buildings only).
  let keyMesh: THREE.Mesh | null = null;
  if (eb.locked && !store.hasKey(eb)) {
    const kb = new BoxBatch(eb.hash + 5);
    kb.box(0, 0, 0, 0.16, 0.03, 0.05, '#d4af37', 0, 'metal');
    kb.box(0.09, 0, 0.04, 0.05, 0.03, 0.07, '#d4af37', 0, 'metal');
    keyMesh = kb.build('door-key');
    keyMesh.position.set(eb.doorX + 1.15, 0.47, hz + 0.55);
    group.add(keyMesh);
  }

  const swing = new DoorSwing(store.doorState(eb) === 'open');
  doorPivot.rotation.y = swing.angle;

  if (!doorOnly) {
    const ihx = hx - 0.18, ihz = hz - 0.18;
    for (let f = 0; f < eb.floors; f++) {
      const y0 = f * FLOOR_H;
      // Floor slab + tile seams + skirting; ceiling with beams.
      batch.box(0, y0 + 0.03, 0, W - 0.2, 0.06, D - 0.2, pal.floor, 0, 'floor');
      for (let tx = -ihx + 0.8; tx < ihx; tx += 0.8) batch.box(tx, y0 + 0.065, 0, 0.025, 0.012, D - 0.4, '#000000');
      batch.box(0, y0 + FLOOR_H - 0.04, 0, W - 0.2, 0.08, D - 0.2, '#efe9dc', 0, 'plaster');
      for (let bx = -ihx + 1.2; bx < ihx; bx += 1.6) batch.box(bx, y0 + FLOOR_H - 0.14, 0, 0.14, 0.12, D - 0.4, pal.wood, 0, 'wood');
      // Interior walls with real window openings (glass + curtains):
      // from inside you see the street; frames sit in the opening.
      const wallRun = (horizontal: boolean, fixed: number, from: number, to: number, outward: number) => {
        const len = to - from;
        const wins = Math.max(1, Math.floor(len / 2.6));
        const winW = 1.05, sill = 0.95, top = 2.25;
        const put = (a: number, y: number, l: number, h: number, color: string, thick = 0.14, kind: InteriorKindName = 'plaster') => {
          if (horizontal) batch.box((from + to) / 2 + a, y0 + y, fixed, l, h, thick, color, 0, kind);
          else batch.box(fixed, y0 + y, (from + to) / 2 + a, thick, h, l, color, 0, kind);
        };
        put(0, sill / 2, len, sill, pal.wall);
        put(0, (top + FLOOR_H) / 2, len, FLOOR_H - top, pal.wall);
        let cursor = -len / 2;
        for (let i = 0; i < wins; i++) {
          const centre = -len / 2 + (len / wins) * (i + 0.5);
          const segLen = centre - winW / 2 - cursor;
          if (segLen > 0.02) put(cursor + segLen / 2, (sill + top) / 2, segLen, top - sill, pal.wall);
          // Frame + mullions + sill + curtains.
          put(centre, top - 0.04, winW + 0.1, 0.08, pal.wood, 0.18, 'wood');
          put(centre, sill + 0.02, winW + 0.16, 0.07, pal.wood, 0.24, 'wood');
          put(centre - winW / 2, (sill + top) / 2, 0.07, top - sill, pal.wood, 0.18, 'wood');
          put(centre + winW / 2, (sill + top) / 2, 0.07, top - sill, pal.wood, 0.18, 'wood');
          put(centre, (sill + top) / 2, 0.05, top - sill, pal.wood, 0.1, 'wood');
          put(centre - winW / 2 + 0.14, (sill + top) / 2, 0.26, top - sill - 0.05, pal.curtain, 0.05, 'curtain');
          put(centre + winW / 2 - 0.14, (sill + top) / 2, 0.26, top - sill - 0.05, pal.curtain, 0.05, 'curtain');
          cursor = centre + winW / 2;
        }
        const tail = len / 2 - cursor;
        if (tail > 0.02) put(cursor + tail / 2, (sill + top) / 2, tail, top - sill, pal.wall);
        void outward;
      };
      // Front wall: door opening on ground floor, windows elsewhere.
      if (f === 0) {
        const leftW = (eb.doorX - 0.55) - (-ihx);
        const rightW = ihx - (eb.doorX + 0.55);
        if (leftW > 0.1) batch.box(-ihx + leftW / 2, y0 + FLOOR_H / 2, ihz, leftW, FLOOR_H, 0.14, pal.wall, 0, 'plaster');
        if (rightW > 0.1) batch.box(ihx - rightW / 2, y0 + FLOOR_H / 2, ihz, rightW, FLOOR_H, 0.14, pal.wall, 0, 'plaster');
        batch.box(eb.doorX, y0 + (2.2 + FLOOR_H) / 2, ihz, 1.1, FLOOR_H - 2.2, 0.14, pal.wall, 0, 'plaster');
        // Windows punched visually into the solid runs via frame+glass insets.
        for (const wx of [-ihx + 1.2, ihx - 1.2]) {
          if (Math.abs(wx - eb.doorX) < 1.3) continue;
          batch.box(wx, y0 + 1.6, ihz - 0.09, 1.05, 1.3, 0.05, '#b9d4de', 0, 'glass');
          batch.box(wx, y0 + 2.28, ihz - 0.1, 1.15, 0.08, 0.08, pal.wood, 0, 'wood');
          batch.box(wx - 0.42, y0 + 1.6, ihz - 0.12, 0.24, 1.25, 0.04, pal.curtain, 0, 'curtain');
          batch.box(wx + 0.42, y0 + 1.6, ihz - 0.12, 0.24, 1.25, 0.04, pal.curtain, 0, 'curtain');
        }
      } else {
        wallRun(true, ihz, -ihx, ihx, 1);
      }
      wallRun(true, -ihz, -ihx, ihx, -1);
      wallRun(false, -ihx, -ihz, ihz, -1);
      wallRun(false, ihx, -ihz, ihz, 1);
      // Skirting + wall clock + plain calendar/photo frames.
      batch.box(0, y0 + 0.09, ihz - 0.09, W - 0.4, 0.18, 0.04, pal.wood, 0, 'wood');
      batch.box(0, y0 + 0.09, -ihz + 0.09, W - 0.4, 0.18, 0.04, pal.wood, 0, 'wood');
      batch.box(-ihx + 1.4, y0 + 2.25, -ihz + 0.1, 0.42, 0.42, 0.05, '#f8f5ec', 0, 'paper');
      // ROUND 97: clock hands are dynamic (below) and show the real
      // game hour; the old single static hand never moved.
      batch.box(ihx - 1.3, y0 + 1.95, -ihz + 0.1, 0.5, 0.68, 0.04, '#e7e0cf', 0, 'paper');
      batch.box(ihx - 1.3, y0 + 2.05, -ihz + 0.13, 0.4, 0.4, 0.02, pal.accent, 0, 'paper');
    }
    // Partition walls with door gaps + lintels.
    for (const w of layout.walls) {
      const y0 = w.floor * FLOOR_H;
      const horiz = Math.abs(w.x1 - w.x0) > Math.abs(w.z1 - w.z0);
      const a0 = horiz ? Math.min(w.x0, w.x1) : Math.min(w.z0, w.z1);
      const a1 = horiz ? Math.max(w.x0, w.x1) : Math.max(w.z0, w.z1);
      const fixed = horiz ? w.z0 : w.x0;
      const gap = w.gapAt ?? Infinity;
      const gw = (w.gapW ?? 0.95) / 2;
      const seg = (s: number, e: number) => {
        if (e - s < 0.03) return;
        if (horiz) batch.box((s + e) / 2, y0 + FLOOR_H / 2, fixed, e - s, FLOOR_H, 0.12, pal.wall, 0, 'plaster');
        else batch.box(fixed, y0 + FLOOR_H / 2, (s + e) / 2, 0.12, FLOOR_H, e - s, pal.wall, 0, 'plaster');
      };
      seg(a0, gap - gw);
      seg(gap + gw, a1);
      if (Number.isFinite(gap)) {
        if (horiz) batch.box(gap, y0 + (2.15 + FLOOR_H) / 2, fixed, gw * 2, FLOOR_H - 2.15, 0.12, pal.wall, 0, 'plaster');
        else batch.box(fixed, y0 + (2.15 + FLOOR_H) / 2, gap, 0.12, FLOOR_H - 2.15, gw * 2, pal.wall, 0, 'plaster');
      }
    }
    // Stairs between floors along the -x wall.
    if (eb.floors > 1) {
      const s = stairRun(eb);
      for (let f = 0; f < eb.floors - 1; f++) {
        const steps = 14;
        for (let i = 0; i < steps; i++) {
          const t = (i + 0.5) / steps;
          const z = s.z0 + (s.z1 - s.z0) * t;
          batch.box(s.x, f * FLOOR_H + t * FLOOR_H - 0.09, z, s.w, 0.18, Math.abs(s.z1 - s.z0) / steps + 0.04, i % 2 ? '#b7a6a0' : '#c9b18c', 0, 'floor');
        }
        for (let i = 0; i <= 6; i++) {
          const t = i / 6;
          const z = s.z0 + (s.z1 - s.z0) * t;
          batch.box(s.x + s.w / 2 + 0.04, f * FLOOR_H + t * FLOOR_H + 0.45, z, 0.06, 0.9, 0.06, pal.wood, 0, 'wood');
        }
      }
    }
    for (const it of layout.items) furniture(batch, it, pal, eb.hash);
    // Warm interior light (only exists while the interior does).
    const light = new THREE.PointLight('#ffe2b0', 14, Math.max(W, D) * 1.6, 1.6);
    light.position.set(0, FLOOR_H - 0.5, 0);
    light.name = 'interior-light';
    group.add(light);
    dynamics.push({
      update() {
        const lampOn = layout.items.some((i) => i.interact === 'lamp' && store.objectOn(eb, i.id));
        light.intensity = lampOn ? 26 : 13;
      },
    });
    // ROUND 97 dynamic wall clocks: hour/minute hands follow the
    // game hour, second hand sweeps with the clock (was one static
    // hand box baked into the wall).
    for (let f = 0; f < eb.floors; f++) {
      const clock = new THREE.Group();
      clock.name = `wall-clock-${f}`;
      clock.position.set(-ihx + 1.4, f * FLOOR_H + 2.25, -ihz + 0.15);
      const hand = (len: number, wid: number, color: string, name: string) => {
        const pivot = new THREE.Group();
        pivot.name = name;
        const hb2 = new BoxBatch(eb.hash + f);
        hb2.box(0, len / 2 - 0.02, 0, wid, len, 0.012, color, 0, 'metal');
        pivot.add(hb2.build(name));
        clock.add(pivot);
        return pivot;
      };
      const hourHand = hand(0.13, 0.032, '#222222', 'clock-hour');
      const minuteHand = hand(0.19, 0.022, '#222222', 'clock-minute');
      const secondHand = hand(0.2, 0.008, '#b91c2e', 'clock-second');
      group.add(clock);
      let lastHour = 12;
      dynamics.push({
        setHour(hour: number) { lastHour = hour; },
        update(_dt, time) {
          const hands = clockHands(lastHour);
          hourHand.rotation.z = -hands.hourAngle;
          minuteHand.rotation.z = -hands.minuteAngle;
          const t = Number.isFinite(time) ? time : 0;
          secondHand.rotation.z = -((t % 60) / 60) * Math.PI * 2;
        },
      });
    }
    // Dynamic object parts: cupboard/fridge doors, fan, TV screen.
    for (const it of layout.items) {
      const y0 = it.floor * FLOOR_H;
      if (it.interact === 'cupboard' || it.interact === 'fridge') {
        const pivot = new THREE.Group();
        pivot.name = `object-door-${it.id}`;
        const cos = Math.cos(it.yaw), sin = Math.sin(it.yaw);
        const lx = -it.w / 2, lz = it.d / 2;
        pivot.position.set(it.x + lx * cos + lz * sin, y0, it.z - lx * sin + lz * cos);
        pivot.rotation.y = it.yaw;
        const db = new BoxBatch(eb.hash + 19);
        db.palette = pal;
        const h = it.interact === 'fridge' ? 1.68 : 1.96;
        db.box(it.w / 2, h / 2 + 0.02, 0, it.w, h, 0.05, it.interact === 'fridge' ? '#e3e9ed' : pal.wood, 0, it.interact === 'fridge' ? 'metal' : 'wood');
        db.box(it.w - 0.12, 1.05, 0.06, 0.05, 0.3, 0.05, '#c9a227', 0, 'metal');
        pivot.add(db.build('object-door-panel'));
        group.add(pivot);
        let ang = store.objectOn(eb, it.id) ? 1.7 : 0;
        dynamics.push({
          update(dt) {
            const target = store.objectOn(eb, it.id) ? 1.7 : 0;
            ang += (target - ang) * Math.min(1, dt * 7);
            pivot.rotation.y = it.yaw + ang;
          },
        });
      } else if (it.interact === 'fan') {
        const fan = new THREE.Group();
        fan.name = `fan-${it.id}`;
        fan.position.set(it.x, y0 + FLOOR_H - 0.32, it.z);
        const fb = new BoxBatch(eb.hash + 23);
        fb.box(0, 0.16, 0, 0.07, 0.32, 0.07, '#5a4632', 0, 'metal');
        fb.box(0, 0, 0, 0.3, 0.16, 0.3, '#8a6a4a', 0, 'metal');
        fan.add(fb.build('fan-motor'));
        const blades = new THREE.Group();
        blades.name = 'fan-blades';
        const bb = new BoxBatch(eb.hash + 29);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          bb.box(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42, 0.62, 0.025, 0.2, '#c9b18c', -a, 'wood');
        }
        blades.add(bb.build('fan-blade-mesh'));
        fan.add(blades);
        group.add(fan);
        let speed = 0;
        dynamics.push({
          update(dt) {
            const target = store.objectOn(eb, it.id) ? 14 : 0;
            speed += (target - speed) * Math.min(1, dt * 1.5);
            blades.rotation.y += speed * dt;
          },
        });
      } else if (it.interact === 'tv') {
        // ROUND 97: scanlines/rolling bar/static/vignette shader
        // over the base colour (was a flat HSL rectangle).
        const tv = createTvScreen();
        const screenMat = tv.material;
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.58), screenMat);
        screen.name = `tv-screen-${it.id}`;
        const cos = Math.cos(it.yaw), sin = Math.sin(it.yaw);
        screen.position.set(it.x + 0.045 * sin, y0 + 1.12, it.z + 0.045 * cos);
        screen.rotation.y = it.yaw;
        group.add(screen);
        dynamics.push({
          update(_dt, time) {
            const on = store.objectOn(eb, it.id);
            tv.setPicture(on, time);
            if (on) {
              const hue = 0.55 + 0.25 * Math.sin(time * 0.7);
              screenMat.color.setHSL(hue, 0.65, 0.42 + 0.12 * Math.sin(time * 3.1));
            } else screenMat.color.set('#0b0e13');
          },
        });
      }
    }
    // Occupants: activity animation + look at the player on entry.
    layout.occupants.forEach((o, i) => {
      const fig = occupantFigure(o, eb.hash + i * 17);
      group.add(fig);
      const head = fig.getObjectByName('head');
      const eyelids = fig.getObjectByName('occupant-eyelids');
      const headBaseY = head ? head.position.y : 0;
      const armL = fig.getObjectByName('arm-l');
      const armR = fig.getObjectByName('arm-r');
      const baseX = o.x;
      dynamics.push({
        setHour(hour: number) {
          fig.visible = occupantPresent(eb.kind, o.role, hour);
        },
        update(_dt, time, p, greeted) {
          const t = time + i * 1.7;
          if (o.activity === 'browse') {
            // ROUND 99 dwell-walk-dwell with step bob (was a
            // constant sine slide, feet gliding).
            const bm = browseMotion(t);
            fig.position.x = baseX + bm.offset;
            fig.rotation.y = o.yaw + bm.moving * 0.9;
            fig.position.y = o.floor * FLOOR_H + Math.abs(Math.sin(t * 5.2)) * 0.018 * bm.moving;
          }
          if (armR) armR.rotation.x = o.activity === 'counter' ? -0.55 + Math.sin(t * 1.8) * 0.22
            : o.activity === 'wait' ? -0.25 + Math.sin(t * 0.7) * 0.1
            : o.activity === 'cook' ? -0.7 + Math.sin(t * 2.6) * 0.28
            : o.activity === 'study' || o.activity === 'desk' ? -0.85 + Math.sin(t * 3.4) * 0.12
            : o.activity === 'teach' ? -0.5 + Math.sin(t * 1.4) * 0.35
            : greeted && p ? -2.4 + Math.sin(t * 6) * 0.35 // greeting wave
            : -0.12 + Math.sin(t * 0.9) * 0.08;
          if (armL) armL.rotation.x = o.activity === 'cook' ? -0.55 + Math.cos(t * 2.6) * 0.2 : -0.12 + Math.cos(t * 0.8) * 0.08;
          if (head && p) {
            const want = Math.atan2(p.x - fig.position.x, p.z - fig.position.z) - fig.rotation.y;
            const wrapped = Math.atan2(Math.sin(want), Math.cos(want));
            head.rotation.y += (THREE.MathUtils.clamp(wrapped, -0.85, 0.85) - head.rotation.y) * 0.08;
          } else if (head) head.rotation.y = Math.sin(t * 0.4) * 0.25;
          // ROUND 99 breathing moves the head/shoulders, not the
          // whole figure (feet floated 8 mm before); eyelids blink.
          if (o.activity !== 'browse') fig.position.y = o.floor * FLOOR_H;
          if (head) head.position.y = headBaseY + Math.sin(t * 1.6) * 0.004;
          if (eyelids) {
            const blink = occupantBlink(t, eb.hash + i * 17);
            eyelids.visible = blink > 0.05;
            eyelids.scale.y = Math.max(0.05, blink);
          }
        },
      });
    });
  }

  group.add(batch.build(doorOnly ? 'door-assembly' : 'interior-static'));

  return {
    group,
    layout,
    setDoorAngle(a: number) { swing.setOpen(a > 0.5); },
    doorAngle() { return swing.angle; },
    rattleDoor() { swing.rattle(); },
    update(dt, time, playerLocal, greeted, hour) {
      // ROUND 82: interior presence by role + hour — shopkeeper
      // behind the counter during hours, customers browse, office
      // workers at desks, students in class; absent outside them.
      if (hour !== undefined) {
        for (const d of dynamics) d.setHour?.(hour);
      }
      swing.setOpen(store.doorState(eb) === 'open');
      // Swing arc is inside the front wall (panel rotates
      // inward from the hinge at doorX-0.5): hold the swing if
      // the player is standing in it, never push through them.
      const inArc = playerLocal !== null
        && playerLocal.z < hz && playerLocal.z > hz - 1.25
        && playerLocal.x > eb.doorX - 0.75 && playerLocal.x < eb.doorX + 0.85;
      doorPivot.rotation.y = swing.update(dt, inArc);
      if (keyMesh) keyMesh.visible = !store.hasKey(eb);
      // Reveal plane fades once the player is at/through the threshold.
      const nearDoor = playerLocal !== null && Math.abs(playerLocal.x - eb.doorX) < 1.2 && playerLocal.z > hz - 1.6;
      const open = store.doorState(eb) === 'open';
      revealMat.opacity += (((open && nearDoor) ? 0 : 0.96) - revealMat.opacity) * Math.min(1, dt * 8);
      reveal.visible = revealMat.opacity > 0.02;
      for (const d of dynamics) d.update(dt, time, playerLocal, greeted);
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((mm) => mm.dispose());
      });
    },
  };
}

/** Short synthesized door creak/click (sound hook; no assets). */
export function playDoorSound(open: boolean, locked = false) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = locked ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(locked ? 140 : open ? 90 : 120, t);
    osc.frequency.exponentialRampToValueAtTime(locked ? 90 : open ? 55 : 70, t + 0.28);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(locked ? 0.05 : 0.035, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.34);
    osc.onended = () => void ctx.close();
  } catch { /* audio is a hook only */ }
}
