import type { BBox, CityData } from '../data/types';
import { metersPerDegLat, metersPerDegLon } from '../geo/projection';

export interface WorldStreamStatus { loaded: number; pending: number; error?: string }
export interface WorldStreamerConfig {
  origin: { lat: number; lon: number };
  tileSizeM?: number;
  radius?: number;
  /**
   * Smaller ring loaded until the tile you are standing on is resident, so a
   * search/teleport/spawn becomes playable after one tile instead of the whole
   * `radius` neighbourhood. Once that centre tile lands, the ring grows to
   * `radius` and the surroundings stream in behind you. Defaults to `radius`
   * (no arrival shrink). 0 = just the drop tile.
   */
  arrivalRadius?: number;
  maxResident?: number;
  contains?: (lon: number, lat: number) => boolean;
  load: (bbox: BBox, signal: AbortSignal) => Promise<CityData>;
  attach: (id: string, data: CityData) => Promise<void>;
  detach: (id: string) => void;
  onStatus?: (status: WorldStreamStatus) => void;
}
interface Tile { id: string; x: number; z: number; bbox: BBox }
interface Resident { tile: Tile; used: number }
const RETRY_MS = 30_000;

/** Fixed-world data streaming. Serial load/attach keeps worker/scene mutations ordered. */
export class WorldStreamer {
  private readonly size: number;
  private readonly radius: number;
  private readonly arrivalRadius: number;
  private readonly limit: number;
  private readonly lonScale: number;
  private readonly latScale: number;
  private centre = { x: 0, z: 0 };
  private desired = new Map<string, Tile>();
  private resident = new Map<string, Resident>();
  private failures = new Map<string, number>();
  private queue: Tile[] = [];
  private active: { tile: Tile; abort: AbortController } | null = null;
  private waiters: (() => void)[] = [];
  private disposed = false;
  private error: string | undefined;
  private sequence = 0;

  constructor(private readonly config: WorldStreamerConfig) {
    this.size = config.tileSizeM ?? 800;
    this.radius = config.radius ?? 1;
    this.arrivalRadius = config.arrivalRadius ?? this.radius;
    this.limit = config.maxResident ?? 12;
    if (!(this.size > 0) || !Number.isFinite(this.size) || !Number.isInteger(this.radius) || this.radius < 0 || !Number.isInteger(this.limit) || this.limit < 1) throw new Error('Invalid world streaming size, radius, or resident limit');
    if (!Number.isInteger(this.arrivalRadius) || this.arrivalRadius < 0 || this.arrivalRadius > this.radius) throw new Error('Invalid world streaming arrival radius');
    this.lonScale = metersPerDegLon(config.origin.lat);
    this.latScale = metersPerDegLat(config.origin.lat);
    if (![config.origin.lat, config.origin.lon].every(Number.isFinite) || this.lonScale < 1) throw new Error('Invalid world streaming origin');
  }

  get counts(): WorldStreamStatus { return { loaded: this.resident.size, pending: this.queue.length + (this.active && !this.disposed ? 1 : 0), ...(this.error ? { error: this.error } : {}) }; }
  get residentIds(): string[] { return [...this.resident.keys()]; }

  private tile(x: number, z: number): Tile {
    const half = this.size / 2;
    const longitude = (metres: number) => this.config.origin.lon + metres / this.lonScale;
    const latitude = (metres: number) => this.config.origin.lat - metres / this.latScale;
    return { id: `tile/${x}/${z}`, x, z, bbox: {
      south: latitude(z * this.size + half), north: latitude(z * this.size - half),
      west: longitude(x * this.size - half), east: longitude(x * this.size + half),
    } };
  }

  private intersects(tile: Tile) {
    if (!this.config.contains) return true;
    const b = tile.bbox, lon = (b.west + b.east) / 2, lat = (b.south + b.north) / 2;
    return [[lon, lat], [b.west, b.south], [b.west, b.north], [b.east, b.south], [b.east, b.north]].some(([x, y]) => this.config.contains!(x, y));
  }

  update(lon: number, lat: number): void {
    if (this.disposed || !Number.isFinite(lon) || !Number.isFinite(lat)) return;
    this.centre = {
      x: Math.round((lon - this.config.origin.lon) * this.lonScale / this.size),
      z: Math.round((this.config.origin.lat - lat) * this.latScale / this.size),
    };
    this.applyDesired();
  }

