/** Bounding box in WGS84 degrees. */
export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export type LngLat = [lon: number, lat: number];
/** A polygon: outer ring first, then holes. Rings are not closed (first != last). */
export type Polygon = LngLat[][];

export type RoofShape = 'flat' | 'gabled' | 'hipped' | 'pyramidal' | 'dome' | 'pagoda';
export type FacadeMaterial = 'glass' | 'brick' | 'metal' | 'concrete';
/** Vietnamese building typologies used for heuristics and procedural detail (#5). */
export type Archetype = 'tube' | 'shophouse' | 'villa' | 'apartment' | 'office' | 'civic' | 'industrial' | 'temple' | 'church' | 'generic';
/** Where the height came from, best first (#3). */
export type HeightSource = 'osm' | 'gob' | 'overture' | 'heuristic';
/** 'gob' = inferred from the Google 2.5D raster where no footprint exists (#16). */
export type FootprintSource = 'osm' | 'overture' | 'gob' | 'demo';

export interface Building {
  id: string;
  polygon: Polygon;
  /** Height in meters (walls only, without roof). */
  height: number;
  minHeight: number;
  kind: string;
  roof: RoofShape;
  roofHeight?: number;
  color?: string;
  roofColor?: string;
  material?: FacadeMaterial;
  archetype?: Archetype;
  heightSource: HeightSource;
  footprintSource: FootprintSource;
  levels?: number;
  name?: string;
  address?: string;
  /** A building:part; its outline building is not drawn (Simple 3D Buildings). */
  isPart?: boolean;
  /** One lot of a row block split into tube houses (#16). */
  lot?: boolean;
  /** Style values that came from tags (kept when restyling after a height change). */
  tagged?: { roof?: RoofShape; color?: string; roofColor?: string; material?: FacadeMaterial };
  /** OSM tags kept for archetype detection (OSM buildings only). */
  tags?: Record<string, string>;
}

export type RoadClass = 'motorway' | 'primary' | 'secondary' | 'tertiary' | 'residential' | 'service' | 'path';

export interface Road {
  id: string;
  line: LngLat[];
  cls: RoadClass;
  width: number;
  lanes: number;
  oneway: boolean;
  /** Vertical layer; >0 means bridge / flyover. */
  layer: number;
  bridge: boolean;
  tunnel: boolean;
  name?: string;
  /** OSM `surface` tag when mapped (asphalt, dirt, gravel…); absent in older snapshots. */
  surface?: string;
}

export interface Rail {
  id: string;
  line: LngLat[];
  kind: string;
  layer: number;
  bridge: boolean;
  tunnel: boolean;
}

export interface AreaFeature {
  id: string;
  polygon: Polygon;
  kind: 'water' | 'park' | 'grass' | 'forest' | 'plaza' | 'parking' | 'field' | 'sand';
  /**
   * Finer source class kept when it drives detail (Realism Round 4): 'pitch'
   * (sports pitch), 'orchard' / 'vineyard' (plantations, no paddy bunds),
   * 'cemetery', 'scrub', 'wetland', 'meadow', 'quarry', and satellite
   * land-cover tints 'cover-forest' / 'cover-barren' / 'cover-crop' /
   * 'cover-shrub' / 'cover-grass' / 'cover-urban' (Overture land_cover layer,
   * ground palette only — never bunds or tree scatter).
   */
  sub?: string;
}

export interface Waterway {
  id: string;
  line: LngLat[];
  width: number;
  /** Seasonal/intermittent channel (OSM intermittent=yes, Overture is_intermittent): dry bed most of the year. */
  intermittent?: boolean;
}

export interface PointOfInterest {
  id: string;
  pos: LngLat;
  name: string;
  kind: string;
}

/**
 * A mapped linear barrier (Realism Round 5): OSM barrier=wall/fence ways and
 * Overture infrastructure barrier features. Compound walls and fences are
 * real, visible street furniture in this town; until now only hand-built
 * MAH-zone walls rendered.
 */
export interface Barrier {
  id: string;
  line: LngLat[];
  kind: 'wall' | 'fence';
}

/** A mapped transmission line (OSM power=line / Overture power_line). */
export interface PowerLine {
  id: string;
  line: LngLat[];
}

/**
 * ROUND 150 Shuklaphanta twin: OSM protected-area boundary retained as
 * data (boundary=protected_area / leisure=nature_reserve). Geometry is
 * community-mapped APPROXIMATION, never a surveyed gazette polygon;
 * it is NOT filled (the real grassland/forest/water inside renders),
 * it anchors habitat classification + wildlife placement only.
 */
export interface ProtectedArea {
  id: string;
  name?: string;
  protectClass?: string;
  polygon: Polygon;
}

export interface CityStats {
  footprints: Record<FootprintSource, number>;
  heights: Record<HeightSource, number>;
  /** Attribution lines for the data actually used. */
  attributions: string[];
}

export interface CityData {
  stats?: CityStats;
  bbox: BBox;
  buildings: Building[];
  roads: Road[];
  rails: Rail[];
  areas: AreaFeature[];
  waterways: Waterway[];
  trees: LngLat[];
  pois: PointOfInterest[];
  /**
   * Realism Round 5: mapped infrastructure the pipelines used to drop —
   * compound walls/fences, transmission towers and lines. Optional:
   * frozen snapshots and older fixtures simply have none.
   */
  barriers?: Barrier[];
  powerTowers?: LngLat[];
  powerLines?: PowerLine[];
  /** ROUND 150: OSM protected boundaries (Shuklaphanta NP); absent in snapshots. */
  protectedAreas?: ProtectedArea[];
  source: string;
}

export type ProgressStep = 'osm' | 'overture' | 'heights' | 'merge' | 'build';
export type ProgressFn = (step: ProgressStep, fraction: number, detail?: string) => void;
