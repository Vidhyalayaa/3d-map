import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  prewarmDecision, PREWARM_INITIAL, PREWARM_COOLDOWN_MS,
} from '../src/scene/qualityPresets';

const city = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R143 — shader-compile prewarm (performance & smoothness)', () => {
  it('first prewarm for a material set runs', () => {
    const d = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:stylised', 1000);
    expect(d.run).toBe(true);
    expect(d.state).toEqual({ lastKey: 'mode:stylised', lastAt: 1000 });
  });

  it('same set inside the cooldown is deduped (mode flapping cannot spam compiles)', () => {
    const first = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:real', 1000);
    const again = prewarmDecision(first.state, 'mode:real', 1000 + PREWARM_COOLDOWN_MS - 1);
    expect(again.run).toBe(false);
    expect(again.state).toEqual(first.state);
  });

  it('same set re-runs once the cooldown passes (streamed chunks may add materials)', () => {
    const first = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:real', 1000);
    const later = prewarmDecision(first.state, 'mode:real', 1000 + PREWARM_COOLDOWN_MS);
    expect(later.run).toBe(true);
    expect(later.state.lastAt).toBe(1000 + PREWARM_COOLDOWN_MS);
  });

  it('a different material set runs at once, even inside the cooldown', () => {
    const first = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:stylised', 1000);
    const swapped = prewarmDecision(first.state, 'mode:real', 1100);
    expect(swapped.run).toBe(true);
    expect(swapped.state.lastKey).toBe('mode:real');
    // ...and swapping straight back is a new set again, not deduped away.
    expect(prewarmDecision(swapped.state, 'mode:stylised', 1200).run).toBe(true);
  });

  it('hostile key or clock holds and never throws', () => {
    for (const [key, now] of [['', 1000], ['   ', 1000], ['mode:real', NaN],
      ['mode:real', Infinity], ['mode:real', -Infinity]] as const) {
      const d = prewarmDecision({ ...PREWARM_INITIAL }, key, now);
      expect(d.run).toBe(false);
    }
    // @ts-expect-error hostile runtime input
    expect(prewarmDecision(null, 'mode:real', 1000).run).toBe(true);
    // @ts-expect-error hostile runtime input
    expect(prewarmDecision({ lastKey: 7, lastAt: 'x' }, 'mode:real', 1000).run).toBe(true);
    // @ts-expect-error hostile runtime input
    expect(prewarmDecision({ ...PREWARM_INITIAL }, null, 1000).run).toBe(false);
    // No KHR_parallel_shader_compile: never prewarm (compileAsync
    // would block the main thread), and state is not consumed.
    const held = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:real', 1000, false);
    expect(held.run).toBe(false);
    expect(held.state.lastKey).toBe('');
  });

  it('clock stepping backwards inside the cooldown holds the same set', () => {
    const first = prewarmDecision({ ...PREWARM_INITIAL }, 'mode:real', 5000);
    expect(prewarmDecision(first.state, 'mode:real', 4000).run).toBe(false);
  });

  it('CityScene prewarms on idle via compileAsync at build end and mode swap', () => {
    expect(city).toContain('renderer.compileAsync(this.scene, this.camera)');
    expect(city).toContain('requestIdleCallback(compile, { timeout: 2000 })');
    // Build-end and applyRealism wiring (two call sites + definition).
    expect(city.match(/this\.prewarmShaders\(\)/g)?.length).toBe(2);
    expect(city).toContain('prewarmDecision(');
    expect(city).toContain("extensions.has('KHR_parallel_shader_compile')");
    // Best-effort: a rejected/throwing prewarm can never break rendering.
    expect(city).toContain('.catch(() => {})');
  });

  it('prewarm adds no geometry, draw calls or shader code', () => {
    const start = city.indexOf('private prewarmShaders()');
    const body = city.slice(start, city.indexOf('\n  }', start));
    expect(body).not.toMatch(/new THREE\.(Mesh|BufferGeometry|ShaderMaterial)/);
    expect(body).not.toContain('scene.add');
    expect(body).not.toMatch(/fragmentShader|vertexShader|gl_FragColor/);
  });
});
