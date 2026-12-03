import * as THREE from 'three';
import { CHARACTER_MODELS, type CharacterModel } from '../scene/characterModels';
import {
  charactersReady,
  createCharacterBody,
  loadCharacters,
  type CharacterBody,
  type ClothingPart,
} from '../scene/humanModel';
import './gameStart.css';

/**
 * Game Start (2026-12-03): the world page opens with a short
 * story about the real place, then a character select screen,
 * then gameplay. Story text is grounded only in places and
 * facts that exist in the map data (Bhimdatta/Mahendranagar,
 * Kanchanpur, the Mahakali river, the East–West Highway,
 * Far-Western University) — no invented landmarks, no
 * fictional events presented as fact. The nine playable
 * characters are the existing rigged cast; the choice feeds
 * the same playerModel/playerTint the Settings panel uses.
 *
 * Both screens are native <dialog> elements, so the explore
 * input handlers already pause movement and ignore Escape
 * while they are open. Any failure here resolves as
 * "cancelled" and the caller falls back to starting the walk
 * directly, exactly as before this feature existed.
 */

// ---------- Story content (real places only) ----------

export interface StoryPanel {
  title: string;
  body: string;
}

export const STORY_PANELS: StoryPanel[] = [
  {
    title: 'Welcome to Bhimdatta',
    body: 'You have arrived in Bhimdatta — Mahendranagar — the main town of Kanchanpur district in Nepal’s far west. The whole district is open to you, and every street is built from real map data.',
  },
  {
    title: 'The town',
    body: 'Bazaar lanes, neighbourhoods, temples and schools, Far-Western University, and the East–West (Mahendra) Highway running through town — walk it all at street level, laid out as the real town is.',
  },
  {
    title: 'The river',
    body: 'To the west flows the wide Mahakali river, the border with India. Cross the town on foot, follow the highway, or take to the sky — new streets load around you as you travel.',
  },
  {
    title: 'Your day in Kanchanpur',
    body: 'Walk the bazaar, ride a tuk-tuk or a motorbike, race the roads, or fly a helicopter over the district. First, choose who you are today.',
  },
];

// ---------- Character roster ----------

export interface RosterEntry {
  model: CharacterModel;
  name: string;
  blurb: string;
}

export const CHARACTER_ROSTER: RosterEntry[] = [
  { model: 'casual', name: 'Casual', blurb: 'Everyday clothes, ready for anything.' },
  { model: 'businessman', name: 'Businessman', blurb: 'Smart shirt and trousers, town errands.' },
  { model: 'hoodie', name: 'Hoodie', blurb: 'Hood up, hands in pockets.' },
  { model: 'farmer', name: 'Farmer', blurb: 'Overalls and boots, field to bazaar.' },
  { model: 'worker', name: 'Worker', blurb: 'Work clothes, on the job.' },
  { model: 'adventurer', name: 'Adventurer', blurb: 'Packed and ready to explore.' },
  { model: 'woman-casual', name: 'Woman · Casual', blurb: 'Everyday outfit for a day in town.' },
  { model: 'woman-dress', name: 'Woman · Dress', blurb: 'A dress for a walk through the bazaar.' },
  { model: 'anne', name: 'Anne', blurb: 'A visitor seeing Bhimdatta for the first time.' },
];

// ---------- Persistence ----------

export const STORY_SEEN_KEY = 'game-start-story-v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadStorySeen(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(STORY_SEEN_KEY) === 'seen';
  } catch {
    return false;
  }
}

export function saveStorySeen(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(STORY_SEEN_KEY, 'seen');
  } catch { /* storage unavailable: story shows again next time */ }
}

export function shouldShowGameStart(opts: { bench: boolean; preview: boolean; storySeen: boolean }): boolean {
  if (opts.bench || opts.preview) return false;
  return !opts.storySeen;
}

// ---------- Flow state machine (pure, testable) ----------

export type GameStartPhase = 'story' | 'select' | 'done';

export interface PlayerChoice {
  model: CharacterModel;
  top: string | null;
  trousers: string | null;
}

