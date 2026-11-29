import {describe,it,expect} from 'vitest';
import {Box3,Mesh} from 'three';
import {createRideVehicle} from '../src/scene/rideVehicles';

describe('ride vehicle models',()=>{
  it.each([['tuktuk',3],['bike',2]] as const)('builds a grounded %s with the right wheels, rider and steering', (kind,count)=>{
    const model=createRideVehicle(kind),bounds=new Box3().setFromObject(model);
    expect(model.name).toBe(`player-${kind}`);expect(Math.abs(bounds.min.y)).toBeLessThan(.001);
    let wheels=0,triangles=0;model.traverse(o=>{if(o.name.startsWith('wheel-'))wheels++;const m=o as Mesh;if(m.geometry)triangles+=(m.geometry.index?.count??m.geometry.getAttribute('position').count)/3;});
    expect(wheels).toBe(count);expect(model.getObjectByName('rider')).toBeTruthy();expect(model.getObjectByName('steering')).toBeTruthy();
    expect(model.getObjectByName('wheel-front')!.parent!.name).toBe('steering');
    expect(bounds.max.y).toBeGreaterThan(1.5);expect(bounds.max.y).toBeLessThan(2.1);expect(bounds.max.z-bounds.min.z).toBeLessThan(3);
    expect(triangles).toBeLessThan(15000);
  });
  it('keeps both rear tuk-tuk wheels separated and uses a single tracked rear bike wheel',()=>{
    const tuk=createRideVehicle('tuktuk'),bike=createRideVehicle('bike');
    expect(tuk.getObjectByName('wheel-rear-left')!.position.x).toBeLessThan(-.5);
    expect(tuk.getObjectByName('wheel-rear-right')!.position.x).toBeGreaterThan(.5);
    expect(bike.getObjectByName('wheel-rear')!.position.x).toBe(0);
    expect(tuk.getObjectByName('windscreen')).toBeTruthy();expect(tuk.getObjectByName('canopy')).toBeTruthy();
  });
});
