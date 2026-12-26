import './style.css';
import * as THREE from 'three';
import { HelicopterControls } from './ui/HelicopterControls';
import './ui/helicopterControls.css';
import { MAHENDRANAGAR_AIRPORT } from './world/airport';
import { cacheClearUnpinned, cacheUsage } from './data/cache';
import { type CityId, deletePackage, downloadPackage, listPackages, loadWards, packageSize, registerServiceWorker, searchWards, type Ward, wardAreaKm2 } from './data/offline';
import { loadCity } from './data/loader';
import { loadTerrainGrid } from './data/terrain';
import { terrainOffset } from './scene/terrainBackdrop';
import type { BBox, Building, CityData, FootprintSource, HeightSource, ProgressStep } from './data/types';
import { bboxAreaKm2, bboxAround, pointInRing, LocalProjection } from './geo/projection';
import type { CityScene } from './scene/CityScene';
import { CHARACTER_MODELS, type CharacterModel, type PlayerCharacter } from './scene/characterModels';
import type { ColorMode } from './scene/colorMode';
import type { QualityMode } from './scene/CityScene';
import { cardinalDirection } from './scene/navigation';
import { touchActionButtons } from './scene/touchActions';
import { compassLabel } from './scene/compass';
import { reverseGeocode, searchPlaces, type Place } from './services/geocode';
import { googleKey, setGoogleKey } from './data/googleKey';
import { fetchWeather } from './services/weather';
import { cityWorker } from './worker/client';
import { ACTIVE_REGION, APP_ROOT, DEFAULT_AREA_HALF_M, DEFAULT_LOCATION, EXAMPLE_BBOX } from './config';
import { getBrowserPosition, permissionDenied } from './services/location';
import type { MapView } from './ui/MapView';
import type { SpaceView } from './ui/SpaceView';
import { WorldStreamer, residentTileLimit } from './world/WorldStreamer';
import { computeStats } from './data/enrich';
import { icon, type IconName } from './ui/icons';
import { openLobby, type LobbyChoice, type LobbyPlace, type LobbyRoom } from './ui/Lobby';
import { RoomSession } from './net/session';
import { broadcastTransport } from './net/transport';
import { AmbientAudio, clampVolume } from './scene/ambientAudio';
import { WorldAudio } from './scene/worldAudio';
import { WEATHER_LABEL, WEATHER_STATES, type WeatherState } from './scene/weather';
import { SAVE_SLOTS, browserSaveStorage, deleteSave, readSave, slotSummary, writeSave } from './scene/damage';
import { searchWorldPlaces } from './world/placeSearch';
import { FAMOUS_PLACES, famousMatches, famousPlaceRow, famousPlacesHeader, installFamousSearchStyles, type FamousPlace } from './ui/famousPlaces';
import { WORLD_NAME, WORLD_SPAWN, WORLD_TILE_METRES, WORLD_BBOX, START_BBOX, districtContains, filterDistrictData, parseWorldLocationHash, worldLocationHash, type DistrictFeature, type WorldLocation } from './world/kanchanpur';
import { NEPALI_CAST, type NepaliArchetypeId } from './scene/nepaliCast';
import { classifyLifePlace } from './scene/cityLife';
import {
  ARCHETYPE_MODEL, INPUT_ACTIONS, MISSION_DEFS, SKILLS,
  acceptMission, characterLabel, completeMission, exploreKeyRemap, failMission,
  freshGameState, keyLabel, levelForXp, menuTransition, migrateLegacySettings,
  missionDef, objectiveText, pickMissionTarget, recoveryFor, remapBinding,
  resetBindings, restoreGameState, sanitizeSettings, scheduleEvent, skillLevel,
  swimPaceFactor, tickEvent, tickMissions, titleForLevel, unlocksForLevel,
  waypointInfo, worldPausedFor, xpForLevel, mapToWorld, worldToMap,
  type GameSaveState, type GameSettings, type InputAction, type MenuScreen,
  type MenuState, type MissionDef, type MissionPlace, type MissionState,
  type Observation, type RecoveryKind, type SkillId, type WorldEvent, type MapView2D,
} from './scene/gameSystems';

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
let mapViewPromise: Promise<MapView> | null = null;
/**
 * The 2D builder map — and with it MapLibre — loads only when a
 * flow actually needs it. World-mode boots never pay for it.
 */
function ensureMapView(): Promise<MapView> {
  if (mapView) {
    (window as unknown as { __mapView?: MapView }).__mapView = mapView;
    return Promise.resolve(mapView);
  }
  if (!mapViewPromise) mapViewPromise = import('./ui/MapView').then((mod) => {
    mapView = new mod.MapView($('map'), undefined, undefined, PREVIEW ? 'offline' : 'carto');
    mapView.onChange = onBBox;
    mapView.maxKm2 = MAX_KM2;
    mapView.observeResize();
    mapView.map.on('mouseup', () => $('btn-draw').classList.toggle('on', mapView!.isDrawing));
    mapView.map.on('mousedown', () => mapView!.isDrawing && loadAbort?.abort());
    (window as unknown as { __mapView?: MapView }).__mapView = mapView;
    return mapView;
  });
  return mapViewPromise;
}
let city: CityScene | null = null;
let performanceHudEnabled = false;
let performanceObserver: PerformanceObserver | null = null;
let performanceTimer = 0;
let performanceLongTasks: { startTime: number; duration: number }[] = [];
let longTaskObserverAvailable = false;

// Player customisation (Settings panel): which cast member
// the player is, plus clothing tints. Persisted in local
// storage and applied to the exploration before any walk
// starts; the panel's controls call the live setters.
const PLAYER_PREFS_KEY = 'player-customisation-v2';
interface PlayerPrefs { model: PlayerCharacter; top: string | null; trousers: string | null; }
const DEFAULT_PLAYER_PREFS: PlayerPrefs = { model: 'hoodie', top: null, trousers: null };
function loadPlayerPrefs(): PlayerPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) ?? 'null') as Partial<PlayerPrefs> | null;
    const saved = raw?.model;
    // A saved 'pradip' (removed model) is not in the cast, so it falls back to the default.
    if (raw && CHARACTER_MODELS.includes(saved as CharacterModel)) return { model: saved as PlayerCharacter, top: typeof raw.top === 'string' ? raw.top : null, trousers: typeof raw.trousers === 'string' ? raw.trousers : null };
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
let worldHashTracking = false;
let worldHashPosition = '';
let worldHashUpdatedAt = 0;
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
    ['btn-traffic','traffic'],['btn-sources','layers'],['btn-pixel','pixel','Pixel'],['btn-rain','rain','Rain'],['btn-sound','sound','Sound'],['btn-space','globe','Space'],
    ['btn-shot','camera','Photo'],['btn-glb','download','GLB'],['btn-play','play'],['bi-close','close'],
    ['place-submit','search'],['destination-clear','close'],['destination-go','navigation','Travel here'],['destination-focus','pin','View pin'],
    ['explore-restart','restart','Restart'],['explore-exit','close','Exit'],
    ['btn-draw','square'],['btn-locate','pin'],['btn-center','target'],['btn-clear','trash'],
    ['btn-offline','download'],['off-close','close'],['btn-back','map']
  ];
  controls.forEach(([id,name,label])=>controlIcon(id,name,label));
  const modes:Record<string,[IconName,string]>={walk:['walk','Walk'],helicopter:['helicopter','Helicopter'],jet:['jet','Jet'],race:['car','Road race'],tuktuk:['tuktuk','Tuk-tuk'],bike:['bike','Motorbike']};
  document.querySelectorAll<HTMLButtonElement>('[data-explore]').forEach(b=>{const [name,label]=modes[b.dataset.explore!];b.innerHTML=icon(name)+`<span>${label}</span>`;});
  const cameras:Record<string,IconName>={in:'plus',out:'minus',left:'rotateLeft',right:'rotateRight','drag-rotate':'rotateLeft',top:'topView',reset:'reset'};
  document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach(b=>{b.innerHTML=icon(cameras[b.dataset.cam!]);b.setAttribute('aria-label',b.title);});
  $('btn-gtraffic').textContent='Get live Google traffic';
  const mapTab=document.querySelector<HTMLButtonElement>('#tabs [data-tab="map"]');
  if(mapTab) mapTab.innerHTML=icon('map')+'<span>Map</span>';
  const cityTab=document.querySelector<HTMLButtonElement>('#tabs [data-tab="city"]');
  if(cityTab) cityTab.innerHTML=icon('building')+'<span>3D model</span>';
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
installFamousSearchStyles();
function showFamousPlaces() {
  const famous=famousMatches(placeQuery.value);
  if(!famous.length)return false;
  placeList.replaceChildren(famousPlacesHeader(),...famous.map(p=>famousPlaceRow(p,(f:FamousPlace)=>pinDestination({name:`${f.name} gate, ${f.detail}`,lat:f.lat,lon:f.lon}))));
  $('place-search-status').textContent='Famous places · tap to go to the gate';
  placePanel.hidden=false;
  return true;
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
placeQuery.addEventListener('focus',()=>{if(placeQuery.value.trim().length<2)showFamousPlaces();});
placeQuery.addEventListener('input',()=>{
  queryAbort?.abort();querySequence++;
  const q=placeQuery.value.trim().toLocaleLowerCase();
  if(q.length<2){showFamousPlaces();return;}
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
  const famous=famousMatches(q);
  if(famous.length)placeList.prepend(famousPlacesHeader(),...famous.map(p=>famousPlaceRow(p,(f:FamousPlace)=>pinDestination({name:`${f.name} gate, ${f.detail}`,lat:f.lat,lon:f.lon}))));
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
  $('destination-status').textContent='Pinned. Travel here flies above to this place while its streets load.';
  let marker:Element|null=document.getElementById('world-target');
  if(!marker){marker=document.createElementNS('http://www.w3.org/2000/svg','circle');marker.id='world-target';marker.setAttribute('r','3');document.querySelector('.world-minimap svg')!.append(marker);}
  const point=worldMapPoint(p.lon,p.lat);marker.setAttribute('cx',String(point[0]));marker.setAttribute('cy',String(point[1]));
  // A result click flies there when the streets are already loaded;
  // otherwise the pin waits for the card's travel buttons, as before.
  if(destinationLoaded(p)){city.flyTo(p.lon,p.lat);$('destination-status').textContent='Flying there…';}
}
function worldLocationLoaded(location: WorldLocation) {return [...worldAreas.values()].some(b=>location.lon>=b.west&&location.lon<=b.east&&location.lat>=b.south&&location.lat<=b.north);}
function destinationLoaded(p:Place) {return worldLocationLoaded(p);}
async function travelDestination(walk:boolean, target=destination, helicopter=false, aircraft=false) {
  const p=target,scene=city;if(!p||!scene||!worldStreamer)return;
  const token=++travelToken;travelFocus=p;scene.exploration.stop();
  const go=$<HTMLButtonElement>('destination-go'),view=$<HTMLButtonElement>('destination-focus');go.disabled=view.disabled=true;
  // Fly above to the destination while its streets stream in, instead
  // of hiding behind a loading screen and then starting walk back at
  // the old camera target. The streamer follows travelFocus, so the
  // destination loads during the flight; walk only starts on arrival.
  $('destination-status').textContent=`Flying above to ${p.name.split(',')[0]}… streets load on the way.`;
  worldStreamer.update(p.lon,p.lat);
  try {
    const flightMs=scene.flyTo(p.lon,p.lat);scene.setDestination(p.lon,p.lat,p.name.split(',')[0]);
    const flightEnd=performance.now()+flightMs;
    const deadline=performance.now()+45000;
    while(performance.now()<flightEnd||!destinationLoaded(p)) {
      if(token!==travelToken)return;
      if(!scene.flying&&performance.now()<flightEnd-250)throw new Error('Flight interrupted. The destination stays pinned; Travel here to try again.');
      if(performance.now()>deadline)throw new Error('Destination streets could not load. Check the connection and retry.');
      await new Promise(r=>setTimeout(r,150));
    }
    if(token!==travelToken)return;
    if((helicopter||aircraft)&&scene.worldData){scene.exploration.setHelicopterAirport(scene.worldCoordinate(p.lon,p.lat),MAHENDRANAGAR_AIRPORT.heading,scene.worldCoordinate(MAHENDRANAGAR_AIRPORT.runway.endpoints[0].lon,MAHENDRANAGAR_AIRPORT.runway.endpoints[0].lat).distanceTo(scene.worldCoordinate(MAHENDRANAGAR_AIRPORT.runway.endpoints[1].lon,MAHENDRANAGAR_AIRPORT.runway.endpoints[1].lat)),MAHENDRANAGAR_AIRPORT.runway.width);scene.exploration.start(helicopter?'helicopter':'jet',scene.worldData,scene.worldRoadPaths);scene.clearDestination();destination=null;$('destination-card').hidden=true;document.getElementById('world-target')?.remove();}
    else if(walk&&scene.worldData){const at=scene.worldCoordinate(p.lon,p.lat);scene.exploration.start('walk',scene.worldData,scene.worldRoadPaths,undefined,{x:at.x,z:at.z});}
    $('destination-status').textContent=helicopter?'Airport ready. Hold Lift + to take off.':aircraft?'Airstrip ready. G start engine, taxi to the runway centreline, rotate at Vr. The prop trainer is parked beside the jet.':walk?'Arrived near the pin. Explore the surrounding streets.':'Destination in view. Choose a travel mode to explore.';
  } catch(error) { if(token===travelToken)$('destination-status').textContent=(error as Error).message; }
  finally {if(token===travelToken){travelFocus=null;hideArenaLoad();go.disabled=view.disabled=false;}}
}
$('destination-go').addEventListener('click',()=>void travelDestination(true));
$('destination-focus').addEventListener('click',()=>void travelDestination(false));
$('destination-clear').addEventListener('click',()=>{travelToken++;travelFocus=null;destination=null;city?.cancelFlight();city?.clearDestination(); $('destination-card').hidden=true;document.getElementById('world-target')?.remove();});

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
  mv.setBBox(bboxAround(lon, lat, DEFAULT_AREA_HALF_M));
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

// Search: famous places first (click flies to that place's GATE), then
// debounced Nominatim results below them.
const input = $<HTMLInputElement>('search');
const results = $<HTMLUListElement>('search-results');
let searchTimer = 0;
let searchAbort: AbortController | null = null;
let places: Place[] = [];
function chooseFamous(p: FamousPlace) {
  results.hidden = true;
  input.value = p.name;
  void goTo(p.lat, p.lon, `${p.name} gate`);
}
function renderResults() {
  const famous = famousMatches(input.value);
  results.innerHTML = '';
  if (famous.length) {
    results.appendChild(famousPlacesHeader());
    for (const p of famous) results.appendChild(famousPlaceRow(p, chooseFamous));
  }
  for (const [i, p] of places.entries()) {
    const li = document.createElement('li');
    li.textContent = p.name;
    li.dataset.i = String(i);
    results.appendChild(li);
  }
  results.hidden = famous.length === 0 && places.length === 0;
}
input.addEventListener('focus', renderResults);
input.addEventListener('input', () => {
  clearTimeout(searchTimer);
  places = [];
  renderResults();
  const q = input.value.trim();
  if (q.length < 3) return;
  searchTimer = window.setTimeout(async () => {
    searchAbort?.abort();
    searchAbort = new AbortController();
    try {
      places = await searchPlaces(q, searchAbort.signal);
      renderResults();
    } catch {
      /* aborted or offline */
    }
  }, 450);
});
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const famous = famousMatches(input.value)[0];
    if (famous) chooseFamous(famous);
    else if (places[0]) choosePlace(places[0]);
  }
  if (e.key === 'Escape') results.hidden = true;
});
results.addEventListener('click', (e) => {
  const li = (e.target as HTMLElement).closest('li[data-i]');
  if (li) choosePlace(places[Number((li as HTMLElement).dataset.i)]);
});
function choosePlace(p: Place) {
  results.hidden = true;
  input.value = p.name.split(',')[0];
  void goTo(p.lat, p.lon, input.value);
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as HTMLElement).closest('.search')) results.hidden = true;
});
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
/** Eased percentage shown by the loader, so the bar glides instead of jumping. */
let arenaShown = 2;