export interface GameStartResult extends PlayerChoice {
  /** True when the user backed out (Esc / close): the choice is the initial one. */
  cancelled: boolean;
  /** The "don't show again" checkbox state when the flow ended. */
  dontShowAgain: boolean;
  /** Whether the story phase was part of this run. */
  storyShown: boolean;
}

export class GameStartFlow {
  phase: GameStartPhase;
  panelIndex = 0;
  selectedModel: CharacterModel;
  top: string | null;
  trousers: string | null;
  dontShowAgain = true;
  cancelled = false;
  readonly storyShown: boolean;
  private readonly initial: PlayerChoice;

  constructor(initial: PlayerChoice, showStory: boolean) {
    this.initial = { ...initial };
    this.selectedModel = initial.model;
    this.top = initial.top;
    this.trousers = initial.trousers;
    this.storyShown = showStory;
    this.phase = showStory ? 'story' : 'select';
  }

  get panelCount(): number {
    return STORY_PANELS.length;
  }

  get isLastPanel(): boolean {
    return this.panelIndex >= STORY_PANELS.length - 1;
  }

  next(): void {
    if (this.phase !== 'story') return;
    if (this.isLastPanel) this.phase = 'select';
    else this.panelIndex++;
  }

  back(): void {
    if (this.phase === 'story' && this.panelIndex > 0) this.panelIndex--;
  }

  skipStory(): void {
    if (this.phase === 'story') this.phase = 'select';
  }

  selectModel(model: CharacterModel): void {
    if (CHARACTER_MODELS.includes(model)) this.selectedModel = model;
  }

  setTint(part: ClothingPart, colour: string | null): void {
    if (part === 'top') this.top = colour;
    else this.trousers = colour;
  }

  confirm(): void {
    this.phase = 'done';
    this.cancelled = false;
  }

  cancel(): void {
    this.phase = 'done';
    this.cancelled = true;
  }

  get result(): GameStartResult {
    const base = this.cancelled
      ? { ...this.initial }
      : { model: this.selectedModel, top: this.top, trousers: this.trousers };
    return { ...base, cancelled: this.cancelled, dontShowAgain: this.dontShowAgain, storyShown: this.storyShown };
  }
}

// ---------- DOM: story + character select dialog ----------

export interface GameStartOptions {
  initialModel: CharacterModel;
  initialTop: string | null;
  initialTrousers: string | null;
  showStory: boolean;
  /** Confirm button label on the select screen. */
  confirmLabel?: string;
}

const TINT_DEFAULTS: Record<ClothingPart, string> = { top: '#4a90d9', trousers: '#3a3f4a' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Small rotating preview of the selected character. Owns a
 * second tiny WebGL renderer that lives only while the select
 * screen is open; every failure degrades to the cards alone. */
class CharacterPreview {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private body: CharacterBody | null = null;
  private raf = 0;
  private last = 0;
  private disposed = false;
  readonly ready: boolean;

  constructor(private host: HTMLElement) {
    this.ready = this.init();
  }

  private init(): boolean {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(220, 280);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.1;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(32, 220 / 280, 0.1, 50);
      this.camera.position.set(0, 1.15, 3.4);
      this.camera.lookAt(0, 0.9, 0);
      const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4a4238, 1.15);
      const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
      sun.position.set(2.5, 4, 3);
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(1.15, 40),
        new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.95 }),
      );
      ground.rotation.x = -Math.PI / 2;
      this.scene.add(hemi, sun, ground);
      this.renderer.domElement.className = 'gs-preview-canvas';
      this.host.append(this.renderer.domElement);
      this.last = performance.now();
      const tick = (now: number) => {
        if (this.disposed) return;
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        if (this.body) {
          this.body.root.rotation.y += dt * 0.7;
          this.body.update(dt, 0);
        }
        this.renderer?.render(this.scene!, this.camera!);
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
      return true;
    } catch {
      return false;
    }
  }

  show(model: CharacterModel, tint: { top: string | null; trousers: string | null }): void {
    if (!this.ready || !this.scene || !charactersReady()) return;
    try {
      this.body?.dispose();
      this.body = createCharacterBody(model, 1.75, tint);
      this.scene.add(this.body.root);
    } catch {
      this.body = null;
    }
  }

  setTint(part: ClothingPart, colour: string | null): void {
    this.body?.setTint(part, colour);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.body?.dispose();
    this.body = null;
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }
}

