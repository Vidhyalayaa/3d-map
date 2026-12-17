import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { touchActionButtons } from '../src/scene/touchActions';
import { merge } from '../src/scene/geometry';

const codes = (mode: string) => touchActionButtons(mode).map((b) => b.code);

describe('R108 touch controls + remaining fixes', () => {
  it('F/G/B reachable by touch in every mode that uses them', () => {
    expect(codes('walk')).toContain('KeyF');
    expect(codes('drive')).toEqual(expect.arrayContaining(['KeyF', 'KeyG', 'KeyB']));
    expect(codes('helicopter')).toEqual(expect.arrayContaining(['KeyF', 'KeyG']));
    expect(codes('jet')).toEqual(expect.arrayContaining(['KeyF', 'KeyG', 'KeyB', 'KeyL']));
  });
  it('labels follow context (B gear in drive, flaps in jet; F in/out)', () => {
    const label = (mode: string, code: string) => touchActionButtons(mode).find((b) => b.code === code)?.label;
    expect(label('walk', 'KeyF')).toBe('Get in');
    expect(label('drive', 'KeyF')).toBe('Get out');
    expect(label('drive', 'KeyB')).toBe('Gear');
    expect(label('jet', 'KeyB')).toBe('Flaps');
    for (const mode of ['walk', 'drive', 'helicopter', 'jet', 'race'])
      for (const b of touchActionButtons(mode)) expect(b.aria.length).toBeGreaterThan(3);
    expect(touchActionButtons('map')).toEqual([]);
    expect(touchActionButtons('nonsense')).toEqual([]);
  });
  it('buttons exist in the page and the dead crash dialog is gone', () => {
    const html = readFileSync('openstreetmap/index.html', 'utf8');
    for (const code of ['KeyF', 'KeyG', 'KeyB', 'KeyE', 'KeyY', 'KeyL', 'KeyC'])
      expect(html).toContain(`data-tap="${code}"`);
    expect(html).not.toContain('helicopter-crash');
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).not.toContain('helicopterCrash.close');
    expect(main).toContain('tapAction(button.dataset.tap!)');
  });
  it('merge() handles mixed indexed/non-indexed without warning path', () => {
    const indexed = new THREE.BoxGeometry(1, 1, 1);
    const flat = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    for (const g of [indexed, flat]) { g.deleteAttribute('uv'); g.deleteAttribute('normal'); }
    const m = merge([indexed, flat]);
    expect(m).not.toBeNull();
    expect(m!.attributes.position.count).toBe(72);
  });
});
