import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { Explore } from '../src/scene/explore';
import {
  LOOK_EVENT_LIMIT, LOOK_SENSITIVITY, WALK_FOV, WALK_FOV_MIN, WALK_PITCH_LIMIT, ZOOM_MAX, ZOOM_MIN,
  clampFov, clampPitch, clampZoom, closeScale, dampAngle, lookDelta, pinchFactor, wheelFactor,
} from '../src/scene/lookMath';
import type { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CityData } from '../src/data/types';

describe('look math', () => {
  it('clamps pitch to the walk limit and rejects non-finite input', () => {
    expect(clampPitch(0)).toBe(0);
    expect(clampPitch(10)).toBe(WALK_PITCH_LIMIT);
    expect(clampPitch(-10)).toBe(-WALK_PITCH_LIMIT);
    expect(clampPitch(Number.NaN)).toBe(0);
    expect(clampPitch(Infinity)).toBe(0);
  });

  it('turns right on mouse-right and looks up on mouse-up, at one sensitivity', () => {
    expect(lookDelta(100, 0).dyaw).toBeCloseTo(-100 * LOOK_SENSITIVITY);
    expect(lookDelta(-100, 0).dyaw).toBeCloseTo(100 * LOOK_SENSITIVITY);
    expect(lookDelta(0, -100).dpitch).toBeCloseTo(100 * LOOK_SENSITIVITY);
    expect(lookDelta(0, 100).dpitch).toBeCloseTo(-100 * LOOK_SENSITIVITY);
  });

  it('clips any single event to the per-event limit so spikes cannot slam the view', () => {
    expect(lookDelta(100000, 0).dyaw).toBe(-LOOK_EVENT_LIMIT);
    expect(lookDelta(0, -100000).dpitch).toBe(LOOK_EVENT_LIMIT);
    expect(lookDelta(Number.NaN, Number.NaN)).toEqual({ dyaw: 0, dpitch: 0 });
  });

  it('damps angles along the short way around the circle', () => {
    expect(dampAngle(0, 1, 20, 0)).toBe(0);
    let a = 0;
    for (let i = 0; i < 120; i++) a = dampAngle(a, 1, 20, 1 / 60);
    expect(a).toBeCloseTo(1, 3);
    // From 3.0 toward -3.0 the short way crosses +PI, not back through 0.
    expect(dampAngle(3.0, -3.0, 20, 1 / 60)).toBeGreaterThan(3.0);
    expect(dampAngle(-3.0, 3.0, 20, 1 / 60)).toBeLessThan(-3.0);
  });

  it('maps wheel direction to dolly direction and clamps the factor', () => {
    expect(wheelFactor(120)).toBeGreaterThan(1); // scroll down: farther
    expect(wheelFactor(-120)).toBeLessThan(1); // scroll up: closer
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(100000)).toBe(2);
    expect(wheelFactor(-100000)).toBe(0.5);
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48, 0)); // line mode counts 16px per line
    expect(wheelFactor(Number.NaN)).toBe(1);
  });

  it('scales look sensitivity down for close inspection', () => {
    expect(lookDelta(100, 0, 0.5).dyaw).toBeCloseTo(lookDelta(100, 0).dyaw / 2);
    expect(lookDelta(100, 0, Number.NaN).dyaw).toBeCloseTo(lookDelta(100, 0).dyaw);
    expect(clampFov(10)).toBe(WALK_FOV_MIN);
    expect(clampFov(200)).toBe(WALK_FOV);
    expect(closeScale(1)).toBe(1);
    expect(closeScale(WALK_FOV_MIN / WALK_FOV)).toBeCloseTo(WALK_FOV_MIN / WALK_FOV);
    expect(closeScale(0)).toBe(0.35);
    expect(closeScale(5)).toBe(1);
  });

  it('maps pinch spread to dolly and clamps zoom', () => {
    expect(pinchFactor(100, 200)).toBe(0.5); // fingers apart: closer
    expect(pinchFactor(200, 100)).toBe(2); // fingers together: farther
    expect(pinchFactor(0, 100)).toBe(1);
    expect(clampZoom(10)).toBe(ZOOM_MAX);
    expect(clampZoom(0.1)).toBe(ZOOM_MIN);
    expect(clampZoom(Number.NaN)).toBe(1);
  });
});