/** UI ROUND (reload): hand the HTML first-paint boot screen over to the app.
 * Called once the app's CSS is live; fades the static screen out. */
function releaseBootLoader(handoff = false) {
  document.body.classList.add('app-ready');
  const boot = document.getElementById('boot-loader');
  if (!boot) return;
  if (handoff) { boot.remove(); return; } // the arena loader paints the same frame in its place
  boot.classList.add('leaving');
  setTimeout(() => boot.remove(), 400);
}

function showArenaLoad(name: string) {
  // Taking over from the boot screen: skip the entrance animation so the
  // hand-off is one continuous loader, not a second one starting over.
  // Same for a later stage replacing an earlier arena loader (world → start area).
  const continuing = !!document.getElementById('boot-loader') || !!arenaEl;
  hideArenaLoad();
  // A continuing loader keeps its bar position; it never jumps back to 2%.
  arenaShown = continuing ? Math.max(2, arenaShown) : 2;
  const el = document.createElement('div');
  el.className = continuing ? 'arena-load arena-continue' : 'arena-load';
  const scan = document.createElement('div');
  scan.className = 'arena-scan';
  const kicker = document.createElement('div');
  kicker.className = 'arena-kicker';
  // Letters rise one by one, so the entrance has its own rhythm.
  kicker.innerHTML = [...'KANCHANPUR WORLD']
    .map((ch, i) => `<span style="animation-delay:${i * 38}ms">${ch === ' ' ? '&nbsp;' : ch}</span>`)
    .join('');
  const title = document.createElement('div');
  title.className = 'arena-title';
  title.textContent = name;
  arenaStageEl = document.createElement('div');
  arenaStageEl.className = 'arena-stage';
  arenaStageEl.textContent = 'Loading arena data';
  const track = document.createElement('div');
  track.className = 'arena-track';
  arenaFillEl = document.createElement('div');
  arenaFillEl.className = 'arena-fill';
  track.append(arenaFillEl);
  arenaPctEl = document.createElement('div');
  arenaPctEl.className = 'arena-pct';
  arenaPctEl.textContent = `${Math.round(arenaShown)}%`;
  arenaFillEl.style.width = `${Math.round(arenaShown)}%`;
  el.append(scan, kicker, title, arenaStageEl, track, arenaPctEl);
  document.body.append(el);
  arenaEl = el;
  releaseBootLoader(true);
}

function arenaStage(f: number, label?: string) {
  if (!arenaEl) return;
  const target = Math.max(2, Math.min(100, Math.round(f * 100)));
  // Glide towards the target and never run backwards, so the bar feels
  // calm instead of snapping between steps.
  arenaShown = Math.max(arenaShown, arenaShown + (target - arenaShown) * 0.18);
  const pct = Math.max(2, Math.min(100, Math.round(arenaShown)));
  if (arenaFillEl) arenaFillEl.style.width = `${pct}%`;
  if (arenaPctEl) arenaPctEl.textContent = `${pct}%`;
  if (label && arenaStageEl) arenaStageEl.textContent = label;
}

function hideArenaLoad() {
  if (!arenaEl) return;
  const el = arenaEl;
  arenaEl = null;
  el.classList.add('leaving');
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
/** Real ground terrain (Copernicus GLO-30) converted by tools/terrain-tiles.mjs. */
const TERRAIN_BASE = new URL('terrain/kanchanpur/', APP_ROOT).href;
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
  // The demo bench uses the default map center directly so it does not
  // initialize MapLibre just to calculate a bounding box.
  if (source === 'demo' && !mapView && !BENCH) await ensureMapView();
  const b = snapshot?.bbox ?? mapView?.bbox ?? (source === 'demo'
    ? mapView?.bboxAroundCenter() ?? (BENCH ? bboxAround(DEFAULT_LOCATION.lon, DEFAULT_LOCATION.lat, 400) : null)
    : null);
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
      city.controls.mouseButtons.LEFT = dragRotate ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      city.setPerformanceMonitorEnabled(performanceHudEnabled);
      applyPlayerPrefs();
      wireGameSystemsToCity();
    }
    setLayout(layout);
    city.onFrame = updateHud;
    city.onPick = showBuildingInfo;
    city.onPlacePick = place => {
      const preview = $('map-preview');
      preview.hidden = !place;
      if (place) {
        $('map-preview-name').textContent = place.name;
        $('map-preview-kind').textContent = place.kind === 'road' ? 'Road · closer view' : 'Place · closer view';
      }
    };
    city.setColorMode(colorMode);
    city.setQuality(quality);
    // Bench: finish the first frame's GPU work (shader compiles) before
    // timing the build. Under CI's software GPU that compile blocks the
    // main thread for ~2.5 s, landing on whichever build step happens to
    // make the next GL call. It is not build work; it is reported
    // separately as gpuWarmupMs.
    const gpuWarmupMs = BENCH ? await gpuWarmup(city) : 0;
    const bench = BENCH ? startBench(city, gpuWarmupMs) : null;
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
    const sel = bboxAreaKm2(b) <= MAX_KM2 ? b : bboxAround((b.west + b.east) / 2, (b.south + b.north) / 2, DEFAULT_AREA_HALF_M);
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
/** Leave the 3D game world and use the site as a plain navigation map. */
function enterMapMode() {
  // Read the player spot before the 3D exploration stops and clears it.
  const player = city?.exploration.position;
  closeMenu();
  document.body.classList.remove('game-world');
  showMap();
  // Full map only: the 3D view and its game toolbar stay out of the way.
  setLayout('map');
  // The map was created while hidden, so its canvas may still be 0x0.
  void ensureMapView().then((mv) => {
    mv.resize();
    if (player) {
      const [lon, lat] = worldProjection.unproject(player.x, player.z);
      mv.flyTo(lon, lat, 'You are here', 16);
    }
    mv.map.triggerRepaint();
    const reveal = () => {
      document.getElementById('map-view')?.classList.remove('map-entering');
      document.getElementById('map-loading')?.remove();
    };
    if (mv.map.loaded()) reveal();
    else mv.map.once('idle', reveal);
  });
  if (city) city.gamePaused = true;
  // Fade the map in once its first tiles are on screen, with a small hint.
  const view = document.getElementById('map-view');
  view?.classList.add('map-entering');
  if (view && !document.getElementById('map-loading')) {
    const hint = document.createElement('div');
    hint.id = 'map-loading';
    hint.textContent = 'Loading map…';
    view.append(hint);
  }
  if (!document.getElementById('btn-to-game')) {
    const back = document.createElement('button');
    back.id = 'btn-to-game';
    back.className = 'ghost';
    back.textContent = 'Back to game';
    back.addEventListener('click', () => enterGameMode());
    document.getElementById('map-view')?.append(back);
  }
}

/** Return from the plain map to the 3D world without reloading. */
function enterGameMode() {
  document.getElementById('btn-to-game')?.remove();
  document.body.classList.add('game-world');
  showCity();
  const cityView = document.getElementById('city-view');
  if (cityView) {
    cityView.classList.add('city-entering');
    requestAnimationFrame(() => requestAnimationFrame(() => cityView.classList.remove('city-entering')));
  }
  syncPause();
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
$('map-preview-close').addEventListener('click', () => { $('map-preview').hidden = true; });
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
// (clear → cloudy → rain → heavy → thunderstorm → fog → wind →
// auto), smoothly. Round 81 adds the thunderstorm state.
let weatherPick = -1; // -1 = real-weather feed, 0..6 states, 7 = auto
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

// Count-up for the traffic readout: values glide to their new totals
// instead of snapping when the clock or the simulation changes density.
let trafficShown: number[] | null = null;
let trafficRaf = 0;

function showTrafficCounts(values: number[]) {
  const el = $('i-traffic');
  const paint = (v: number[]) => {
    el.textContent = `${fmt(v[0])} motorbikes · ${fmt(v[1])} cars/buses/trucks · ${fmt(v[2])} bicycles · ${fmt(v[3])} people · ~${fmt(v[4])}% of typical speed (simulated)`;
  };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const from = trafficShown;
  cancelAnimationFrame(trafficRaf);
  if (!from || reduced) {
    trafficShown = values;
    paint(values);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / 600);
    const e = 1 - Math.pow(1 - t, 3);
    trafficShown = from.map((f, i) => f + (values[i] - f) * e);
    paint(trafficShown);
    if (t < 1) trafficRaf = requestAnimationFrame(step);
  };
  trafficRaf = requestAnimationFrame(step);
}

