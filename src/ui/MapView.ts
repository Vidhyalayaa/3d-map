import { type GeoJSONSource, Map as MapLibreMap, Marker, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import { Geoman } from '@geoman-io/maplibre-geoman-free';
import '@geoman-io/maplibre-geoman-free/dist/maplibre-geoman.css';
import MapLibreGlDirections from '@maplibre/maplibre-gl-directions';
import '@maplibre/maplibre-gl-directions/dist/style.css';
import MaplibreGeocoder from '@maplibre/maplibre-gl-geocoder';
import '@maplibre/maplibre-gl-geocoder/dist/maplibre-gl-geocoder.css';
import 'maplibre-gl/dist/maplibre-gl.css';
// Let Vite bundle MapLibre's module worker (its default URL lookup breaks after bundling).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);
import { DEFAULT_LOCATION } from '../config';
import type { BBox } from '../data/types';
import { bboxAround } from '../geo/projection';
import { searchPlaces } from '../services/geocode';

import { OFM_STYLE } from '../data/openfreemap';

/** OpenFreeMap dark style (OSM data, no key, no rate limit — #17). */
const STYLE = OFM_STYLE;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Adapter so the official MapLibre geocoder control uses the site's own
 *  Nominatim search instead of a keyed provider. */
const geocoderApi = {
  forwardGeocode: async (config: { query: string; limit?: number }) => {
    const places = await searchPlaces(config.query);
    return {
      type: 'FeatureCollection',
      features: places.slice(0, config.limit ?? 5).map((p) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        place_name: p.name,
        properties: { name: p.name },
        text: p.name,
        center: [p.lon, p.lat],
        place_type: ['place'],
        bbox: p.bbox ? [p.bbox[2], p.bbox[0], p.bbox[3], p.bbox[1]] : undefined,
      })),
    };
  },
  backwardGeocode: async () => ({ type: 'FeatureCollection', features: [] }),
};

/** 2D map where the user searches a place and drags a rectangle to choose the area. */
export class MapView {
  readonly map: MapLibreMap;
  private drawing = false;
  private marker: Marker | null = null;
  bbox: BBox | null = null;
  private ward: GeoJSON.Feature | null = null;
  onChange?: (b: BBox | null) => void;
  /** Official drawing/editing plugin, replaces the hand-written rectangle. */
  private geoman: Geoman | null = null;
  /** Official routing plugin: click two points for a route. */
  private directions: MapLibreGlDirections | null = null;

