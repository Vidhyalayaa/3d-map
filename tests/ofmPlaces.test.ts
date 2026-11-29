import { describe,expect,it } from 'vitest';
import { ofmPlaceName,includeOfmPlace } from '../src/data/openfreemap';

describe('OpenFreeMap named destinations',()=>{
  it('prefers English then Latin then native names, ignoring unrelated Vietnamese aliases',()=>{
    expect(ofmPlaceName({'name:en':'Mahendranagar','name:vi':'Other alias',name:'महेन्द्रनगर'})).toBe('Mahendranagar');
    expect(ofmPlaceName({'name:latin':'Bhimdatta',name:'भीमदत्त'})).toBe('Bhimdatta');
    expect(ofmPlaceName({name:'भीमदत्त'})).toBe('भीमदत्त');
    expect(ofmPlaceName({'name:en':'   '})).toBeUndefined();
  });
  it('includes common destinations omitted by the old landmark-only filter',()=>{
    for(const cls of ['school','bank','pharmacy','park','restaurant','bus_stop','station','neighbourhood','fuel','bus_station','charging_station'])expect(includeOfmPlace('poi',{class:cls})).toBe(true);
    expect(includeOfmPlace('poi',{class:'unknown',subclass:'clinic'})).toBe(true);
    expect(includeOfmPlace('poi',{class:'unknown'})).toBe(false);
  });
  it('keeps named settlements and street names without inventing missing names',()=>{
    expect(includeOfmPlace('place',{class:'town',name:'Jhalari'})).toBe(true);
    expect(includeOfmPlace('transportation_name',{name:'Mahendra Highway'})).toBe(true);
    expect(includeOfmPlace('place',{})).toBe(false);
  });
});

import { vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CityScene } from '../src/scene/CityScene';
import { LocalProjection } from '../src/geo/projection';

describe('world destination lifecycle',()=>{
  it('pins outside the starting sector, preserves the selected pin, and teleports without rebuilding',()=>{
    const elements:{remove:ReturnType<typeof vi.fn>;style:Record<string,string>}[]=[];
    vi.stubGlobal('document',{createElement:()=>{
      const el={remove:vi.fn(),style:{}};elements.push(el);return el;
    }});
    try {
      const scene=Object.create(CityScene.prototype) as CityScene;
      const proj=new LocalProjection({south:28.96,west:80.17,north:28.968,east:80.178});
      const pin={set:vi.fn(),hide:vi.fn()};
      const controls={target:new Vector3(),update:vi.fn()};
      const exploration={stop:vi.fn()};
      Object.assign(scene,{proj,pin,labels:[],destinationLabel:null,labelLayer:{appendChild:vi.fn()},camera:new PerspectiveCamera(),controls,exploration,size:{width:800,depth:800}});
      scene.setDestination(80.2,28.98,'Named destination');
      expect(pin.set).toHaveBeenCalled();
      expect(Math.abs(pin.set.mock.calls[0][0])).toBeGreaterThan(800);
      const hides=pin.hide.mock.calls.length;
      scene.setPin(null);expect(pin.hide.mock.calls.length).toBe(hides);
      const target=scene.worldCoordinate(80.2,28.98);
      scene.teleportTo(80.2,28.98);
      expect(exploration.stop).toHaveBeenCalledOnce();
      expect(controls.target.equals(target)).toBe(true);
      expect(scene.camera.position.distanceTo(target.clone().add(new Vector3(90,110,90)))).toBeLessThan(.001);
      scene.clearDestination();expect(elements[0].remove).toHaveBeenCalled();expect(pin.hide.mock.calls.length).toBe(hides+1);
    } finally {vi.unstubAllGlobals();}
  });
});