function applyTime() {
  if (!city) return;
  const mins = Number(slider.value);
  city.setTime(currentDate(), mins / 60);
  const s = city.sunInfo!;
  $('t-clock').textContent = clockLabel(mins);
  $('t-sun').textContent = s.altitudeDeg > 0 ? `Sun ${fmt(s.altitudeDeg)}° · ${s.compass}` : s.night > 0.9 ? 'Night · lights on' : 'Sunrise / sunset';
  const ts = city.trafficStats;
  const bk = ts.byKind as Record<string, number>;
  showTrafficCounts([bk.moto ?? 0, (bk.car ?? 0) + (bk.bus ?? 0) + (bk.truck ?? 0), bk.bicycle ?? 0, ts.people, ts.flow * 100]);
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
      invOverlay.hidden = true;
      syncPause();
      loadSlot(slot);
    };
    const del = document.createElement('button');
    del.className = 'ghost'; del.textContent = 'Delete';
    del.onclick = () => { deleteSave(saveStorage, slot); renderPhase6Overlay(); };
    row.append(label, save, load, del);
    slots.appendChild(row);
  }
}
$('p6-close').addEventListener('click', () => { invOverlay.hidden = true; syncPause(); });
$('p6-new').addEventListener('click', () => {
  invOverlay.hidden = true;
  syncPause();
  openMenu('slots', 'new');
});
// R110: one inventory toggle for the key binding and the touch
// "Pack" button (wired via exploration.onInventoryRequest).
function toggleInventory() {
  if (menuState.screen !== 'none') return;
  if (!city || city.exploration.mode === 'map') return;
  invOverlay.hidden = !invOverlay.hidden;
  if (!invOverlay.hidden) { renderPhase6Overlay(); noteInventoryOpened(); }
  syncPause();
}
window.addEventListener('keydown', (e) => {
  if (e.code !== gameSettings.bindings.inventory || e.repeat) return;
  if (menuState.screen !== 'none') return;
  if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return;
  if (!city || city.exploration.mode === 'map') return;
  e.preventDefault();
  toggleInventory();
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
    if(crash&&!shownHelicopterCrash){shownHelicopterCrash=true;onCrashDetected(crash);}
    if(!crash)shownHelicopterCrash=false;
    renderDriveHud(city.exploration.mode);
    if (active) {
      $('explore-status').textContent = city.exploration.status;
      const mode = city.exploration.mode;
      const jetLabels: Record<string,string> = { KeyW:'Nose ↓',KeyS:'Nose ↑',KeyA:'Bank ←',KeyD:'Bank →',KeyQ:'Rudder ←',KeyE:'Rudder →',Space:'Brake',KeyR:'Level',ShiftLeft:'Thr +',KeyZ:'Thr −' };
      const heliLabels:Record<string,string>={KeyQ:'Yaw left',KeyE:'Yaw right',ArrowUp:'Lift up',ArrowDown:'Lower'};
      const heliIcons:Record<string,IconName>={KeyQ:'rotateLeft',KeyE:'rotateRight',ArrowUp:'arrowUp',ArrowDown:'arrowDown'};
      const defaultLabels: Record<string,string> = {KeyW:'↑',KeyS:'↓',KeyA:'←',KeyD:'→',KeyQ:'◀ Ind',KeyE:'Ind ▶',Space:'Brake'};
      document.querySelectorAll<HTMLButtonElement>('[data-hold]').forEach(b => {
        const code=b.dataset.hold!;
        // Jet: W/S are the stick now (same keys as ↑/↓), so the arrow pads
        // stay helicopter-only and Shift/Z pads carry the throttle.
        const jetOnly=['KeyR','ShiftLeft','KeyZ'].includes(code);
        const heliOnly=['ArrowUp','ArrowDown'].includes(code);
        b.hidden = jetOnly ? mode !== 'jet' : heliOnly ? true : code === 'Space' ? !['jet','race','drive'].includes(mode) : ['KeyQ','KeyE'].includes(code) && (mode==='race'||mode==='walk'); // R107 touch handbrake in drive
        if(mode==='walk')b.hidden=true;
        if(mode==='tuktuk'||mode==='bike')b.hidden=code!=='Space';
        if(mode==='helicopter')b.hidden=!['KeyQ','KeyE','ArrowUp','ArrowDown'].includes(code);
        const label=(mode==='jet'?jetLabels:mode==='helicopter'?heliLabels:defaultLabels)[code];
        if(label && b.dataset.controlLabel!==`${mode}:${label}`){b.dataset.controlLabel=`${mode}:${label}`;b.innerHTML=mode==='helicopter'?icon(heliIcons[code],16)+`<span>${label}</span>`:label;b.setAttribute('aria-label',label);}
      });
      // R108/R110: context tap buttons, labels per mode; the
      // deeper K/U/O/Rent/R buttons appear only when relevant.
      const tapBtns = touchActionButtons(mode, city.exploration.touchContext());
      document.querySelectorAll<HTMLButtonElement>('[data-tap]').forEach(b => {
        const spec = tapBtns.find(t => t.code === b.dataset.tap);
        b.hidden = !spec;
        // Key includes aria: R110 Errand keeps its label while its
        // aria flips take/cancel with the errand state.
        if (spec && b.dataset.controlLabel !== `${mode}:${spec.label}:${spec.aria}`) { b.dataset.controlLabel = `${mode}:${spec.label}:${spec.aria}`; b.textContent = spec.label; b.setAttribute('aria-label', spec.aria); }
      });
      $('explore-help').textContent = riding?'Drag the circle: forward accelerates, back brakes/reverses, sideways steers · Right-drag or Ctrl + left-drag to orbit the camera · Space brake · WASD also works · Scroll zooms camera · Exit to walk':mode === 'race' ? 'W / ↑ accelerate · S / ↓ brake/reverse · A/D steer · Right-drag or Ctrl + left-drag to orbit the camera · Space handbrake · Scroll zooms camera · Drive through gates in order · Esc exit' : mode === 'drive' ? 'W accelerate · S brake/reverse · A/D steer · Space handbrake · G engine · B gear selector P-R-N-D-M · [ ] manual shift · Q/E indicators · Y hazard · U trunk · J glovebox · K lock · L light bar (emergency) · C cockpit/chase camera · V switch seat · F get out · R repair (stopped) · T errand · I inventory/save · Drag to look around the interior' : mode === 'walk' ? 'Drag the circle to walk · Release to stop · Drag the scene to look · Scroll/pinch zooms (pace slows up close) · WASD also works · Shift run · C switch view · F get in a parked/stopped vehicle · K lock your vehicle · U trunk · O hire/buy at a workshop · E greet/interact · Hold E search · J buy/sell · P pick up/drop · Z throw · M give · R repair · T errand · I inventory/save' : mode === 'jet' ? 'G engine · W / ↑ nose down · S / ↓ pull up · A / ← D / → bank and turn (steer on the ground) · Shift throttle up · Z throttle down · Q/E rudder · Space brakes · L gear · B flaps · Hold R to level · C cockpit/chase/outside · F get out when stopped · Esc exit' : 'C camera (cockpit/passenger/outside) · Drag to look around · G engine start/stop · Lift first · W accelerate / S brake and reverse · A/D strafe · Q/E turn · ↑/↓ collective · Release to coast and descend gently · Shift boost · Land on open ground, F get out · Esc exit';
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
  gameTickAcc += Math.min(dt, 0.25);
  if (gameTickAcc >= 0.25) { const step = gameTickAcc; gameTickAcc = 0; gameSystemsTick(step); }
  if (playing && city && menuState.screen === 'none' && invOverlay.hidden) {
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
let shownHelicopterCrash=false;
async function startAirportHelicopter(){
  shownHelicopterCrash=false;
  const airport={name:MAHENDRANAGAR_AIRPORT.name,lon:MAHENDRANAGAR_AIRPORT.lon,lat:MAHENDRANAGAR_AIRPORT.lat};
  pinDestination(airport);await travelDestination(false,airport,true);
}
async function startAirportAircraft(){
  shownHelicopterCrash=false;
  const airport={name:MAHENDRANAGAR_AIRPORT.name,lon:MAHENDRANAGAR_AIRPORT.lon,lat:MAHENDRANAGAR_AIRPORT.lat};
  pinDestination(airport);await travelDestination(false,airport,false,true);
}
// ---------- 3D toolbar ----------

document.querySelectorAll<HTMLButtonElement>('[data-explore]').forEach(button => {
  button.addEventListener('click', () => {
    if (!city?.data) return;
    // Picking a mode is a clear intent to play: close any open menu first,
    // otherwise the menu keeps the game paused and the keys seem dead.
    userChoseMode = true;
    worldHashTracking = true;
    if (menuState.screen !== 'none') closeMenu();
    const mode = button.dataset.explore as 'walk' | 'helicopter' | 'jet' | 'race' | 'tuktuk' | 'bike';
    if (mode==='helicopter'&&city.exploration.mode==='helicopter')city.exploration.toggleHelicopterView();
    else if (mode==='jet'&&city.exploration.mode==='jet')city.exploration.toggleAircraftView();
    else if (city.exploration.mode === mode) city.exploration.exit();
    else if(mode==='helicopter')void startAirportHelicopter();
    else if(mode==='jet')void startAirportAircraft();
    else { city.exploration.start(mode, city.worldData ?? city.data, city.worldRoadPaths); $('building-info').hidden = true; }
  });
});
// Keep the toolbar readable: the six play modes and traffic stay out,
// the secondary tools move behind a More button (same elements, same handlers).
{
  const toolbar = document.querySelector('#city-view .toolbar');
  if (toolbar) {
    const more = document.createElement('button');
    more.id = 'btn-more';
    more.type = 'button';
    more.title = 'More tools';
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = '<span aria-hidden="true" style="font-size:18px;line-height:1">⋯</span><span>More</span>';
    const panel = document.createElement('div');
    panel.id = 'more-tools';
    panel.hidden = true;
    for (const id of ['btn-mono', 'btn-quality', 'btn-pixel', 'btn-rain', 'btn-sound', 'btn-space', 'btn-shot', 'btn-glb', 'btn-performance']) {
      const button = document.getElementById(id);
      if (button) panel.append(button);
    }
    toolbar.append(more);
    // Outside the scrolling toolbar, or its overflow clips the popover.
    document.getElementById('city-view')?.append(panel);
    more.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      more.setAttribute('aria-expanded', String(!panel.hidden));
      more.classList.toggle('on', !panel.hidden);
    });
  }
}
$('explore-exit').addEventListener('click', () => city?.exploration.exit());

// Merge integration: the Settings button opens the character picker
// dialog; the game menu's Settings + Character & Wardrobe screens stay
// reachable via the pause/main menu. Both write the same playerPrefs.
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
  playerPrefs.model = b.dataset.character as PlayerCharacter;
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
// R108: tap buttons fire on pointerdown (multi-touch friendly, no
// drag-look interference — buttons sit above canvas and capture).
document.querySelectorAll<HTMLButtonElement>('[data-tap]').forEach(button => {
  button.addEventListener('pointerdown', e => { e.preventDefault(); button.setPointerCapture(e.pointerId); button.classList.add('tap-pressed'); city?.exploration.tapAction(button.dataset.tap!); });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, () => button.classList.remove('tap-pressed'));
  button.addEventListener('click', e => { if (e.detail === 0) city?.exploration.tapAction(button.dataset.tap!); }); // keyboard activation
});

let lobbyEntry: { x: number; z: number; mode: string } | null = null;
/** Close play perimeter around the drop point (the visible Free Fire-style zone). */
const PLAY_ZONE_RADIUS = 1200;
let zoneGroundAt: ((x: number, z: number) => number | null) | undefined;
let borderResetAt = 0;

/**
 * Leaving the district is not allowed: a crash flash, then you are put back
 * at the drop point you entered from. Walking is already blocked by the
 * world boundary; this covers flight and any other way out.
 */
function borderGuard() {
  if (!lobbyEntry || !city || !worldDistrict || performance.now() < borderResetAt) return;
  const p = city.playerLocation;
  const here = city.exploration.position;
  const outsideDistrict = !!p && !districtContains(worldDistrict, p.lon, p.lat);
  const outsideZone = !!here && Math.hypot(here.x - lobbyEntry.x, here.z - lobbyEntry.z) > PLAY_ZONE_RADIUS;
  if (!outsideDistrict && !outsideZone) return;
  borderResetAt = performance.now() + 3500;
  const entry = lobbyEntry;
  showToast('You crossed the zone edge - crashed and returned to your drop point.');
  document.body.classList.add('border-crash');
  window.setTimeout(() => {
    document.body.classList.remove('border-crash');
    if (!city || !city.data) return;
    city.exploration.start('walk', city.worldData ?? city.data, city.worldRoadPaths, undefined, { x: entry.x, z: entry.z });
    if (entry.mode !== 'walk' && entry.mode !== 'helicopter' && entry.mode !== 'jet') {
      city.exploration.start(entry.mode as Parameters<CityScene['exploration']['start']>[0], city.worldData ?? city.data, city.worldRoadPaths);
    }
  }, 800);
}

function updateHud() {
  borderGuard();
  if (!city) return;
  const player = city.playerLocation;
  const location = travelFocus ?? player;
  if (worldHashTracking && player) writeWorldLocationHash(player);
  if(destination && player){const a=worldProjection.project([player.lon,player.lat]),b=worldProjection.project([destination.lon,destination.lat]);const metres=Math.hypot(a[0]-b[0],a[1]-b[1]);$('destination-distance').textContent=metres<1000?`${Math.round(metres)} m away · pinned destination`:`${(metres/1000).toFixed(1)} km away · pinned destination`;}
  if(worldStreamer && worldHashTracking && location && performance.now()-worldLastUpdate>500){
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

let dragRotate = false;
function writeWorldLocationHash(position: WorldLocation, force = false) {
  const hash = worldLocationHash(position);
  if (hash === worldHashPosition) return;
  const now = performance.now();
  if (!force && now - worldHashUpdatedAt < 250) return;
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  worldHashPosition = hash;
  worldHashUpdatedAt = now;
}

$<HTMLButtonElement>('btn-performance').addEventListener('click', () => setPerformanceHudEnabled(!performanceHudEnabled));

function setPerformanceHudEnabled(enabled: boolean) {
  if (performanceHudEnabled === enabled) return;
  performanceHudEnabled = enabled;
  const button = $<HTMLButtonElement>('btn-performance');
  button.classList.toggle('on', enabled);
  button.setAttribute('aria-expanded', String(enabled));
  $('performance-panel').hidden = !enabled;
  city?.setPerformanceMonitorEnabled(enabled);

  if (!enabled) {
    window.clearInterval(performanceTimer);
    performanceObserver?.disconnect();
    performanceObserver = null;
    performanceLongTasks = [];
    longTaskObserverAvailable = false;
    return;
  }

  performanceLongTasks = [];
  longTaskObserverAvailable = typeof PerformanceObserver !== 'undefined'
    && PerformanceObserver.supportedEntryTypes.includes('longtask');
  if (longTaskObserverAvailable) {
    try {
      performanceObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) performanceLongTasks.push({ startTime: entry.startTime, duration: entry.duration });
      });
      performanceObserver.observe({ type: 'longtask', buffered: false });
    } catch (error) {
      console.warn('Performance HUD long-task observer unavailable', error);
      performanceObserver = null;
      longTaskObserverAvailable = false;
    }
  }

  renderPerformanceHud();
  performanceTimer = window.setInterval(renderPerformanceHud, 500);
}

function renderPerformanceHud() {
  if (!performanceHudEnabled) return;
  const fps = city?.fps ?? 0;
  $('perf-fps').textContent = fps > 0 ? `${fps.toFixed(1)} FPS` : 'Warming up…';
  $('perf-frame-time').textContent = fps > 0 ? `${(1000 / fps).toFixed(1)} ms` : '—';

  const cutoff = performance.now() - 10_000;
  performanceLongTasks = performanceLongTasks.filter((task) => task.startTime >= cutoff);
  const maxLongTask = Math.max(0, ...performanceLongTasks.map((task) => task.duration));
  $('perf-long-tasks').textContent = longTaskObserverAvailable
    ? `${performanceLongTasks.length} in 10 s${maxLongTask ? ` · max ${maxLongTask.toFixed(0)} ms` : ''}`
    : 'Unavailable';

  const stats = city?.performanceStats;
  $('perf-renderer').textContent = stats
    ? `${fmt(stats.calls)} calls · ${fmt(stats.triangles)} triangles`
    : 'Unavailable';
  $('perf-resources').textContent = stats
    ? `${fmt(stats.geometries)} geometries · ${fmt(stats.textures)} textures`
    : 'Unavailable';

  const usedHeapBytes = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  $('perf-memory').textContent = typeof usedHeapBytes === 'number'
    ? `${(usedHeapBytes / (1024 * 1024)).toFixed(1)} MB JS heap estimate`
    : 'Unavailable in this browser';
}
document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) =>
  btn.addEventListener('click', () => {
    if (!city) return;
    const a = btn.dataset.cam;
    city.exploration.stop();
    if (a === 'drag-rotate') {
      dragRotate = !dragRotate;
      city.controls.mouseButtons.LEFT = dragRotate ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      btn.setAttribute('aria-pressed', String(dragRotate));
      btn.title = dragRotate ? 'Drag to rotate (on)' : 'Drag to rotate';
      btn.setAttribute('aria-label', btn.title);
    }
    else if (a === 'in') city.zoom(0.75);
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
    return v && MODES.includes(v) ? v : 'real';
  } catch {
    return 'real';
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
// Round 80: volume sliders live in the game menu Settings screen.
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


// ---------- Round 80: complete game systems (menus/settings/
// character/map/missions/events/progression/game-over) ----------
// Pure rules live in scene/gameSystems.ts; this block is DOM +
// wiring only. Existing systems are reused: 3 save slots,
// inventory overlay, errands, wanted, quality/colour presets,
// compass/navigation, location pin, weather/time controls.
// Menus pause the simulation (CityScene.gamePaused -> dt=0 for
// clock/NPC/traffic/weather; rendering continues behind the
// menu). Hidden entirely in bench mode (no draw-call change:
// all HUD is DOM/canvas).
const SETTINGS_KEY = 'kanchanpur-settings-v1';
const GAME_STATE_KEY = 'kanchanpur-game-v1';
function loadGameSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return sanitizeSettings(JSON.parse(raw));
  } catch { /* fall through to legacy migration */ }
  let legacyVolume: number | null = null;
  try {
    const v = JSON.parse(localStorage.getItem(SOUND_KEY) ?? 'null') as { volume?: unknown } | null;
    if (v && typeof v.volume === 'number') legacyVolume = v.volume;
  } catch { /* ignore */ }
  return migrateLegacySettings({
    quality: (() => { try { return localStorage.getItem(QUALITY_KEY); } catch { return null; } })(),
    colorMode: (() => { try { return localStorage.getItem(COLOR_KEY); } catch { return null; } })(),
    soundVolume: legacyVolume,
  });
}
let gameSettings: GameSettings = loadGameSettings();
function saveGameSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(gameSettings)); } catch { /* ignore */ }
}
function loadGameState(): GameSaveState {
  try {
    const raw = localStorage.getItem(GAME_STATE_KEY);
    if (raw) return restoreGameState(JSON.parse(raw));
  } catch { /* fresh below */ }
  const g = freshGameState();
  // Migrate the pre-R80 character prefs (model + tints) once.
  const byModel: Partial<Record<CharacterModel, NepaliArchetypeId>> = {
    hoodie: 'hoodieYouth', casual: 'studentBoy', businessman: 'shopkeeper',
    farmer: 'elderTopi', worker: 'worker', adventurer: 'worker',
    'woman-casual': 'kurtaWoman', 'woman-dress': 'kurtaWoman', anne: 'kurtaWoman',
  };
  g.character.archetype = byModel[playerPrefs.model] ?? 'hoodieYouth';
  g.character.top = playerPrefs.top;
  g.character.trousers = playerPrefs.trousers;
  return g;
}
let gameState: GameSaveState = loadGameState();
function saveGameState() {
  try { localStorage.setItem(GAME_STATE_KEY, JSON.stringify(gameState)); } catch { /* ignore */ }
}
let menuState: MenuState = { screen: 'none', returnTo: 'none', slotMode: 'load' };
let hasStarted = false;
/** Set when a play mode is picked before the welcome menu opens. */
let userChoseMode = false;
let characterForNewGame = false;
let newGameSlot: number | null = null;
let confirmSlot: number | null = null;
let remapCapture: InputAction | null = null;
let mapOpenedFlag = false;
let inventoryOpenedFlag = false;
let activeEvent: WorldEvent | null = null;
let eventTimerS = 75;
let eventSeed = 1;
let gameTickAcc = 0;
let lastPlayerPos: { x: number; z: number } | null = null;
let lastWallet: number | null = null;
let driveDistAcc = 0;
let toastTimer = 0;

