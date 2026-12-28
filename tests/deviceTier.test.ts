import { describe, expect, it } from 'vitest';
import { msaaSamplesFor, recommendQuality, type DeviceInfo } from '../src/scene/deviceTier';

const strong: DeviceInfo = { deviceMemory: 8, cores: 10, mobile: false, gpu: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', maxTextureSize: 16384, webgl2: true };

describe('recommendQuality (low-memory device support)', () => {
  it('keeps high on a strong desktop', () => {
    expect(recommendQuality(strong)).toBe('high');
  });

  it('drops to low without WebGL2 or on a software renderer', () => {
    expect(recommendQuality({ ...strong, webgl2: false })).toBe('low');
    expect(recommendQuality({ ...strong, gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' })).toBe('low');
    expect(recommendQuality({ ...strong, gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)' })).toBe('low');
  });

  it('follows device memory', () => {
    expect(recommendQuality({ ...strong, deviceMemory: 2 })).toBe('low');
    expect(recommendQuality({ ...strong, deviceMemory: 4 })).toBe('medium');
    expect(recommendQuality({ ...strong, deviceMemory: 4, mobile: true })).toBe('low');
  });

  it('follows core count and texture limits', () => {
    expect(recommendQuality({ ...strong, cores: 2 })).toBe('low');
    expect(recommendQuality({ ...strong, cores: 4 })).toBe('medium');
    expect(recommendQuality({ ...strong, maxTextureSize: 4096 })).toBe('low');
    expect(recommendQuality({ ...strong, maxTextureSize: 4096 * 1.5 })).toBe('medium');
  });

  it('caps older integrated and mobile GPUs at medium', () => {
    expect(recommendQuality({ ...strong, gpu: 'ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)' })).toBe('medium');
    expect(recommendQuality({ ...strong, gpu: 'Mali-G52' })).toBe('medium');
    expect(recommendQuality({ ...strong, gpu: 'Adreno (TM) 506' })).toBe('medium');
  });

  it('never puts a phone above medium, and missing data does not lower a strong device', () => {
    expect(recommendQuality({ ...strong, mobile: true })).toBe('medium');
    expect(recommendQuality({ mobile: false, webgl2: true })).toBe('high');
  });
});

describe('msaaSamplesFor', () => {
  it('scales MSAA with the preset', () => {
    expect(msaaSamplesFor('low')).toBe(0);
    expect(msaaSamplesFor('medium')).toBe(2);
    expect(msaaSamplesFor('high')).toBe(4);
    expect(msaaSamplesFor('ultra')).toBe(4);
    expect(msaaSamplesFor('auto')).toBe(4);
  });
});