interface BuiltDialog {
  dialog: HTMLDialogElement;
  storySection: HTMLElement;
  selectSection: HTMLElement;
  render: () => void;
  previewHost: HTMLElement;
  focusPrimary: () => void;
  backBtn: HTMLButtonElement;
  skipBtn: HTMLButtonElement;
  nextBtn: HTMLButtonElement;
  dontShowBox: HTMLInputElement;
  cancelBtn: HTMLButtonElement;
  confirmBtn: HTMLButtonElement;
  cards: Map<CharacterModel, HTMLButtonElement>;
  onTintPicked: (cb: (part: ClothingPart, colour: string | null) => void) => void;
}

function buildDialog(flow: GameStartFlow, confirmLabel: string): BuiltDialog {
  const dialog = el('dialog', 'game-start card');
  dialog.setAttribute('aria-label', 'Game start');

  // --- Story section ---
  const storySection = el('section', 'gs-story');
  const storyKicker = el('div', 'gs-kicker', 'KANCHANPUR · BHIMDATTA');
  const storyTitle = el('h2', 'gs-title');
  const storyBody = el('p', 'gs-body');
  const storyDots = el('div', 'gs-dots');
  const storyControls = el('div', 'gs-controls');
  const backBtn = el('button', 'ghost', 'Back');
  const skipBtn = el('button', 'ghost gs-skip', 'Skip story');
  const nextBtn = el('button', 'primary');
  storyControls.append(backBtn, skipBtn, nextBtn);
  const dontShowLabel = el('label', 'gs-dontshow');
  const dontShowBox = el('input');
  dontShowBox.type = 'checkbox';
  dontShowBox.checked = true;
  dontShowLabel.append(dontShowBox, document.createTextNode('Don’t show this again'));
  storySection.append(storyKicker, storyTitle, storyBody, storyDots, storyControls, dontShowLabel);

  // --- Select section ---
  const selectSection = el('section', 'gs-select');
  const selectKicker = el('div', 'gs-kicker', 'CHOOSE YOUR CHARACTER');
  const selectTitle = el('h2', 'gs-title', 'Who are you today?');
  const selectMain = el('div', 'gs-select-main');
  const previewHost = el('div', 'gs-preview');
  const previewNote = el('div', 'gs-preview-note muted small', 'Preview loading…');
  previewHost.append(previewNote);
  const grid = el('div', 'gs-grid');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Player character');
  const cards = new Map<CharacterModel, HTMLButtonElement>();
  for (const entry of CHARACTER_ROSTER) {
    const card = el('button', 'gs-card');
    card.type = 'button';
    card.dataset.model = entry.model;
    const name = el('span', 'gs-card-name', entry.name);
    const blurb = el('span', 'gs-card-blurb', entry.blurb);
    card.append(name, blurb);
    cards.set(entry.model, card);
    grid.append(card);
  }
  selectMain.append(previewHost, grid);
  const tintRow = el('div', 'gs-tints');
  const tintInputs = new Map<ClothingPart, HTMLInputElement>();
  for (const part of ['top', 'trousers'] as ClothingPart[]) {
    const wrap = el('div', 'gs-tint');
    const label = el('label', undefined, part === 'top' ? 'Top' : 'Trousers');
    const input = el('input');
    input.type = 'color';
    input.value = TINT_DEFAULTS[part];
    input.setAttribute('aria-label', `${label.textContent} colour`);
    const defBtn = el('button', 'ghost', 'Default');
    defBtn.type = 'button';
    wrap.append(label, input, defBtn);
    tintRow.append(wrap);
    tintInputs.set(part, input);
    input.addEventListener('input', () => tintPicked?.(part, input.value));
    defBtn.addEventListener('click', () => tintPicked?.(part, null));
  }
  const selectControls = el('div', 'gs-controls');
  const cancelBtn = el('button', 'ghost', 'Cancel');
  const confirmBtn = el('button', 'primary', confirmLabel);
  selectControls.append(cancelBtn, confirmBtn);
  selectSection.append(selectKicker, selectTitle, selectMain, tintRow, selectControls);

  dialog.append(storySection, selectSection);

  let tintPicked: ((part: ClothingPart, colour: string | null) => void) | null = null;

  const render = () => {
    const inStory = flow.phase === 'story';
    storySection.hidden = !inStory;
    selectSection.hidden = inStory;
    if (inStory) {
      const panel = STORY_PANELS[flow.panelIndex];
      storyTitle.textContent = panel.title;
      storyBody.textContent = panel.body;
      storyDots.replaceChildren(
        ...STORY_PANELS.map((_, i) => {
          const dot = el('span', i === flow.panelIndex ? 'gs-dot on' : 'gs-dot');
          return dot;
        }),
      );
      backBtn.hidden = flow.panelIndex === 0;
      nextBtn.textContent = flow.isLastPanel ? 'Choose your character' : 'Next';
      storyBody.classList.remove('gs-fade');
      void storyBody.offsetWidth; // restart the fade animation
      storyBody.classList.add('gs-fade');
    } else {
      for (const [model, card] of cards) {
        const on = model === flow.selectedModel;
        card.classList.toggle('on', on);
        card.setAttribute('aria-pressed', String(on));
      }
      for (const part of ['top', 'trousers'] as ClothingPart[]) {
        const value = part === 'top' ? flow.top : flow.trousers;
        const input = tintInputs.get(part)!;
        if (value) input.value = value;
      }
    }
  };

  const focusPrimary = () => {
    (flow.phase === 'story' ? nextBtn : confirmBtn).focus();
  };

  return {
    dialog,
    storySection,
    selectSection,
    render,
    previewHost,
    focusPrimary,
    backBtn,
    skipBtn,
    nextBtn,
    dontShowBox,
    cancelBtn,
    confirmBtn,
    cards,
    onTintPicked: (cb) => { tintPicked = cb; },
  };
}