  constructor(
    container: HTMLElement,
    center: [number, number] = [DEFAULT_LOCATION.lon, DEFAULT_LOCATION.lat],
    zoom = 15,
    basemap: 'carto' | 'offline' = 'carto',
  ) {
    // The offline style needs no network (preview build): a plain background, no tiles.
    const style = basemap === 'offline' ? { version: 8 as const, sources: {}, layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': '#0d0f17' } }] } : STYLE;
    this.map = new MapLibreMap({ container, style, center, zoom, attributionControl: { compact: true } });
    this.map.addControl(new NavigationControl({ showCompass: true }), 'bottom-right');
    this.map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
    // Official MapLibre search control, backed by the site's own geocoder.
    this.map.addControl(
      new MaplibreGeocoder(geocoderApi as never, {
        maplibregl,
        marker: true,
        showResultsWhileTyping: true,
        collapsed: false,
        placeholder: 'Search places…',
      } as never),
      'top-left',
    );
    // Prefer English names on the basemap, falling back to Latin-script and native names.
    this.map.on('style.load', () => {
      for (const layer of this.map.getStyle().layers ?? []) {
        if (layer.type === 'symbol' && this.map.getLayoutProperty(layer.id, 'text-field')) {
          this.map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]);
        }
      }
    });
    this.map.on('load', () => {
      this.map.addSource('selection', { type: 'geojson', data: EMPTY });
      this.map.addLayer({ id: 'sel-fill', type: 'fill', source: 'selection', paint: { 'fill-color': '#ff7a45', 'fill-opacity': 0.18 } });
      this.map.addLayer({ id: 'sel-line', type: 'line', source: 'selection', paint: { 'line-color': '#ff7a45', 'line-width': 2 } });
      // Ward outline for the offline download picker (#18).
      this.map.addSource('ward', { type: 'geojson', data: this.ward ?? EMPTY });
      this.map.addLayer({ id: 'ward-fill', type: 'fill', source: 'ward', paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.08 } }, 'sel-fill');
      this.map.addLayer({ id: 'ward-line', type: 'line', source: 'ward', paint: { 'line-color': '#60a5fa', 'line-width': 2, 'line-dasharray': [2, 1] } }, 'sel-fill');
      if (this.bbox) this.render();
    });

    const canvas = this.map.getCanvasContainer();
    // Shift+drag used to draw a rectangle; MapLibre's box zoom stays off.
    this.map.boxZoom.disable();
    canvas.addEventListener('keydown', (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') this.setDrawing(false);
    });

    // Official plugins: geoman for drawing and editing shapes, directions
    // for routing between two clicked points.
    this.map.on('load', () => {
      if (!this.geoman) {
        this.geoman = new Geoman(this.map);
        (this.map as unknown as { gm: Geoman }).gm = this.geoman;
      }
      if (!this.directions) {
        // Defaults already point at the public OSRM demo server. Do not pass
        // requestOptions: they are appended as query parameters, not the API base.
        this.directions = new MapLibreGlDirections(this.map);
      }
    });
  }

  /** Feature ids that existed before the current draw started. */
  private knownFeatureIds = new Set<string>();
  private geomanWatch = 0;

  setDrawing(on: boolean) {
    this.drawing = on;
    window.clearInterval(this.geomanWatch);
    if (on) {
      this.knownFeatureIds.clear();
      this.geoman?.features.forEach((fd) => this.knownFeatureIds.add(String(fd.id)));
      void this.geoman?.enableDraw('rectangle');
      // Geoman's event forwarding is unreliable on this MapLibre build, so
      // the finished rectangle is read from its feature store instead.
      this.geomanWatch = window.setInterval(() => this.harvestDrawn(), 350);
    } else {
      void this.geoman?.disableDraw();
    }
    this.map.getCanvas().style.cursor = on ? 'crosshair' : '';
  }

  /** Turns the first new polygon from geoman into the selected bbox. */
  private harvestDrawn() {
    const gm = this.geoman;
    if (!gm) return;
    const rings: [number, number][][] = [];
    gm.features.forEach((fd) => {
      if (this.knownFeatureIds.has(String(fd.id))) return;
      const gj = (fd as unknown as { _geoJson?: GeoJSON.Feature })._geoJson;
      if (gj?.geometry.type === 'Polygon') rings.push(gj.geometry.coordinates[0] as [number, number][]);
    });
    const ring = rings[0];
    if (!ring || ring.length < 4) return;
    window.clearInterval(this.geomanWatch);
    this.setDrawing(false);
    const lngs = ring.map((c) => c[0]);
    const lats = ring.map((c) => c[1]);
    this.setBBox({
      west: Math.min(...lngs),
      east: Math.max(...lngs),
      south: Math.min(...lats),
      north: Math.max(...lats),
    });
  }

  /** Area limit (km²): bigger selections are drawn in red. */
  maxKm2 = Infinity;

  get isDrawing() {
    return this.drawing;
  }

  setBBox(b: BBox | null, notify = true) {
    this.bbox = b;
    this.render();
    if (notify) this.onChange?.(b);
  }

  private render() {
    const src = this.map.getSource('selection') as GeoJSONSource | undefined;
    if (!src) return;
    const b = this.bbox;
    const tooBig = !!b && areaKm2(b) > this.maxKm2;
    this.map.setPaintProperty('sel-fill', 'fill-color', tooBig ? '#ef4444' : '#ff7a45');
    this.map.setPaintProperty('sel-line', 'line-color', tooBig ? '#ef4444' : '#ff7a45');
    src.setData(
      b
        ? {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [[[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]]],
            },
          }
        : EMPTY,
    );
  }

  /** Outlines a ward (MultiPolygon coordinates) or clears it. */
  setWard(polygon: number[][][][] | null) {
    this.ward = polygon ? { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygon } } : null;
    (this.map.getSource('ward') as GeoJSONSource | undefined)?.setData(this.ward ?? EMPTY);
  }

  /** Last place shown with a labelled marker (search result, own position, default place). */
  place: { lon: number; lat: number; label: string } | null = null;

  flyTo(lon: number, lat: number, label?: string, zoom = 16) {
    if (label) this.place = { lon, lat, label };
    this.map.flyTo({ center: [lon, lat], zoom, essential: true });
    this.marker?.remove();
    if (label) {
      const el = document.createElement('div');
      el.className = 'place-marker';
      el.innerHTML = `<span class="dot"></span><span class="txt"></span>`;
      el.querySelector('.txt')!.textContent = label;
      this.marker = new Marker({ element: el, anchor: 'top' }).setLngLat([lon, lat]).addTo(this.map);
    }
  }

  fitBBox(b: BBox) {
    this.map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: 80, duration: 800 });
  }

  /** A default ~800×800 m rectangle around the current map centre. */
  bboxAroundCenter(halfMeters = 400): BBox {
    const c = this.map.getCenter();
    return bboxAround(c.lng, c.lat, halfMeters);
  }

  resize() {
    this.map.resize();
  }

  /** Keeps the map sized to its pane (split view resizes it, #23). */
  observeResize() {
    new ResizeObserver(() => this.map.resize()).observe(this.map.getContainer());
  }
}

function areaKm2(b: BBox): number {
  const lat = ((b.south + b.north) / 2) * (Math.PI / 180);
  return (b.east - b.west) * 111.32 * Math.cos(lat) * (b.north - b.south) * 110.574;
}
