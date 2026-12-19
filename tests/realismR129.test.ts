import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { npcBeamLevelFor, npcLampLevelFor } from '../src/scene/traffic';

const traffic = readFileSync(new URL('../src/scene/traffic.ts', import.meta.url), 'utf8');
const cityScene = readFileSync(new URL('../src/scene/CityScene.ts', import.meta.url), 'utf8');

describe('R129 — NPC lamps in rain/fog (vehicles/weather)', () => {
  it('clear day and drizzle stay dark', () => {
    expect(npcLampLevelFor(0, 0, 0)).toBe(0);
    expect(npcLampLevelFor(0, 0.08, 0.08)).toBe(0); // drizzle / cloudy fog trace
    expect(npcLampLevelFor(0, 0.15, 0.25)).toBe(0); // ramp feet
  });

  it('steady rain switches lamps on, heavy rain near night level', () => {
    const rainState = npcLampLevelFor(0, 0.55, 0.18); // weather.ts rain target
    expect(rainState).toBeCloseTo(0.85, 5);
    expect(npcLampLevelFor(0, 1, 0.3)).toBeCloseTo(0.85, 5); // heavy/storm
    expect(npcLampLevelFor(0, 0.35, 0)).toBeGreaterThan(0.3);
    expect(npcLampLevelFor(0, 0.35, 0)).toBeLessThan(rainState);
  });

  it('Terai fog switches lamps on without rain', () => {
    expect(npcLampLevelFor(0, 0, 1)).toBeCloseTo(0.9, 5); // fog state
    expect(npcLampLevelFor(0, 0, 0.5)).toBeGreaterThan(0.2);
    expect(npcLampLevelFor(0, 0, 0.5)).toBeLessThan(0.9);
  });

  it('night is unchanged and never dimmed by weather', () => {
    expect(npcLampLevelFor(1, 0, 0)).toBe(1);
    expect(npcLampLevelFor(1, 1, 1)).toBe(1);
    expect(npcLampLevelFor(0.5, 0, 0)).toBe(0.5);
    expect(npcLampLevelFor(0.5, 1, 0)).toBeCloseTo(0.85, 5);
  });

  it('beam pool is full at night, faint wet sheen by day', () => {
    expect(npcBeamLevelFor(1, 0, 0)).toBe(1);
    expect(npcBeamLevelFor(0, 0, 0)).toBe(0);
    const dayRain = npcBeamLevelFor(0, 1, 0.3);
    expect(dayRain).toBeGreaterThan(0.2);
    expect(dayRain).toBeLessThan(0.35); // no night pools at rainy noon
    expect(npcBeamLevelFor(0, 0, 1)).toBeLessThan(0.35);
  });

  it('hostile input is safe and bounded', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(npcLampLevelFor(bad, bad, bad)).toBe(0);
      expect(npcBeamLevelFor(bad, bad, bad)).toBe(0);
    }
    expect(npcLampLevelFor(5, 5, 5)).toBe(1); // clamped
    expect(npcLampLevelFor(-1, -1, -1)).toBe(0);
    expect(npcBeamLevelFor(5, 5, 5)).toBe(1);
  });

  it('lens glow follows the lamp level, night shading stays night-only', () => {
    expect(traffic).toContain('shader.uniforms.uVehLamp = VEH_LAMP;');
    expect(traffic).toContain('uniform float uVehLamp;');
    // head / fog / tail / moto lens glow all read the lamp level
    expect(traffic).toContain('vehGlow += lamp * vec3(1.0, 0.95, 0.78) * max(uVehNight, uVehLamp) * 1.35;');
    expect(traffic).toContain('vehGlow += fog * vec3(1.0, 0.92, 0.7) * max(uVehNight, uVehLamp) * 0.8;');
    expect(traffic).toContain('vehGlow += tail * vec3(1.0, 0.07, 0.05) * max(uVehNight, uVehLamp) * 0.9;');
    // cabin darkening still gates on night alone
    expect(traffic).toContain('float cDark = mix(0.4, 0.68, uVehNight);');
    expect(traffic).toContain('vehdetail-r96-r113-r127-r129');
  });

  it('lamp mesh shows in rain/fog and live weather is fed per frame', () => {
    expect(traffic).toContain('this.lights.visible = this.lampLevel > 0.05;');
    expect(traffic).toContain('multiplyScalar(this.beamLevel * v.fade)');
    expect(cityScene).toContain('this.traffic?.setLampWeather(this.weather.rain, this.weather.fog);');
  });
});
