import './style.css';
import { HelicopterControls } from './ui/HelicopterControls';
import './ui/helicopterControls.css';
import { MAHENDRANAGAR_AIRPORT } from './world/airport';
import { cacheClearUnpinned, cacheUsage } from './data/cache';
import { type CityId, deletePackage, downloadPackage, listPackages, loadWards, packageSize, registerServiceWorker, searchWards, type Ward, wardAreaKm2 } from './data/offline';
import { loadCity } from './data/loader';
import type { BBox, Building, CityData, FootprintSource, HeightSource, ProgressStep } from './data/types';
import { bboxAreaKm2, pointInRing, LocalProjection } from './geo/projection';
import type { CityScene } from './scene/CityScene';
import { CHARACTER_MODELS, type CharacterModel } from './scene/characterModels';
import type { ColorMode } from './scene/colorMode';
import type { QualityMode } from './scene/CityScene';
import { cardinalDirection } from './scene/navigation';
import { compassLabel } from './scene/compass';
import { reverseGeocode, searchPlaces, type Place } from './services/geocode';
import { googleKey, setGoogleKey } from './data/googleKey';
import { fetchWeather } from './services/weather';
import { cityWorker } from './worker/client';
import { ACTIVE_REGION, APP_ROOT, DEFAULT_AREA_HALF_M, DEFAULT_LOCATION, EXAMPLE_BBOX } from './config';
import { getBrowserPosition, permissionDenied } from './services/location';
import type { MapView } from './ui/MapView';
import type { SpaceView } from './ui/SpaceView';
import { WorldStreamer } from './world/WorldStreamer';
import { computeStats } from './data/enrich';
import { icon, type IconName } from './ui/icons';
import { AmbientAudio, clampVolume } from './scene/ambientAudio';
import { WorldAudio } from './scene/worldAudio';
import { WEATHER_LABEL, WEATHER_STATES, type WeatherState } from './scene/weather';
import { SAVE_SLOTS, browserSaveStorage, deleteSave, readSave, slotSummary, writeSave } from './scene/damage';
import { searchWorldPlaces } from './world/placeSearch';
import { WORLD_NAME, WORLD_SPAWN, WORLD_TILE_METRES, WORLD_BBOX, START_BBOX, districtContains, filterDistrictData, type DistrictFeature } from './world/kanchanpur';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const MAX_KM2 = 4;
const EXAMPLE = EXAMPLE_BBOX;
const PREVIEW = import.meta.env.VITE_PREVIEW === '1';
const BENCH = /[?&]bench\b/.test(location.search);
interface SnapshotEntry {
  id: string;
  name: string;
  bbox: BBox;
  created: string;
  /** Completion Round 3: neighbour snapshot tiles extending offline
   *  coverage beyond the centre snapshot (merged at load, base wins). */
  tiles?: { id: string; bbox: BBox }[];
}

let mapView: MapView | null = null;
let mapViewModule: typeof import('./ui/MapView') | null = null;
let mapViewPromise: Promise<MapView> | null = null;
/**
 * The 2D builder map — and with it MapLibre — loads only when a
 * flow actually needs it. World-mode boots never pay for it.
 */
function ensureMapView(): Promise<MapView> {
  if (mapView) return Promise.resolve(mapView);
  mapViewPromise ??= import('./ui/MapView').then((mod) => {
    mapViewModule = mod;
    mapView = new mod.MapView($('map'), undefined, undefined, 'offline');
    mapView.onChange = onBBox;
    mapView.maxKm2 = MAX_KM2;
    mapView.observeResize();
    mapView.map.on('mouseup', () => $('btn-draw').classList.toggle('on', mapView!.isDrawing));
    mapView.map.on('mousedown', () => mapView!.isDrawing && loadAbort?.abort());
    return mapView;
  });
  return mapViewPromise;
}
let city: CityScene | null = null;

// Player customisation (Settings panel): which cast member
// the player is, plus clothing tints. Persisted in local
// storage and applied to the exploration before any walk
// starts; the panel's controls call the live setters.
const PLAYER_PREFS_KEY = 'player-customisation-v1';
interface PlayerPrefs { model: CharacterModel; top: string | null; trousers: string | null; }
const DEFAULT_PLAYER_PREFS: PlayerPrefs = { model: 'casual', top: null, trousers: null };
function loadPlayerPrefs(): PlayerPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) ?? 'null') as Partial<PlayerPrefs> | null;
    if (raw && CHARACTER_MODELS.includes(raw.model as CharacterModel)) return { model: raw.model as CharacterModel, top: typeof raw.top === 'string' ? raw.top : null, trousers: typeof raw.trousers === 'string' ? raw.trousers : null };
  } catch { /* fall through to defaults */ }
  return { ...DEFAULT_PLAYER_PREFS };
}
let playerPrefs = loadPlayerPrefs();
function savePlayerPrefs() { try { localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify(playerPrefs)); } catch { /* storage unavailable */ } }
function applyPlayerPrefs() {
  if (!city) return;
  city.exploration.playerModel = playerPrefs.model;
  city.exploration.playerTint = { top: playerPrefs.top, trousers: playerPrefs.trousers };
}
let busy = false;
let worldStreamer: WorldStreamer | null = null;
let worldLastUpdate = 0;
let worldDistrict: DistrictFeature | null = null;
let destination: Place | null = null;
let travelFocus: Place | null = null;
let travelToken = 0;
const worldAreas = new Map<string,BBox>();
const worldProjection = new LocalProjection(START_BBOX);

function controlIcon(id:string,name:IconName,label='') {
  const button=$(id);button.innerHTML=icon(name)+(label?`<span>${label}</span>`:'');
  button.setAttribute('aria-label',label||button.title||name);
}
function installIcons() {
  const controls: [string,IconName,string?][] = [
    ['btn-fullscreen','fullscreen'],['btn-area-info','info','Area details'],['btn-area-info-close','close'],
    ['btn-traffic','traffic'],['btn-sources','layers'],['btn-pixel','pixel','Pixel'],['btn-rain','rain'],['btn-sound','sound'],['btn-space','globe'],
    ['btn-shot','camera'],['btn-glb','download'],['btn-play','play'],['bi-close','close'],
    ['place-submit','search'],['destination-clear','close'],['destination-go','navigation','Travel here'],['destination-focus','pin','View pin'],
    ['explore-restart','restart','Restart'],['explore-exit','close','Exit']
  ];
  controls.forEach(([id,name,label])=>controlIcon(id,name,label));
  const modes:Record<string,[IconName,string]>={walk:['walk','Walk'],helicopter:['helicopter','Helicopter'],jet:['jet','Jet'],race:['car','Road race'],tuktuk:['tuktuk','Tuk-tuk'],bike:['bike','Motorbike']};
  document.querySelectorAll<HTMLButtonElement>('[data-explore]').forEach(b=>{const [name,label]=modes[b.dataset.explore!];b.innerHTML=icon(name)+`<span>${label}</span>`;});
  const cameras:Record<string,IconName>={in:'plus',out:'minus',left:'rotateLeft',right:'rotateRight',top:'topView',reset:'reset'};
  document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach(b=>{b.innerHTML=icon(cameras[b.dataset.cam!]);b.setAttribute('aria-label',b.title);});
  $('btn-gtraffic').textContent='Get live Google traffic';
  document.querySelector('.w-icon')!.innerHTML=icon('cloud');
}
installIcons();

