import * as THREE from 'three';
import { charactersReady, createCharacterBody, type CharacterBody } from './humanModel';
import { NEPALI_CAST } from './nepaliCast';
import { ARCHETYPE_MODEL } from './people';
import type { CloseUpCrowd } from './traffic';

/**
 * CROWD CLOSE-UP: the nearest few instanced crowd walkers are drawn by
 * rigged, animated cast bodies (the same GLB characters as the hand-placed
 * cast) instead of the box-figure instance. Traffic still owns every walker's
 * behaviour; this only swaps how the closest ones are drawn.
 *
 * Budget: at most `max` bodies on screen, at most one new body created per
 * frame (creation clones a skinned GLB), and released bodies are pooled per
 * archetype so walking through a crowd reuses them instead of allocating.
 * Selection uses last frame's camera distances with hysteresis, so a walker
 * does not flip between box and rigged at the edge of the radius.
 */
export interface CrowdCloseUpOptions {
  /** Most rigged walkers at once. */
  max?: number;
  /** Promote within this camera distance (m)… */
  radius?: number;
  /** …and keep until beyond this one. */
  keepRadius?: number;
  /** Pooled (hidden) bodies kept for reuse before disposing extras. */
  poolCap?: number;
  /** Body factory and readiness check (tests inject fakes; default: GLB cast). */
  createBody?: (archetype: number, seed: number) => CharacterBody | undefined;
  ready?: () => boolean;
}

function castBody(arch: number, seed: number): CharacterBody | undefined {
  const archetype = NEPALI_CAST[arch] ?? NEPALI_CAST[0];
  if (!archetype) return undefined;
  return createCharacterBody(ARCHETYPE_MODEL[archetype.id], archetype.height, {}, archetype, seed);
}

interface Active { body: CharacterBody; arch: number; placed: boolean; seen: number; top: number }

export class CrowdCloseUpPool implements CloseUpCrowd {
  readonly max: number;
  readonly radius: number;
  readonly keepRadius: number;
  private readonly poolCap: number;
  private readonly active = new Map<number, Active>();
  private readonly pool = new Map<number, CharacterBody[]>();
  private pooled = 0;
  private candidates: { id: number; dist: number; arch: number }[] = [];
  private frame = 0;
  /** Bodies created so far (tests/bench). */
  created = 0;

  constructor(private readonly parent: THREE.Object3D, opts: CrowdCloseUpOptions = {}) {
    this.max = opts.max ?? 6;
    this.radius = opts.radius ?? 20;
    this.keepRadius = Math.max(this.radius, opts.keepRadius ?? 24);
    this.poolCap = opts.poolCap ?? 6;
    this.createBody = opts.createBody ?? castBody;
    this.ready = opts.ready ?? charactersReady;
  }

  private readonly createBody: (archetype: number, seed: number) => CharacterBody | undefined;
  private readonly ready: () => boolean;

  beginFrame(): void {
    this.frame++;
    this.candidates.length = 0;
  }

  consider(id: number, dist: number, archetype: number): void {
    if (dist < this.keepRadius) this.candidates.push({ id, dist, arch: archetype });
  }

  wants(id: number): boolean {
    return this.active.has(id);
  }

  place(id: number, pos: THREE.Vector3, yaw: number, speed: number, headYaw: number, hScale: number, colour: THREE.Color, dt: number): void {
    const a = this.active.get(id);
    if (!a) return;
    const root = a.body.root;
    root.position.copy(pos);
    // Instanced walkers face +Z at yaw 0; the rigged bodies face −Z.
    root.rotation.set(0, yaw + Math.PI, 0);
    root.scale.setScalar(hScale);
    const top = colour.getHex();
    if (top !== a.top) { a.body.setTint('top', '#' + top.toString(16).padStart(6, '0')); a.top = top; }
    a.body.update(dt, speed, headYaw);
    root.visible = true;
    a.placed = true;
    a.seen = this.frame;
  }

  /** Release walkers not drawn this frame, then pick next frame's set. */
  endFrame(): void {
    for (const [id, a] of this.active) if (a.seen !== this.frame) this.release(id, a);
    if (!this.ready()) return;
    this.candidates.sort((x, y) => x.dist - y.dist);
    const keep = new Set<number>();
    for (const c of this.candidates) {
      if (keep.size >= this.max) break;
      if (this.active.has(c.id) || c.dist < this.radius) keep.add(c.id);
    }
    for (const [id, a] of this.active) if (!keep.has(id)) this.release(id, a);
    let createdThisFrame = 0;
    for (const c of this.candidates) {
      if (!keep.has(c.id) || this.active.has(c.id)) continue;
      let body = this.pool.get(c.arch)?.pop();
      if (body) this.pooled--;
      else if (createdThisFrame < 1) { body = this.create(c.arch, c.id); createdThisFrame++; }
      if (!body) continue;
      body.root.visible = false; // shown once placed
      this.active.set(c.id, { body, arch: c.arch, placed: false, seen: this.frame, top: -1 });
    }
  }

  /** Walkers currently drawn rigged (tests/bench). */
  get count(): number { return this.active.size; }

  private create(arch: number, seed: number): CharacterBody | undefined {
    const body = this.createBody(arch, seed);
    if (!body) return undefined;
    body.setPhase((seed % 97) / 97 * 1.3); // out of step with the others
    body.root.traverse((o) => { o.castShadow = true; });
    this.parent.add(body.root);
    this.created++;
    return body;
  }

  private release(id: number, a: Active): void {
    this.active.delete(id);
    a.body.root.visible = false;
    if (this.pooled >= this.poolCap) {
      a.body.root.removeFromParent();
      a.body.dispose();
      return;
    }
    const list = this.pool.get(a.arch) ?? [];
    list.push(a.body);
    this.pool.set(a.arch, list);
    this.pooled++;
  }

  dispose(): void {
    for (const a of this.active.values()) { a.body.root.removeFromParent(); a.body.dispose(); }
    for (const list of this.pool.values()) for (const b of list) { b.root.removeFromParent(); b.dispose(); }
    this.active.clear(); this.pool.clear(); this.pooled = 0;
  }
}
