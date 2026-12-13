/**
 * MASTER DIRECTIVE ROUND 79 — looting / interaction / economy
 * completion (audit §9). Pure logic, no rendering: Explore owns
 * models/prompts/keys, this module owns the rules so they can be
 * guard-tested without a scene.
 *
 * Existing systems are reused, never rebuilt: Inventory + 18 kg
 * cap, wallet, wanted heat and save slots live in damage.ts /
 * interiors.ts; vehicle trunk capacity + ownership title live in
 * vehicleSystems.ts (R78). This module adds container search,
 * vehicle storage contents, carry/throw/give, buy/sell at real
 * shop/restaurant/workshop places (the caller supplies the real
 * named place; no business name is invented here), shop hours
 * tied to the world clock, and one economy with no duplication
 * or overflow exploits. Prices are gameplay values in rupees,
 * recorded as such — not surveyed Mahendranagar prices. People
 * are never harmed: stealing is heat/fines only.
 */

import { INVENTORY_CAPACITY_KG, type InventoryItem, type ItemKind } from './damage';
import { trunkCapacity } from './vehicleSystems';
import type { DriveKind } from './vehicleDrive';

export const WALLET_CAP = 1_000_000_000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- Money (one wallet, no negative/overflow exploits) ----------

/** Earn into the wallet, capped. Returns the amount actually added. */
export function earn(wallet: number, amount: number): { wallet: number; added: number } {
  const base = Number.isFinite(wallet) ? clamp(Math.floor(wallet), 0, WALLET_CAP) : 0;
  const want = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  const added = Math.min(want, WALLET_CAP - base);
  return { wallet: base + added, added };
}

/** Spend from the wallet. Insufficient funds change nothing. */
export function spend(wallet: number, amount: number): { ok: boolean; wallet: number; line: string } {
  const base = Number.isFinite(wallet) ? clamp(Math.floor(wallet), 0, WALLET_CAP) : 0;
  const cost = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  if (base < cost) {
    return { ok: false, wallet: base, line: `Not enough money — need Rs ${cost.toLocaleString('en-IN')}, wallet has Rs ${base.toLocaleString('en-IN')}. Earn with errands (T) or sell items.` };
  }
  return { ok: true, wallet: base - cost, line: `Paid Rs ${cost.toLocaleString('en-IN')}. Wallet: Rs ${(base - cost).toLocaleString('en-IN')}.` };
}

// ---------- Goods catalogue + buy/sell values ----------

export type VenueKind = 'shop' | 'restaurant' | 'workshop';

export interface Good {
  id: string;
  label: string;
  kind: ItemKind;
  /** kg per unit. */
  weight: number;
  /** Buy price, rupees (gameplay value). */
  price: number;
  venues: VenueKind[];
}

/** What real shops/restaurants/workshops sell. Generic goods
 *  only — the place itself is a real named POI from the data. */
export const GOODS: readonly Good[] = [
  { id: 'rice-1kg', kind: 'food', label: 'Rice (1 kg)', weight: 1, price: 95, venues: ['shop'] },
  { id: 'biscuits', kind: 'food', label: 'Biscuits', weight: 0.2, price: 40, venues: ['shop', 'restaurant'] },
  { id: 'tea-packet', kind: 'drink', label: 'Tea packet', weight: 0.25, price: 120, venues: ['shop'] },
  { id: 'water-bottle', kind: 'drink', label: 'Water bottle', weight: 0.6, price: 30, venues: ['shop', 'restaurant', 'workshop'] },
  { id: 'soap', kind: 'tool', label: 'Soap', weight: 0.15, price: 60, venues: ['shop'] },
  { id: 'cooking-oil', kind: 'food', label: 'Cooking oil (1 l)', weight: 1, price: 210, venues: ['shop'] },
  { id: 'dal-bhat', kind: 'food', label: 'Dal bhat plate', weight: 0.7, price: 180, venues: ['restaurant'] },
  { id: 'momo-plate', kind: 'food', label: 'Momo plate', weight: 0.5, price: 150, venues: ['restaurant'] },
  { id: 'tea-cup', kind: 'drink', label: 'Cup of tea', weight: 0.25, price: 40, venues: ['restaurant'] },
  { id: 'spanner-set', kind: 'tool', label: 'Spanner set', weight: 1.4, price: 650, venues: ['workshop'] },
  { id: 'tyre-puncture-kit', kind: 'tool', label: 'Tyre puncture kit', weight: 0.8, price: 450, venues: ['workshop'] },
  { id: 'petrol-can', kind: 'tool', label: 'Petrol can (5 l)', weight: 4.2, price: 900, venues: ['workshop'] },
  { id: 'rope-coil', kind: 'tool', label: 'Rope coil', weight: 1.1, price: 280, venues: ['shop', 'workshop'] },
  { id: 'torch', kind: 'tool', label: 'Torch', weight: 0.3, price: 350, venues: ['shop', 'workshop'] },
];