/** Run the story → character-select flow. Never rejects: any
 * failure resolves as cancelled with the initial choice. */
export async function runGameStart(options: GameStartOptions): Promise<GameStartResult> {
  const flow = new GameStartFlow(
    { model: options.initialModel, top: options.initialTop, trousers: options.initialTrousers },
    options.showStory,
  );
  let preview: CharacterPreview | null = null;
  let dialog: HTMLDialogElement | null = null;
  try {
    const built = buildDialog(flow, options.confirmLabel ?? 'Start exploring');
    dialog = built.dialog;
    document.body.append(dialog);

    const finish = () => {
      preview?.dispose();
      preview = null;
      if (dialog?.open) dialog.close();
      dialog?.remove();
    };

    const ensurePreview = async () => {
      if (preview || flow.phase !== 'select') return;
      preview = new CharacterPreview(built.previewHost);
      const note = built.previewHost.querySelector('.gs-preview-note') as HTMLElement | null;
      if (!preview.ready) {
        if (note) note.textContent = 'Preview unavailable — pick by name.';
        return;
      }
      const showNow = () => {
        if (!preview) return;
        preview.show(flow.selectedModel, { top: flow.top, trousers: flow.trousers });
        if (note) note.hidden = charactersReady();
      };
      if (charactersReady()) {
        showNow();
        return;
      }
      // Models stream in the background during world load; wait
      // briefly, but never block the screen on them.
      const loaded = await Promise.race([
        loadCharacters().then(() => true).catch(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
      ]);
      if (loaded && preview) showNow();
      else if (note) note.textContent = 'Preview unavailable — pick by name.';
    };

    built.onTintPicked((part, colour) => {
      flow.setTint(part, colour);
      preview?.setTint(part, colour);
    });

    const result = await new Promise<GameStartResult>((resolve) => {
      const done = () => {
        finish();
        resolve(flow.result);
      };
      const toSelect = () => {
        built.render();
        void ensurePreview();
        built.focusPrimary();
      };

      dialog!.addEventListener('cancel', (e) => {
        // Escape: skip the story, or back out of select entirely.
        e.preventDefault();
        if (flow.phase === 'story') {
          flow.skipStory();
          toSelect();
        } else {
          flow.cancel();
          done();
        }
      });
      const atSelect = () => (flow.phase as GameStartPhase) === 'select';
      dialog!.addEventListener('keydown', (e) => {
        if (flow.phase === 'story') {
          if (e.key === 'ArrowRight') { e.preventDefault(); flow.next(); atSelect() ? toSelect() : built.render(); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); flow.back(); built.render(); }
        } else if (flow.phase === 'select') {
          const models = CHARACTER_ROSTER.map((r) => r.model);
          const idx = models.indexOf(flow.selectedModel);
          const move = (delta: number) => {
            const next = models[(idx + delta + models.length) % models.length];
            flow.selectModel(next);
            built.render();
            preview?.show(next, { top: flow.top, trousers: flow.trousers });
            dialog!.querySelector<HTMLButtonElement>(`[data-model="${next}"]`)?.focus();
          };
          if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); move(3); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(-3); }
        }
      });

      // Story controls.
      built.backBtn.addEventListener('click', () => { flow.back(); built.render(); });
      built.skipBtn.addEventListener('click', () => { flow.skipStory(); toSelect(); });
      built.nextBtn.addEventListener('click', () => { flow.next(); atSelect() ? toSelect() : built.render(); });
      built.dontShowBox.addEventListener('change', () => { flow.dontShowAgain = built.dontShowBox.checked; });

      // Select controls.
      for (const [model, card] of built.cards) {
        card.addEventListener('click', () => {
          flow.selectModel(model);
          built.render();
          preview?.show(model, { top: flow.top, trousers: flow.trousers });
        });
      }
      built.cancelBtn.addEventListener('click', () => { flow.cancel(); done(); });
      built.confirmBtn.addEventListener('click', () => { flow.confirm(); done(); });

      built.render();
      dialog!.showModal();
      built.focusPrimary();
      if (flow.phase === 'select') void ensurePreview();
    });
    return result;
  } catch {
    try { (preview as CharacterPreview | null)?.dispose(); } catch { /* ignore */ }
    try { dialog?.close(); dialog?.remove(); } catch { /* ignore */ }
    flow.cancel();
    return flow.result;
  }
}

/** Character select only (HUD "Character" button / later changes). */
export async function runCharacterSelect(options: Omit<GameStartOptions, 'showStory'>): Promise<GameStartResult> {
  return runGameStart({ ...options, showStory: false, confirmLabel: options.confirmLabel ?? 'Use this character' });
}

/** Brief controls hint shown after the first walk start.
 * Dismisses itself after a few seconds or on any click/key. */
export function showControlsHint(host: HTMLElement = document.body): () => void {
  const hint = el('div', 'gs-hint card');
  hint.setAttribute('role', 'status');
  hint.innerHTML =
    '<b>Controls</b> · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · Mouse look (click the view) · ' +
    '<kbd>C</kbd> camera · <kbd>Shift</kbd> run · <kbd>Esc</kbd> exit';
  host.append(hint);
  requestAnimationFrame(() => hint.classList.add('on'));
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    hint.classList.remove('on');
    setTimeout(() => hint.remove(), 350);
    window.removeEventListener('keydown', dismiss);
    hint.removeEventListener('click', dismiss);
  };
  const timer = setTimeout(dismiss, 9000);
  hint.addEventListener('click', () => { clearTimeout(timer); dismiss(); });
  window.addEventListener('keydown', dismiss);
  return dismiss;
}