const placeQuery=$<HTMLInputElement>('place-query');
const placePanel=$('world-search-panel');
const placeList=$('world-results');
let queryAbort:AbortController|null=null;
let querySequence=0;
function localWorldPlaces() {
  const data=city?.worldData;
  if(!data)return [];
  return [...data.pois,
    ...data.roads.filter(r=>r.name).map(r=>({id:'street/'+r.id,name:r.name!,kind:'street',pos:r.line[Math.floor(r.line.length/2)]})),
    ...data.buildings.filter(b=>b.name).map(b=>{const r=b.polygon[0];let x=0,y=0;for(const p of r){x+=p[0];y+=p[1];}return{id:'building/'+b.id,name:b.name!,kind:b.kind,pos:[x/r.length,y/r.length] as [number,number]};})];
}
function showPlaceResults(matches:Place[],message:string) {
  placeList.replaceChildren();
  $('place-search-status').textContent=message;
  for(const p of matches) {
    const li=document.createElement('li'),button=document.createElement('button');button.type='button';
    button.innerHTML=icon('pin');
    const text=document.createElement('span'),name=document.createElement('strong'),detail=document.createElement('small');
    const [first,...rest]=p.name.split(',');name.textContent=first;detail.textContent=rest.join(',').trim()||'Kanchanpur district';
    text.append(name,detail);button.append(text);button.addEventListener('click',()=>pinDestination(p));li.append(button);placeList.append(li);
  }
  placePanel.hidden=false;
}
placeQuery.addEventListener('input',()=>{
  queryAbort?.abort();querySequence++;
  const q=placeQuery.value.trim().toLocaleLowerCase();
  if(q.length<2){placePanel.hidden=true;return;}
  // Ranked local autocomplete (loaded world only; the remote district
  // search stays on Enter, per Nominatim policy). Strong name matches
  // first; among equals, curated landmarks and POIs before buildings,
  // named roads last; shorter canonical names win ties.
  const scored=new Map<string,{name:string,lon:number,lat:number,score:number}>();
  for(const p of localWorldPlaces()) {
    if(!worldDistrict||!districtContains(worldDistrict,p.pos[0],p.pos[1]))continue;
    const name=p.name.toLocaleLowerCase();
    if(!name.includes(q))continue;
    let score=name===q?100:name.startsWith(q)?80:name.split(/[\s-]+/).some(w=>w.startsWith(q))?60:40;
    if(p.id.startsWith('manual/'))score+=20;
    else if(p.id.startsWith('street/'))score-=15;
    else if(p.id.startsWith('building/'))score-=5;
    const prev=scored.get(name);
    if(!prev||score>prev.score)scored.set(name,{name:p.name,lon:p.pos[0],lat:p.pos[1],score});
  }
  const local=[...scored.values()].sort((a,b)=>b.score-a.score||a.name.length-b.name.length||a.name.localeCompare(b.name)).slice(0,8).map(({name,lon,lat})=>({name,lon,lat}));
  showPlaceResults(local,local.length?'Nearby matches · Enter searches the whole district':'Press Enter to search the whole Kanchanpur district.');
});
$('world-search').addEventListener('submit',async e=>{
  e.preventDefault();const q=placeQuery.value.trim();if(q.length<2||!worldDistrict)return;
  queryAbort?.abort();queryAbort=new AbortController();const sequence=++querySequence;
  showPlaceResults([],'Searching Kanchanpur…');
  try {
    const matches=await searchWorldPlaces(q,{bbox:WORLD_BBOX,contains:(lon,lat)=>districtContains(worldDistrict!,lon,lat),local:localWorldPlaces(),signal:queryAbort.signal});
    if(sequence!==querySequence)return;
    showPlaceResults(matches,matches.length?`${matches.length} mapped place${matches.length===1?'':'s'} · select to pin`:'No mapped match found. Try another spelling or latitude, longitude.');
  } catch(error) { if(sequence===querySequence&&(error as Error).name!=='AbortError')showPlaceResults([],'Search is unavailable. Try again, or search a loaded nearby place.'); }
});
placeQuery.addEventListener('keydown',e=>{
  if(e.key==='Escape'){placePanel.hidden=true;placeQuery.blur();}
  if(e.key==='ArrowDown'){e.preventDefault();placeList.querySelector('button')?.focus();}
});
placeList.addEventListener('keydown',e=>{if(e.key==='Escape'){placePanel.hidden=true;placeQuery.focus();}});
document.addEventListener('pointerdown',e=>{if(!$("world-search").contains(e.target as Node))placePanel.hidden=true;});
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!(document.activeElement as HTMLElement)?.matches('input,textarea,[contenteditable]')){e.preventDefault();placeQuery.focus();}
});
function pinDestination(p:Place) {
  if(!city||!worldDistrict||!districtContains(worldDistrict,p.lon,p.lat))return;
  destination=p;placePanel.hidden=true;placeQuery.value=p.name.split(',')[0];
  city.setDestination(p.lon,p.lat,p.name.split(',')[0]);
  $('destination-card').hidden=false;$('destination-name').textContent=p.name;
  $('destination-status').textContent='Pinned. Travel here to load and explore this place.';
  let marker:Element|null=document.getElementById('world-target');
  if(!marker){marker=document.createElementNS('http://www.w3.org/2000/svg','circle');marker.id='world-target';marker.setAttribute('r','3');document.querySelector('.world-minimap svg')!.append(marker);}
  const point=worldMapPoint(p.lon,p.lat);marker.setAttribute('cx',String(point[0]));marker.setAttribute('cy',String(point[1]));
  // A result click flies there when the streets are already loaded;
  // otherwise the pin waits for the card's travel buttons, as before.
  if(destinationLoaded(p)){city.flyTo(p.lon,p.lat);$('destination-status').textContent='Flying there…';}
}
function destinationLoaded(p:Place) {return [...worldAreas.values()].some(b=>p.lon>=b.west&&p.lon<=b.east&&p.lat>=b.south&&p.lat<=b.north);}
async function travelDestination(walk:boolean, target=destination, helicopter=false, aircraft=false) {
  const p=target,scene=city;if(!p||!scene||!worldStreamer)return;
  const token=++travelToken;travelFocus=p;scene.exploration.stop();
  const go=$<HTMLButtonElement>('destination-go'),view=$<HTMLButtonElement>('destination-focus');go.disabled=view.disabled=true;
  showArenaLoad(`Travelling to ${p.name.split(',')[0]}`);
  const cancel=document.createElement('button');cancel.className='ghost';cancel.textContent='Cancel';
  cancel.onclick=()=>{travelToken++;travelFocus=null;hideArenaLoad();go.disabled=view.disabled=false;$('destination-status').textContent='Travel cancelled. The destination stays pinned.';};arenaEl?.append(cancel);
  worldStreamer.update(p.lon,p.lat);
  try {
    const deadline=performance.now()+45000;
    while(!destinationLoaded(p)) {
      if(token!==travelToken)return;
      if(performance.now()>deadline)throw new Error('Destination streets could not load. Check the connection and retry.');
      await new Promise(r=>setTimeout(r,150));
    }
    if(token!==travelToken)return;
    arenaStage(1,'Destination ready');
    scene.flyTo(p.lon,p.lat);scene.setDestination(p.lon,p.lat,p.name.split(',')[0]);
    if((helicopter||aircraft)&&scene.worldData){scene.exploration.setHelicopterAirport(scene.worldCoordinate(p.lon,p.lat),MAHENDRANAGAR_AIRPORT.heading,scene.worldCoordinate(MAHENDRANAGAR_AIRPORT.runway.endpoints[0].lon,MAHENDRANAGAR_AIRPORT.runway.endpoints[0].lat).distanceTo(scene.worldCoordinate(MAHENDRANAGAR_AIRPORT.runway.endpoints[1].lon,MAHENDRANAGAR_AIRPORT.runway.endpoints[1].lat)),MAHENDRANAGAR_AIRPORT.runway.width);scene.exploration.start(helicopter?'helicopter':'jet',scene.worldData,scene.worldRoadPaths);scene.clearDestination();destination=null;$('destination-card').hidden=true;document.getElementById('world-target')?.remove();}
    else if(walk&&scene.worldData)scene.exploration.start('walk',scene.worldData,scene.worldRoadPaths);
    $('destination-status').textContent=helicopter?'Airport ready. Hold Lift + to take off.':aircraft?'Airstrip ready. G start engine, taxi to the runway centreline, rotate at Vr. The prop trainer is parked beside the jet.':walk?'Arrived near the pin. Explore the surrounding streets.':'Destination in view. Choose a travel mode to explore.';
  } catch(error) { if(token===travelToken)$('destination-status').textContent=(error as Error).message; }
  finally {if(token===travelToken){travelFocus=null;hideArenaLoad();go.disabled=view.disabled=false;}}
}
$('destination-go').addEventListener('click',()=>void travelDestination(true));
$('destination-focus').addEventListener('click',()=>void travelDestination(false));
$('destination-clear').addEventListener('click',()=>{travelToken++;travelFocus=null;destination=null;city?.clearDestination();$('destination-card').hidden=true;document.getElementById('world-target')?.remove();});

// ---------- Map view ----------

function onBBox(b: BBox | null) {
  if(document.body.classList.contains('game-world')) return;
  const btn = $<HTMLButtonElement>('btn-build');
  if (!b) {
    $('area-label').textContent = 'No area selected';
    $('area-hint').textContent = 'Click ▭ and drag to draw an area (up to ~4 km²).';
    btn.disabled = true;
    return;
  }
  const km2 = bboxAreaKm2(b);
  $('area-label').textContent = `Area selected · ${fmt(km2, 2)} km²`;
  $('area-hint').textContent =
    km2 > MAX_KM2
      ? `Area is too large — select ≤ ${MAX_KM2} km² for smooth rendering.`
      : locationNotice || 'Ready. Click “Build 3D” to load the data and build the model.';
  btn.disabled = km2 > MAX_KM2 || busy;
  history.replaceState(null, '', `#bbox=${[b.south, b.west, b.north, b.east].map((v) => v.toFixed(5)).join(',')}`);
}
$('btn-draw').addEventListener('click', () => {
  locationNotice = '';
  void ensureMapView().then((mv) => {
    mv.setDrawing(!mv.isDrawing);
    $('btn-draw').classList.toggle('on', mv.isDrawing);
  });
});
$('btn-center').addEventListener('click', () => void ensureMapView().then((mv) => mv.setBBox(mv.bboxAroundCenter())));
$('btn-clear').addEventListener('click', () => void ensureMapView().then((mv) => mv.setBBox(null)));
$('btn-locate').addEventListener('click', async () => {
  $('btn-locate').classList.add('on');
  const p = (await permissionDenied()) ? null : await getBrowserPosition();
  $('btn-locate').classList.remove('on');
  if (p) (gpsPos = p), void updatePin();
  if (p) goTo(p.lat, p.lon, 'Your location');
  else {
    goTo(DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lon, DEFAULT_LOCATION.label);
    setLocationNotice(`Could not get your location — showing ${DEFAULT_LOCATION.label}.`);
  }
});

/** Centre the map on a point with a marker and a pre-selected area (no automatic build). */
async function goTo(lat: number, lon: number, label: string) {
  const mv = await ensureMapView();
  mv.flyTo(lon, lat, label, 15.5);
  mv.setBBox(mapViewModule!.bboxAround(lon, lat, DEFAULT_AREA_HALF_M));
}

let locationNotice = '';
function setLocationNotice(text: string) {
  locationNotice = text;
  onBBox(mapView?.bbox ?? null);
}
$('btn-example').addEventListener('click', () => {
  showMap();
  void ensureMapView().then((mv) => {
    mv.setBBox(EXAMPLE);
    mv.fitBBox(EXAMPLE);
    mv.flyTo(105.8196, 21.0032, 'Nga Tu So', 15.3);
  });
});
$('btn-fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});

// Search (debounced, Nominatim).
const input = $<HTMLInputElement>('search');
const results = $<HTMLUListElement>('search-results');
let searchTimer = 0;
let searchAbort: AbortController | null = null;
let places: Place[] = [];
input.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = input.value.trim();
  if (q.length < 3) {
    results.hidden = true;
    return;
  }
  searchTimer = window.setTimeout(async () => {
    searchAbort?.abort();
    searchAbort = new AbortController();
    try {
      places = await searchPlaces(q, searchAbort.signal);
      results.innerHTML = '';
      for (const [i, p] of places.entries()) {
        const li = document.createElement('li');
        li.textContent = p.name;
        li.dataset.i = String(i);
        results.appendChild(li);
      }
      results.hidden = places.length === 0;
    } catch {
      /* aborted or offline */
    }
  }, 450);
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && places[0]) choosePlace(places[0]);
  if (e.key === 'Escape') results.hidden = true;
});
results.addEventListener('click', (e) => {
  const li = (e.target as HTMLElement).closest('li');
  if (li) choosePlace(places[Number(li.dataset.i)]);
});
function choosePlace(p: Place) {
  results.hidden = true;
  input.value = p.name.split(',')[0];
  void ensureMapView().then((mv) => mv.flyTo(p.lon, p.lat, input.value));
}
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement !== input && !$('map-view').hidden) {
    e.preventDefault();
    input.focus();
  }
});

// ---------- Progress ----------

// Data steps run in parallel, so each keeps its own fraction; the total is a weighted sum.
const STEP_WEIGHT: Record<ProgressStep, number> = { osm: 0.35, overture: 0.15, heights: 0.05, merge: 0.1, build: 0.35 };
const stepF: Record<ProgressStep, number> = { osm: 0, overture: 0, heights: 0, merge: 0, build: 0 };
let t0 = 0;
function progress(step: ProgressStep, f: number, detail?: string) {
  stepF[step] = Math.max(stepF[step], Math.min(1, f));
  const total = (Object.keys(STEP_WEIGHT) as ProgressStep[]).reduce((a, k) => a + STEP_WEIGHT[k] * stepF[k], 0);
  const pct = Math.round(total * 100);
  $('p-pct').textContent = String(pct);
  $('p-bar').style.width = `${pct}%`;
  $('p-time').textContent = `${fmt((performance.now() - t0) / 1000, 1)} s`;
  const li = document.querySelector<HTMLLIElement>(`.steps li[data-step="${step}"]`);
  if (!li) return;
  li.classList.toggle('done', stepF[step] >= 1);
  li.classList.toggle('active', stepF[step] < 1);
  if (detail) li.querySelector('span')!.textContent = detail;
}

function resetProgress(title: string) {
  t0 = performance.now();
  $('progress').hidden = false;
  $('p-error').hidden = true;
  $('p-title').textContent = title;
  document.querySelectorAll('.steps li').forEach((li) => {
    li.classList.remove('done', 'active');
    li.querySelector('span')!.textContent = '';
  });
  for (const k of Object.keys(stepF) as ProgressStep[]) stepF[k] = 0;
  progress('osm', 0);
}

// ---------- Arena loading (game-style snapshot start) ----------