  /**
   * Recompute the desired neighbourhood for the current centre and drive the
   * queue. The ring is `arrivalRadius` until the centre tile is resident, then
   * the full `radius`: a search/teleport/spawn loads one tile and becomes
   * playable, and the surroundings stream in afterwards (re-run from pump's
   * finally once a tile lands, so the ring grows without another move).
   */
  private applyDesired(): void {
    if (this.disposed) return;
    const centreId = this.tile(this.centre.x, this.centre.z).id;
    const radius = this.resident.has(centreId) ? this.radius : this.arrivalRadius;
    const candidates: Tile[] = [];
    for (let x = this.centre.x - radius; x <= this.centre.x + radius; x++)
      for (let z = this.centre.z - radius; z <= this.centre.z + radius; z++) {
        const tile = this.tile(x, z);
        if (this.intersects(tile)) candidates.push(tile);
      }
    const distance = (t: Tile) => (t.x - this.centre.x) ** 2 + (t.z - this.centre.z) ** 2;
    candidates.sort((a, b) => distance(a) - distance(b));
    // A deliberately small limit narrows the desired neighborhood instead of thrashing it.
    this.desired = new Map(candidates.slice(0, this.limit).map(t => [t.id, t]));
    for (const id of this.desired.keys()) { const resident = this.resident.get(id); if (resident) resident.used = ++this.sequence; }
    this.queue = this.queue.filter(t => this.desired.has(t.id));
    const active = this.active;
    if (active && !this.desired.has(active.tile.id) && !this.inRetention(active.tile)) active.abort.abort();
    for (const [id, entry] of this.resident) if (!this.desired.has(id) && !this.inRetention(entry.tile)) this.remove(id);
    this.schedule();
    this.emit();
    void this.pump();
  }

  private inRetention(tile: Tile) {
    return Math.abs(tile.x - this.centre.x) <= this.radius + 1 && Math.abs(tile.z - this.centre.z) <= this.radius + 1;
  }

  private schedule() {
    const queued = new Set(this.queue.map(t => t.id));
    for (const tile of this.desired.values()) {
      if (this.resident.has(tile.id) || queued.has(tile.id) || this.active?.tile.id === tile.id) continue;
      if (Date.now() - (this.failures.get(tile.id) ?? -Infinity) < RETRY_MS) continue;
      this.queue.push(tile); queued.add(tile.id);
    }
    this.queue.sort((a, b) => ((a.x - this.centre.x) ** 2 + (a.z - this.centre.z) ** 2) - ((b.x - this.centre.x) ** 2 + (b.z - this.centre.z) ** 2));
  }

  private async pump(): Promise<void> {
    if (this.active || this.disposed) return;
    const tile = this.queue.shift();
    if (!tile) { this.resolveReady(); return; }
    if (!this.desired.has(tile.id)) { void this.pump(); return; }
    const abort = new AbortController();
    this.active = { tile, abort };
    this.emit();
    let attaching = false;
    try {
      const data = await this.config.load(tile.bbox, abort.signal);
      if (this.disposed || abort.signal.aborted || (!this.desired.has(tile.id) && !this.inRetention(tile))) return;
      // Reclaim old cells before attaching, so transient GPU residency stays bounded too.
      while (this.resident.size >= this.limit) {
        const old = [...this.resident.entries()].filter(([id]) => !this.desired.has(id)).sort((a, b) => a[1].used - b[1].used)[0];
        if (!old) return;
        this.remove(old[0]);
      }
      attaching = true;
      await this.config.attach(tile.id, data);
      if (this.disposed || abort.signal.aborted || (!this.desired.has(tile.id) && !this.inRetention(tile))) { this.detach(tile.id); return; }
      this.resident.set(tile.id, { tile, used: ++this.sequence });
      this.failures.delete(tile.id);
      this.error = undefined;
    } catch (error) {
      if (attaching) this.detach(tile.id);
      if (!this.disposed && !abort.signal.aborted) {
        this.failures.set(tile.id, Date.now());
        this.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      this.active = null;
      // applyDesired (not just schedule) so the ring grows from arrivalRadius to
      // radius the moment the centre tile becomes resident.
      if (!this.disposed) this.applyDesired();
      else this.resolveReady();
    }
  }

  private detach(id: string) {
    try { this.config.detach(id); } catch (error) { this.error = error instanceof Error ? error.message : String(error); }
  }
  private remove(id: string) { this.resident.delete(id); this.detach(id); }
  private emit() {
    try { this.config.onStatus?.(this.counts); } catch { /* A UI observer must not stop data streaming. */ }
  }
  private resolveReady() { if (!this.active && !this.queue.length) this.waiters.splice(0).forEach(resolve => resolve()); }

  /** Wait for the currently scheduled neighborhood to settle; failures settle with status.error. */
  ready(): Promise<void> {
    if (this.disposed || (!this.active && !this.queue.length)) return Promise.resolve();
    return new Promise(resolve => this.waiters.push(resolve));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active?.abort.abort();
    this.queue = []; this.desired.clear();
    for (const id of [...this.resident.keys()]) this.remove(id);
    this.waiters.splice(0).forEach(resolve => resolve());
    this.emit();
  }
}

/**
 * P2 mobile profile: tiles kept resident. Radius 1 needs the 3×3
 * neighbourhood (9) to avoid evict/reload thrash; desktops keep 12 for a
 * margin around the player. Phones (coarse pointer + small screen) and
 * devices reporting ≤ 4 GB (`navigator.deviceMemory`) keep 9: each tile
 * costs ~25–35 MB of heap (PERFORMANCE-PLAN §5).
 */
export function residentTileLimit(env: { deviceMemoryGb?: number; coarsePointer?: boolean; shortSidePx?: number }): number {
  const lowMemory = typeof env.deviceMemoryGb === 'number' && env.deviceMemoryGb > 0 && env.deviceMemoryGb <= 4;
  const phone = !!env.coarsePointer && typeof env.shortSidePx === 'number' && env.shortSidePx < 600;
  return lowMemory || phone ? 9 : 12;
}
