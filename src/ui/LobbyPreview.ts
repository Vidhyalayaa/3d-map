/**
 * Lobby wardrobe preview: the real in-game character (same rigged model,
 * archetype clothing, accessories and colours the player gets in the
 * world) on a slow turntable. Drag to turn it. A small canvas of its own
 * with no shadows, post-processing or MSAA, so it stays light; the lobby
 * keeps its drawn figure until the models are loaded, and low-tier devices
 * never create this preview at all.
 */

import * as THREE from 'three';
import { charactersReady, createCharacterBody, loadCharacters, type CharacterBody } from '../scene/humanModel';
import { ARCHETYPE_BY_ID, PLAYER_HEIGHT, type NepaliArchetypeId } from '../scene/nepaliCast';
import { ARCHETYPE_MODEL } from '../scene/gameSystems';

export interface LobbyPreview {
  /** Host element; the lobby moves it into its stage after each repaint. */
  element: HTMLElement;
  set: (characterId: string, top: string | null, trousers: string | null) => void;
  dispose: () => void;
}

export function createLobbyPreview(): LobbyPreview {
  const element = document.createElement('div');
  element.className = 'lobby-3d';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'Character preview: drag to turn');
  element.append(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#fff4ea', '#3a1f28', 1.6));
  const key = new THREE.DirectionalLight('#fff1e0', 2.4);
  key.position.set(2.5, 4, 3.5);
  const rim = new THREE.DirectionalLight('#ff4d6d', 2.2);
  rim.position.set(-3, 2.5, -3);
  const fill = new THREE.DirectionalLight('#7aa2ff', 0.8);
  fill.position.set(-3, 1.5, 3);
  scene.add(key, rim, fill);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  const turntable = new THREE.Group();
  scene.add(turntable);

  let body: CharacterBody | null = null;
  let builtKey = '';
  let wanted = { id: 'hoodieYouth', top: null as string | null, trousers: null as string | null };
  let rebuildTimer = 0;
  let disposed = false;
  let raf = 0;
  let last = performance.now();
  /** Facing the camera, a little turned; idle sways around it, drag turns freely. */
  let baseYaw = Math.PI - 0.3;
  let swayT = 0;
  let drag: { x: number; yaw: number } | null = null;
  /** 0 = whole figure, 1 = face close-up (scroll, pinch or double-click). */
  let zoom = 0, zoomShown = 0;
  let fullDist = 4;
  const pointers = new Map<number, number>();
  let pinch: { d: number; zoom: number } | null = null;

  const placeCamera = () => {
    const h = PLAYER_HEIGHT;
    const t = zoomShown * zoomShown * (3 - 2 * zoomShown); // smoothstep
    const dist = THREE.MathUtils.lerp(fullDist, 0.62, t);
    const lookY = THREE.MathUtils.lerp(h * 0.5, h * 0.92, t);
    camera.position.set(0, THREE.MathUtils.lerp(h * 0.56, h * 0.93, t), dist);
    camera.lookAt(0, lookY, 0);
  };

  const frame = () => {
    const h = PLAYER_HEIGHT;
    const w = Math.max(1, element.clientWidth), hh = Math.max(1, element.clientHeight);
    renderer.setSize(w, hh, false);
    camera.aspect = w / hh;
    // Fit the full figure with a little headroom.
    const fitH = h * 1.18;
    const dist = (fitH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.min(1, camera.aspect * 1.6);
    fullDist = dist;
    placeCamera();
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(frame);
  resizeObserver.observe(element);

  const build = () => {
    if (disposed || !charactersReady()) return;
    const arch = ARCHETYPE_BY_ID.get(wanted.id as NepaliArchetypeId) ?? ARCHETYPE_BY_ID.get('hoodieYouth')!;
    const k = `${arch.id}|${wanted.top}|${wanted.trousers}`;
    if (k === builtKey) return;
    const next = createCharacterBody(ARCHETYPE_MODEL[arch.id], PLAYER_HEIGHT, { top: wanted.top, trousers: wanted.trousers }, arch, 7, true);
    if (body) { turntable.remove(body.root); body.dispose(); }
    body = next;
    builtKey = k;
    turntable.add(body.root);
    element.dataset.ready = '1';
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!element.isConnected || document.hidden || !body) return;
    if (!drag) swayT += dt;
    // Close up, the idle sway calms down so the face can be studied.
    turntable.rotation.y = baseYaw + Math.sin(swayT * 0.6) * 0.45 * (1 - zoomShown * 0.8);
    if (Math.abs(zoom - zoomShown) > 0.001) { zoomShown += (zoom - zoomShown) * Math.min(1, dt * 8); placeCamera(); }
    body.update(dt, 0);
    renderer.render(scene, camera);
  };

  const pinchDist = () => { const [a, b] = [...pointers.values()]; return Math.abs((a ?? 0) - (b ?? 0)); };
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, e.clientX + e.clientY);
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 2) { drag = null; pinch = { d: pinchDist(), zoom }; return; }
    drag = { x: e.clientX, yaw: baseYaw };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.clientX + e.clientY);
    if (pinch && pointers.size === 2) { zoom = THREE.MathUtils.clamp(pinch.zoom + (pinchDist() - pinch.d) / 220, 0, 1); return; }
    if (!drag) return;
    baseYaw = drag.yaw + (e.clientX - drag.x) * 0.012;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom - e.deltaY * 0.0016, 0, 1);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { zoom = zoom > 0.5 ? 0 : 1; });
  const endDrag = (e: PointerEvent) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; drag = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  void loadCharacters().then(() => { build(); }).catch(() => { /* keep the drawn figure */ });
  frame();
  raf = requestAnimationFrame(loop);

  return {
    element,
    set: (id, top, trousers) => {
      const archChanged = id !== wanted.id;
      wanted = { id, top, trousers };
      if (!body) return;
      // Instant dye on the body; the accessories (kurta, shawl, vest) are
      // coloured at build time, so rebuild once the picks settle.
      if (!archChanged) {
        body.setTint('top', top);
        body.setTint('trousers', trousers);
      }
      window.clearTimeout(rebuildTimer);
      rebuildTimer = window.setTimeout(build, archChanged ? 0 : 160);
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(rebuildTimer);
      resizeObserver.disconnect();
      if (body) { turntable.remove(body.root); body.dispose(); body = null; }
      renderer.dispose();
      renderer.forceContextLoss();
      element.remove();
    },
  };
}