/**
 * Snapshot loads (the auto-loaded arena and area-select switches) run behind a full-screen
 * loading overlay driven by the real build stages, then reveal the built city in stages:
 * roads and ground, buildings growing up, then trees and lamps. The reveal only toggles
 * visibility/scale on the finished scene graph, so it is cosmetic and failure-proof.
 */
let arenaEl: HTMLDivElement | null = null;
let arenaFillEl: HTMLDivElement | null = null;
let arenaStageEl: HTMLDivElement | null = null;
let arenaPctEl: HTMLDivElement | null = null;

function showArenaLoad(name: string) {
  hideArenaLoad();
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#10151d;color:#eef2f6;font-family:system-ui,sans-serif;transition:opacity .45s ease;';
  const kicker = document.createElement('div');
  kicker.textContent = 'KANCHANPUR WORLD';
  kicker.style.cssText = 'font-size:12px;letter-spacing:.35em;color:#8fa3b8;';
  const title = document.createElement('div');
  title.textContent = name;
  title.style.cssText = 'font-size:26px;font-weight:700;text-align:center;padding:0 16px;';
  arenaStageEl = document.createElement('div');
  arenaStageEl.textContent = 'Loading arena data';
  arenaStageEl.style.cssText = 'font-size:14px;color:#c4d2e0;min-height:18px;';
  const track = document.createElement('div');
  track.style.cssText = 'width:min(420px,80vw);height:10px;border-radius:5px;background:#232d3a;overflow:hidden;';
  arenaFillEl = document.createElement('div');
  arenaFillEl.style.cssText = 'height:100%;width:2%;border-radius:5px;background:#e8a33d;transition:width .25s ease;';
  track.append(arenaFillEl);
  arenaPctEl = document.createElement('div');
  arenaPctEl.textContent = '2%';
  arenaPctEl.style.cssText = 'font-size:12px;color:#8fa3b8;';
  el.append(kicker, title, arenaStageEl, track, arenaPctEl);
  document.body.append(el);
  arenaEl = el;
}

function arenaStage(f: number, label?: string) {
  if (!arenaEl) return;
  const pct = Math.max(2, Math.min(100, Math.round(f * 100)));
  if (arenaFillEl) arenaFillEl.style.width = `${pct}%`;
  if (arenaPctEl) arenaPctEl.textContent = `${pct}%`;
  if (label && arenaStageEl) arenaStageEl.textContent = label;
}

function hideArenaLoad() {
  if (!arenaEl) return;
  const el = arenaEl;
  arenaEl = null;
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  setTimeout(() => el.remove(), 500);
}

const arenaProgress: typeof progress = (step, f, detail) => {
  progress(step, f, detail);
  // Full build range (incl. the graphics-prep tail past 0.9) so the bar
  // keeps moving instead of plateauing at 80% for the whole chunking phase.
  if (step === 'build') arenaStage(0.18 + Math.min(1, f) * 0.72, detail);
};

