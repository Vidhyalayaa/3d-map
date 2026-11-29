import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldPlaceSearchOptions } from '../src/world/placeSearch';

const bbox={south:28.55,west:80.05,north:29.14,east:80.56};
const options=(overrides:Partial<WorldPlaceSearchOptions>={}):WorldPlaceSearchOptions=>({bbox,contains:(lon,lat)=>lon<80.5&&lat<29.1,local:[],...overrides});
const poi=(name:string,lon=80.18,lat=28.96)=>({id:name,name,pos:[lon,lat] as [number,number],kind:'place'});
const response=(rows:unknown)=>({ok:true,json:async()=>rows});

beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(1_000_000);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('district place search',()=>{
  it('matches local accents and native names without remote use when disabled',async()=>{
    vi.stubGlobal('document',{querySelector:()=>({content:''})});
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    expect(await searchWorldPlaces('suklaphanta',options({local:[poi('Śuklaphānta National Park')]}))).toHaveLength(1);
    expect(await searchWorldPlaces('भीम',options({local:[poi('भीमदत्त')]}))).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('searches coordinates only within the district without a remote call',async()=>{
    const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    expect(await searchWorldPlaces('28.964, 80.178',options())).toMatchObject([{lat:28.964,lon:80.178}]);
    expect(await searchWorldPlaces('27.7, 85.3',options())).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('sets bounded Nepal parameters, prefers English names, and rejects outside/invalid results',async()=>{
    const fetch=vi.fn().mockResolvedValue(response([
      {lat:'28.96',lon:'80.18',display_name:'स्थान, Bhimdatta, Kanchanpur, Nepal',namedetails:{'name:en':'Market'}},
      {lat:'28.96',lon:'80.51',display_name:'Outside polygon'},
      {lat:'29.5',lon:'80.18',display_name:'Outside bbox'},
      {lat:'bad',lon:'80.18',display_name:'Invalid'},
    ]));vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    const rows=await searchWorldPlaces('market',options());
    expect(rows).toEqual([{name:'Market, Bhimdatta, Kanchanpur, Nepal',lat:28.96,lon:80.18}]);
    const url=fetch.mock.calls[0][0] as URL;
    expect(url.searchParams.get('viewbox')).toBe('80.05,29.14,80.56,28.55');
    expect(url.searchParams.get('bounded')).toBe('1');expect(url.searchParams.get('countrycodes')).toBe('np');
    expect(url.searchParams.get('namedetails')).toBe('1');expect(url.searchParams.get('accept-language')).toBe('en');
  });
  it('deduplicates nearby local/remote places and reuses cached results',async()=>{
    const fetch=vi.fn().mockResolvedValue(response([{lat:'28.96',lon:'80.18',display_name:'Market, Kanchanpur'}]));vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    const opts=options({local:[poi('Market'),poi('Market',80.3)]});
    expect(await searchWorldPlaces('market',opts)).toHaveLength(2);
    expect(await searchWorldPlaces('MARKET',opts)).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('spaces distinct remote requests at least 1.1 seconds apart',async()=>{
    const starts:number[]=[];
    const fetch=vi.fn(async()=>{starts.push(Date.now());return response([]);});vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    await searchWorldPlaces('market',options());
    const next=searchWorldPlaces('hospital',options());
    await vi.advanceTimersByTimeAsync(1099);expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);await next;
    expect(starts[1]-starts[0]).toBe(1100);
  });
  it('aborts the rate-limit wait before issuing another request',async()=>{
    const fetch=vi.fn().mockResolvedValue(response([]));vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    await searchWorldPlaces('market',options());
    const abort=new AbortController();
    const promise=searchWorldPlaces('school',options({signal:abort.signal}));
    const assertion=expect(promise).rejects.toMatchObject({name:'AbortError'});
    abort.abort();await assertion;expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('returns matching local data on a provider failure, but does not cache the failure',async()=>{
    const fetch=vi.fn().mockRejectedValue(new Error('offline'));vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    expect(await searchWorldPlaces('market',options({local:[poi('Market')]}))).toHaveLength(1);
    const retry=searchWorldPlaces('market',options({local:[poi('Market')]}));
    await vi.advanceTimersByTimeAsync(1100);await retry;expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('surfaces failures without local matches and does not search one-character queries',async()=>{
    const fetch=vi.fn().mockRejectedValue(new Error('offline'));vi.stubGlobal('fetch',fetch);
    const {searchWorldPlaces}=await import('../src/world/placeSearch');
    expect(await searchWorldPlaces('m',options())).toEqual([]);
    await expect(searchWorldPlaces('market',options())).rejects.toThrow('offline');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