export function goodsFor(venue: VenueKind): Good[] {
  return GOODS.filter((g) => g.venues.includes(venue));
}

const GENERIC_VALUE: Record<ItemKind, number> = {
  food: 60, drink: 50, tool: 220, parcel: 0, key: 0, wallet: 0, phone: 0, document: 0,
};

/** Sell value: always well below buy price (no buy/sell loop).
 *  Personal items and the errand parcel are never sellable. */
export function sellValue(item: Pick<InventoryItem, 'id' | 'kind'>): number {
  if (item.id === 'parcel') return 0;
  const good = GOODS.find((g) => g.id === item.id);
  if (good) return Math.max(1, Math.floor(good.price * 0.45));
  return Math.floor((GENERIC_VALUE[item.kind] ?? 0) * 0.45);
}

export function isSellable(item: Pick<InventoryItem, 'id' | 'kind'>): boolean {
  return sellValue(item) > 0;
}

/** Items an NPC will accept as a gift (errand parcel excluded —
 *  it belongs to its destination; a found parcel can be given). */
export function isGiveable(item: Pick<InventoryItem, 'id' | 'kind'>): boolean {
  return item.id !== 'parcel'
    && (item.kind === 'food' || item.kind === 'drink' || item.kind === 'parcel');
}

export function giveReaction(item: Pick<InventoryItem, 'label' | 'kind'>): string {
  if (item.kind === 'parcel') return `Namaste, thank you! I will pass this parcel on safely.`;
  if (item.kind === 'drink') return `Namaste, thank you for the ${item.label.toLowerCase()} — very kind.`;
  return `Namaste, thank you for the ${item.label.toLowerCase()}! Please, sit a while.`;
}

export const GIVE_MONEY_RS = 50;
export const giveMoneyReaction = () =>
  `Namaste, thank you — Rs ${GIVE_MONEY_RS} helps more than you know.`;

// ---------- Shop hours (world clock; NPC schedules share it) ----------

export const VENUE_HOURS: Record<VenueKind, { open: number; close: number }> = {
  shop: { open: 7, close: 21 },
  restaurant: { open: 7, close: 22 },
  workshop: { open: 8, close: 19 },
};

export function venueOpen(venue: VenueKind, hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  const { open, close } = VENUE_HOURS[venue];
  return h >= open && h < close;
}

export function venueHoursLine(venue: VenueKind, placeName: string): string {
  const { open, close } = VENUE_HOURS[venue];
  const fmt = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return `${placeName} is closed now — open ${fmt(open)}–${fmt(close)}.`;
}

/** Price-list line for the counter prompt (real place name from
 *  the caller, plain generic goods, wallet shown). */
export function priceListLine(venue: VenueKind, placeName: string, wallet: number): string {
  const list = goodsFor(venue).map((g) => `${g.label} Rs ${g.price}`).join(' · ');
  return `${placeName}: ${list}. Wallet Rs ${wallet.toLocaleString('en-IN')} — J choose, Shift+J sell, Enter confirm.`;
}

// ---------- Containers + deterministic seeded contents ----------