const arenaWait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Stage the finished city in: base (roads/ground/water), buildings growing, then trees/lamps. */
async function revealArena() {
  try {
    if (!city) return;
    const anchor = city.scene.getObjectByName('buildings');
    const built = anchor?.parent;
    if (!built) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // Roads, ground, greens and water stay visible from the start (the base stage);
    // only the building and tree/lamp stages are held back and revealed in turn.
    const grow: { visible: boolean; scale: { y: number } }[] = [];
    const late: { visible: boolean; scale: { y: number } }[] = [];
    for (const child of built.children) {
      if (child.name === 'landscape') {
        for (const part of child.children) {
          if (part.name === 'trees' || part.name === 'lamps' || part.name === 'lampBulbs') late.push(part);
        }
      } else if (child.name !== 'roads') grow.push(child);
    }
    if (!grow.length) return;
    for (const o of [...grow, ...late]) o.visible = false;
    arenaStage(0.84, 'Roads & ground');
    await arenaWait(200);
    for (const o of grow) o.visible = true;
    arenaStage(0.92, 'Buildings');
    const t0 = performance.now();
    // Cap the grow animation: on slow frame rates a single frame can take
    // seconds, and the reveal must never hold the world hostage.
    await Promise.race([
      new Promise<void>((done) => {
        const tick = () => {
          const t = Math.min(1, (performance.now() - t0) / 700);
          const e = 1 - Math.pow(1 - t, 3);
          for (const o of grow) o.scale.y = Math.max(0.02, e);
          if (t < 1) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      }),
      arenaWait(1500),
    ]);
    for (const o of grow) o.scale.y = 1;
    for (const o of late) o.visible = true;
    arenaStage(1, 'Trees & details');
    await arenaWait(150);
  } catch {
    /* the reveal is cosmetic; a failure must never break the build */
  }
}

/** Bundled snapshot manifest, active region first. Empty when no snapshots are bundled. */
async function fetchSnapshotList(): Promise<SnapshotEntry[]> {
  try {
    const list = (await (await fetch(new URL('snapshots/index.json', APP_ROOT))).json()) as SnapshotEntry[];
    list.sort((a, b) => (a.id === ACTIVE_REGION.id ? -1 : b.id === ACTIVE_REGION.id ? 1 : 0));
    return list;
  } catch {
    return [];
  }
}

// ---------- Build ----------

let loadAbort: AbortController | null = null;

/** Height grids: bundled under public/heights/, plus an on-demand endpoint in dev or when configured (#3, #4). */
const HEIGHTS_BASE = new URL('heights/', APP_ROOT).href;
const HEIGHTS_API = (import.meta.env.VITE_HEIGHTS_API as string | undefined) || (import.meta.env.DEV ? new URL('/api/heights', location.href).href : undefined);

// OSM source (#17): Overture's OSM-derived data by default, Overpass on request.
const OSM_KEY = 'tinymap:osmSource';
function osmSource(): 'overture' | 'overpass' {
  if (/[?&]osm=overpass\b/.test(location.search)) return 'overpass';
  try {
    return localStorage.getItem(OSM_KEY) === 'overpass' ? 'overpass' : 'overture';
  } catch {
    return 'overture';
  }
}
{
  const box = $<HTMLInputElement>('opt-overpass');
  box.checked = osmSource() === 'overpass';
  box.addEventListener('change', () => {
    try {
      localStorage.setItem(OSM_KEY, box.checked ? 'overpass' : 'overture');
    } catch {
      /* ignore */
    }
  });
}

/** City data via the worker (OSM + Overture + heights), or inline when workers are unavailable. */
async function loadData(b: BBox, signal: AbortSignal): Promise<CityData> {
  const onProgress = (f: number, detail: string, step?: string) => progress((step as ProgressStep) ?? 'osm', f, detail);
  const opts = {
    heightsBase: HEIGHTS_BASE,
    heightsApi: HEIGHTS_API,
    overture: !/[?&]nooverture\b/.test(location.search),
    osmSource: osmSource(),
  };
  if (cityWorker.available) return cityWorker.loadCity(b, opts, onProgress, signal);
  return loadCity(b, { ...opts, signal }, (p) => onProgress(p.f, p.detail, p.step));
}

async function build(source: 'osm' | 'demo' | 'snapshot', snapshot?: SnapshotEntry) {
  // The demo bench (?demo&bench, CI) builds at boot, before the
  // lazy MapView has loaded: its bbox must be awaited, or the
  // build silently returns and the bench never starts. The
  // pre-split code had the map synchronously; keep that
  // guarantee for the demo path only (world boots stay lazy).
  if (source === 'demo' && !mapView) await ensureMapView();
  const b = snapshot?.bbox ?? mapView?.bbox ?? (source === 'demo' ? mapView?.bboxAroundCenter() ?? null : null);
  if (!b || busy) return;
  busy = true;
  $<HTMLButtonElement>('btn-build').disabled = true;
  $('btn-build').textContent = 'Building…';
  resetProgress(source === 'demo' ? 'Sample city' : 'New area');
  try {
    let data: CityData;
    if (source === 'demo') {
      progress('osm', 1, 'skipped (offline)');
      progress('overture', 1, 'skipped');
      progress('heights', 1, 'skipped');
      const { generateDemoCity } = await import('./data/demo');
      data = cityWorker.available ? await cityWorker.demo(b).catch(() => generateDemoCity(b)) : generateDemoCity(b);
      progress('merge', 1, `${fmt(data.buildings.length)} buildings`);
    } else if (source === 'snapshot' && snapshot) {
      showArenaLoad(snapshot.name);
      arenaStage(0.04, 'Loading arena data');
      const res = await fetch(new URL(`snapshots/${snapshot.id}.json`, APP_ROOT));
      if (!res.ok) throw new Error(`snapshot ${snapshot.id}: HTTP ${res.status}`);
      data = (await res.json()) as CityData;
      // Completion Round 3: merge neighbour snapshot tiles for wider
      // offline coverage (centre snapshot stays authoritative; a failed
      // tile fetch degrades to centre-only). Skipped in game-world
      // mode, where START_BBOX clips the build and the world streams
      // live beyond it.
      if (snapshot.tiles?.length && !document.body.classList.contains('game-world')) {
        const { mergeSnapshotTiles } = await import('./data/snapshotMerge');
        const tileData = await Promise.all(snapshot.tiles.map(async (t) => {
          try {
            const r = await fetch(new URL(`snapshots/${snapshot.id}-tiles/${t.id}.json`, APP_ROOT));
            return r.ok ? (await r.json()) as CityData : null;
          } catch { return null; }
        }));
        data = mergeSnapshotTiles(data, tileData.filter((t): t is CityData => t !== null));
      }
      if(document.body.classList.contains('game-world')) data.bbox={...START_BBOX};
      arenaStage(0.18, 'Arena data ready');
    } else {
      loadAbort = new AbortController();
      data = await loadData(b, loadAbort.signal);
    }
    showCity();
    if (!city) {
      const { CityScene } = await import('./scene/CityScene');
      city = new CityScene($('canvas'), $('labels'));
      // QA hook (Quality Round 2): lets headless checks drive the camera and
      // read render state, like __bench does for the benchmark.
      (window as unknown as { __city: unknown }).__city = city;
      city.ambientAudio = ambientAudio;
      city.worldAudio = worldAudio;
      applyPlayerPrefs();
    }
    setLayout(layout);
    city.onFrame = updateHud;
    city.onPick = showBuildingInfo;
    city.setColorMode(colorMode);
    city.setQuality(quality);
    const bench = BENCH ? startBench(city) : null;
    const stats = await city.build(data, source === 'snapshot' ? arenaProgress : progress);
    if (source === 'snapshot') {
      // Fade the loading overlay FIRST so the staged reveal plays over the
      // visible city (it used to run hidden behind the opaque overlay,
      // adding its whole duration to the perceived loading time).
      hideArenaLoad();
      await revealArena();
    }
    bench?.(stats.seconds, data);
    applyTime();
    const km2 = bboxAreaKm2(b);
    $('i-title').textContent = snapshot ? snapshot.name : source === 'demo' ? 'Sample city' : 'New area';
    $('i-stats').textContent = `${fmt(km2, 2)} km² · built in ${fmt(stats.seconds, 1)} s · ${fmt(stats.buildings)} buildings · ${fmt(stats.trees)} trees · ${data.source}`;
    renderSourceStats(data);
    void updatePin();
    setTimeout(prepareSpace, 1500);
    $('progress').hidden = true;
    if (PREVIEW) {
      document.querySelector('.w-icon')!.innerHTML = icon('cloud');
      $('w-label').textContent = 'Weather unavailable in preview';
      $('w-time').textContent = snapshot ? `Snapshot from ${snapshot.created}` : '';
    } else loadWeather(b);
  } catch (e) {
    hideArenaLoad();
    if (!PREVIEW) showMap();
    if ((e as Error).name === 'AbortError') {
      $('progress').hidden = true;
      return;
    }
    console.error(e);
    $('p-error').hidden = false;
    $('p-error').textContent = `Could not load data: ${(e as Error).message}. Try again, select a smaller area, or click “Offline demo”.`;
  } finally {
    loadAbort = null;
    busy = false;
  $('btn-build').textContent = 'Build 3D';
    onBBox(mapView?.bbox ?? null);
  }
}

$('btn-build').addEventListener('click', () => build('osm'));
$('btn-cancel').addEventListener('click', () => loadAbort?.abort());
// Drawing a new area cancels a download in flight.

$('btn-cache').addEventListener('click', async () => {
  const u = await cacheUsage();
  const free = u.bytes - u.pinnedBytes;
  const keep = u.pinnedBytes ? ` Downloaded offline maps (${fmt(u.pinnedBytes / 1048576, 1)} MB) will be kept.` : '';
  if (!confirm(`Clear ${fmt(free / 1048576, 1)} MB of cached data on this device?${keep}`)) return;
  await cacheClearUnpinned();
});

// ---------- Offline packages per ward (#18) ----------

const BASE_URL = APP_ROOT;
let offCity: CityId = 'hcm';
let offWard: Ward | null = null;
let offAbort: AbortController | null = null;
const offResults = $<HTMLUListElement>('off-results');
const offSearch = $<HTMLInputElement>('off-search');
  const kindLabel = (w: Ward) => (w.kind === 'phuong' ? 'district' : w.kind === 'xa' ? 'commune' : '');

async function renderWardResults() {
  offResults.innerHTML = '<li class="muted">Loading list…</li>';
  try {
    const list = await loadWards(offCity, BASE_URL);
    const found = searchWards(list.wards, offSearch.value, 40);
    offResults.innerHTML = '';
    for (const w of found) {
      const li = document.createElement('li');
      li.innerHTML = '<span></span><small></small>';
      li.firstElementChild!.textContent = w.name;
      li.lastElementChild!.textContent = `${fmt(wardAreaKm2(w), 1)} km²`;
      li.classList.toggle('on', w.id === offWard?.id);
      li.addEventListener('click', () => selectWard(w));
      offResults.appendChild(li);
    }
    if (!found.length) offResults.innerHTML = '<li class="muted">No districts or communes found.</li>';
  } catch {
    offResults.innerHTML = '<li class="muted">Could not load the district list (internet is required the first time).</li>';
  }
}

function selectWard(w: Ward) {
  offWard = w;
  void ensureMapView().then((mv) => {
    mv.setWard(w.polygon);
    mv.fitBBox(w.bbox);
  });
  $('off-selected').hidden = false;
  $('off-name').textContent = w.name;
  const saved = listPackages().find((p) => p.id === w.id);
  $('off-info').textContent = `${kindLabel(w) ? kindLabel(w) + ' · ' : ''}${fmt(wardAreaKm2(w), 1)} km² · ${packageSize(w.bbox)} data tiles` + (saved ? ` · ${fmt(saved.bytes / 1048576, 1)} MB downloaded` : '');
  $('off-download').textContent = saved ? 'Download again' : 'Download';
  $('off-status').textContent = '';
  for (const li of offResults.children) li.classList.remove('on');
}

function renderSaved() {
  const ul = $<HTMLUListElement>('off-saved');
  ul.innerHTML = '';
  const list = listPackages().sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  for (const p of list) {
    const li = document.createElement('li');
  li.innerHTML = '<span></span><span><small></small> <button class="ghost" title="Delete offline package">🗑</button></span>';
    li.querySelector('span')!.textContent = p.name;
    li.querySelector('small')!.textContent = `${fmt(p.bytes / 1048576, 1)} MB`;
    li.addEventListener('click', async () => {
      const w = (await loadWards(p.city, BASE_URL).catch(() => null))?.wards.find((x) => x.id === p.id);
      if (w) selectWard(w);
      else void ensureMapView().then((mv) => mv.fitBBox(p.bbox));
    });
    li.querySelector('button')!.addEventListener('click', async (e) => {
      e.stopPropagation();
  if (!confirm(`Delete the offline map for ${p.name}?`)) return;
      await deletePackage(p.id);
      renderSaved();
      if (offWard?.id === p.id) selectWard(offWard);
    });
    ul.appendChild(li);
  }
  if (!list.length) ul.innerHTML = '<li class="muted">No districts downloaded yet. Select a district above and click “Download”.</li>';
  cacheUsage().then((u) => {
  $('off-usage').textContent = u.pinnedBytes ? `Offline data cached: ${fmt(u.pinnedBytes / 1048576, 1)} MB` : '';
  });
}

$('btn-offline').addEventListener('click', () => {
  const panel = $('offline');
  panel.hidden = !panel.hidden;
  $('btn-offline').classList.toggle('on', !panel.hidden);
  if (!panel.hidden) {
    renderWardResults();
    renderSaved();
    offSearch.focus();
  } else void ensureMapView().then((mv) => mv.setWard(null));
});
$('off-close').addEventListener('click', () => $('btn-offline').click());
$<HTMLSelectElement>('off-city').addEventListener('change', (e) => {
  offCity = (e.target as HTMLSelectElement).value as CityId;
  renderWardResults();
});
let offTimer = 0;
offSearch.addEventListener('input', () => {
  clearTimeout(offTimer);
  offTimer = window.setTimeout(renderWardResults, 120);
});
$('off-pick').addEventListener('click', () => {
  if (!offWard) return;
  const b = offWard.bbox;
  // A buildable area: the whole ward when small enough, else 800 m around its centre.
  void ensureMapView().then((mv) => {
    const sel = bboxAreaKm2(b) <= MAX_KM2 ? b : mapViewModule!.bboxAround((b.west + b.east) / 2, (b.south + b.north) / 2, DEFAULT_AREA_HALF_M);
    mv.setBBox(sel);
    mv.fitBBox(sel);
  });
});
$('off-download').addEventListener('click', async () => {
  const w = offWard;
  if (!w) return;
  if (offAbort) {
    offAbort.abort();
    return;
  }
  const btn = $('off-download');
  const status = $('off-status');
  offAbort = new AbortController();
  btn.textContent = 'Cancel';
  $('off-progress').hidden = false;
  status.textContent = 'Downloading…';
  try {
    const pkg = await downloadPackage(offCity, w, {
      heightsBase: HEIGHTS_BASE,
      signal: offAbort.signal,
      onProgress: (done, total) => {
        $('off-bar').style.width = `${(done / Math.max(1, total)) * 100}%`;
  status.textContent = `Downloading ${done}/${total}`;
      },
    });
  status.textContent = `Done: ${fmt(pkg.bytes / 1048576, 1)} MB. You can build any area in ${w.name} in 3D while offline.`;
  } catch (e) {
  status.textContent = (e as Error).name === 'AbortError' ? 'Cancelled.' : `Download error: ${(e as Error).message}`;
  } finally {
    offAbort = null;
    $('off-progress').hidden = true;
  btn.textContent = listPackages().some((p) => p.id === w.id) ? 'Download again' : 'Download';
    renderSaved();
  }
});
if (import.meta.env.PROD && !PREVIEW) registerServiceWorker(BASE_URL);
$('btn-demo').addEventListener('click', () => void ensureMapView().then(() => build('demo')));

// ---------- Layout (#23): map | 3D side by side on wide screens, tabs on phones ----------

type Layout = 'map' | 'city' | 'split';
let layout: Layout = 'map';
const wide = () => window.innerWidth >= 900;
const SPLIT_KEY = 'tinymap:split';

function setLayout(l: Layout) {
  if(document.body.classList.contains('game-world'))l='city';
  if (l === 'map') city?.exploration.stop();
  layout = l;
  const main = document.querySelector('main')!;
  main.dataset.layout = l;
  $('map-view').hidden = l === 'city';
  $('city-view').hidden = l === 'map';
  $('splitter').hidden = l !== 'split';
  document.body.classList.toggle('has-city', !!city);
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) {
    b.classList.toggle('on', b.dataset.tab === (l === 'city' ? 'city' : 'map'));
    if (b.dataset.tab === 'city') b.disabled = !city;
  }
  if (l === 'map') playing = false;
}
function showCity() {
  // The preview build has no map pane.
  setLayout('city');
}
function showMap() {
  closeBuildingInfo();
  setLayout(wide() && city ? 'split' : 'map');
}
$('btn-back').addEventListener('click', () => {
  if (!wide()) return showMap();
  setLayout(layout === 'split' ? 'city' : 'split');
});
for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) {
  b.addEventListener('click', () => setLayout(b.dataset.tab === 'city' ? 'city' : 'map'));
}
window.addEventListener('resize', () => {
  if (!city || PREVIEW) return;
  if (!wide() && layout === 'split') setLayout('city');
});
{
  // Draggable divider; the share is remembered.
  const main = document.querySelector('main')!;
  const apply = (f: number) => main.style.setProperty('--split', `${(Math.min(0.8, Math.max(0.2, f)) * 100).toFixed(2)}%`);
  try {
    const saved = Number(localStorage.getItem(SPLIT_KEY));
    if (saved) apply(saved);
  } catch {
    /* ignore */
  }
  const sp = $('splitter');
  let f = 0.42;
  sp.addEventListener('pointerdown', (e) => {
    sp.setPointerCapture(e.pointerId);
    sp.classList.add('drag');
  });
  sp.addEventListener('pointermove', (e) => {
    if (!sp.hasPointerCapture(e.pointerId)) return;
    const r = main.getBoundingClientRect();
    f = (e.clientX - r.left) / r.width;
    apply(f);
  });
  sp.addEventListener('pointerup', (e) => {
    sp.releasePointerCapture(e.pointerId);
    sp.classList.remove('drag');
    try {
      localStorage.setItem(SPLIT_KEY, String(f));
    } catch {
      /* ignore */
    }
  });
  sp.addEventListener('dblclick', () => (apply((f = 0.5)), localStorage.setItem(SPLIT_KEY, '0.5')));
}
// Info card: tap the title to expand it on phones.
const areaInfoDialog = $<HTMLDialogElement>('area-info-dialog');
$('btn-area-info').addEventListener('click', () => {
  if (!areaInfoDialog.open) areaInfoDialog.showModal();
});
$('btn-area-info-close').addEventListener('click', () => areaInfoDialog.close());
areaInfoDialog.addEventListener('click', (event) => {
  if (event.target !== areaInfoDialog) return;
  const r = areaInfoDialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) areaInfoDialog.close();
});
// ---------- Space view (#24) ----------
let space: SpaceView | null = null;
let spaceBusy = false;
let savedView: { pos: import('three').Vector3; target: import('three').Vector3 } | null = null;
$('btn-space').addEventListener('click', async () => {
  if (!city?.data || spaceBusy) return;
  city.exploration.stop();
  spaceBusy = true;
  const c = city;
  try {
    const { SpaceView } = await import('./ui/SpaceView');
    space ??= new SpaceView($('city-view'));
    if (!space.open) {
      $('btn-space').classList.add('on');
      savedView = c.saveView();
      const from = c.mapPose()!;
      await space.show(from, (p) => c.applyMapPose(p));
    } else if (savedView) {
      const to = c.mapPose(savedView)!;
      await space.hide(to, (p) => c.applyMapPose(p));
      c.restoreView(savedView);
      $('btn-space').classList.remove('on');
    }
  } finally {
    spaceBusy = false;
  }
});
/** Keep the optional globe warm in builder mode; the fixed world loads it on demand. */
async function prepareSpace() {
  if (!city?.data || PREVIEW || BENCH || document.body.classList.contains('game-world')) return;
  const pose = city.mapPose();
  if (!pose) return;
 try {
   const { SpaceView } = await import('./ui/SpaceView');
   if (!city?.data || PREVIEW) return;
   space ??= new SpaceView($('city-view'));
   await space.prepare(pose);
 } catch (error) {
   console.error('Could not prepare the space view', error);
 }
}
// ---------- Live traffic from Google (#11) ----------
$('btn-gtraffic').addEventListener('click', async (e) => {
  e.preventDefault();
  if (!city?.data) return;
  let key = googleKey();
  if (!key || (e as MouseEvent).shiftKey) {
    key = prompt(
    'Paste your Google Maps Platform API key (enable Routes API and billing).\n' +
    'The key is stored only in this browser. Each data request calls up to 16 routes (about US$0.16).\n' +
    'You are responsible for following the Google Maps Platform terms. Leave blank to remove the key.',
      key ?? '',
    );
    if (key === null) return;
    setGoogleKey(key.trim() || null);
  if (!key.trim()) return void ($('g-status').textContent = 'Key removed.');
  }
  $('g-status').textContent = 'Loading…';
  try {
    const n = await city.applyGoogleTraffic(key.trim());
    $('g-status').textContent = n ? `${fmt(n)} Google road segments · Traffic © Google · ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}` : 'Google returned no traffic data for this area.';
    applyTime();
  } catch (err) {
    $('g-status').textContent = `Error: ${(err as Error).message.slice(0, 120)}`;
  }
});
// ---------- Data sources (#3) ----------