const menuOverlay = document.createElement('div');
menuOverlay.id = 'game-menu';
menuOverlay.hidden = true;
menuOverlay.addEventListener('pointermove', (e) => {
  const r = menuOverlay.getBoundingClientRect();
  menuOverlay.style.setProperty('--mx', `${e.clientX - r.left}px`);
  menuOverlay.style.setProperty('--my', `${e.clientY - r.top}px`);
});
document.body.appendChild(menuOverlay);
const hudEl = document.createElement('div');
hudEl.id = 'game-hud';
hudEl.innerHTML = `
  <div id="hud-objective" class="card" hidden></div>
  <div id="hud-event" class="card" hidden></div>
  <div id="hud-toast" class="card" hidden role="status"></div>
  <div id="hud-level" class="card" hidden></div>
  <div id="hud-minimap" class="card" hidden>
    <canvas id="minimap-canvas" width="150" height="150" aria-label="Local minimap"></canvas>
    <button id="minimap-toggle" class="ghost" title="Toggle rotating / north-up minimap">North-up</button>
  </div>`;
document.body.appendChild(hudEl);
if (BENCH) hudEl.style.display = 'none';

// UI ROUND (in-vehicle HUD): one steady speed read-out for the ground
// vehicles (race car, driven cars, tuk-tuk, motorbike) instead of a
// km/h number buried in the long status line. Lives in #city-view so
// the per-mode CSS (#city-view[data-player-mode]) places it.
const driveHudEl = document.createElement('div');
driveHudEl.id = 'drive-hud';
driveHudEl.className = 'drive-hud';
driveHudEl.hidden = true;
driveHudEl.setAttribute('aria-live', 'off');
driveHudEl.innerHTML = `
  <div class="drive-hud-speed"><b id="drive-hud-kmh">0</b><small>km/h</small></div>
  <div class="drive-hud-side"><span id="drive-hud-gear" class="drive-hud-gear" hidden></span><span id="drive-hud-kind" class="drive-hud-kind"></span><span id="drive-hud-note" class="drive-hud-note"></span></div>`;
$('city-view').appendChild(driveHudEl);
let driveHudKey = '';
function renderDriveHud(mode: string) {
  const hud = ['race', 'drive', 'tuktuk', 'bike'].includes(mode) ? city?.exploration.driveHud ?? null : null;
  const key = hud ? `${hud.kind}|${hud.speedKmh}|${hud.gear}|${hud.reverse}|${hud.note}` : '';
  if (key === driveHudKey) return;
  driveHudKey = key;
  driveHudEl.hidden = !hud;
  if (!hud) return;
  $('drive-hud-kmh').textContent = String(hud.speedKmh);
  const gear = hud.reverse && !hud.gear ? 'R' : hud.gear;
  $('drive-hud-gear').hidden = !gear;
  $('drive-hud-gear').textContent = gear ?? '';
  $('drive-hud-kind').textContent = hud.kind;
  $('drive-hud-note').textContent = hud.note;
  driveHudEl.classList.toggle('reverse', hud.reverse);
}

let toastHideTimer = 0;

function showToast(text: string, seconds = 5) {
  if (BENCH) return;
  const el = $('hud-toast');
  el.textContent = text;
  el.hidden = false;
  el.classList.remove('toast-out', 'toast-in');
  void el.offsetWidth; // restart the entrance animation
  el.classList.add('toast-in');
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('toast-in');
    el.classList.add('toast-out');
    toastHideTimer = window.setTimeout(() => {
      el.hidden = true;
      el.classList.remove('toast-out');
    }, 240);
  }, seconds * 1000);
}

function applyCharacterToWorld() {
  const c = gameState.character;
  playerPrefs.model = ARCHETYPE_MODEL[c.archetype];
  playerPrefs.top = c.top;
  playerPrefs.trousers = c.trousers;
  savePlayerPrefs();
  if (!city) return;
  city.exploration.setPlayerArchetype(c.archetype, ARCHETYPE_MODEL[c.archetype]);
  city.exploration.setPlayerTint('top', c.top);
  city.exploration.setPlayerTint('trousers', c.trousers);
}

function applyGameSettings() {
  if (BENCH) return; // bench measures the pristine default scene
  const s = gameSettings;
  // ?quality= / ?style= URL overrides still win for the session.
  quality = (/[?&]quality=(auto|high|ultra|medium|low)\b/.exec(location.search)?.[1] as QualityMode | undefined) ?? s.quality;
  colorMode = (/[?&]style=(mono|color|real)\b/.exec(location.search)?.[1] as ColorMode | undefined) ?? s.colorMode;
  try {
    localStorage.setItem(QUALITY_KEY, quality);
    localStorage.setItem(COLOR_KEY, colorMode);
  } catch { /* ignore */ }
  applyQuality();
  applyColorMode();
  // Audio: master × channel; defaults (master 1, channels = the
  // legacy volume) leave ambient/effects levels unchanged.
  ambientAudio.setVolume(s.muted ? 0 : s.masterVolume * s.ambientVolume);
  ambientAudio.setMuted(s.muted);
  worldAudio.setVolume(s.muted ? 0 : s.masterVolume * s.effectsVolume);
  document.body.classList.toggle('hud-hidden', !s.hudVisible);
  document.documentElement.style.setProperty('--prompt-scale', String(s.promptScale));
  const toggle = document.getElementById('minimap-toggle');
  if (toggle) toggle.textContent = s.minimapRotating ? 'Rotating' : 'North-up';
  if (city) {
    city.setRenderScale(s.renderScale);
    city.setShadowsEnabled(s.shadows);
    const ex = city.exploration;
    ex.lookSensitivity = s.cameraSensitivity;
    ex.invertY = s.invertY;
    ex.baseFov = s.fov;
    ex.keyRemap = exploreKeyRemap(s);
    ex.swimSpeedScale = swimPaceFactor(gameState.progression.skills.swimming);
  }
  saveGameSettings();
}

function syncPause() {
  const paused = worldPausedFor(menuState) || !invOverlay.hidden;
  if (city) {
    city.gamePaused = paused;
    city.exploration.uiPaused = paused;
  }
}

function missionPlaces(): MissionPlace[] {
  const data = city?.worldData;
  if (!data) return [];
  return data.pois
    .filter((p) => p.name && p.name.trim().length >= 2)
    .map((p) => {
      const [x, z] = worldProjection.project(p.pos);
      return { name: p.name, kind: classifyLifePlace(p.kind, p.name), x, z };
    });
}

function observation(): Observation {
  const ex = city?.exploration;
  const pos = ex?.position;
  return {
    mode: ex?.mode ?? 'map',
    x: pos?.x ?? 0, z: pos?.z ?? 0, altitude: pos?.y ?? 0,
    errandsDone: ex?.stats.errandsDone ?? 0,
    repairs: ex?.stats.repairs ?? 0,
    given: ex?.loot.stats.given ?? 0,
    traded: (ex?.loot.stats.bought ?? 0) + (ex?.loot.stats.sold ?? 0),
    ownership: ex?.debugVehicleSystems().ownership ?? 'none',
    swimming: ex?.isSwimming ?? false,
    distanceM: gameState.stats.distanceM,
    mapOpened: mapOpenedFlag,
    inventoryOpened: inventoryOpenedFlag,
  };
}

function awardXp(xp: number, skill?: SkillId, skillXp = 0) {
  const before = levelForXp(gameState.progression.xp);
  gameState.progression.xp += xp;
  if (skill && skillXp) gameState.progression.skills[skill] += skillXp;
  const after = levelForXp(gameState.progression.xp);
  if (after > before) {
    showToast(`Level ${after} — ${titleForLevel(after)}. Unlocked: ${unlocksForLevel(after).join(', ')}.`, 7);
  }
  if (city) city.exploration.swimSpeedScale = swimPaceFactor(gameState.progression.skills.swimming);
}

function trackedMission(): { def: MissionDef; state: MissionState } | null {
  const id = gameState.trackedMissionId;
  if (!id) return null;
  const def = missionDef(id);
  const state = gameState.missions.find((m) => m.defId === id);
  return def && state && state.state === 'active' ? { def, state } : null;
}

function acceptAndTrack(defId: string): boolean {
  const level = levelForXp(gameState.progression.xp);
  const result = acceptMission(gameState.missions, defId, level, missionPlaces(), observation());
  if (!result.ok) { showToast(result.reason ?? 'Cannot accept that mission.'); return false; }
  gameState.trackedMissionId = defId;
  const def = missionDef(defId)!;
  const state = gameState.missions.find((m) => m.defId === defId)!;
  showToast(`Mission: ${def.title} — ${objectiveText(def, state)}`, 6);
  if (state.targetX !== null && state.targetZ !== null) {
    gameState.waypoint = { x: state.targetX, z: state.targetZ, name: state.targetName ?? def.title };
  }
  saveGameState();
  return true;
}

function advanceTutorial() {
  const next = MISSION_DEFS
    .filter((d) => d.tutorial)
    .sort((a, b) => (a.tutorialStep ?? 0) - (b.tutorialStep ?? 0))
    .find((d) => gameState.missions.find((m) => m.defId === d.id)?.state === 'available');
  if (next) acceptAndTrack(next.id);
}

function completeActiveMissions() {
  const obs = observation();
  for (const m of gameState.missions) {
    if (m.state !== 'active') continue;
    const reward = completeMission(m, obs, gameState.progression);
    if (!reward) continue;
    const def = missionDef(m.defId)!;
    gameState.stats.missionsDone++;
    if (reward.rs > 0 && city) {
      city.exploration.interiorStore.wallet = Math.min(1e9, city.exploration.interiorStore.wallet + reward.rs);
      gameState.stats.moneyEarned += reward.rs;
    }
    awardXp(reward.xp, reward.skill, reward.skillXp);
    showToast(`Mission complete: ${def.title}${reward.rs ? ` · +Rs ${reward.rs}` : ''} · +${reward.xp} XP`, 6);
    if (gameState.trackedMissionId === m.defId) gameState.trackedMissionId = null;
    saveGameState();
    if (def.tutorial) advanceTutorial();
  }
}

function advanceClock(hours: number) {
  slider.value = String((Number(slider.value) + Math.round(hours * 60)) % 1440);
  applyTime();
}

function applyRecovery(kind: RecoveryKind, placeName: string | null, vehicleX: number, vehicleZ: number, feeAlreadyPaid = 0) {
  if (!city) return;
  const wallet = city.exploration.interiorStore.wallet;
  const recovery = recoveryFor(kind, wallet, feeAlreadyPaid);
  const fee = kind === 'arrest' ? 0 : recovery.fee; // arrest fine already paid in explore
  if (fee > 0) city.exploration.interiorStore.wallet -= fee;
  advanceClock(recovery.hoursAdvance);
  gameState.stats.recoveries++;
  gameState.waypoint = { x: vehicleX, z: vehicleZ, name: 'Your vehicle' };
  saveGameState();
  showToast(`${recovery.headline}${placeName ? ` (${placeName})` : ''}${fee ? ` · fee Rs ${fee}` : ''} · ${recovery.hoursAdvance} h pass. Waypoint marks your vehicle.`, 8);
}

function nearestPlace(kind: string): MissionPlace | null {
  const pos = city?.exploration.position;
  return pickMissionTarget(missionPlaces(), kind, { x: pos?.x ?? 0, z: pos?.z ?? 0 });
}

let crashRecoveryShown = false;
function onCrashDetected(reason: string) {
  if (crashRecoveryShown || BENCH) return;
  crashRecoveryShown = true;
  const pos = city?.exploration.position;
  const hospital = nearestPlace('hospital');
  const wallet = city?.exploration.interiorStore.wallet ?? 0;
  const recovery = recoveryFor(city?.exploration.aircraftCrash ? 'hard-landing' : 'crash', wallet);
  menuState = { screen: 'recovery', returnTo: 'none', slotMode: menuState.slotMode };
  menuOverlay.dataset.crashReason = reason;
  menuOverlay.dataset.crashX = String(pos?.x ?? 0);
  menuOverlay.dataset.crashZ = String(pos?.z ?? 0);
  menuOverlay.dataset.hospitalName = hospital?.name ?? '';
  menuOverlay.dataset.hospitalX = String(hospital?.x ?? (pos?.x ?? 0) + 14);
  menuOverlay.dataset.hospitalZ = String(hospital?.z ?? (pos?.z ?? 0) + 14);
  menuOverlay.dataset.fee = String(recovery.fee);
  renderMenu();
}

function noteInventoryOpened() { inventoryOpenedFlag = true; }

// ---------- Menu rendering ----------
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const menuBtn = (act: string, label: string, extra = '') =>
  `<button class="ghost menu-btn" data-act="${act}" ${extra}>${label}</button>`;

