import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchGrassBreakup } from '../src/scene/roads';
import { deserializeObjects, serializeObject } from '../src/scene/serialize';

describe('grass breakup patch', () => {
  it('is idempotent, chains after earlier patches and only touches grass-green pixels', () => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    let earlier = 0;
    mat.onBeforeCompile = () => { earlier++; };
    patchGrassBreakup(mat); patchGrassBreakup(mat);
    expect(mat.customProgramCacheKey().match(/grass2/g)).toHaveLength(1);
    const shader = { vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>', uniforms: {} };
    mat.onBeforeCompile(shader as never, {} as never);
    expect(earlier).toBe(1);
    expect(shader.fragmentShader).toContain('float grassy = smoothstep');
    expect(shader.vertexShader).toContain('vGrassW');
  });

  it('survives the worker boundary (re-applied from userData on deserialize)', () => {
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.userData.grassBreakup = 1; patchGrassBreakup(mat);
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));
    const back = deserializeObjects(serializeObject(g).objects);
    const m = (back.children[0] as THREE.Mesh).material as THREE.Material;
    expect(m.customProgramCacheKey()).toContain('grass2');
  });
});