function renderSourceStats(data: CityData) {
  const st = data.stats;
  const el = $('i-sources');
  if (!st) {
    el.textContent = '';
    return;
  }
  const n = data.buildings.length || 1;
  const pct = (v: number) => `${fmt((v / n) * 100)}%`;
  const fp = [
    `${fmt(st.footprints.osm)} OSM`,
    st.footprints.overture ? `${fmt(st.footprints.overture)} Overture` : '',
    st.footprints.gob ? `${fmt(st.footprints.gob)} inferred from satellite imagery` : '',
  ].filter(Boolean).join(' + ');
  const h = st.heights;
  const measured = h.osm + h.gob + h.overture;
  el.innerHTML = '';
  const line1 = document.createElement('div');
  line1.textContent = `Footprint: ${fp}`;
  const line2 = document.createElement('div');
  line2.textContent = `Heights: ${pct(measured)} from data (Google 2.5D ${pct(h.gob)} · OSM ${pct(h.osm)}${h.overture ? ` · Overture ${pct(h.overture)}` : ''}), ${pct(h.heuristic)} estimated`;
  const line3 = document.createElement('div');
  line3.className = 'attrib';
  line3.textContent = st.attributions.join(' · ');
  el.append(line1, line2, line3);
}

let sourceView = false;
$('btn-sources').addEventListener('click', () => {
  sourceView = !sourceView;
  city?.setSourceView(sourceView);
  $('btn-sources').classList.toggle('on', sourceView);
  $('legend-sources').hidden = !sourceView;
});

// ---------- Building info (#10) ----------

const ARCHETYPE: Record<string, string> = {
  tube: 'Tube house', shophouse: 'Shophouse', villa: 'Villa', apartment: 'Apartment', office: 'Office / tower',
  civic: 'Public building', industrial: 'Industrial building', temple: 'Temple', church: 'Church', generic: 'Building',
};
const HEIGHT_SOURCE: Record<HeightSource, string> = {
  osm: 'OpenStreetMap (tag)', gob: 'Google Open Buildings 2.5D', overture: 'Overture (floor count)', heuristic: 'Estimated',
};
const FOOTPRINT: Record<FootprintSource, string> = {
  osm: 'OpenStreetMap',
  overture: 'Overture Maps',
  gob: 'Inferred from satellite imagery (Google 2.5D)',
  demo: 'Sample city',
};

const ROOF: Record<string, string> = { flat: 'flat', gabled: 'gable', hipped: 'hipped', pyramidal: 'pyramidal', dome: 'dome', skillion: 'skillion', round: 'round', onion: 'onion dome' };
/** Building whose address is being looked up; a late answer for another one is dropped. */
let selectedId = '';

function showBuildingInfo(b: Building | null) {
  const panel = $('building-info');
  if (!b) {
    panel.hidden = true;
    return;
  }
  $('bi-title').textContent = b.name || ARCHETYPE[b.archetype ?? 'generic'];
  $('bi-kind').textContent = [b.name ? ARCHETYPE[b.archetype ?? 'generic'] : '', b.kind !== 'yes' ? `building=${b.kind}` : ''].filter(Boolean).join(' · ');
  const facts: [string, string][] = [
    ['Height', `${fmt(b.height, 0)} m`],
    ['Floors', b.levels ? fmt(b.levels) : `~${fmt(Math.max(1, Math.round(b.height / 3.3)))}`],
    ['Roof', ROOF[b.roof] ?? b.roof],
  ];
  const sources: [string, string][] = [
    ['Height source', HEIGHT_SOURCE[b.heightSource] + (b.minHeight ? ` · from ${fmt(b.minHeight, 1)} m` : '')],
    ['Footprint source', FOOTPRINT[b.footprintSource]],
  ];
  const fill = (dl: HTMLElement, rows: [string, string][]) => {
    dl.innerHTML = '';
    for (const [k, v] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
  };
  fill($('bi-facts'), facts);
  fill($('bi-src'), sources);
  const [clon, clat] = centroidOf(b);
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${clat.toFixed(6)},${clon.toFixed(6)}`;
  $<HTMLAnchorElement>('bi-gmaps').href = gmaps;
  const addr = $<HTMLAnchorElement>('bi-addr');
  addr.href = gmaps;
  addr.textContent = b.address ?? 'Finding address…';
  const link = $<HTMLAnchorElement>('bi-edit');
  const osm = /^(way|relation)\/(\d+)$/.exec(b.id);
  if (osm) {
    link.href = `https://www.openstreetmap.org/edit?${osm[1]}=${osm[2]}`;
  link.textContent = b.heightSource === 'osm' ? 'Edit on OSM ↗' : 'Add height data on OSM ↗';
    link.hidden = false;
  } else if (b.footprintSource === 'overture') {
    link.href = `https://www.openstreetmap.org/edit#map=20/${clat.toFixed(6)}/${clon.toFixed(6)}`;
  link.textContent = 'Map this building on OSM ↗';
    link.hidden = false;
  } else link.hidden = true;
  panel.hidden = false;
  if (!b.address) lookupAddress(b);
}

/** Fills the address row from Nominatim when the building has no addr:* tags (#28). */
function centroidOf(b: Building): [number, number] {
  const ring = b.polygon[0];
  return [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
}

async function lookupAddress(b: Building) {
  const ring = b.polygon[0];
  const [lon, lat] = centroidOf(b);
  const shown = selectedId = b.id;
  const cell = () => (selectedId === shown ? $('bi-addr') : undefined);
  try {
    const r = await reverseGeocode(lat, lon);
    const c = cell();
    if (!c || $('building-info').hidden) return;
  c.title = 'Open this location in Google Maps';
  if (!r) c.textContent = `No address available · ${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    else {
      const exact = r.osmId === b.id || pointInRing(r.lon, r.lat, ring);
  c.textContent = r.address + (exact ? '' : ' (approximate)');
  c.title = 'Address from OpenStreetMap Nominatim · click to open in Google Maps';
    }
  } catch {
    const c = cell();
  if (c) c.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)} (address lookup unavailable offline)`;
  }
}
/**
 * Animated pin in 3D (v0.0.5): the device position when the browser gives it without asking
 * again, otherwise the place last shown on the map (search result or default place).
 */
let gpsPos: { lat: number; lon: number } | null = null;
async function updatePin() {
  if (!city) return;
  if(document.body.classList.contains('game-world')) { if(destination) city.setDestination(destination.lon,destination.lat,destination.name);else city.setPin(null);return; }
  if (!gpsPos && !PREVIEW && !(await permissionDenied())) gpsPos = await getBrowserPosition();
  const p = gpsPos ?? mapView?.place ?? DEFAULT_LOCATION;
  city.setPin(p ? [p.lon, p.lat] : null);
}

function closeBuildingInfo() {
  $('building-info').hidden = true;
  city?.select(-1);
}
$('bi-close').addEventListener('click', closeBuildingInfo);
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeBuildingInfo());

// ---------- Weather ----------

async function loadWeather(b: BBox) {
  try {
    const w = await fetchWeather((b.south + b.north) / 2, (b.west + b.east) / 2);
    $('w-temp').textContent = `${Math.round(w.temperature)}°`;
    $('w-label').textContent = w.label;
    document.querySelector('.w-icon')!.innerHTML = icon(w.rain?'rain':/snow/i.test(w.label)?'snow':/clear/i.test(w.label)?'sun':'cloud');
  $('w-time').textContent = `${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} · Open-Meteo`;
    city?.setCloud(w.cloudCover * 0.7);
    setRain(w.rain);
    applyTime();
  } catch {
    document.querySelector('.w-icon')!.innerHTML = icon('cloud');
  $('w-label').textContent = 'Weather data unavailable';
  }
}
function setRain(on: boolean) {
  city?.setRain(on);
  $('btn-rain').classList.toggle('on', on);
}
// OVERHAUL PHASE 8 (§20): the rain button cycles weather states
// (clear → cloudy → rain → heavy → fog → wind → auto), smoothly.
let weatherPick = -1; // -1 = real-weather feed, 0..5 states, 6 = auto
$('btn-rain').addEventListener('click', () => {
  weatherPick = (weatherPick + 1) % (WEATHER_STATES.length + 1);
  const btn = $('btn-rain');
  if (weatherPick === WEATHER_STATES.length) {
    city?.setWeather('cloudy', true);
    btn.classList.add('on');
    btn.title = 'Weather: Auto';
    $('w-label').textContent = 'Weather: Auto';
  } else {
    const state = WEATHER_STATES[weatherPick] as WeatherState;
    city?.setWeather(state);
    btn.classList.toggle('on', state !== 'clear');
    btn.title = `Weather: ${WEATHER_LABEL[state]}`;
    $('w-label').textContent = WEATHER_LABEL[state];
  }
});

// ---------- Time of day ----------