export type ContainerKind =
  | 'cupboard' | 'wardrobe' | 'fridge' | 'drawer' | 'crate' | 'bag' | 'shelf' | 'glovebox' | 'trunk';

/** Who the container belongs to. Permitted = own/abandoned/
 *  public (no penalty). Occupied homes/shops = stealing, which
 *  raises wanted heat only when witnessed. */
export type ContainerOwnership = 'own' | 'abandoned' | 'public' | 'occupied' | 'shop';

export const isPermitted = (o: ContainerOwnership): boolean =>
  o === 'own' || o === 'abandoned' || o === 'public';

export const CONTAINER_LABEL: Record<ContainerKind, string> = {
  cupboard: 'cupboard', wardrobe: 'wardrobe', fridge: 'fridge', drawer: 'drawer',
  crate: 'crate', bag: 'bag', shelf: 'shelf', glovebox: 'glovebox', trunk: 'trunk',
};

/** Interior furniture type → searchable container (null = not one). */
export function containerForInteriorType(type: string): ContainerKind | null {
  switch (type) {
    case 'cupboard': return 'cupboard';
    case 'wardrobe': return 'wardrobe';
    case 'fridge': return 'fridge';
    case 'desk': return 'drawer';
    case 'crate': return 'crate';
    case 'shelf': return 'shelf';
    default: return null;
  }
}

/** Clear prompt text: permitted vs stealing is never ambiguous. */
export function searchPrompt(kind: ContainerKind, ownership: ContainerOwnership, looted: boolean): string {
  const label = CONTAINER_LABEL[kind];
  if (looted) return `${label[0].toUpperCase()}${label.slice(1)} already searched — empty`;
  if (isPermitted(ownership)) return `Hold E — search the ${label}`;
  return `Hold E — search the ${label} (stealing — police if seen)`;
}

export interface ContainerContents {
  money: number;
  items: InventoryItem[];
}

function hashSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIND_POOL: Record<ContainerKind, { id: string; kind: ItemKind; label: string; weight: number }[]> = {
  cupboard: [
    { id: 'biscuits', kind: 'food', label: 'Biscuits', weight: 0.2 },
    { id: 'tea-packet', kind: 'drink', label: 'Tea packet', weight: 0.25 },
    { id: 'soap', kind: 'tool', label: 'Soap', weight: 0.15 },
    { id: 'torch', kind: 'tool', label: 'Torch', weight: 0.3 },
  ],
  wardrobe: [
    { id: 'rope-coil', kind: 'tool', label: 'Rope coil', weight: 1.1 },
    { id: 'soap', kind: 'tool', label: 'Soap', weight: 0.15 },
    { id: 'found-key', kind: 'key', label: 'Spare key', weight: 0.05 },
  ],
  fridge: [
    { id: 'water-bottle', kind: 'drink', label: 'Water bottle', weight: 0.6 },
    { id: 'dal-bhat', kind: 'food', label: 'Dal bhat plate', weight: 0.7 },
    { id: 'momo-plate', kind: 'food', label: 'Momo plate', weight: 0.5 },
  ],
  drawer: [
    { id: 'torch', kind: 'tool', label: 'Torch', weight: 0.3 },
    { id: 'found-key', kind: 'key', label: 'Spare key', weight: 0.05 },
    { id: 'biscuits', kind: 'food', label: 'Biscuits', weight: 0.2 },
  ],
  crate: [
    { id: 'rice-1kg', kind: 'food', label: 'Rice (1 kg)', weight: 1 },
    { id: 'rope-coil', kind: 'tool', label: 'Rope coil', weight: 1.1 },
    { id: 'found-parcel', kind: 'parcel', label: 'Wrapped parcel', weight: 1.2 },
  ],
  bag: [
    { id: 'water-bottle', kind: 'drink', label: 'Water bottle', weight: 0.6 },
    { id: 'biscuits', kind: 'food', label: 'Biscuits', weight: 0.2 },
    { id: 'found-parcel', kind: 'parcel', label: 'Wrapped parcel', weight: 1.2 },
  ],
  shelf: [
    { id: 'tea-packet', kind: 'drink', label: 'Tea packet', weight: 0.25 },
    { id: 'soap', kind: 'tool', label: 'Soap', weight: 0.15 },
    { id: 'cooking-oil', kind: 'food', label: 'Cooking oil (1 l)', weight: 1 },
  ],
  glovebox: [
    { id: 'torch', kind: 'tool', label: 'Torch', weight: 0.3 },
    { id: 'water-bottle', kind: 'drink', label: 'Water bottle', weight: 0.6 },
    { id: 'found-key', kind: 'key', label: 'Spare key', weight: 0.05 },
  ],
  trunk: [
    { id: 'rope-coil', kind: 'tool', label: 'Rope coil', weight: 1.1 },
    { id: 'tyre-puncture-kit', kind: 'tool', label: 'Tyre puncture kit', weight: 0.8 },
    { id: 'found-parcel', kind: 'parcel', label: 'Wrapped parcel', weight: 1.2 },
  ],
};