function latestSlot(): number | null {
  let best: number | null = null;
  let bestAt = -1;
  for (const slot of SAVE_SLOTS) {
    const save = readSave(saveStorage, slot);
    if (save && save.savedAt > bestAt) { bestAt = save.savedAt; best = slot; }
  }
  return best;
}

function renderMenu() {
  const screen = menuState.screen;
  menuOverlay.hidden = screen === 'none' || BENCH;
  syncPause();
  if (screen === 'none' || BENCH) return;
  const level = levelForXp(gameState.progression.xp);
  const name = characterLabel(gameState.character);
  let title = 'Kanchanpur World';
  let body = '';
  if (screen === 'main') {
    const slot = latestSlot();
    body = `
      <p class="menu-sub">Real Mahendranagar, Kanchanpur — built with Three.js from map data. Walk, drive, swim, fly.</p>
      <p class="menu-sub">${esc(name)} · Level ${level} · ${titleForLevel(level)}</p>
      ${menuBtn('game-mode', 'Game mode · walk, drive, fly')}
      ${menuBtn('map-mode', 'Map mode · open the district map')}
      ${menuBtn('continue', hasStarted ? 'Continue' : slot ? `Continue (${esc(slotSummary(saveStorage, slot))})` : 'Start exploring')}
      ${menuBtn('new-game', 'New Game')}
      ${menuBtn('load', 'Load Game')}
      ${menuBtn('character', 'Character & Wardrobe')}
      ${menuBtn('settings', 'Settings')}
      ${menuBtn('help', 'How to Play')}
      ${menuBtn('credits', 'Credits & About')}`;
  } else if (screen === 'pause') {
    title = 'Paused';
    body = `
      <p class="menu-sub">${esc(name)} · Level ${level} · Rs ${city?.exploration.interiorStore.wallet ?? 0}</p>
      ${menuBtn('resume', 'Resume')}
      ${menuBtn('map-mode', 'Map mode')}
      ${menuBtn('save', 'Save Game')}
      ${menuBtn('load', 'Load Game')}
      ${menuBtn('map', `Map (${keyLabel(gameSettings.bindings.map)})`)}
      ${menuBtn('missions', `Missions (${keyLabel(gameSettings.bindings.missions)})`)}
      ${menuBtn('character', 'Character & Wardrobe')}
      ${menuBtn('settings', 'Settings')}
      ${menuBtn('help', 'How to Play')}
      ${menuBtn('quit-main', 'Quit to Main Menu')}`;
  } else if (screen === 'slots') {
    title = menuState.slotMode === 'save' ? 'Save Game' : menuState.slotMode === 'new' ? 'New Game — choose a slot' : 'Load Game';
    body = `<p class="menu-sub">${menuState.slotMode === 'new'
      ? 'Starting fresh resets wallet, vehicle, errands and progression in the chosen slot.'
      : 'Three slots, stored in this browser.'}</p>` + SAVE_SLOTS.map((slot) => {
      const summary = slotSummary(saveStorage, slot);
      const occupied = !!readSave(saveStorage, slot);
      const confirming = confirmSlot === slot;
      const label = confirming
        ? `Overwrite ${summary}? Click again to confirm`
        : menuState.slotMode === 'save' ? `Save to ${summary}`
          : menuState.slotMode === 'new' ? `New game in ${summary}` : summary;
      const disabled = menuState.slotMode === 'load' && !occupied ? 'disabled' : '';
      return menuBtn(`slot-${slot}`, esc(label), disabled)
        + (occupied && menuState.slotMode !== 'new' ? menuBtn(`slot-delete-${slot}`, `Delete slot ${slot}`) : '');
    }).join('') + menuBtn('back', 'Back');
  } else if (screen === 'settings') {
    title = 'Settings';
    const s = gameSettings;
    const sel = (key: string, value: string, options: [string, string][]) =>
      `<select data-setting="${key}">${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const range = (key: string, value: number, min: number, max: number, step: number) =>
      `<input type="range" data-setting="${key}" min="${min}" max="${max}" step="${step}" value="${value}">`;
    const check = (key: string, value: boolean) =>
      `<input type="checkbox" data-setting="${key}" ${value ? 'checked' : ''}>`;
    const row = (label: string, control: string) =>
      `<label class="setting-row"><span>${label}</span>${control}</label>`;
    body = `
      <h3>Graphics</h3>
      ${row('Quality preset', sel('quality', s.quality, [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['auto', 'Auto']]))}
      ${row('Colour mode', sel('colorMode', s.colorMode, [['color', 'Colour'], ['mono', 'Monochrome'], ['real', 'Realistic']]))}
      ${row(`Field of view (${Math.round(s.fov)}°)`, range('fov', s.fov, 45, 90, 1))}
      ${row(`Render scale (${s.renderScale.toFixed(2)}×)`, range('renderScale', s.renderScale, 0.5, 1.5, 0.05))}
      ${row('Shadows', check('shadows', s.shadows))}
      <h3>Audio</h3>
      ${row('Master volume', range('masterVolume', s.masterVolume, 0, 1, 0.01))}
      ${row('Effects volume', range('effectsVolume', s.effectsVolume, 0, 1, 0.01))}
      ${row('Ambient volume', range('ambientVolume', s.ambientVolume, 0, 1, 0.01))}
      ${row('Mute all', check('muted', s.muted))}
      <p class="menu-sub">Sound starts from the toolbar sound button (browser rule). There is no music system, so no music slider is shown.</p>
      <h3>Gameplay</h3>
      ${row(`Camera sensitivity (${s.cameraSensitivity.toFixed(2)}×)`, range('cameraSensitivity', s.cameraSensitivity, 0.3, 2.5, 0.05))}
      ${row('Invert Y look', check('invertY', s.invertY))}
      ${row('Show HUD', check('hudVisible', s.hudVisible))}
      ${row(`Prompt text size (${s.promptScale.toFixed(2)}×)`, range('promptScale', s.promptScale, 0.8, 1.6, 0.05))}
      ${row('Rotating minimap', check('minimapRotating', s.minimapRotating))}
      <h3>Controls — click a key, then press the new key</h3>
      ${INPUT_ACTIONS.map(({ id, label }) => row(label,
        `<button class="ghost key-btn" data-remap="${id}">${remapCapture === id ? 'Press a key…' : keyLabel(s.bindings[id])}</button>`)).join('')}
      <p class="menu-sub" id="remap-note"></p>
      ${menuBtn('reset-bindings', 'Reset controls to defaults')}
      ${menuBtn('back', 'Back')}`;
  } else if (screen === 'character') {
    title = characterForNewGame ? 'Create your character' : 'Character & Wardrobe';
    const c = gameState.character;
    const arch = NEPALI_CAST.find((a) => a.id === c.archetype)!;
    body = `
      <p class="menu-sub">Choose who you are in Mahendranagar. Change anytime here at the wardrobe. No identity documents are invented — your name is your own.</p>
      <label class="setting-row"><span>Name</span><input id="char-name" type="text" maxlength="24" value="${esc(c.name)}" placeholder="${esc(arch.label)}"></label>
      <div class="char-grid">${NEPALI_CAST.map((a) =>
        `<button class="ghost char-btn ${a.id === c.archetype ? 'on' : ''}" data-archetype="${a.id}" aria-pressed="${a.id === c.archetype}">${esc(a.label)}</button>`).join('')}
      </div>
      <h3>Clothing colours</h3>
      <div class="swatch-row"><span>Top</span>${arch.tops.map((t) =>
        `<button class="swatch ${c.top === t ? 'on' : ''}" data-top="${t}" style="background:${t}" aria-label="Top colour ${t}"></button>`).join('')}
        <input type="color" id="char-top" value="${c.top ?? arch.tops[0]}">
        <button class="ghost" data-top="">Default</button></div>
      <div class="swatch-row"><span>Trousers</span>${arch.bottoms.map((t) =>
        `<button class="swatch ${c.trousers === t ? 'on' : ''}" data-trousers="${t}" style="background:${t}" aria-label="Trousers colour ${t}"></button>`).join('')}
        <input type="color" id="char-trousers" value="${c.trousers ?? arch.bottoms[0]}">
        <button class="ghost" data-trousers="">Default</button></div>
      <p class="menu-sub">Switch to third person with the camera key (${keyLabel(gameSettings.bindings.camera)}) to see your character.</p>
      ${menuBtn('back', characterForNewGame ? 'Start exploring' : 'Back')}`;
  } else if (screen === 'missions') {
    title = 'Missions';
    const xp = gameState.progression.xp;
    const nextXp = xpForLevel(level + 1);
    const stats = gameState.stats;
    body = `
      <p class="menu-sub">${esc(name)} · Level ${level} (${titleForLevel(level)}) · ${xp} XP${level < 50 ? ` · next level at ${nextXp}` : ''}</p>
      <p class="menu-sub">Skills: ${SKILLS.map((sk) => `${sk.label} ${skillLevel(gameState.progression.skills[sk.id])}`).join(' · ')}</p>
      <p class="menu-sub">Unlocked: ${unlocksForLevel(level).join(', ')}. Free roam (vehicles, helicopter, aircraft) is never locked.</p>
      <p class="menu-sub">Stats: ${(stats.distanceM / 1000).toFixed(1)} km travelled · ${stats.missionsDone} missions · Rs ${Math.round(stats.moneyEarned)} earned · ${Math.floor(stats.timePlayedS / 60)} min played · ${stats.recoveries} recoveries</p>
      ${MISSION_DEFS.map((def) => {
        const m = gameState.missions.find((x) => x.defId === def.id)!;
        const locked = level < def.requiresLevel;
        const tracked = gameState.trackedMissionId === def.id && m.state === 'active';
        const status = m.state === 'active' ? (tracked ? 'Tracked' : 'Active')
          : m.state === 'done' ? 'Done' : m.state === 'failed' ? 'Failed — can retry'
            : locked ? `Level ${def.requiresLevel}` : 'Available';
        const buttons = m.state === 'active'
          ? `${tracked ? '' : menuBtn(`mission-track-${def.id}`, 'Track')}${menuBtn(`mission-abandon-${def.id}`, 'Abandon')}`
          : m.state === 'done' ? '' : menuBtn(`mission-accept-${def.id}`, m.completions ? 'Do again' : 'Accept', locked ? 'disabled' : '');
        return `<div class="mission-row"><div><b>${esc(def.title)}</b> <span class="menu-sub">${status}${m.completions ? ` · done ×${m.completions}` : ''}</span><br>
          <span class="menu-sub">${esc(objectiveText(def, m))} · Reward ${def.rewardRs ? `Rs ${def.rewardRs} + ` : ''}${def.rewardXp} XP${def.timeLimitS ? ` · ${Math.round(def.timeLimitS / 60)} min limit` : ''}${m.timeLeftS !== null && m.state === 'active' ? ` · ${Math.ceil(m.timeLeftS / 60)} min left` : ''}</span></div>
          <div class="mission-btns">${buttons}</div></div>`;
      }).join('')}
      ${menuBtn('back', 'Back')}`;
  } else if (screen === 'map') {
    title = 'Map — Mahendranagar';
    body = `
      <canvas id="fullmap-canvas" width="720" height="520" aria-label="Full-screen map of loaded Mahendranagar streets"></canvas>
      <p class="menu-sub" id="fullmap-note">Drag to pan · scroll or buttons to zoom · click to set a waypoint. Roads and named places are from the loaded map data; streets load as you travel.</p>
      <div class="map-btns">${menuBtn('map-zoom-in', 'Zoom in')}${menuBtn('map-zoom-out', 'Zoom out')}${menuBtn('map-centre', 'Centre on me')}${menuBtn('map-clear-waypoint', 'Clear waypoint')}${menuBtn('back', 'Back')}</div>`;
  } else if (screen === 'help') {
    title = 'How to Play';
    const b = gameSettings.bindings;
    body = `
      <p class="menu-sub">Explore real Mahendranagar on foot, by vehicle, helicopter or aircraft. Earn rupees with errands and missions, help neighbours, and mind the police if you drive recklessly — nobody is ever harmed.</p>
      <ul class="help-list">
        <li><b>${keyLabel(b.forward)}/${keyLabel(b.left)}/${keyLabel(b.back)}/${keyLabel(b.right)}</b> move · Shift run · Space jump / climb low walls</li>
        <li>Drag or click to look · scroll zooms · <b>${keyLabel(b.camera)}</b> camera view</li>
        <li><b>${keyLabel(b.interact)}</b> greet / interact (hold to search containers)</li>
        <li><b>${keyLabel(b.vehicle)}</b> get in/out of a vehicle · <b>${keyLabel(b.engine)}</b> engine · H horn</li>
        <li><b>${keyLabel(b.errand)}</b> delivery/taxi errand · <b>${keyLabel(b.inventory)}</b> inventory &amp; save</li>
        <li><b>${keyLabel(b.map)}</b> map · <b>${keyLabel(b.missions)}</b> missions · <b>Esc</b> pause (P pauses outside walk mode; P picks up on foot)</li>
        <li>J buy / Shift+J sell at counters · P pick up/drop · Z throw · M give · R repair · O buy/rent vehicle at a workshop</li>
        <li>Swim in the Mahakali and ponds; fly from the real airstrip west of town.</li>
      </ul>
      ${menuBtn('back', 'Back')}`;
  } else if (screen === 'credits') {
    title = 'Credits & About';
    body = `
      <p class="menu-sub"><b>Kanchanpur World</b> — a playable reconstruction of real Mahendranagar, Bhimdatta, Kanchanpur, Nepal, built with TypeScript, Three.js and Vite. It is a stylised real-time world, not photoreal and not a copy of any other game.</p>
      <p class="menu-sub">Map data: OpenStreetMap contributors and Overture Maps. Building heights: Google Open Buildings 2.5D where available, otherwise estimated. Places, roads and names come from that data; anything not evidenced is not invented. The helicopter and aircraft are experience features parked at the real airstrip.</p>
      <p class="menu-sub">Sounds are synthesized live in your browser — no recordings. Your saves and settings stay in this browser.</p>
      ${menuBtn('back', 'Back')}`;
  } else if (screen === 'recovery') {
    title = 'Game over — recovery';
    const reason = menuOverlay.dataset.crashReason ?? 'Crash';
    const hospitalName = menuOverlay.dataset.hospitalName;
    const fee = Number(menuOverlay.dataset.fee ?? 0);
    body = `
      <p class="menu-sub">${esc(reason)}. You are unhurt — nobody is ever harmed here.</p>
      <p class="menu-sub">Wake up at ${hospitalName ? esc(hospitalName) : 'the nearest hospital'}${fee ? ` (fee Rs ${fee})` : ''}, a few hours later. Your vehicle stays where it crashed; a waypoint will mark it.</p>
      ${menuBtn('recovery-hospital', 'Wake up at the hospital')}
      ${menuBtn('recovery-airport', 'Restart at the airport')}
      ${menuBtn('recovery-foot', 'Continue on foot here')}`;
  }
  menuOverlay.innerHTML = `<div class="menu-panel card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="menu-kicker">KANCHANPUR WORLD</div>
    <h2>${esc(title)}</h2>${body}</div>`;
  if (screen === 'map') initFullMap();
  const first = menuOverlay.querySelector<HTMLButtonElement>('.menu-btn:not(:disabled), input, select');
  first?.focus();
}

function openMenu(screen: MenuScreen, slotMode?: MenuState['slotMode']) {
  if (screen === 'map') mapOpenedFlag = true;
  if (screen === 'main') menuState = menuTransition(menuState, { type: 'open-main' });
  else if (screen === 'pause') menuState = menuTransition(menuState, { type: 'open-pause' });
  else if (screen !== 'none') {
    menuState = menuTransition(menuState, {
      type: 'open',
      screen: screen as Exclude<MenuScreen, 'none' | 'main' | 'pause'>,
      slotMode,
    });
  }
  confirmSlot = null;
  renderMenu();
}
function closeMenu() {
  // Character creation after New Game: persist the finished
  // character into the chosen slot too.
  if (characterForNewGame && newGameSlot !== null && city) {
    writeSave(saveStorage, newGameSlot, city.snapshotSave());
  }
  newGameSlot = null;
  menuState = menuTransition(menuState, { type: 'close' });
  hasStarted = true;
  characterForNewGame = false;
  renderMenu();
  updateHudPanels();
}
function menuBack() {
  if (characterForNewGame && menuState.screen === 'character') { closeMenu(); return; }
  menuState = menuTransition(menuState, { type: 'back' });
  if (menuState.screen === 'none') hasStarted = true;
  renderMenu();
}

function loadSlot(slot: number): boolean {
  const data = readSave(saveStorage, slot);
  if (!city || !data) { showToast(`Slot ${slot} is empty.`); return false; }
  city.applySave(data);
  gameState = restoreGameState(data.game);
  applyCharacterToWorld();
  applyGameSettings();
  slider.value = String(Math.round(data.hour * 60) % 1440);
  applyTime();
  lastWallet = city.exploration.interiorStore.wallet;
  lastPlayerPos = null;
  saveGameState();
  closeMenu();
  showToast(`Loaded slot ${slot}. Welcome back, ${characterLabel(gameState.character)}.`);
  return true;
}

function startNewGame(slot: number) {
  if (!city) return;
  city.exploration.newGame();
  gameState = freshGameState();
  // Keep the character the player just made / already had.
  const keep = loadGameState().character;
  gameState.character = keep;
  applyCharacterToWorld();
  writeSave(saveStorage, slot, city.snapshotSave());
  lastWallet = city.exploration.interiorStore.wallet;
  lastPlayerPos = null;
  mapOpenedFlag = false;
  inventoryOpenedFlag = false;
  activeEvent = null;
  saveGameState();
  characterForNewGame = true;
  newGameSlot = slot;
  menuState = { screen: 'character', returnTo: 'main', slotMode: menuState.slotMode };
  renderMenu();
  advanceTutorial();
}

menuOverlay.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const archetypeBtn = target.closest<HTMLButtonElement>('[data-archetype]');
  if (archetypeBtn) {
    gameState.character.archetype = archetypeBtn.dataset.archetype as NepaliArchetypeId;
    applyCharacterToWorld(); saveGameState(); renderMenu(); return;
  }
  const topBtn = target.closest<HTMLButtonElement>('[data-top]');
  if (topBtn) {
    gameState.character.top = topBtn.dataset.top || null;
    applyCharacterToWorld(); saveGameState(); renderMenu(); return;
  }
  const trousersBtn = target.closest<HTMLButtonElement>('[data-trousers]');
  if (trousersBtn) {
    gameState.character.trousers = trousersBtn.dataset.trousers || null;
    applyCharacterToWorld(); saveGameState(); renderMenu(); return;
  }
  const remapBtn = target.closest<HTMLButtonElement>('[data-remap]');
  if (remapBtn) {
    remapCapture = remapBtn.dataset.remap as InputAction;
    remapBtn.blur();
    renderMenu();
    const note = document.getElementById('remap-note');
    if (note) note.textContent = 'Press the new key now (Esc cancels).';
    return;
  }
  const btn = target.closest<HTMLButtonElement>('[data-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.act!;
  if (act === 'continue') {
    const slot = latestSlot();
    if (!hasStarted && slot) loadSlot(slot);
    else closeMenu();
  } else if (act === 'game-mode') closeMenu();
  else if (act === 'map-mode') enterMapMode();
  else if (act === 'resume') closeMenu();
  else if (act === 'back') menuBack();
  else if (act === 'quit-main') { returnToLobby(); }
  else if (act === 'new-game') openMenu('slots', 'new');
  else if (act === 'load') openMenu('slots', 'load');
  else if (act === 'save') openMenu('slots', 'save');
  else if (act === 'settings') openMenu('settings');
  else if (act === 'character') openMenu('character');
  else if (act === 'map') openMenu('map');
  else if (act === 'missions') openMenu('missions');
  else if (act === 'help') openMenu('help');
  else if (act === 'credits') openMenu('credits');
  else if (act === 'reset-bindings') {
    gameSettings = resetBindings(gameSettings);
    applyGameSettings(); renderMenu(); showToast('Controls reset to defaults.');
  } else if (act.startsWith('slot-delete-')) {
    deleteSave(saveStorage, Number(act.slice('slot-delete-'.length)));
    renderMenu();
  } else if (act.startsWith('slot-')) {
    const slot = Number(act.slice('slot-'.length));
    const occupied = !!readSave(saveStorage, slot);
    if (menuState.slotMode === 'load') loadSlot(slot);
    else if (occupied && confirmSlot !== slot) { confirmSlot = slot; renderMenu(); }
    else if (menuState.slotMode === 'save') {
      if (city && writeSave(saveStorage, slot, city.snapshotSave())) {
        showToast(`Saved to slot ${slot}.`);
        menuBack();
      }
    } else startNewGame(slot);
  } else if (act.startsWith('mission-accept-')) {
    if (acceptAndTrack(act.slice('mission-accept-'.length))) renderMenu();
  } else if (act.startsWith('mission-track-')) {
    gameState.trackedMissionId = act.slice('mission-track-'.length);
    const m = gameState.missions.find((x) => x.defId === gameState.trackedMissionId);
    if (m && m.targetX !== null && m.targetZ !== null) {
      gameState.waypoint = { x: m.targetX, z: m.targetZ, name: m.targetName ?? 'Mission' };
    }
    saveGameState(); renderMenu();
  } else if (act.startsWith('mission-abandon-')) {
    const m = gameState.missions.find((x) => x.defId === act.slice('mission-abandon-'.length));
    if (m && failMission(m)) {
      if (gameState.trackedMissionId === m.defId) gameState.trackedMissionId = null;
      saveGameState(); renderMenu();
      showToast('Mission abandoned. It stays in the journal to retry.');
    }
  } else if (act === 'map-zoom-in') { fullMapView.scale = Math.min(2, fullMapView.scale * 1.4); drawFullMap(); }
  else if (act === 'map-zoom-out') { fullMapView.scale = Math.max(0.02, fullMapView.scale / 1.4); drawFullMap(); }
  else if (act === 'map-centre') {
    const pos = city?.exploration.position;
    if (pos) { fullMapView.centreX = pos.x; fullMapView.centreZ = pos.z; }
    drawFullMap();
  } else if (act === 'map-clear-waypoint') {
    gameState.waypoint = null; saveGameState(); drawFullMap(); showToast('Waypoint cleared.');
  } else if (act === 'recovery-hospital') {
    const cx = Number(menuOverlay.dataset.crashX ?? 0);
    const cz = Number(menuOverlay.dataset.crashZ ?? 0);
    const hx = Number(menuOverlay.dataset.hospitalX ?? cx + 14);
    const hz = Number(menuOverlay.dataset.hospitalZ ?? cz + 14);
    const name = menuOverlay.dataset.hospitalName || null;
    city?.exploration.respawnAt(hx, hz, `You wake up at ${name ?? 'the hospital'}, unhurt.`);
    applyRecovery(city?.exploration.aircraftCrash ? 'hard-landing' : 'crash', name, cx, cz);
    crashRecoveryShown = false;
    closeMenu();
  } else if (act === 'recovery-airport') {
    crashRecoveryShown = false;
    closeMenu();
    void (city?.exploration.mode === 'jet' ? startAirportAircraft() : startAirportHelicopter());
  } else if (act === 'recovery-foot') {
    crashRecoveryShown = false;
    city?.exploration.exit();
    closeMenu();
  }
});

menuOverlay.addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement | HTMLSelectElement;
  if (target.id === 'char-name') {
    gameState.character.name = target.value.trim().slice(0, 24);
    saveGameState();
    return;
  }
  if (target.id === 'char-top' || target.id === 'char-trousers') {
    const part = target.id === 'char-top' ? 'top' : 'trousers';
    gameState.character[part] = (target as HTMLInputElement).value;
    applyCharacterToWorld(); saveGameState();
    return;
  }
  const key = target.dataset.setting as keyof GameSettings | undefined;
  if (!key) return;
  const raw = target instanceof HTMLInputElement && target.type === 'checkbox'
    ? target.checked
    : target instanceof HTMLInputElement && target.type === 'range'
      ? Number(target.value) : target.value;
  gameSettings = sanitizeSettings({ ...gameSettings, [key]: raw });
  applyGameSettings();
  // Refresh value labels without stealing focus from sliders.
  if (!(target instanceof HTMLInputElement && target.type === 'range')) renderMenu();
});
menuOverlay.addEventListener('change', (e) => {
  const target = e.target as HTMLElement;
  if (target instanceof HTMLInputElement && target.type === 'range' && target.dataset.setting) renderMenu();
});

// Menu keyboard: registered at module load, before Explore's own
// listener (created with the city), so pause keys win cleanly.
window.addEventListener('keydown', (e) => {
  if (BENCH) return;
  if (remapCapture) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code !== 'Escape') {
      const result = remapBinding(gameSettings, remapCapture, e.code);
      if (result.ok) {
        gameSettings = result.settings;
        applyGameSettings();
        showToast(`${INPUT_ACTIONS.find((a) => a.id === remapCapture)?.label} → ${keyLabel(e.code)}`);
      } else showToast(result.reason ?? 'That key cannot be used.');
    }
    remapCapture = null;
    renderMenu();
    return;
  }
  const editable = (e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]');
  if (menuState.screen !== 'none') {
    if (e.code === 'Escape' && !editable) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (menuState.screen === 'pause') {
        menuState = menuTransition(menuState, { type: 'quit-to-main' });
        renderMenu();
      } else if (menuState.screen === 'main') {
        if (hasStarted) closeMenu();
      } else if (menuState.screen !== 'recovery') menuBack();
    }
    return;
  }
  if (e.code === 'Escape' && !document.body.classList.contains('game-world') && !document.querySelector('dialog[open]')) {
    const back = document.getElementById('btn-to-game');
    if (back) { e.preventDefault(); back.click(); return; }
  }
  if (e.code === 'Escape' && !invOverlay.hidden) {
    e.preventDefault(); e.stopImmediatePropagation();
    invOverlay.hidden = true; syncPause(); return;
  }
  if (!city || city.exploration.mode === 'map' || editable) return;
  if (document.querySelector('dialog[open]')) return;
  const b = gameSettings.bindings;
  if (e.code === b.pause && b.pause !== 'Escape') {
    e.preventDefault(); e.stopImmediatePropagation(); openMenu('pause');
  } else if (e.code === 'KeyP' && city.exploration.mode !== 'walk') {
    // P pauses outside walk mode; on foot P keeps pick up/drop.
    e.preventDefault(); e.stopImmediatePropagation(); openMenu('pause');
  } else if (e.code === b.map) {
    e.preventDefault(); e.stopImmediatePropagation(); openMenu('map');
  } else if (e.code === b.missions) {
    e.preventDefault(); e.stopImmediatePropagation(); openMenu('missions');
  }
});
$('minimap-toggle').addEventListener('click', () => {
  gameSettings = { ...gameSettings, minimapRotating: !gameSettings.minimapRotating };
  applyGameSettings();
});

// ---------- Map rendering (cached canvas layers, DOM only) ----------
interface CachedMapLayer { canvas: HTMLCanvasElement; minX: number; minZ: number; scale: number; key: string }
let cachedMapLayer: CachedMapLayer | null = null;
function mapLayer(): CachedMapLayer | null {
  const data = city?.worldData;
  if (!data || !data.roads.length) return null;
  const key = `${data.roads.length}/${data.pois.length}`;
  if (cachedMapLayer?.key === key) return cachedMapLayer;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const lines: [number, number][][] = [];
  for (const road of data.roads) {
    const pts = road.line.map((p) => worldProjection.project(p) as [number, number]);
    lines.push(pts);
    for (const [x, z] of pts) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const pad = 120;
  minX -= pad; minZ -= pad; maxX += pad; maxZ += pad;
  const scale = Math.min(1600 / Math.max(1, maxX - minX), 1600 / Math.max(1, maxZ - minZ));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.ceil((maxX - minX) * scale));
  canvas.height = Math.max(2, Math.ceil((maxZ - minZ) * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#141b28';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Water + parks from the data areas.
  for (const area of data.areas) {
    if (area.kind !== 'water' && area.kind !== 'park') continue;
    ctx.fillStyle = area.kind === 'water' ? '#1d4e6b' : '#1e4630';
    ctx.beginPath();
    for (const ring of area.polygon) {
      ring.forEach((p, i) => {
        const [x, z] = worldProjection.project(p);
        const px = (x - minX) * scale, py = (z - minZ) * scale;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.strokeStyle = '#8fa3c8';
  ctx.lineWidth = Math.max(1, scale * 5);
  ctx.lineCap = 'round';
  for (const pts of lines) {
    ctx.beginPath();
    pts.forEach(([x, z], i) => {
      const px = (x - minX) * scale, py = (z - minZ) * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  cachedMapLayer = { canvas, minX, minZ, scale, key };
  return cachedMapLayer;
}

function drawMapInto(
  ctx: CanvasRenderingContext2D, view: MapView2D, opts: { labels: boolean; rotateDeg?: number },
) {
  const layer = mapLayer();
  ctx.fillStyle = '#101623';
  ctx.fillRect(0, 0, view.width, view.height);
  if (layer) {
    ctx.save();
    ctx.translate(view.width / 2, view.height / 2);
    if (opts.rotateDeg) ctx.rotate(opts.rotateDeg * Math.PI / 180);
    ctx.scale(view.scale / layer.scale, view.scale / layer.scale);
    ctx.translate(-(view.centreX - layer.minX) * layer.scale, -(view.centreZ - layer.minZ) * layer.scale);
    ctx.drawImage(layer.canvas, 0, 0);
    ctx.restore();
  }
  const project = (x: number, z: number): [number, number] => {
    let [px, py] = worldToMap(view, x, z);
    if (opts.rotateDeg) {
      const a = opts.rotateDeg * Math.PI / 180;
      const dx = px - view.width / 2, dy = py - view.height / 2;
      px = view.width / 2 + dx * Math.cos(a) - dy * Math.sin(a);
      py = view.height / 2 + dx * Math.sin(a) + dy * Math.cos(a);
    }
    return [px, py];
  };
  const dot = (x: number, z: number, colour: string, r: number, label?: string) => {
    const [px, py] = project(x, z);
    if (px < -40 || py < -40 || px > view.width + 40 || py > view.height + 40) return;
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    if (label && opts.labels) {
      ctx.fillStyle = '#dbe4f5';
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(label, px + r + 3, py + 4);
    }
  };
  if (opts.labels) {
    const places = missionPlaces()
      .sort((a, b) => Math.hypot(a.x - view.centreX, a.z - view.centreZ)
        - Math.hypot(b.x - view.centreX, b.z - view.centreZ))
      .slice(0, 60);
    for (const p of places) dot(p.x, p.z, '#b1a4ff', 3, p.name);
  }
  const tracked = trackedMission();
  if (tracked?.state.targetX !== null && tracked?.state.targetX !== undefined
    && tracked.state.targetZ !== null) {
    dot(tracked.state.targetX, tracked.state.targetZ, '#ffb347', 6, opts.labels ? tracked.def.title : undefined);
  }
  if (activeEvent?.x !== null && activeEvent?.x !== undefined && activeEvent.z !== null) {
    dot(activeEvent.x, activeEvent.z, '#7ee2a8', 5, opts.labels ? activeEvent.title : undefined);
  }
  if (gameState.waypoint) {
    dot(gameState.waypoint.x, gameState.waypoint.z, '#ff7a45', 6,
      opts.labels ? gameState.waypoint.name : undefined);
  }
  const pos = city?.exploration.position;
  if (pos) {
    const heading = city?.exploration.navigation?.heading ?? 0;
    const [px, py] = project(pos.x, pos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(((heading + (opts.rotateDeg ?? 0)) * Math.PI) / 180);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // North indicator (rotates with a rotating minimap).
  const northAngle = ((opts.rotateDeg ?? 0) * Math.PI) / 180;
  const nx = view.width - 18 + Math.sin(northAngle) * 0;
  ctx.fillStyle = '#ffb08a';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('N', nx - 4, 18);
  ctx.strokeStyle = '#ffb08a';
  ctx.beginPath();
  ctx.moveTo(view.width - 18, 24);
  ctx.lineTo(view.width - 18 + Math.sin(northAngle) * 10, 24 - Math.cos(northAngle) * 10);
  ctx.stroke();
}

const fullMapView: MapView2D = { centreX: 0, centreZ: 0, scale: 0.25, width: 720, height: 520 };
function drawFullMap() {
  const canvas = document.getElementById('fullmap-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  fullMapView.width = canvas.width;
  fullMapView.height = canvas.height;
  drawMapInto(canvas.getContext('2d')!, fullMapView, { labels: true });
}
function initFullMap() {
  const canvas = document.getElementById('fullmap-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const pos = city?.exploration.position;
  if (pos) { fullMapView.centreX = pos.x; fullMapView.centreZ = pos.z; }
  drawFullMap();
  let drag: { x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    const rect = canvas.getBoundingClientRect();
    fullMapView.centreX -= dx * (canvas.width / rect.width) / fullMapView.scale;
    fullMapView.centreZ -= dy * (canvas.height / rect.height) / fullMapView.scale;
    drag.x = e.clientX; drag.y = e.clientY;
    drawFullMap();
  });
  canvas.addEventListener('pointerup', (e) => {
    const wasDrag = drag?.moved;
    drag = null;
    if (wasDrag) return;
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (canvas.width / rect.width);
    const py = (e.clientY - rect.top) * (canvas.height / rect.height);
    const [wx, wz] = mapToWorld(fullMapView, px, py);
    const near = missionPlaces()
      .map((p) => ({ p, d: Math.hypot(p.x - wx, p.z - wz) }))
      .sort((a, b) => a.d - b.d)[0];
    gameState.waypoint = near && near.d <= 80
      ? { x: near.p.x, z: near.p.z, name: near.p.name }
      : { x: wx, z: wz, name: 'Waypoint' };
    saveGameState();
    drawFullMap();
    const note = document.getElementById('fullmap-note');
    if (note) note.textContent = `Waypoint set: ${gameState.waypoint.name}. The HUD shows distance and bearing.`;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    fullMapView.scale = Math.min(2, Math.max(0.02,
      fullMapView.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    drawFullMap();
  }, { passive: false });
}

function drawMinimap() {
  if (BENCH || !gameSettings.hudVisible) return;
  const wrap = $('hud-minimap');
  const pos = city?.exploration.position;
  const active = !!city && city.exploration.mode !== 'map' && !!pos && menuState.screen === 'none';
  wrap.hidden = !active;
  if (!active || !pos) return;
  const canvas = $('minimap-canvas') as unknown as HTMLCanvasElement;
  const heading = city?.exploration.navigation?.heading ?? 0;
  drawMapInto(canvas.getContext('2d')!, {
    centreX: pos.x, centreZ: pos.z, scale: 0.22, width: canvas.width, height: canvas.height,
  }, { labels: false, rotateDeg: gameSettings.minimapRotating ? -heading : 0 });
}

function updateHudPanels() {
  if (BENCH) return;
  const show = gameSettings.hudVisible && !!city && city.exploration.mode !== 'map'
    && menuState.screen === 'none';
  const objective = $('hud-objective');
  const levelEl = $('hud-level');
  const eventEl = $('hud-event');
  if (!show) {
    objective.hidden = true; levelEl.hidden = true; eventEl.hidden = true;
    $('hud-minimap').hidden = true;
    return;
  }
  const pos = city!.exploration.position;
  const tracked = trackedMission();
  const level = levelForXp(gameState.progression.xp);
  const lines: string[] = [
    `${characterLabel(gameState.character)} · Lv ${level} · Rs ${city!.exploration.interiorStore.wallet}`,
  ];
  if (tracked) lines.push(`◆ ${tracked.def.title}: ${objectiveText(tracked.def, tracked.state)}`);
  const target = tracked?.state.targetX !== null && tracked?.state.targetX !== undefined
    && tracked.state.targetZ !== null
    ? { x: tracked.state.targetX, z: tracked.state.targetZ }
    : gameState.waypoint;
  if (target && pos) {
    const info = waypointInfo({ x: pos.x, z: pos.z }, target);
    const dist = info.distanceM < 1000 ? `${Math.round(info.distanceM)} m` : `${(info.distanceM / 1000).toFixed(1)} km`;
    lines.push(`➤ ${dist} · ${cardinalDirection(info.bearingDeg)} ${String(Math.round(info.bearingDeg)).padStart(3, '0')}°`);
  } else if (gameState.waypoint && pos) {
    const info = waypointInfo({ x: pos.x, z: pos.z }, gameState.waypoint);
    lines.push(`➤ ${gameState.waypoint.name}: ${Math.round(info.distanceM)} m ${cardinalDirection(info.bearingDeg)}`);
  }
  objective.textContent = lines.join('\n');
  objective.hidden = false;
  levelEl.hidden = true;
  if (activeEvent) {
    eventEl.textContent = `✦ ${activeEvent.title} — ${activeEvent.detail} (${Math.ceil(activeEvent.timeLeftS / 60)} min)`;
    eventEl.hidden = false;
  } else eventEl.hidden = true;
  drawMinimap();
}

/** 4 Hz game-systems tick from the main rAF loop. Frozen while
 *  any menu is open (the world sim is paused too). */
function gameSystemsTick(dt: number) {
  if (BENCH || !city || menuState.screen !== 'none' || !invOverlay.hidden) return;
  if (city.exploration.mode === 'map') { updateHudPanels(); return; }
  gameState.stats.timePlayedS += dt;
  const pos = city.exploration.position;
  if (pos && lastPlayerPos) {
    const moved = Math.hypot(pos.x - lastPlayerPos.x, pos.z - lastPlayerPos.z);
    if (moved < 60) {
      gameState.stats.distanceM += moved;
      const mode = city.exploration.mode;
      if (['drive', 'race', 'bike', 'tuktuk'].includes(mode)) {
        driveDistAcc += moved;
        if (driveDistAcc >= 500) {
          driveDistAcc = 0;
          awardXp(0, 'driving', 4);
        }
      }
      if ((mode === 'helicopter' || mode === 'jet') && pos.y > 10) {
        awardXp(0, 'flying', dt * 0.15);
      }
      if (city.exploration.isSwimming) awardXp(0, 'swimming', dt * 0.2);
    }
  }
  if (pos) lastPlayerPos = { x: pos.x, z: pos.z };
  const wallet = city.exploration.interiorStore.wallet;
  if (lastWallet !== null && wallet > lastWallet) {
    gameState.stats.moneyEarned += wallet - lastWallet;
  }
  lastWallet = wallet;
  for (const failed of tickMissions(gameState.missions, dt)) {
    showToast(`Mission failed: ${missionDef(failed.defId)?.title ?? failed.defId} — time ran out. Retry from the journal.`, 6);
    if (gameState.trackedMissionId === failed.defId) gameState.trackedMissionId = null;
  }
  completeActiveMissions();
  // World events on a slow timer, from clock/weather/real places.
  if (activeEvent && pos) {
    const result = tickEvent(activeEvent, dt, { x: pos.x, z: pos.z });
    if (result === 'visited') {
      awardXp(activeEvent.rewardXp);
      showToast(`Event: ${activeEvent.title} · +${activeEvent.rewardXp} XP`, 6);
      activeEvent = null;
      eventTimerS = 150;
    } else if (result === 'expired') {
      activeEvent = null;
      eventTimerS = 120;
    }
  } else {
    eventTimerS -= dt;
    if (eventTimerS <= 0) {
      eventTimerS = 150;
      const hour = Number(slider.value) / 60;
      activeEvent = scheduleEvent({
        hour, rain: city.weather.rain,
        wantedLevel: city.exploration.debugPhase6().wantedLevel,
        seed: eventSeed++, places: missionPlaces(),
        player: { x: pos?.x ?? 0, z: pos?.z ?? 0 },
      });
      if (activeEvent) {
        showToast(`✦ ${activeEvent.title} — ${activeEvent.detail}`, 7);
        if (activeEvent.x !== null && activeEvent.z !== null) {
          city.eventReaction(activeEvent.x, activeEvent.z);
        }
      }
    }
  }
  updateHudPanels();
  saveGameState();
}

function wireGameSystemsToCity() {
  if (!city) return;
  city.gameSaveProvider = () => gameState;
  city.exploration.onPauseRequest = () => { if (menuState.screen === 'none') openMenu('pause'); };
  city.exploration.onInventoryRequest = toggleInventory; // R110 touch Pack
  city.exploration.onRecovery = (kind, placeName, x, z) => {
    applyRecovery(kind, placeName, x, z);
  };
  applyCharacterToWorld();
  applyGameSettings();
  syncPause();
}
applyGameSettings();

// ---------- Benchmark (?demo&bench, used by CI — issue #8) ----------

/** Waits for the frames already issued, then blocks until the GPU has
 *  executed them (a 1-pixel readback cannot complete earlier). */
async function gpuWarmup(scene: CityScene): Promise<number> {
  const t = performance.now();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  const gl = scene.renderer.getContext();
  scene.renderer.setRenderTarget(null);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  return Math.round(performance.now() - t);
}

/** Starts collecting long tasks; returns a function to call once the build finished. */
function startBench(scene: CityScene, gpuWarmupMs = 0) {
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
    const usedHeapBytes = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    (window as unknown as { __bench: unknown }).__bench = {
      buildMs: Math.round(buildSeconds * 1000),
      // Longest synchronous step of our own build code on the main thread.
      mainThreadMaxMs: Math.round(Math.max(0, ...Object.values(scene.mainThreadSlices))),
      mainThreadSlices: scene.mainThreadSlices,
      buildPhases: scene.buildPhases,
      gpuWarmupMs,
      trafficInitMs: Number((scene.mainThreadSlices.traffic ?? 0).toFixed(1)),
      jsHeapUsedMB: typeof usedHeapBytes === 'number' ? Number((usedHeapBytes / (1024 * 1024)).toFixed(1)) : null,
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

function returnToLobby() {
  if (!city) return;
  city.exploration.stop();
  closeMenu();
  openStartLobby(city);
}

/**
 * Entry lobby: mode, character and place before the world opens. Choosing a
 * place streams only the streets around it (the WorldStreamer's perimeter).
 */
function openStartLobby(scene: CityScene) {
  // Room code: friends open the invite link (?room=CODE) and join the same squad.
  const params = new URLSearchParams(location.search);
  const invited = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const code = invited || Math.random().toString(36).slice(2, 8).toUpperCase();
  const session = new RoomSession(broadcastTransport(code), {
    code,
    name: characterLabel(gameState.character),
    host: !invited,
  });
  let entered = false;
  document.body.classList.add('in-lobby');

  const room = (): LobbyRoom => {
    const state = session.state;
    const players = state ? Object.values(state.players) : [];
    players.sort((a, b) => (a.id === session.id ? -1 : b.id === session.id ? 1 : a.id.localeCompare(b.id)));
    return {
      code,
      selfId: session.id,
      isHost: session.isHost,
      players: players.map((p) => ({ id: p.id, name: p.name, ready: p.ready, isHost: p.id === state!.hostId })),
      onReady: (ready) => session.dispatch({ type: 'ready', id: session.id, ready }),
      onStart: () => { if (session.isHost) session.dispatch({ type: 'start', id: session.id }); },
      onInvite: () => {
        const url = `${location.origin}${location.pathname}?room=${code}`;
        navigator.clipboard?.writeText(url).then(() => showToast(`Invite link copied · room ${code}`), () => showToast(`Room code: ${code}`));
      },
    };
  };

  const lobby = openLobby({
    // Keep the choice short: three ways to move, four faces.
    modes: [
      { id: 'walk', label: 'Walk' },
      { id: 'bike', label: 'Motorbike' },
      { id: 'helicopter', label: 'Helicopter' },
    ],
    characters: lobbyCast(),
    defaultMode: lastLobbyMode(),
    defaultLocation: recentLobbyPlaces()[0] ?? null,
    defaultCharacter: gameState.character.archetype,
    searchPlaces: lobbySearchPlaces,
    onRandom: async () => randomHiddenPlace(),
    suggestDefault: defaultLobbyPlaces,
    room: room(),
    onEnter: async (choice) => {
      entered = true;
      const ok = await enterFromLobby(choice, scene);
      if (ok) lobby.close();
    },
  });

  session.onState((state) => {
    lobby.update({ room: room() });
    // Friends follow the host into the world when the round starts.
    if (!session.isHost && state && state.phase !== 'lobby' && !entered) {
      entered = true;
      lobby.close();
      void enterFromLobby({ mode: 'walk', characterId: gameState.character.archetype, location: null }, scene);
    }
  });
  window.addEventListener('pagehide', () => session.leave(), { once: true });
}

const RECENT_PLACES_KEY = 'kanchanpur.recentPlaces';
const LAST_MODE_KEY = 'kanchanpur.lastMode';

function lastLobbyMode(): string {
  try { return localStorage.getItem(LAST_MODE_KEY) ?? 'walk'; } catch { return 'walk'; }
}

function recentLobbyPlaces(): LobbyPlace[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_PLACES_KEY) ?? '[]') as LobbyPlace[];
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.lon === 'number' && typeof p.lat === 'number').slice(0, 6) : [];
  } catch { return []; }
}

function noteLobbyPlace(p: LobbyPlace): void {
  const rest = recentLobbyPlaces().filter((q) => Math.abs(q.lon - p.lon) > 1e-4 || Math.abs(q.lat - p.lat) > 1e-4);
  try { localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify([p, ...rest].slice(0, 6))); } catch { /* private mode */ }
}

/** Focus-time suggestions: where you went before, then the district's landmarks. */
function defaultLobbyPlaces(): LobbyPlace[] {
  const recent = recentLobbyPlaces();
  const key = (p: LobbyPlace) => `${p.lon.toFixed(4)},${p.lat.toFixed(4)}`;
  const seen = new Set(recent.map(key));
  const famous = FAMOUS_PLACES.map((f) => ({ name: `${f.name} gate, ${f.detail}`, lon: f.lon, lat: f.lat }))
    .filter((p) => { const k = key(p); if (seen.has(k)) return false; seen.add(k); return true; });
  return [...recent, ...famous].slice(0, 10);
}

function lobbyCast() {
  const shortlist = NEPALI_CAST.slice(0, 4);
  const current = NEPALI_CAST.find((a) => a.id === gameState.character.archetype);
  if (current && !shortlist.some((a) => a.id === current.id)) shortlist[shortlist.length - 1] = current;
  return shortlist.map((a) => ({ id: a.id, label: a.label }));
}

async function lobbySearchPlaces(query: string): Promise<LobbyPlace[]> {
  const q = query.trim();
  if (q.length < 2 || !worldDistrict) return [];
  // "lat,lon" typed directly.
  const pair = q.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (pair) {
    const lat = Number(pair[1]), lon = Number(pair[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && districtContains(worldDistrict, lon, lat)) {
      return [{ name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, lon, lat }];
    }
  }
  const needle = q.toLowerCase();
  const local = localWorldPlaces()
    .filter((p) => p.name && p.name.toLowerCase().includes(needle) && districtContains(worldDistrict!, p.pos[0], p.pos[1]))
    .sort((a, b) => a.name!.toLowerCase().indexOf(needle) - b.name!.toLowerCase().indexOf(needle) || a.name!.length - b.name!.length)
    .slice(0, 6)
    .map((p) => ({ name: p.name!, lon: p.pos[0], lat: p.pos[1] }));
  // Curated landmarks next, then the remote district search fills the rest.
  const famous = famousMatches(q).slice(0, 4).map((f) => ({ name: `${f.name} gate, ${f.detail}`, lon: f.lon, lat: f.lat }));
  const key = (p: LobbyPlace) => `${p.lon.toFixed(4)},${p.lat.toFixed(4)}`;
  const seen = new Set<string>();
  const merged = [...local, ...famous].filter((p) => { const k = key(p); if (seen.has(k)) return false; seen.add(k); return true; });
  if (merged.length >= 8) return merged.slice(0, 10);
  try {
    const found = await searchWorldPlaces(q, {
      bbox: WORLD_BBOX,
      contains: (lon, lat) => districtContains(worldDistrict!, lon, lat),
      local: localWorldPlaces(),
    });
    for (const p of found) {
      const k = key(p);
      if (!seen.has(k)) { seen.add(k); merged.push({ name: p.name, lon: p.lon, lat: p.lat }); }
      if (merged.length >= 10) break;
    }
  } catch { /* offline: local + famous suggestions still work */ }
  return merged;
}

/** A random named spot, biased to quiet streets and buildings over landmarks. */
function randomHiddenPlace(): LobbyPlace | null {
  if (!worldDistrict) return null;
  const pool = localWorldPlaces().filter((p) => p.name && p.name.length > 2 && districtContains(worldDistrict!, p.pos[0], p.pos[1]));
  if (!pool.length) return null;
  const quiet = pool.filter((p) => p.id.startsWith('street/') || p.id.startsWith('building/'));
  const list = quiet.length >= 5 ? quiet : pool;
  const pick = list[Math.floor(Math.random() * list.length)];
  return { name: pick.name!, lon: pick.pos[0], lat: pick.pos[1] };
}

async function enterFromLobby(choice: LobbyChoice, scene: CityScene): Promise<boolean> {
  userChoseMode = true;
  try { localStorage.setItem(LAST_MODE_KEY, choice.mode); } catch { /* private mode */ }
  document.body.classList.remove('in-lobby');
  gameState.character.archetype = choice.characterId as NepaliArchetypeId;
  applyCharacterToWorld();
  saveGameState();
  let target: { x: number; z: number } | undefined;
  const loc = choice.location;
  if (loc) {
    if (!worldDistrict || !districtContains(worldDistrict, loc.lon, loc.lat)) {
      showToast('That place is outside Kanchanpur.');
      return false;
    }
    worldStreamer?.update(loc.lon, loc.lat);
    if (!worldLocationLoaded(loc)) {
      // Stream the perimeter around the place, but never trap the player in
      // the lobby: after a short grace period enter anyway and let the
      // remaining streets arrive around them.
      showArenaLoad('Loading nearby streets');
      const deadline = performance.now() + 25000;
      while (!worldLocationLoaded(loc) && performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      hideArenaLoad();
    }
    noteLobbyPlace(loc);
    const point = scene.worldCoordinate(loc.lon, loc.lat);
    target = { x: point.x, z: point.z };
  }
  const world = scene.worldData ?? scene.data!;
  if (choice.mode === 'helicopter') await startAirportHelicopter();
  else if (choice.mode === 'jet') await startAirportAircraft();
  else if (target && choice.mode !== 'walk') {
    // Vehicles spawn on the nearest road to the player, so stand at the place first.
    scene.exploration.start('walk', world, scene.worldRoadPaths, undefined, target);
    scene.exploration.start(choice.mode as Parameters<CityScene['exploration']['start']>[0], world, scene.worldRoadPaths);
  } else {
    scene.exploration.start(choice.mode as Parameters<CityScene['exploration']['start']>[0], world, scene.worldRoadPaths, undefined, target);
  }
  worldHashTracking = true;
  hasStarted = true;
  syncPause();
  const at = scene.exploration.position;
  lobbyEntry = at ? { x: at.x, z: at.z, mode: choice.mode } : null;
  if (at) scene.addPlayZone(at.x, at.z, PLAY_ZONE_RADIUS, zoneGroundAt);
  return true;
}

async function boot() {
  if (/[?&]demo\b/.test(location.search)) {
    releaseBootLoader();
    if (!BENCH) await ensureMapView();
    await build('demo');
    return;
  }
  document.body.classList.add('game-world');
  // Nothing of the map or city shows until the lobby hands over.
  if (!BENCH) document.body.classList.add('in-lobby');
  showCity();showArenaLoad('Kanchanpur · entering the world');
  try {
    const response=await fetch(new URL('world/kanchanpur.geojson',APP_ROOT));
    if(!response.ok)throw new Error('District boundary could not load');
    const district=await response.json() as DistrictFeature;
    worldDistrict=district;
    const sharedLocation=parseWorldLocationHash(location.hash);
    const restoreLocation=sharedLocation!==null&&districtContains(district,sharedLocation.lon,sharedLocation.lat);
    const initialLocation=restoreLocation?sharedLocation:WORLD_SPAWN;
    const polygons=district.geometry.type==='Polygon'?[district.geometry.coordinates]:district.geometry.coordinates;
    $('world-shape').setAttribute('d',polygons.flatMap(rings=>rings.map(r=>r.map((p,i)=>`${i?'L':'M'}${worldMapPoint(p[0],p[1]).join(',')}`).join(' ')+' Z')).join(' '));
    const list=await fetchSnapshotList();
    const snapshot=list.find(entry=>entry.id==='bhimdatta');
    if(!snapshot)throw new Error('The bundled Bhimdatta starting area is missing');
    await build('snapshot',{...snapshot,bbox:{...START_BBOX},name:'Kanchanpur · Bhimdatta start'});
    const scene=city as CityScene|null;
    if(!scene?.data)throw new Error('Starting scene could not load');
    // Real ground around the city: the DEM is optional, a missing pack
    // only means the horizon stays flat.
    const terrain=await loadTerrainGrid(TERRAIN_BASE,'kanchanpur').catch(()=>null);
    if(terrain)scene.addTerrainBackdrop(terrain,[WORLD_SPAWN.lon,WORLD_SPAWN.lat],(lon,lat)=>districtContains(district,lon,lat));
    // The zone edge follows the real terrain, so it stays visible over the hills.
    const terrainProj=terrain?new LocalProjection(terrain.meta.bbox):null;
    const spawnPoint=scene.worldCoordinate(WORLD_SPAWN.lon,WORLD_SPAWN.lat);
    const spawnElev=terrain&&terrainProj?terrain.elevationAt(...terrainProj.project([WORLD_SPAWN.lon,WORLD_SPAWN.lat]))??0:0;
    const boundaryElevation=terrain&&terrainProj
      ?(x:number,z:number)=>{
        const [lon,lat]=scene.worldLngLat(x,z);
        const [tx,tz]=terrainProj.project([lon,lat]);
        const e=terrain.elevationAt(tx,tz);
        return e==null?null:terrainOffset(e,Math.hypot(x-spawnPoint.x,z-spawnPoint.z),spawnElev,500,1600);
      }
      :undefined;
    scene.addWorldBoundary(district,boundaryElevation);
    zoneGroundAt=boundaryElevation;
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
    // refreshWorld rebuilds every collider/enterable over the whole merged
    // world, so running it per attach made a ring-fill burst a stack of long
    // tasks (the loading lag). Coalesce: one rebuild ~160 ms after the burst
    // settles. Gating (worldAreas/destinationLoaded) is set synchronously in
    // attach, so playability is unaffected.
    let refreshTimer:ReturnType<typeof setTimeout>|null=null;
    const scheduleRefresh=()=>{
      if(refreshTimer!==null)clearTimeout(refreshTimer);
      refreshTimer=setTimeout(()=>{refreshTimer=null;refresh();},160);
    };
    worldStreamer=new WorldStreamer({
      // arrivalRadius:0 — a search/teleport/spawn loads only the drop tile
      // (~800 m) and becomes playable fast; the radius-1 ring then streams in
      // behind the player instead of all 9 tiles being pulled up front.
      origin:WORLD_SPAWN,tileSizeM:WORLD_TILE_METRES,radius:1,arrivalRadius:0,maxResident:Math.min(10,residentTileLimit({deviceMemoryGb:(navigator as Navigator&{deviceMemory?:number}).deviceMemory,coarsePointer:matchMedia('(pointer: coarse)').matches,shortSidePx:Math.min(innerWidth,innerHeight)})),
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
        worldAreas.set(id,data.bbox);scheduleRefresh();
      },
      detach:id=>{if(id==='tile/0/0')return;worldAreas.delete(id);scene.removeWorldChunk(id);scheduleRefresh();},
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
    worldStreamer.update(initialLocation.lon,initialLocation.lat);
    if(restoreLocation&&!worldLocationLoaded(initialLocation)){
      showArenaLoad('Loading shared location');
      const deadline=performance.now()+45000;
      while(!worldLocationLoaded(initialLocation)){
        if(performance.now()>deadline)throw new Error('Shared location streets could not load. Check the connection and retry.');
        await new Promise(resolve=>setTimeout(resolve,150));
      }
    }
    const preferred=scene.worldCoordinate(initialLocation.lon,initialLocation.lat);
    if (restoreLocation) {
      // A shared location link still opens straight into walk at that spot.
      scene.exploration.start('walk',scene.worldData??seed,scene.worldRoadPaths,undefined,{x:preferred.x,z:preferred.z});
    } else {
      // Open on the map overview, top-down like a map. Walk, ride and fly
      // start only when the user picks them from the toolbar.
      scene.topView();
    }
    // Keep the shareable location slug live from the start, in any mode,
    // so moving around always updates the URL (not only a walk-mode entry).
    if(scene.playerLocation){
      worldHashTracking=true;
      writeWorldLocationHash(scene.playerLocation,true);
    }
    hideArenaLoad();
    if (!BENCH) {
      hasStarted = false;
      if (!gameState.missions.some((m) => m.state === 'active')) advanceTutorial();
      // A mode picked while the world was still loading wins over the
      // lobby, which would otherwise sit on top of it.
      if (!userChoseMode) openStartLobby(scene);
    }
    window.addEventListener('pagehide',()=>worldStreamer?.dispose(),{once:true});
  } catch(error) {
    hideArenaLoad();
    document.body.classList.remove('in-lobby'); // never leave the world hidden on failure
    $('world-status').textContent='Could not enter Kanchanpur. Check the connection and retry.';
    const retry=document.createElement('button');retry.textContent='Retry world';retry.className='primary';retry.onclick=()=>location.reload();$('world-status').append(retry);
    console.error(error);
  }
}
void boot();