const slider = $<HTMLInputElement>('t-slider');
const dateInput = $<HTMLInputElement>('t-date');
const now = new Date();
dateInput.valueAsDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
// Start at the current clock time of the example area (Hà Nội, UTC+7).
slider.value = String((now.getUTCHours() * 60 + now.getUTCMinutes() + 7 * 60) % 1440);
let playing = false;

/** The slider shows local clock time at the area (UTC offset estimated from longitude). */
function areaUtcOffsetHours(): number {
  const b = city?.data?.bbox;
  return b ? Math.round((b.west + b.east) / 2 / 15) : -new Date().getTimezoneOffset() / 60;
}

function currentDate(): Date {
  const [y, m, d] = (dateInput.value || new Date().toISOString().slice(0, 10)).split('-').map(Number);
  const mins = Number(slider.value);
  return new Date(Date.UTC(y, m - 1, d, 0, mins) - areaUtcOffsetHours() * 3_600_000);
}

const clockLabel = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(Math.floor(mins % 60)).padStart(2, '0')}`;

function applyTime() {
  if (!city) return;
  const mins = Number(slider.value);
  city.setTime(currentDate(), mins / 60);
  const s = city.sunInfo!;
  $('t-clock').textContent = clockLabel(mins);
  $('t-sun').textContent = s.altitudeDeg > 0 ? `Sun ${fmt(s.altitudeDeg)}° · ${s.compass}` : s.night > 0.9 ? 'Night · lights on' : 'Sunrise / sunset';
  const ts = city.trafficStats;
  const bk = ts.byKind as Record<string, number>;
  $('i-traffic').textContent = `${fmt(bk.moto ?? 0)} motorbikes · ${fmt((bk.car ?? 0) + (bk.bus ?? 0) + (bk.truck ?? 0))} cars/buses/trucks · ${fmt(bk.bicycle ?? 0)} bicycles · ${fmt(ts.people)} people · ~${fmt(ts.flow * 100)}% of typical speed (simulated)`;
  document.querySelector('#city-view .info')?.classList.toggle('night', s.night > 0.5);
}
slider.addEventListener('input', applyTime);
dateInput.addEventListener('change', applyTime);

// OVERHAUL PHASE 6 (§19/§27): inventory + save/load overlay.
// I opens it in any explore mode; slots persist in localStorage
// (player, vehicle + damage, doors/keys, wallet, wanted heat,
// time of day, greeting memory, errand). New game resets all.
const saveStorage = browserSaveStorage();
const invOverlay = document.createElement('div');
invOverlay.id = 'phase6-overlay';
invOverlay.hidden = true;
invOverlay.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(10,14,20,.55)';
invOverlay.innerHTML = `<div style="background:#141a22;color:#e8edf2;border:1px solid #33404f;border-radius:14px;padding:18px 20px;max-width:460px;width:92vw;max-height:86vh;overflow:auto;font:14px/1.5 system-ui">
  <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:17px">Inventory &amp; Save</b><button id="p6-close" class="ghost">Close (I)</button></div>
  <div id="p6-wallet" style="opacity:.85;margin:6px 0"></div>
  <div id="p6-items"></div>
  <hr style="border-color:#33404f">
  <b>Save slots</b>
  <div id="p6-slots" style="margin-top:8px;display:grid;gap:8px"></div>
  <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
    <button id="p6-new" class="ghost">New game (reset all)</button>
  </div>
  <div style="opacity:.7;margin-top:10px;font-size:12.5px">Hold E search containers · J buy / Shift+J sell at counters & workshops, Enter confirm · P pick up/drop · Shift+P store in trunk · Z throw · M give to a person · R repair · T errand · F get in/out · Drive carefully — police respond to reckless driving and takeovers.</div>