/**
 * Deterministic contents for one container id: the same
 * cupboard always holds the same things (seeded by its id, no
 * shared RNG stream touched), and once looted it stays empty
 * (LootState), so searching can never be farmed.
 */
export function containerContents(containerId: string, kind: ContainerKind): ContainerContents {
  const r = rng(hashSeed(`${kind}:${containerId}`));
  const pool = FIND_POOL[kind];
  const items: InventoryItem[] = [];
  const rolls = r() < 0.18 ? 0 : r() < 0.72 ? 1 : 2;
  for (let i = 0; i < rolls; i++) {
    const pick = pool[Math.floor(r() * pool.length) % pool.length];
    const existing = items.find((it) => it.id === pick.id);
    if (existing) existing.qty = Math.min(3, existing.qty + 1);
    else items.push({ ...pick, qty: 1 });
  }
  const money = r() < 0.42 ? Math.round((20 + r() * 380) / 10) * 10 : 0;
  return { money, items };
}

export function contentsLine(kind: ContainerKind, contents: ContainerContents): string {
  const parts = contents.items.map((i) => `${i.label}${i.qty > 1 ? ` ×${i.qty}` : ''}`);
  if (contents.money > 0) parts.push(`Rs ${contents.money}`);
  const label = CONTAINER_LABEL[kind];
  return parts.length
    ? `Searched the ${label}: found ${parts.join(', ')}.`
    : `Searched the ${label}: nothing useful inside.`;
}

/** Search takes time; releasing E / walking away cancels with
 *  nothing taken and the container still unlooted. */
export class SearchSession {
  readonly duration: number;
  private elapsed = 0;
  done = false;
  cancelled = false;

  constructor(readonly kind: ContainerKind) {
    this.duration = kind === 'glovebox' || kind === 'bag' ? 1.6
      : kind === 'crate' || kind === 'trunk' ? 2.8 : 2.2;
  }

  get progress(): number { return clamp(this.elapsed / this.duration, 0, 1); }

  /** Advance while held. Returns true on the completing tick. */
  tick(dt: number): boolean {
    if (this.done || this.cancelled || !Number.isFinite(dt) || dt <= 0) return false;
    this.elapsed += Math.min(dt, 0.25);
    if (this.elapsed >= this.duration) { this.done = true; return true; }
    return false;
  }

  cancel(): void { if (!this.done) this.cancelled = true; }
}

// ---------- Item lists: atomic transfers (no duplication) ----------

export const itemsWeightKg = (items: readonly InventoryItem[]): number =>
  items.reduce((a, i) => a + i.qty * i.weight, 0);

/** Rough stowed volume for trunk/glovebox litre caps. */
export const itemVolumeL = (item: Pick<InventoryItem, 'weight'>): number =>
  Math.max(0.4, item.weight * 2.2);

export const itemsVolumeL = (items: readonly InventoryItem[]): number =>
  items.reduce((a, i) => a + i.qty * itemVolumeL(i), 0);

export interface TransferResult { ok: boolean; line: string; moved: InventoryItem | null }