describe('walk look and zoom integration', () => {
  function setup() {
    const doc = Object.assign(new EventTarget(), { querySelector: () => null, hidden: false, pointerLockElement: null as unknown });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', doc);
    const camera = new PerspectiveCamera();
    const controls = { target: new Vector3(), enabled: true, update: vi.fn() } as unknown as MapControls;
    const requestPointerLock = vi.fn(() => Promise.resolve());
    const canvas = Object.assign(new EventTarget(), {
      setAttribute: vi.fn(), focus: vi.fn(), setPointerCapture: vi.fn(), requestPointerLock,
    }) as unknown as HTMLCanvasElement;
    const explore = new Explore(camera, controls, new Scene(), canvas);
    const data = { bbox: { south: 28.96, west: 80.17, north: 28.968, east: 80.178 }, roads: [], buildings: [] } as unknown as CityData;
    const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) explore.update(1 / 60); };
    const fire = (type: string, props: Record<string, unknown>) => canvas.dispatchEvent(Object.assign(new Event(type), props));
    const pitchOf = () => Math.asin(camera.getWorldDirection(new Vector3()).y);
    return { explore, camera, canvas, doc, data, run, fire, pitchOf, requestPointerLock };
  }

  it('never pitches past the limit, even under a huge synthetic drag or lock spike', () => {
    const { explore, data, run, fire, pitchOf } = setup();
    try {
      explore.start('walk', data);
      fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 500, buttons: 1 });
      for (let i = 0; i < 40; i++) fire('pointermove', { pointerId: 1, clientX: 100, clientY: 500 - (i + 1) * 1000, buttons: 1, movementX: 0, movementY: 0 });
      run(1);
      expect(pitchOf()).toBeGreaterThan(0.7);
      expect(pitchOf()).toBeLessThanOrEqual(WALK_PITCH_LIMIT + 0.01);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('clips a pointer-lock movement spike instead of slamming to the sky', () => {
    const { explore, data, run, fire, pitchOf, doc, canvas } = setup();
    try {
      explore.start('walk', data);
      doc.pointerLockElement = canvas;
      fire('pointermove', { pointerId: 1, clientX: 0, clientY: 0, buttons: 0, movementX: 0, movementY: -100000 });
      run(1);
      // One clipped event is worth at most LOOK_EVENT_LIMIT of pitch.
      expect(pitchOf()).toBeLessThanOrEqual(LOOK_EVENT_LIMIT + 0.01);
      expect(pitchOf()).toBeGreaterThan(0.2);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('dollies out of first person into third with the wheel, and back in again', () => {
    const { explore, data, run, fire } = setup();
    try {
      explore.start('walk', data); run(0.2);
      expect(explore.status).toContain('C third person');
      fire('wheel', { deltaY: 120, deltaMode: 0 });
      run(0.5);
      expect(explore.status).toContain('C first person');
      fire('wheel', { deltaY: -120, deltaMode: 0 });
      run(0.5);
      expect(explore.status).toContain('C third person');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('asks for pointer lock only on a clean click, never at the end of a look-drag', () => {
    const { explore, data, fire, requestPointerLock } = setup();
    try {
      explore.start('walk', data);
      fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 100, buttons: 1 });
      fire('pointermove', { pointerId: 1, clientX: 100, clientY: 40, buttons: 1, movementX: 0, movementY: 0 });
      fire('pointerup', { pointerId: 1, clientX: 100, clientY: 40, buttons: 0 });
      fire('click', { pointerType: 'mouse' });
      expect(requestPointerLock).not.toHaveBeenCalled();
      fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 100, buttons: 1 });
      fire('pointerup', { pointerId: 1, clientX: 100, clientY: 100, buttons: 0 });
      fire('click', { pointerType: 'mouse' });
      expect(requestPointerLock).toHaveBeenCalledTimes(1);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('lens-zooms in first person for close inspection, then dollies out to third', () => {
    const { explore, camera, data, run, fire } = setup();
    try {
      explore.start('walk', data); run(0.2);
      expect(camera.fov).toBe(WALK_FOV);
      fire('wheel', { deltaY: -120, deltaMode: 0 });
      run(0.5);
      expect(camera.fov).toBeLessThan(WALK_FOV);
      expect(camera.fov).toBeGreaterThan(WALK_FOV_MIN);
      expect(explore.status).toContain('C third person'); // still first person
      for (let i = 0; i < 10; i++) fire('wheel', { deltaY: -120, deltaMode: 0 });
      run(1);
      expect(camera.fov).toBeCloseTo(WALK_FOV_MIN, 0);
      for (let i = 0; i < 12; i++) fire('wheel', { deltaY: 120, deltaMode: 0 });
      run(1);
      expect(explore.status).toContain('C first person'); // dollied out to third
      expect(camera.fov).toBeCloseTo(WALK_FOV, 0);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('walks slower when zoomed in close, for precision inspection', () => {
    const { explore, data, run, fire } = setup();
    try {
      explore.start('walk', data);
      const a = explore.position!.clone();
      explore.hold('KeyW', true); run(2); explore.hold('KeyW', false);
      const unzoomed = explore.position!.distanceTo(a);
      run(1); // settle
      for (let i = 0; i < 10; i++) fire('wheel', { deltaY: -120, deltaMode: 0 });
      run(1); // lens settles at narrowest
      const b = explore.position!.clone();
      explore.hold('KeyW', true); run(2); explore.hold('KeyW', false);
      const zoomed = explore.position!.distanceTo(b);
      expect(unzoomed).toBeGreaterThan(3);
      expect(zoomed).toBeGreaterThan(0.5);
      expect(zoomed).toBeLessThan(unzoomed * 0.6);
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });

  it('keeps WASD movement and the C view toggle working exactly as before', () => {
    const { explore, data, run } = setup();
    try {
      explore.start('walk', data);
      const start = explore.position!.clone();
      explore.hold('KeyW', true); run(1); explore.hold('KeyW', false);
      expect(explore.position!.distanceTo(start)).toBeCloseTo(2, 0);
      window.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyC', preventDefault: () => {}, repeat: false }));
      run(0.2);
      expect(explore.status).toContain('C first person');
    } finally { explore.dispose(); vi.unstubAllGlobals(); }
  });
});