</div>`;
document.body.appendChild(invOverlay);
function renderPhase6Overlay() {
  if (!city) return;
  const ex = city.exploration;
  const loot = ex.debugLoot();
  $('p6-wallet').textContent = `Wallet: Rs ${ex.interiorStore.wallet} · Pack ${ex.inventory.weightKg.toFixed(1)}/18 kg${loot.carried ? ` · Carrying ${loot.carried}` : ''} · Errands done: ${ex.stats.errandsDone} · Repairs: ${ex.stats.repairs}`;
  const lootLine = document.createElement('div');
  lootLine.style.cssText = 'opacity:.85;margin:2px 0 6px';
  lootLine.textContent = `Trunk: ${loot.trunk.join(', ') || 'empty'} · Glovebox: ${loot.glovebox.join(', ') || 'empty'} · Searched ${loot.stats.searched} · Bought ${loot.stats.bought} · Sold ${loot.stats.sold} · Given ${loot.stats.given}`;
  $('p6-wallet').appendChild(lootLine);
  const items = $('p6-items');
  items.innerHTML = '';
  for (const item of ex.inventory.items) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:4px 0';
    const label = document.createElement('span');
    label.style.flex = '1';
    label.textContent = `${item.label}${item.qty > 1 ? ` ×${item.qty}` : ''} (${(item.qty * item.weight).toFixed(2)} kg)`;
    const use = document.createElement('button');
    use.className = 'ghost'; use.textContent = 'Use';
    use.onclick = () => { ex.useItem(item.id); renderPhase6Overlay(); };
    const drop = document.createElement('button');
    drop.className = 'ghost'; drop.textContent = 'Drop';
    drop.onclick = () => { ex.dropItem(item.id); renderPhase6Overlay(); };
    row.append(label, use, drop);
    items.appendChild(row);
  }
  const slots = $('p6-slots');
  slots.innerHTML = '';
  for (const slot of SAVE_SLOTS) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;align-items:center';
    const label = document.createElement('span');
    label.style.flex = '1';
    label.textContent = slotSummary(saveStorage, slot);
    const save = document.createElement('button');
    save.className = 'ghost'; save.textContent = 'Save';
    save.onclick = () => {
      if (city && writeSave(saveStorage, slot, city.snapshotSave())) renderPhase6Overlay();
    };
    const load = document.createElement('button');
    load.className = 'ghost'; load.textContent = 'Load';
    load.onclick = () => {
      const data = readSave(saveStorage, slot);
      if (!city || !data) return;
      city.applySave(data);
      slider.value = String(Math.round(data.hour * 60));
      applyTime();
      invOverlay.hidden = true;
    };
    const del = document.createElement('button');
    del.className = 'ghost'; del.textContent = 'Delete';
    del.onclick = () => { deleteSave(saveStorage, slot); renderPhase6Overlay(); };
    row.append(label, save, load, del);
    slots.appendChild(row);
  }
}
$('p6-close').addEventListener('click', () => { invOverlay.hidden = true; });
$('p6-new').addEventListener('click', () => {
  city?.exploration.newGame();
  renderPhase6Overlay();
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyI' || e.repeat) return;
  if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return;
  if (!city || city.exploration.mode === 'map') return;
  e.preventDefault();
  invOverlay.hidden = !invOverlay.hidden;
  if (!invOverlay.hidden) renderPhase6Overlay();
});

$('btn-play').addEventListener('click', () => {
  playing = !playing;
  $('btn-play').innerHTML = icon(playing?'pause':'play');
});
let lastTick = performance.now();
function tick(t: number) {
  if (city) {
    const active = city.exploration.mode !== 'map';
    $('city-view').dataset.playerMode = city.exploration.mode;
    $('city-view').dataset.helicopterView=city.exploration.helicopterView;
    $('explore-panel').hidden = !active;
    $('helicopter-cyclic').hidden=city.exploration.mode!=='helicopter';
    $('helicopter-help').hidden=city.exploration.mode!=='helicopter';
    helicopterControls.setVisible(city.exploration.mode==='helicopter');
    $('walk-joystick').hidden=city.exploration.mode!=='walk';walkControls.setVisible(city.exploration.mode==='walk');
    const riding=['tuktuk','bike'].includes(city.exploration.mode);$('ride-joystick').hidden=!riding;rideControls.setVisible(riding);
    const crash=city.exploration.helicopterCrash??city.exploration.aircraftCrash;
    if(crash&&!shownHelicopterCrash){shownHelicopterCrash=true;$('helicopter-crash-title').textContent=city.exploration.aircraftCrash?'Aircraft crashed':'Helicopter crashed';$('helicopter-crash-reason').textContent=crash;helicopterCrash.showModal();}
    if(!crash)shownHelicopterCrash=false;
    if (active) {
      $('explore-status').textContent = city.exploration.status;
      const mode = city.exploration.mode;
      const jetLabels: Record<string,string> = { KeyW:'Throttle +',KeyS:'Throttle −',KeyA:'Bank ←',KeyD:'Bank →',KeyQ:'Rudder ←',KeyE:'Rudder →',Space:'Brake',ArrowUp:'Nose ↑',ArrowDown:'Nose ↓',KeyR:'Level',ShiftLeft:'Full thr' };
      const heliLabels:Record<string,string>={KeyQ:'Yaw left',KeyE:'Yaw right',ArrowUp:'Lift up',ArrowDown:'Lower'};
      const heliIcons:Record<string,IconName>={KeyQ:'rotateLeft',KeyE:'rotateRight',ArrowUp:'arrowUp',ArrowDown:'arrowDown'};
      const defaultLabels: Record<string,string> = {KeyW:'↑',KeyS:'↓',KeyA:'←',KeyD:'→',KeyQ:'−',KeyE:'+',Space:'Brake'};
      document.querySelectorAll<HTMLButtonElement>('[data-hold]').forEach(b => {
        const code=b.dataset.hold!;
        const jetOnly=['ArrowUp','ArrowDown','KeyR','ShiftLeft'].includes(code);
        b.hidden = jetOnly ? mode !== 'jet' : code === 'Space' ? !['jet','race'].includes(mode) : ['KeyQ','KeyE'].includes(code) && (mode==='race'||mode==='walk');
        if(mode==='walk')b.hidden=true;
        if(mode==='tuktuk'||mode==='bike')b.hidden=code!=='Space';
        if(mode==='helicopter')b.hidden=!['KeyQ','KeyE','ArrowUp','ArrowDown'].includes(code);
        const label=(mode==='jet'?jetLabels:mode==='helicopter'?heliLabels:defaultLabels)[code];
        if(label && b.dataset.controlLabel!==`${mode}:${label}`){b.dataset.controlLabel=`${mode}:${label}`;b.innerHTML=mode==='helicopter'?icon(heliIcons[code],16)+`<span>${label}</span>`:label;b.setAttribute('aria-label',label);}
      });
      $('explore-help').textContent = riding?'Drag the circle: forward accelerates, back brakes/reverses, sideways steers · Space brake · WASD also works · Scroll zooms camera · Exit to walk':mode === 'race' ? 'W / ↑ accelerate · S / ↓ brake/reverse · A/D steer · Space handbrake · Scroll zooms camera · Drive through gates in order · Esc exit' : mode === 'drive' ? 'W accelerate · S brake/reverse · A/D steer · Space handbrake · G engine · B gear selector P-R-N-D-M · [ ] manual shift · Q/E indicators · Y hazard · U trunk · J glovebox · K lock · L light bar (emergency) · C cockpit/chase camera · V switch seat · F get out · R repair (stopped) · T errand · I inventory/save · Drag to look around the interior' : mode === 'walk' ? 'Drag the circle to walk · Release to stop · Drag the scene to look · Scroll/pinch zooms (pace slows up close) · WASD also works · Shift run · C switch view · F get in a parked/stopped vehicle · K lock your vehicle · U trunk · O hire/buy at a workshop · E greet/interact · Hold E search · J buy/sell · P pick up/drop · Z throw · M give · R repair · T errand · I inventory/save' : mode === 'jet' ? 'G engine · W/S throttle · Q/E steer/rudder · A/D bank · ↑/↓ nose up/down · L gear · Space brake/airbrake · Shift full throttle · Hold R to level · C cockpit/chase/outside · F get out when stopped · Esc exit' : 'C camera (cockpit/passenger/outside) · Drag to look around · G engine start/stop · Lift first · W accelerate / S brake and reverse · A/D strafe · Q/E turn · ↑/↓ collective · Release to coast and descend gently · Shift boost · Land on open ground, F get out · Esc exit';
    }
    document.querySelectorAll<HTMLButtonElement>('[data-explore]').forEach(b => {
      const on = b.dataset.explore === city?.exploration.mode;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      if(b.dataset.explore==='helicopter'){
        const view=city?.exploration.helicopterView??'cockpit';
        const inside=view!=='outside';
        const label=on?`Helicopter · ${view==='cockpit'?'Cockpit':view==='passenger'?'Passenger':'Outside'}`:'Helicopter';
        const span=b.querySelector('span');if(span&&span.textContent!==label)span.textContent=label;
        b.title=on?`Switch to ${inside?'outside':'cockpit'} view (C)`:'Enter helicopter cockpit at the airport';
        b.setAttribute('aria-label',on?`Helicopter: ${inside?'cockpit':'outside'} view. Click to switch camera.`:'Helicopter');
      }
    });
  }
  const dt = (t - lastTick) / 1000;
  lastTick = t;
  if (playing && city) {
    // One simulated hour per real second.
    slider.value = String((Number(slider.value) + dt * 60) % 1440);
    applyTime();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

const rideControls=new HelicopterControls($('ride-joystick'),axes=>city?.exploration.setRideJoystick(axes.forward,axes.lateral),{label:'Drive',hint:'Throttle / steer',caption:'Back to brake or reverse',description:'Driving joystick: forward accelerates, backward brakes then reverses, left and right steer.'});
const walkControls=new HelicopterControls($('walk-joystick'),axes=>city?.exploration.setWalkJoystick(axes.forward,axes.lateral),{label:'Move',hint:'Drag to walk',caption:'Release to stop',description:'Walking joystick: drag forward, backward, left or right to move. Release to stop. Arrow keys work while focused.'});
const helicopterControls=new HelicopterControls($('helicopter-cyclic'),axes=>city?.exploration.setHelicopterCyclic(axes.forward,axes.lateral));
$('helicopter-help').innerHTML=icon('info',16);
$('helicopter-help').addEventListener('click',()=>{const open=$('explore-panel').classList.toggle('show-flight-help');$('helicopter-help').setAttribute('aria-expanded',String(open));});
const helicopterCrash=$<HTMLDialogElement>('helicopter-crash');
let shownHelicopterCrash=false;
async function startAirportHelicopter(){
  helicopterCrash.close();shownHelicopterCrash=false;
  const airport={name:MAHENDRANAGAR_AIRPORT.name,lon:MAHENDRANAGAR_AIRPORT.lon,lat:MAHENDRANAGAR_AIRPORT.lat};
  pinDestination(airport);await travelDestination(false,airport,true);
}
async function startAirportAircraft(){
  helicopterCrash.close();shownHelicopterCrash=false;
  const airport={name:MAHENDRANAGAR_AIRPORT.name,lon:MAHENDRANAGAR_AIRPORT.lon,lat:MAHENDRANAGAR_AIRPORT.lat};
  pinDestination(airport);await travelDestination(false,airport,false,true);
}
$('helicopter-retry').addEventListener('click',()=>void (city?.exploration.mode==='jet'?startAirportAircraft():startAirportHelicopter()));
$('helicopter-leave').addEventListener('click',()=>{helicopterCrash.close();city?.exploration.exit();});
helicopterCrash.addEventListener('cancel',()=>city?.exploration.exit());
// ---------- 3D toolbar ----------

document.querySelectorAll<HTMLButtonElement>('[data-explore]').forEach(button => {
  button.addEventListener('click', () => {
    if (!city?.data) return;
    const mode = button.dataset.explore as 'walk' | 'helicopter' | 'jet' | 'race' | 'tuktuk' | 'bike';
    if (mode==='helicopter'&&city.exploration.mode==='helicopter')city.exploration.toggleHelicopterView();
    else if (mode==='jet'&&city.exploration.mode==='jet')city.exploration.toggleAircraftView();
    else if (city.exploration.mode === mode) city.exploration.exit();
    else if(mode==='helicopter')void startAirportHelicopter();
    else if(mode==='jet')void startAirportAircraft();
    else { city.exploration.start(mode, city.worldData ?? city.data, city.worldRoadPaths); $('building-info').hidden = true; }
  });
});
$('explore-exit').addEventListener('click', () => city?.exploration.exit());

// Settings panel: character picker + clothing colours.
// The dialog is native and modal, so the cursor is always
// available while it is open, Escape closes it, and the
// explore Escape handler stays out of its way.
const settingsDialog = $('settings-dialog') as HTMLDialogElement;
function syncSettingsPanel() {
  document.querySelectorAll<HTMLButtonElement>('#settings-characters [data-character]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.character === playerPrefs.model)));
  if (playerPrefs.top) ($('settings-top') as HTMLInputElement).value = playerPrefs.top;
  if (playerPrefs.trousers) ($('settings-trousers') as HTMLInputElement).value = playerPrefs.trousers;
}
$('btn-settings').addEventListener('click', () => { syncSettingsPanel(); if (!settingsDialog.open) settingsDialog.showModal(); });
$('btn-settings-close').addEventListener('click', () => settingsDialog.close());
document.querySelectorAll<HTMLButtonElement>('#settings-characters [data-character]').forEach(b => b.addEventListener('click', () => {
  playerPrefs.model = b.dataset.character as CharacterModel;
  savePlayerPrefs(); syncSettingsPanel();
  city?.exploration.setPlayerCharacter(playerPrefs.model);
}));
const bindTint = (inputId: string, defaultId: string, part: 'top' | 'trousers') => {
  $(inputId).addEventListener('input', (e) => {
    playerPrefs[part] = (e.target as HTMLInputElement).value;
    savePlayerPrefs();
    city?.exploration.setPlayerTint(part, playerPrefs[part]);
  });
  $(defaultId).addEventListener('click', () => {
    playerPrefs[part] = null;
    savePlayerPrefs();
    city?.exploration.setPlayerTint(part, null);
  });
};
bindTint('settings-top', 'settings-top-default', 'top');
bindTint('settings-trousers', 'settings-trousers-default', 'trousers');
$('settings-reset').addEventListener('click', () => {
  playerPrefs = { ...DEFAULT_PLAYER_PREFS };
  savePlayerPrefs(); syncSettingsPanel(); applyPlayerPrefs();
  city?.exploration.setPlayerCharacter(playerPrefs.model);
  city?.exploration.setPlayerTint('top', null);
  city?.exploration.setPlayerTint('trousers', null);
});
$('explore-restart').addEventListener('click', () => {
  if(city?.exploration.mode==='helicopter'){void startAirportHelicopter();return;}
  if(city?.exploration.mode==='jet'){void startAirportAircraft();return;}
  if (city?.data && city.exploration.mode !== 'map') city.exploration.start(city.exploration.mode, city.worldData ?? city.data, city.worldRoadPaths);
});
document.querySelectorAll<HTMLButtonElement>('[data-hold]').forEach(button => {
  button.addEventListener('pointerdown', e => { button.setPointerCapture(e.pointerId); city?.exploration.hold(button.dataset.hold!, true); });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, () => city?.exploration.hold(button.dataset.hold!, false));
});

function updateHud() {
  if (!city) return;
  const player = city.playerLocation;
  const location = travelFocus ?? player;
  if(destination && player){const a=worldProjection.project([player.lon,player.lat]),b=worldProjection.project([destination.lon,destination.lat]);const metres=Math.hypot(a[0]-b[0],a[1]-b[1]);$('destination-distance').textContent=metres<1000?`${Math.round(metres)} m away · pinned destination`:`${(metres/1000).toFixed(1)} km away · pinned destination`;}
  if(worldStreamer && location && performance.now()-worldLastUpdate>500){
    worldLastUpdate=performance.now();worldStreamer.update(location.lon,location.lat);
    const point=worldMapPoint(location.lon,location.lat);
    $('world-player').setAttribute('cx',String(point[0]));$('world-player').setAttribute('cy',String(point[1]));
  }
  const nav=city.exploration.navigation;
  if(player&&!travelFocus){
    const point=worldMapPoint(player.lon,player.lat),bearing=nav?.course??nav?.heading??city.view.bearing;
    const rounded=Math.round(bearing)%360,dir=cardinalDirection(bearing),moving=nav?.course!=null;
    $('world-direction').setAttribute('transform',`translate(${point[0]} ${point[1]}) rotate(${bearing})`);
    $('world-direction').classList.toggle('moving',moving);
    const courseLabel=`${moving?'Moving':nav?'Facing':'View'} ${dir} · ${String(rounded).padStart(3,'0')}°`;
    if($('world-course').textContent!==courseLabel)$('world-course').textContent=courseLabel;
    $('world-locator').setAttribute('aria-label',`North-up Kanchanpur district map. ${moving?'Moving':nav?'Facing':'View direction'} ${dir}, ${rounded} degrees.`);
  }
  const { bearing, tilt } = city.view;
  $('t-view').innerHTML = `${fmt(bearing)}° ${compassLabel(bearing, true)}<br><small>tilt ${fmt(tilt)}°</small>`;
}

document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) =>
  btn.addEventListener('click', () => {
    if (!city) return;
    const a = btn.dataset.cam;
    city.exploration.stop();
    if (a === 'in') city.zoom(0.75);
    else if (a === 'out') city.zoom(1.33);
    else if (a === 'left') city.rotate(-45);
    else if (a === 'right') city.rotate(45);
    else if (a === 'top') city.topView();
    else city.resetView();
  }),
);

let trafficOn = false;
$('btn-traffic').addEventListener('click', () => {
  trafficOn = !trafficOn;
  city?.setTrafficOverlay(trafficOn);
  $('btn-traffic').classList.toggle('on', trafficOn);
});
// Colour / monochrome (#7) / realistic (#19): remembered per browser, overridable with ?style=mono|color|real.
const COLOR_KEY = 'tinymap:colorMode';
const MODES: ColorMode[] = ['color', 'mono', 'real'];
const MODE_LABEL: Record<ColorMode, string> = { color: 'Colour', mono: 'Monochrome', real: 'Realistic' };
function initialColorMode(): ColorMode {
  const q = /[?&]style=(mono|color|real)\b/.exec(location.search)?.[1];
  if (q) return q as ColorMode;
  try {
    const v = localStorage.getItem(COLOR_KEY) as ColorMode | null;
    return v && MODES.includes(v) ? v : 'color';
  } catch {
    return 'color';
  }
}
let colorMode = initialColorMode();
function applyColorMode() {
  city?.setColorMode(colorMode);
  const btn = $('btn-mono');
  btn.classList.toggle('on', colorMode !== 'color');
  btn.innerHTML=icon('palette')+`<span>${MODE_LABEL[colorMode]}</span>`;
}
$('btn-mono').addEventListener('click', () => {
  colorMode = MODES[(MODES.indexOf(colorMode) + 1) % MODES.length];
  try {
    localStorage.setItem(COLOR_KEY, colorMode);
  } catch {
    /* ignore */
  }
  applyColorMode();
});
applyColorMode();

// Render quality (Quality Round 2): High (default) keeps full resolution and
// only adapts down to 1.5× when struggling; Ultra never scales down; Auto is
// the old free-scaling behaviour. Remembered per browser, ?quality= overrides.
const QUALITY_KEY = 'tinymap:quality';
const QUALITIES: QualityMode[] = ['high', 'ultra', 'medium', 'low', 'auto'];
const QUALITY_LABEL: Record<QualityMode, string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra', auto: 'Auto' };
function initialQuality(): QualityMode {
  const q = /[?&]quality=(auto|high|ultra|medium|low)\b/.exec(location.search)?.[1];
  if (q) return q as QualityMode;
  try {
    const v = localStorage.getItem(QUALITY_KEY) as QualityMode | null;
    return v && QUALITIES.includes(v) ? v : 'high';
  } catch {
    return 'high';
  }
}
let quality = initialQuality();
function applyQuality() {
  city?.setQuality(quality);
  const btn = $('btn-quality');
  btn.classList.toggle('on', quality !== 'high');
  btn.innerHTML = icon('sparkles') + `<span>${QUALITY_LABEL[quality]}</span>`;
}
$('btn-quality').addEventListener('click', () => {
  quality = QUALITIES[(QUALITIES.indexOf(quality) + 1) % QUALITIES.length];
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    /* ignore */
  }
  applyQuality();
});
applyQuality();

// Ambient sound (Realism Round 7): soft synthesized wind/water/town
// (WebAudio, no recordings — an experience feature like the
// helicopter). OFF by default; the AudioContext is created only
// inside the button click (user gesture), never on load. A saved
// 'on' preference arms a one-time first-interaction start instead
// of autoplaying. The bench never starts it.
const SOUND_KEY = 'tinymap:sound';
function initialSoundPref(): { on: boolean; volume: number } {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    if (!raw) return { on: false, volume: 0.5 };
    const v = JSON.parse(raw) as { on?: unknown; volume?: unknown };
    return { on: v.on === true, volume: clampVolume(typeof v.volume === 'number' ? v.volume : 0.5) };
  } catch {
    return { on: false, volume: 0.5 };
  }
}
const soundPref = initialSoundPref();
const ambientAudio = new AmbientAudio({ volume: soundPref.volume });
const worldAudio = new WorldAudio({ volume: soundPref.volume });
let soundOn = false;
function saveSoundPref() {
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify({ on: soundOn, volume: ambientAudio.volume }));
  } catch {
    /* ignore */
  }
}
function applySoundButton() {
  const btn = $('btn-sound');
  btn.classList.toggle('on', soundOn);
  btn.setAttribute('aria-pressed', String(soundOn));
}
function setSound(on: boolean) {
  // start() creates the AudioContext — only ever called from the
  // click handler or the armed first-interaction listener below.
  soundOn = on ? ambientAudio.start() : (ambientAudio.stop(), false);
  if (on && soundOn) worldAudio.start(); else worldAudio.stop();
  if (city) { city.ambientAudio = ambientAudio; city.worldAudio = worldAudio; }
  saveSoundPref();
  applySoundButton();
}
$('btn-sound').addEventListener('click', () => setSound(!soundOn));
const soundVolume = $<HTMLInputElement>('settings-sound-volume');
soundVolume.value = String(Math.round(ambientAudio.volume * 100));
soundVolume.addEventListener('input', () => {
  ambientAudio.setVolume(Number(soundVolume.value) / 100);
  worldAudio.setVolume(Number(soundVolume.value) / 100);
  saveSoundPref();
});
applySoundButton();
if (soundPref.on && !BENCH) {
  const armSound = () => {
    document.removeEventListener('pointerdown', armSound);
    document.removeEventListener('keydown', armSound);
    setSound(true);
  };
  document.addEventListener('pointerdown', armSound);
  document.addEventListener('keydown', armSound);
}

let pixelOn = false;
$('btn-pixel').addEventListener('click', () => {
  pixelOn = !pixelOn;
  city?.setPixelMode(pixelOn);
  $('btn-pixel').classList.toggle('on', pixelOn);
});

function download(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}
$('btn-shot').addEventListener('click', () => city && download(city.screenshot(), 'tiny-map.png'));
$('btn-glb').addEventListener('click', async () => {
  if (!city) return;
  const url = URL.createObjectURL(await city.exportGLB());
  download(url, 'tiny-map.glb');
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

// ---------- Benchmark (?demo&bench, used by CI — issue #8) ----------

/** Starts collecting long tasks; returns a function to call once the build finished. */
function startBench(scene: CityScene) {
  const longTasks: number[] = [];
  let obs: PerformanceObserver | null = null;
  try {
    obs = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(e.duration)));
    obs.observe({ type: 'longtask', buffered: false });
  } catch {
    /* longtask unsupported */
  }
  // Rendering is paused while building so long tasks measure build work only.
  scene.paused = true;
  return async (buildSeconds: number, data: CityData) => {
    obs?.disconnect();
    // Let one frame run so view-dependent state (detail LOD) matches what the user sees.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const render = scene.measureRender();
    scene.paused = false;
    await new Promise((r) => setTimeout(r, 4500));
    (window as unknown as { __bench: unknown }).__bench = {
      buildMs: Math.round(buildSeconds * 1000),
      // Longest synchronous step of our own build code on the main thread.
      mainThreadMaxMs: Math.round(Math.max(0, ...Object.values(scene.mainThreadSlices))),
      mainThreadSlices: scene.mainThreadSlices,
      // All long tasks in the window (includes MapLibre etc.); informational only.
      longTasks: longTasks.map(Math.round),
      drawCalls: render.calls,
      triangles: render.triangles,
      buildings: data.buildings.length,
      fps: Math.round(scene.fps * 10) / 10,
      worker: cityWorker.available,
    };
  };
}

// ---------- Boot ----------

function worldMapPoint(lon:number,lat:number):[number,number] {
  // Map the fixed district bbox to a compact locator, not an editable area selector.
  return [25+(lon-80.0570812)/(80.5572489-80.0570812)*130,10+(29.1373657-lat)/(29.1373657-28.5507237)*180];
}

async function boot() {
  if (/[?&]demo\b/.test(location.search)) {
    await ensureMapView();
    await build('demo');
    return;
  }
  document.body.classList.add('game-world');
  history.replaceState(null,'','#world=kanchanpur');
  showCity();showArenaLoad('Kanchanpur · entering the world');
  try {
    const response=await fetch(new URL('world/kanchanpur.geojson',APP_ROOT));
    if(!response.ok)throw new Error('District boundary could not load');
    const district=await response.json() as DistrictFeature;
    worldDistrict=district;
    const polygons=district.geometry.type==='Polygon'?[district.geometry.coordinates]:district.geometry.coordinates;
    $('world-shape').setAttribute('d',polygons.flatMap(rings=>rings.map(r=>r.map((p,i)=>`${i?'L':'M'}${worldMapPoint(p[0],p[1]).join(',')}`).join(' ')+' Z')).join(' '));
    const list=await fetchSnapshotList();
    const snapshot=list.find(entry=>entry.id==='bhimdatta');
    if(!snapshot)throw new Error('The bundled Bhimdatta starting area is missing');
    await build('snapshot',{...snapshot,bbox:{...START_BBOX},name:'Kanchanpur · Bhimdatta start'});
    const scene=city as CityScene|null;
    if(!scene?.data)throw new Error('Starting scene could not load');
    const seed=scene.data;
    worldAreas.set('tile/0/0',START_BBOX);
    const inside=(x:number,z:number)=>{const [lon,lat]=worldProjection.unproject(x,z);return districtContains(district,lon,lat);};
    scene.exploration.setWorldBoundary(inside,(x,z)=>{
      const [lon,lat]=worldProjection.unproject(x,z);
      return [...worldAreas.values()].some(b=>lon>=b.west&&lon<=b.east&&lat>=b.south&&lat<=b.north);
    });
    const refresh=()=>{
      const data=scene.worldData;
      if(data){
        scene.exploration.refreshWorld(data,scene.worldRoadPaths);
        data.stats=computeStats(data);renderSourceStats(data);
        $('i-stats').textContent=`Kanchanpur · ${fmt(data.buildings.length)} buildings in the resident local sections · more streets load as you travel`;
      }
    };
    worldStreamer=new WorldStreamer({
      origin:WORLD_SPAWN,tileSizeM:WORLD_TILE_METRES,radius:1,maxResident:12,
      contains:(lon,lat)=>districtContains(district,lon,lat),
      load:async(bbox,signal)=>{
        const centre=[(bbox.west+bbox.east)/2,(bbox.south+bbox.north)/2];
        if(Math.abs(centre[0]-WORLD_SPAWN.lon)<1e-8&&Math.abs(centre[1]-WORLD_SPAWN.lat)<1e-8)return seed;
        const options={heightsBase:HEIGHTS_BASE,heightsApi:HEIGHTS_API,osmSource:'overture' as const};
        const data=cityWorker.available?await cityWorker.loadCity(bbox,options,()=>{},signal):await loadCity(bbox,{...options,signal},()=>{});
        return filterDistrictData(data,district);
      },
      attach:async(id,data)=>{
        if(data!==seed)await scene.addWorldChunk(id,data);
        worldAreas.set(id,data.bbox);refresh();
      },
      detach:id=>{if(id==='tile/0/0')return;worldAreas.delete(id);scene.removeWorldChunk(id);refresh();},
      onStatus:status=>{
        if(travelFocus)arenaStage(.15,'Loading destination streets');
        $('world-status').dataset.loaded=String(status.loaded);
        $('world-status').dataset.pending=String(status.pending);
        $('world-status').textContent=status.error?'Kanchanpur · connection interrupted; loaded streets remain playable':status.pending?'Kanchanpur · loading nearby streets…':'Kanchanpur · world ready';
      },
    });
    $('i-title').textContent=WORLD_NAME+' · fixed district world';
    $('i-stats').textContent='Start in Bhimdatta. Nearby district sections load as you travel.';
    // A playable daylight start; the time controls remain available from overview.
    slider.value='720';applyTime();
    worldStreamer.update(WORLD_SPAWN.lon,WORLD_SPAWN.lat);
    scene.exploration.start('walk',scene.worldData??seed,scene.worldRoadPaths);
    hideArenaLoad();
    window.addEventListener('pagehide',()=>worldStreamer?.dispose(),{once:true});
  } catch(error) {
    hideArenaLoad();
    $('world-status').textContent='Could not enter Kanchanpur. Check the connection and retry.';
    const retry=document.createElement('button');retry.textContent='Retry world';retry.className='primary';retry.onclick=()=>location.reload();$('world-status').append(retry);
    console.error(error);
  }
}
void boot();