/**
 * Move qty of one item between two lists atomically: capacity
 * (kg and litres) is checked before anything is removed, so a
 * refused transfer loses nothing and a successful one conserves
 * the total quantity exactly.
 */
export function transferItem(
  from: InventoryItem[], to: InventoryItem[], id: string, qty: number,
  cap: { kg: number; litres?: number }, destLabel: string,
): TransferResult {
  const src = from.find((i) => i.id === id);
  // Round 84 QA: NaN qty slipped past `want <= 0` and corrupted both stacks.
  const want = Number.isFinite(qty) ? Math.floor(qty) : 0;
  if (!src || want <= 0 || !Number.isFinite(src.qty) || src.qty <= 0) {
    return { ok: false, line: 'Nothing to move.', moved: null };
  }
  const moveQty = Math.min(want, src.qty);
  const addKg = moveQty * src.weight;
  if (itemsWeightKg(to) + addKg > cap.kg + 1e-9) {
    return { ok: false, line: `${destLabel} is full — ${itemsWeightKg(to).toFixed(1)}/${cap.kg} kg.`, moved: null };
  }
  if (cap.litres !== undefined
    && itemsVolumeL(to) + moveQty * itemVolumeL(src) > cap.litres + 1e-9) {
    return { ok: false, line: `${destLabel} is full — no room for the ${src.label.toLowerCase()}.`, moved: null };
  }
  src.qty -= moveQty;
  if (src.qty <= 0) from.splice(from.indexOf(src), 1);
  const existing = to.find((i) => i.id === id);
  if (existing) existing.qty = Math.min(99, existing.qty + moveQty);
  else to.push({ ...src, qty: moveQty });
  return {
    ok: true,
    line: `Moved ${src.label}${moveQty > 1 ? ` ×${moveQty}` : ''} to ${destLabel.toLowerCase()}.`,
    moved: { ...src, qty: moveQty },
  };
}

export const GLOVEBOX_CAP = { kg: 5, litres: 8 } as const;
export const trunkCapFor = (kind: DriveKind) => trunkCapacity(kind);

// ---------- Carry / drop / throw ----------

export const HEAVY_CARRY_KG = 4;
export const THROW_MAX_KG = 2;

export interface CarriedItem { item: InventoryItem }

export const isHeavyCarry = (c: CarriedItem | null): boolean =>
  !!c && c.item.weight * c.item.qty >= HEAVY_CARRY_KG;

/** Carrying slows the walk a little; heavy loads slow it more. */
export function carryPaceFactor(c: CarriedItem | null): number {
  if (!c) return 1;
  return isHeavyCarry(c) ? 0.72 : 0.9;
}

/** Heavy carry blocks driving/swimming/climbing (drop first);
 *  a light bag in hand does not. */
export function carryBlocks(c: CarriedItem | null, action: 'drive' | 'swim' | 'climb'): boolean {
  void action;
  return isHeavyCarry(c);
}

export function carryBlockLine(c: CarriedItem, action: 'drive' | 'swim' | 'climb'): string {
  const verb = action === 'drive' ? 'drive' : action === 'swim' ? 'swim' : 'climb';
  return `Drop the ${c.item.label.toLowerCase()} first — too heavy to ${verb} while carrying it (P drops).`;
}

export const canThrow = (c: CarriedItem | null): boolean =>
  !!c && c.item.weight * c.item.qty <= THROW_MAX_KG;

/** Throw arc: gentle lob ahead of the player, lands a few
 *  metres away. Pure numbers; Explore animates the mesh. */
export function throwVelocity(yaw: number): { vx: number; vy: number; vz: number } {
  return { vx: -Math.sin(yaw) * 5.2, vy: 3.4, vz: -Math.cos(yaw) * 5.2 };
}

// ---------- Unified prompt priority ----------

export interface PromptCandidate {
  id: string;
  text: string;
  /** Metres to the thing the prompt is about. */
  distance: number;
  /** Base importance: search/vehicle/shop > talk > mantle. */
  priority: number;
}

