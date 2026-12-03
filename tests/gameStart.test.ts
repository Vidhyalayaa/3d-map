import { describe, expect, it } from 'vitest';
import {
  CHARACTER_ROSTER,
  GameStartFlow,
  STORY_PANELS,
  STORY_SEEN_KEY,
  loadStorySeen,
  saveStorySeen,
  shouldShowGameStart,
  type StorageLike,
} from '../src/ui/gameStart';
import { CHARACTER_MODELS } from '../src/scene/characterModels';

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
  };
}

const initial = { model: 'casual' as const, top: null, trousers: null };

describe('story content', () => {
  it('has 3-5 non-empty panels grounded in the real place', () => {
    expect(STORY_PANELS.length).toBeGreaterThanOrEqual(3);
    expect(STORY_PANELS.length).toBeLessThanOrEqual(5);
    for (const panel of STORY_PANELS) {
      expect(panel.title.trim().length).toBeGreaterThan(0);
      expect(panel.body.trim().length).toBeGreaterThan(20);
    }
    const all = STORY_PANELS.map((p) => `${p.title} ${p.body}`).join(' ');
    expect(all).toMatch(/Bhimdatta/);
    expect(all).toMatch(/Kanchanpur/);
    expect(all).toMatch(/Mahakali/);
  });
});

describe('character roster', () => {
  it('covers exactly the nine cast models with unique friendly names', () => {
    expect(CHARACTER_ROSTER.map((r) => r.model).sort()).toEqual([...CHARACTER_MODELS].sort());
    const names = CHARACTER_ROSTER.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    for (const entry of CHARACTER_ROSTER) expect(entry.blurb.trim().length).toBeGreaterThan(0);
  });
});

describe('flow state machine', () => {
  it('walks story panels then lands on select', () => {
    const flow = new GameStartFlow(initial, true);
    expect(flow.phase).toBe('story');
    expect(flow.panelIndex).toBe(0);
    flow.next();
    expect(flow.panelIndex).toBe(1);
    flow.back();
    expect(flow.panelIndex).toBe(0);
    flow.back(); // clamped at 0
    expect(flow.panelIndex).toBe(0);
    for (let i = 0; i < STORY_PANELS.length - 1; i++) flow.next();
    expect(flow.isLastPanel).toBe(true);
    expect(flow.phase).toBe('story');
    flow.next();
    expect(flow.phase).toBe('select');
    flow.next(); // no-op outside story
    expect(flow.phase).toBe('select');
  });

  it('skips the story from any panel', () => {
    const flow = new GameStartFlow(initial, true);
    flow.next();
    flow.skipStory();
    expect(flow.phase).toBe('select');
    flow.skipStory(); // no-op once past story
    expect(flow.phase).toBe('select');
  });

  it('starts on select when the story is not shown', () => {
    const flow = new GameStartFlow(initial, false);
    expect(flow.phase).toBe('select');
    expect(flow.storyShown).toBe(false);
  });

  it('applies the picked model and tints on confirm', () => {
    const flow = new GameStartFlow(initial, true);
    flow.skipStory();
    flow.selectModel('farmer');
    flow.setTint('top', '#aa3322');
    flow.setTint('trousers', null);
    flow.confirm();
    expect(flow.phase).toBe('done');
    expect(flow.result).toEqual({
      model: 'farmer', top: '#aa3322', trousers: null,
      cancelled: false, dontShowAgain: true, storyShown: true,
    });
  });

  it('keeps the initial choice on cancel', () => {
    const flow = new GameStartFlow({ model: 'hoodie', top: '#112233', trousers: null }, false);
    flow.selectModel('anne');
    flow.setTint('top', '#ff0000');
    flow.cancel();
    expect(flow.result.model).toBe('hoodie');
    expect(flow.result.top).toBe('#112233');
    expect(flow.result.cancelled).toBe(true);
  });

  it('ignores unknown models and tracks the dont-show-again flag', () => {
    const flow = new GameStartFlow(initial, true);
    flow.selectModel('not-a-model' as never);
    expect(flow.selectedModel).toBe('casual');
    flow.dontShowAgain = false;
    flow.confirm();
    expect(flow.result.dontShowAgain).toBe(false);
  });
});

describe('story-seen persistence', () => {
  it('round-trips through storage', () => {
    const storage = fakeStorage();
    expect(loadStorySeen(storage)).toBe(false);
    saveStorySeen(storage);
    expect(storage.data.get(STORY_SEEN_KEY)).toBe('seen');
    expect(loadStorySeen(storage)).toBe(true);
  });

  it('treats corrupt or missing storage as not seen', () => {
    expect(loadStorySeen(fakeStorage({ [STORY_SEEN_KEY]: 'yes' }))).toBe(false);
    expect(loadStorySeen(null)).toBe(false);
    expect(() => saveStorySeen(null)).not.toThrow();
    const broken: StorageLike = { getItem: () => { throw new Error('nope'); }, setItem: () => { throw new Error('nope'); } };
    expect(loadStorySeen(broken)).toBe(false);
    expect(() => saveStorySeen(broken)).not.toThrow();
  });
});

describe('gating', () => {
  it('shows only for first-visit, non-bench, non-preview runs', () => {
    expect(shouldShowGameStart({ bench: false, preview: false, storySeen: false })).toBe(true);
    expect(shouldShowGameStart({ bench: false, preview: false, storySeen: true })).toBe(false);
    expect(shouldShowGameStart({ bench: true, preview: false, storySeen: false })).toBe(false);
    expect(shouldShowGameStart({ bench: false, preview: true, storySeen: false })).toBe(false);
  });
});