/** Nearest/most-relevant prompt wins, deterministically. */
export function choosePrompt(candidates: readonly PromptCandidate[]): PromptCandidate | null {
  let best: PromptCandidate | null = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    if (!c.text) continue;
    const score = c.priority - Math.max(0, c.distance) * 2;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

// ---------- Persistent loot/economy state (save slots) ----------

export interface LootStats {
  searched: number; stolen: number; bought: number; sold: number;
  given: number; earnedRs: number; spentRs: number;
}

const ITEM_KINDS: ItemKind[] = ['key', 'wallet', 'phone', 'document', 'food', 'drink', 'tool', 'parcel'];

/** Validate an item list from a save: bounded, finite, no
 *  invented quantities. Unlike Inventory.restore this never
 *  seeds defaults — an empty trunk stays empty. */
export function sanitizeItems(data: unknown, cap = 40): InventoryItem[] {
  const out: InventoryItem[] = [];
  if (!Array.isArray(data)) return out;
  for (const raw of data.slice(0, cap)) {
    const i = raw as Partial<InventoryItem>;
    if (typeof i.id !== 'string' || typeof i.label !== 'string') continue;
    if (typeof i.qty !== 'number' || !Number.isFinite(i.qty) || i.qty <= 0) continue;
    out.push({
      id: i.id.slice(0, 60),
      kind: ITEM_KINDS.includes(i.kind as ItemKind) ? (i.kind as ItemKind) : 'tool',
      label: i.label.slice(0, 80),
      qty: Math.min(99, Math.floor(i.qty)),
      weight: typeof i.weight === 'number' && Number.isFinite(i.weight)
        ? clamp(i.weight, 0, 30) : 0.5,
    });
  }
  return out;
}

export class LootState {
  /** Container ids already searched (stay empty). */
  readonly looted = new Set<string>();
  trunk: InventoryItem[] = [];
  glovebox: InventoryItem[] = [];
  carried: CarriedItem | null = null;
  stats: LootStats = {
    searched: 0, stolen: 0, bought: 0, sold: 0, given: 0, earnedRs: 0, spentRs: 0,
  };

  isLooted(id: string): boolean { return this.looted.has(id); }

  markLooted(id: string): void {
    if (this.looted.size < 4000) this.looted.add(id.slice(0, 160));
  }

  serialize(): unknown {
    return {
      looted: [...this.looted].slice(0, 4000),
      trunk: this.trunk.map((i) => ({ ...i })),
      glovebox: this.glovebox.map((i) => ({ ...i })),
      carried: this.carried ? { ...this.carried.item } : null,
      stats: { ...this.stats },
    };
  }

  /** Restore from a save. Corrupt data restores as a fresh
   *  state — never invented loot, money or ownership. */
  static restore(data: unknown): LootState {
    const state = new LootState();
    if (!data || typeof data !== 'object') return state;
    const r = data as {
      looted?: unknown; trunk?: unknown; glovebox?: unknown;
      carried?: unknown; stats?: Partial<LootStats>;
    };
    if (Array.isArray(r.looted)) {
      for (const id of r.looted.slice(0, 4000)) {
        if (typeof id === 'string') state.looted.add(id.slice(0, 160));
      }
    }
    state.trunk = sanitizeItems(r.trunk);
    state.glovebox = sanitizeItems(r.glovebox, 12);
    const carried = sanitizeItems(r.carried ? [r.carried] : [], 1);
    state.carried = carried.length ? { item: carried[0] } : null;
    if (r.stats && typeof r.stats === 'object') {
      for (const key of Object.keys(state.stats) as (keyof LootStats)[]) {
        const v = r.stats[key];
        state.stats[key] = typeof v === 'number' && Number.isFinite(v)
          ? clamp(Math.floor(v), 0, 1e9) : 0;
      }
    }
    return state;
  }

  reset(): void {
    this.looted.clear();
    this.trunk = [];
    this.glovebox = [];
    this.carried = null;
    this.stats = {
      searched: 0, stolen: 0, bought: 0, sold: 0, given: 0, earnedRs: 0, spentRs: 0,
    };
  }
}

export { INVENTORY_CAPACITY_KG };
