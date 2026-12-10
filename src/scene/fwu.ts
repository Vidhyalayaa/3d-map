import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BBox } from '../data/types';
import type { LocalProjection } from '../geo/projection';

/**
 * Far Western University hero monument, hand-modelled from Google Earth
 * reference (docs/realism-2026-12-10/FWU-REFERENCE.md, imagery 17 Jan 2025).
 * Local metres relative to campus centre: x east, z south. Buildings sit in
 * the southern strip; open dry fields dominate the north, as in the imagery.
 * Storeys/windows are approximate — tilted satellite cannot resolve them.
 */
export const FWU_CENTER = { lat: 28.9548, lon: 80.1777 };
export const FWU_SIZE_M = { width: 600, depth: 340 };
/** ESA WorldCover 10m 2021 v200 tile N27E078, pixels sampled 10 Dec 2026
 * over campus bbox (2812 px): tree .584 grass .153 cropland .187 built .073
 * bare .002. Sentinel-2 L2A S2A_44RMT_20261208: NDVI mean .49, >0.3 on
 * 93.9% of campus pixels. Ground/tree density below follows these real
 * fractions, not synthetic guess. */
export const FWU_LANDCOVER = { tree: 0.584, grass: 0.153, cropland: 0.187, built: 0.073, bare: 0.002, ndviMean: 0.49 };

export function fwuInBBox(b: BBox): boolean {
  return FWU_CENTER.lon >= b.west && FWU_CENTER.lon <= b.east && FWU_CENTER.lat >= b.south && FWU_CENTER.lat <= b.north;
}

const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string, doubleSide = false): THREE.MeshLambertMaterial {
  const key = doubleSide ? color + '|ds' : color;
  let m = mats.get(key);
  if (!m) mats.set(key, (m = new THREE.MeshLambertMaterial({ color, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide })));
  return m;
}

export function buildFwu(proj: LocalProjection, bbox: BBox): THREE.Group | null {
  if (!fwuInBBox(bbox)) return null;
  const [ox, oz] = proj.project([FWU_CENTER.lon, FWU_CENTER.lat]);
  const g = new THREE.Group();
  g.name = 'far-western-university';
  g.position.set(ox, 0, oz);

  const box = (x: number, z: number, w: number, d: number, h: number, color: string, y = h / 2, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = h > 1;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const flat = (x: number, z: number, w: number, d: number, color: string, ry = 0, y = 0.06) =>
    box(x, z, w, d, 0.12, color, y, ry);

  // ---- Grounds: dry straw campus, two big fields, dirt tracks ----
  // Trapezoid campus ground (narrower north edge), as in imagery.
  const trap = new THREE.Shape([
    new THREE.Vector2(-270, 170), new THREE.Vector2(285, 170),
    new THREE.Vector2(300, -170), new THREE.Vector2(-300, -170),
  ]);
  const trapMesh = new THREE.Mesh(new THREE.ShapeGeometry(trap), mat('#a9a06b'));
  trapMesh.rotation.x = -Math.PI / 2;
  trapMesh.position.y = 0.03;
  trapMesh.receiveShadow = true;
  g.add(trapMesh);
  flat(-195, -45, 200, 130, '#b3a878'); // west field: dry-grass mix (WorldCover grass+crop)
  flat(95, -55, 250, 120, '#8f9a5c'); // centre/east field: NDVI .49 green-olive
  // Curved-ish dirt track west field + diagonal tracks east field (segments).
  const track = (x1: number, z1: number, x2: number, z2: number, w = 3) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    flat((x1 + x2) / 2, (z1 + z2) / 2, len, w, '#d8c49a', -Math.atan2(z2 - z1, x2 - x1), 0.1);
  };
  track(-285, -95, -120, -105); track(-120, -105, -100, 5); track(-100, 5, -280, 15);
  track(-280, 15, -285, -95); // close the curved west-field track loop
  track(-20, -110, 210, 0); track(210, -110, -10, 5); track(40, -115, 60, 10, 2.4);
  track(-30, -60, 150, 8, 2); track(120, -112, 205, -20, 2); // extra desire lines
  // Worn cricket pitch strip, centre/east field (dry-season Terai campus).
  flat(105, -48, 20, 3, '#cbb27e', 0.35, 0.11);
  box(96, -51.5, 0.18, 0.18, 0.7, '#e8e2d2'); box(114, -44.5, 0.18, 0.18, 0.7, '#e8e2d2'); // stumps

  // ---- Building helper: walls + roof form + parapet/window strips ----
  type Roof = 'flat' | 'gable' | 'hip';
  const building = (
    x: number, z: number, w: number, d: number, h: number,
    wall: string, roofColor: string, roof: Roof = 'flat', ry = 0,
  ) => {
    const b = new THREE.Group();
    b.position.set(x, 0, z);
    b.rotation.y = ry;
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(wall));
    walls.position.y = h / 2;
    walls.castShadow = walls.receiveShadow = true;
    b.add(walls);
    // Window bands on long facades (approximate; not resolved in imagery).
    const floors = Math.max(1, Math.round(h / 3.2));
    for (let f = 0; f < floors; f++) {
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 1.1, 0.15), mat('#33424a'));
        strip.position.set(0, 1.9 + f * 3.2, s * (d / 2 + 0.08));
        b.add(strip);
        // Mullions break the toy uniform band into individual windows.
        const nWin = Math.max(2, Math.floor(w / 3.4));
        for (let wi = 0; wi <= nWin; wi++) {
          const mull = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, 0.2), mat(wall));
          mull.position.set(-w * 0.46 + (wi / nWin) * w * 0.92, 1.9 + f * 3.2, s * (d / 2 + 0.09));
          b.add(mull);
        }
        // Window AC boxes, minute facade detail (Terai heat).
        for (let wi = 0; wi < nWin; wi += 3) {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.65, 0.45), mat('#c9cdd1'));
          ac.position.set(-w * 0.4 + wi * 3.4, 1.15 + f * 3.2, s * (d / 2 + 0.3));
          b.add(ac);
        }
      }
    }
    if (roof === 'flat') {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6), mat(roofColor));
      slab.position.y = h + 0.25;
      slab.castShadow = slab.receiveShadow = true;
      b.add(slab);
      // Parapet upstand.
      for (const [px, pz, pw, pd] of [
        [0, -d / 2, w, 0.35], [0, d / 2, w, 0.35], [-w / 2, 0, 0.35, d], [w / 2, 0, 0.35, d],
      ] as const) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(pw, 0.9, pd), mat(wall));
        p.position.set(px, h + 0.7, pz);
        b.add(p);
      }
      // Black rooftop tank + stair-head room, Terai signature.
      // Rooftop drums/tanks cluster: black Sintex + blue drums with lids,
      // the minute detail Deep asked to see. Count scales with roof area.
      const nDrums = Math.max(2, Math.min(7, Math.round((w * d) / 260)));
      for (let di = 0; di < nDrums; di++) {
        const dx = w * 0.32 - (di % 3) * 2.3, dz = d * 0.22 - Math.floor(di / 3) * 2.3;
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.35, 12),
          mat(di % 3 === 2 ? '#1f4e79' : '#1c1c1e'));
        drum.position.set(dx, h + 1.18, dz);
        drum.castShadow = true;
        b.add(drum);
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.16, 12), mat('#2c2c2e'));
        lid.position.set(dx, h + 1.93, dz);
        b.add(lid);
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.05, 5, 14), mat('#333336'));
        rib.rotation.x = Math.PI / 2;
        rib.position.set(dx, h + 1.2, dz);
        b.add(rib);
      }
      // Downpipe from roof edge to ground.
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, h, 6), mat('#8a8f94'));
      pipe.position.set(w / 2 - 0.4, h / 2, d / 2 + 0.25);
      b.add(pipe);
      const stair = new THREE.Mesh(new THREE.BoxGeometry(4, 2.2, 3.4), mat(wall));
      stair.position.set(-w * 0.3, h + 1.35, -d * 0.18);
      stair.castShadow = true;
      b.add(stair);
    } else {
      // Gable/hip prism along x.
      const rh = Math.min(3.2, d * 0.28);
      const inset = roof === 'hip' ? Math.min(w * 0.22, d * 0.7) : 0;
      const hw = w / 2 + 0.5, hd = d / 2 + 0.5;
      const v = [
        -hw, h, -hd, hw, h, -hd, hw, h, hd, -hw, h, hd,
        -hw + inset, h + rh, 0, hw - inset, h + rh, 0,
      ];
      const idx = [0, 1, 5, 0, 5, 4, 3, 5, 2, 3, 4, 5, 0, 4, 3, 1, 2, 5];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat(roofColor, true));
      m.castShadow = m.receiveShadow = true;
      b.add(m);
    }
    g.add(b);
    return b;
  };
  const wallRun = (x1: number, z1: number, x2: number, z2: number, color = '#d8cfc0', h = 2.2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    box((x1 + x2) / 2, (z1 + z2) / 2, len, 0.4, h, color, h / 2, -Math.atan2(z2 - z1, x2 - x1));
  };
  const walledRect = (cx: number, cz: number, w: number, d: number, color?: string) => {
    wallRun(cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, color);
    wallRun(cx - w / 2, cz + d / 2, cx + w / 2, cz + d / 2, color);
    wallRun(cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, color);
    wallRun(cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, color);
  };

  // ---- West: Sudhurpaschim U-block, dark flat roof, courtyard north ----
  building(-225, 132, 80, 18, 10, '#e8e0d0', '#33363a');
  building(-261, 105, 14, 40, 10, '#e8e0d0', '#33363a');
  building(-189, 105, 14, 40, 10, '#e8e0d0', '#33363a');
  flat(-225, 108, 58, 34, '#bfa87c', 0, 0.08); // courtyard earth
  flat(-225, 108, 4, 34, '#d8c49a', 0, 0.11); // courtyard centre path
  flat(-225, 100, 58, 3, '#d8c49a', 0, 0.11);
  box(-225, 84, 10, 2.4, 0.5, '#cbbfa8', 0.25); // north entrance steps to courtyard
  box(-225, 82.6, 12, 1.2, 0.28, '#b8a888', 0.14);

  // ---- Library/Management: cyan + white facade, white roof, blue ends ----
  building(-115, 122, 70, 25, 12, '#f0ece0', '#f2efe6');
  box(-115, 109.2, 70, 0.6, 12, '#2fa8b5'); // cyan principal (north) facade only
  // Dark window rows ON the cyan facade (place photo) + white trim bands;
  // the generic strips sit behind the cyan slab, so redraw them in front.
  for (let f = 0; f < 4; f++) {
    box(-115, 108.82, 64, 0.18, 1.15, '#22333c', 1.9 + f * 3.2);
    box(-115, 108.86, 70, 0.2, 0.45, '#f5f5f0', 0.55 + f * 3.2); // white horizontal band
    for (let wi = 0; wi <= 16; wi++) box(-147 + wi * 4, 108.8, 0.7, 0.2, 1.3, '#2fa8b5', 1.9 + f * 3.2);
  }
  box(-115, 108.7, 12, 1.6, 3.4, '#1d6f7a', 1.7); // recessed main entrance, north
  box(-115, 107.6, 16, 2.2, 0.4, '#d8d2c2', 3.7); // entrance canopy
  for (let i = 0; i < 3; i++) box(-115, 106.6 - i * 0.9, 14 - i * 2, 0.9, 0.3, '#cbbfa8', 0.15 + i * 0.28); // steps
  // Roof ends per reference: small bright-blue section east, dark-blue west.
  box(-82, 122, 7, 20, 12.5, '#2b7cd3');
  box(-148, 122, 7, 20, 12.5, '#173a5e');
  // Speckled/patched white roof texture (material unconfirmed in imagery).
  for (let i = 0; i < 14; i++) {
    const sx = -142 + ((i * 37) % 56), sz = 114 + ((i * 23) % 16);
    flat(sx, sz, 5 + (i % 3) * 2.4, 3.4, i % 2 ? '#ddd8c8' : '#cfc9b8', 0, 12.56);
  }
  walledRect(-115, 122, 92, 52, '#2563a8'); // blue boundary wall
  flat(-115, 100, 84, 10, '#7d9a55', 0, 0.09); // lawn strip

  // ---- Engineering: walled complex, south donut + north U/E, grey roofs ----
  flat(45, 118, 140, 112, '#c9b489', 0, 0.05);
  // South donut ~60x50 around courtyard.
  building(35, 152, 60, 13, 12, '#a8d3d8', '#8d9299'); // pale turquoise, photo-verified
  building(35, 115, 60, 13, 12, '#a8d3d8', '#8d9299');
  building(8.5, 133.5, 13, 24, 12, '#9fcbd2', '#8d9299');
  building(61.5, 133.5, 13, 24, 12, '#9fcbd2', '#8d9299');
  flat(35, 133.5, 40, 24, '#a8a06a', 0, 0.09); // courtyard
  // North U/E ~50x35.
  building(35, 82, 50, 12, 11, '#aed6da', '#969ca3');
  building(13, 97, 12, 20, 11, '#aed6da', '#969ca3');
  building(57, 97, 12, 20, 11, '#aed6da', '#969ca3');
  building(35, 97, 26, 9, 11, '#aed6da', '#969ca3'); // E middle bar
  building(92, 150, 22, 14, 6, '#e5ddca', '#2563a8', 'gable'); // blue annex SE
  wallRun(-26, 61, 116, 61); wallRun(-26, 61, -26, 175); wallRun(116, 61, 116, 175);
  // Photo-verified Engineering detail (user-uploaded place photos, reference
  // only): dark-blue glass curtain corner, purple sign band, entrance steps,
  // brick walkway, metal gate in low turquoise wall, arched walkway columns.
  box(9, 158.8, 13, 0.7, 12, '#173a5e'); // glass curtain, south facade west end
  box(2.2, 152, 0.7, 13, 12, '#1d4568'); // glass curtain wraps west corner
  for (let i = 0; i < 4; i++) box(9, 159.3, 13, 0.25, 0.35, '#7fa8c9', 2.6 + i * 3.1); // glass floor bands
  box(38, 158.9, 26, 0.5, 1.7, '#5b3a8e', 10.6); // purple School of Engineering sign band
  for (let i = 0; i < 4; i++) box(30, 161.5 + i * 0.9, 16 - i * 1.6, 0.9, 0.32, '#cbbfa8', 0.16 + i * 0.3); // entrance steps
  flat(30, 168, 5, 10, '#a9705a', 0, 0.12); // brick walkway to compound gate
  box(24.5, 175, 0.35, 0.35, 3.2, '#3c444a'); box(35.5, 175, 0.35, 0.35, 3.2, '#3c444a'); // gate posts
  for (let i = 0; i < 9; i++) box(25.8 + i * 1.1, 175, 0.14, 0.14, 2.6, '#55606a', 1.3); // metal gate bars
  box(30, 175, 11, 0.18, 0.3, '#55606a', 2.75);
  wallRun(-26, 175, 24, 175, '#7fb6bd', 1.5); wallRun(36, 175, 116, 175, '#7fb6bd', 1.5); // low turquoise front wall
  for (let i = 0; i < 7; i++) box(14 + i * 7, 106.5, 0.8, 0.8, 4.6, '#e8e2d2'); // arched walkway columns, north block
  box(35, 106.5, 46, 2.6, 0.5, '#d8d2c2', 4.85); // walkway canopy slab
  // Cricket nets east of complex: pale strips + net posts and top rails.
  for (let i = 0; i < 3; i++) {
    flat(128, 105 + i * 16, 20, 3.4, '#d9c9a3', 0, 0.1);
    for (const px of [119, 128, 137]) for (const pz of [-1.7, 1.7])
      box(px, 105 + i * 16 + pz, 0.16, 0.16, 3.4, '#4a545c');
    box(128, 105 + i * 16 - 1.7, 19, 0.12, 0.12, '#6a747c', 3.4);
    box(128, 105 + i * 16 + 1.7, 19, 0.12, 0.12, '#6a747c', 3.4);
  }

  // ---- East pair + SW ancillary: orange hipped, blue gable ----
  // Reference: east pair is long NORTH-SOUTH on the NE edge along the east
  // road, in dense trees — rotated 90 degrees, not E-W in the south strip.
  building(262, -28, 35, 12, 6, '#f3ead8', '#d96f26', 'hip', Math.PI / 2);
  building(262, 22, 40, 12, 6, '#f3ead8', '#2563a8', 'gable', Math.PI / 2);
  flat(262, -3, 22, 96, '#bfa87c', 0, 0.07); // bare-earth apron around east pair
  track(238, 48, 262, 8, 2.6); // dirt path west to east pair
  building(-262, 152, 30, 12, 6, '#f3ead8', '#d96f26', 'hip');
  building(-228, 158, 16, 9, 4.5, '#e5ddca', '#2563a8', 'gable');
  building(160, 78, 18, 10, 5, '#eee6d4', '#2563a8', 'gable');
  building(-160, 70, 14, 9, 4.5, '#eee6d4', '#3a6ea8', 'gable');

  // ---- Gate + drive + formal hedged entrance garden (no invented arch) ----
  flat(30, -118, 9, 88, '#b9a888', 0, 0.09); // drive from north gate
  flat(12, -62, 7, 42, '#b9a888', 0.42, 0.09); // split west around garden
  flat(50, -62, 7, 42, '#b9a888', -0.42, 0.09); // split east around garden
  flat(30, 8, 8, 104, '#b9a888', 0, 0.09); // drive continues south to buildings
  flat(-2, 58, 58, 7, '#b9a888', 0, 0.09); // spur west toward library/engineering
  // Approach road outside north gate, curving in from north-east.
  flat(78, -172, 96, 8, '#a89a80', -0.18, 0.08);
  building(48, -140, 14, 10, 4.5, '#f0e8d8', '#2563a8', 'gable'); // guard building east of drive
  box(41, -140, 0.5, 4, 2.6, '#33424a', 1.3); // guard window facing drive
  // Formal RECTANGULAR entrance garden (reference): hedged plots, cross
  // paths, four lawn beds — not a circular island.
  flat(30, -72, 44, 30, '#6f9250', 0, 0.14);
  for (const [bx, bz] of [[19, -80], [41, -80], [19, -64], [41, -64]] as const) {
    flat(bx, bz, 17, 11, '#7da35a', 0, 0.2); // lawn bed
    box(bx, bz - 5.8, 18, 1.1, 1.0, '#3f6b35', 0.5); box(bx, bz + 5.8, 18, 1.1, 1.0, '#3f6b35', 0.5);
    box(bx - 8.8, bz, 1.1, 12.4, 1.0, '#3f6b35', 0.5); box(bx + 8.8, bz, 1.1, 12.4, 1.0, '#3f6b35', 0.5);
    // Flower dots in beds, minute garden detail.
    for (let fi = 0; fi < 6; fi++)
      box(bx - 6 + fi * 2.4, bz + (fi % 2 ? 2.6 : -2.6), 0.7, 0.7, 0.55, fi % 3 ? '#c94f4f' : '#e8b13c', 0.45);
  }
  flat(30, -72, 44, 3.2, '#d8c49a', 0, 0.24); // cross path E-W
  flat(30, -72, 3.2, 30, '#d8c49a', 0, 0.24); // cross path N-S
  box(30, -72, 2.2, 2.2, 1.1, '#d8cfc0', 0.55); // centre plinth (no invented statue)
  // Gate pillars only (design not resolvable in imagery).
  box(24, -163, 1.4, 1.4, 3.4, '#e8e0d0');
  box(36, -163, 1.4, 1.4, 3.4, '#e8e0d0');

  // ---- Boundary: mixed, per reference — clear wall on north (gate gap),
  // partial east/west segments, south is road + ditch + tree line, not wall.
  wallRun(-298, -163, 20, -163); wallRun(40, -163, 298, -163);
  wallRun(298, -163, 298, 40); wallRun(298, 90, 298, 168); // east, gap mid
  wallRun(-298, -163, -298, -30); wallRun(-298, 60, -298, 168); // west, gap mid
  flat(0, 171, 596, 3.4, '#5f7050', 0, 0.08); // south ditch/canal line
  flat(0, 176, 596, 6, '#9a8f78', 0, 0.07); // south main road dusty shoulder
  // Boundary wall coping + pillars at intervals, minute detail.
  for (let x = -290; x <= 290; x += 29) {
    if (Math.abs(x - 30) < 16) continue;
    box(x, -163, 0.9, 0.9, 2.7, '#cfc4ae');
  }

  // ---- Trees: instanced broadleaf boundary + poplar row + courtyard ----
  const spots: [number, number, number][] = [];
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let x = -290; x <= 290; x += 14) { // north + south boundaries, dense
    if (Math.abs(x - 30) > 14) spots.push([x + rnd() * 6 - 3, -152 + rnd() * 6, 0.9 + rnd() * 0.5]);
    spots.push([x + rnd() * 6 - 3, 158 + rnd() * 6, 0.9 + rnd() * 0.5]);
  }
  for (let z = -140; z <= 150; z += 15) { // east dense, west sparser
    spots.push([286 + rnd() * 6, z + rnd() * 6, 0.95 + rnd() * 0.55]);
    if (rnd() < 0.55) spots.push([-288 + rnd() * 6, z + rnd() * 6, 0.85 + rnd() * 0.5]);
  }
  for (let i = 0; i < 84; i++) { // informal clusters east + around buildings
    spots.push([150 + rnd() * 130, 55 + rnd() * 110, 0.8 + rnd() * 0.6]);
  }
  spots.push([35, 133, 1.25]); // donut courtyard tree
  spots.push([-225, 96, 1.05], [-245, 118, 0.9], [-205, 118, 0.9]); // U courtyard trees
  spots.push([14, -88, 0.95], [46, -88, 0.95], [14, -56, 0.9], [46, -56, 0.9]); // garden corners
  spots.push([244, -44, 1.15], [244, -8, 1.1], [244, 34, 1.15], [280, 2, 1.05]); // east pair in dense trees
  spots.push([-115, 92, 1.1], [-140, 145, 1.0], [-88, 146, 1.0]);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 3.4, 6), mat('#5d4630'), spots.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(4.2, 1), mat('#41663a'), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  spots.forEach(([x, z, sc], i) => {
    e.set(0, rnd() * Math.PI, 0); q.setFromEuler(e);
    p.set(x, 1.7 * sc, z); s.set(sc, sc, sc);
    trunk.setMatrixAt(i, m4.compose(p, q, s));
    p.set(x, (3.4 + 3.1) * sc, z); s.set(sc * (0.95 + rnd() * 0.3), sc * 0.82, sc * (0.95 + rnd() * 0.3));
    crown.setMatrixAt(i, m4.compose(p, q, s));
  });
  trunk.castShadow = crown.castShadow = true;
  g.add(trunk, crown);
  // Ground patch variation: olive/bare/grass patches, seeded, so fields
  // are not one flat toy colour. Proportions echo WorldCover fractions.
  const patchCols = ['#97a35f', '#b3a878', '#7d8f52', '#c0af7e'];
  for (let i = 0; i < 90; i++) {
    const px = -285 + rnd() * 570, pz = -155 + rnd() * 205;
    flat(px, pz, 14 + rnd() * 34, 9 + rnd() * 22, patchCols[i % 4], rnd() * 0.6, 0.07);
  }
  // Poplar-like row, south-central field: slim tall cones.
  const poplars = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 11, 7), mat('#4a7040'), 16);
  for (let i = 0; i < 16; i++) {
    p.set(-70 + i * 9, 5.5, 28 + (i % 2) * 2);
    s.set(1, 0.9 + (i % 3) * 0.12, 1);
    poplars.setMatrixAt(i, m4.compose(p, q.identity(), s));
  }
  poplars.castShadow = true;
  g.add(poplars);

  mergeStatic(g);
  return g;
}

/**
 * Optimisation: the minute-detail pass creates ~2,200 tiny meshes (mullions,
 * AC boxes, drums, gate bars...), each a draw call. Merge all static meshes
 * by material + shadow flags into a handful of meshes. Thin/small parts go
 * to a `detail-fwu` group, which CityScene's existing LOD toggle hides when
 * the camera is >700 m from its target (invisible at that range anyway).
 * Instanced trees/poplars stay instanced. Triangles unchanged.
 */
function mergeStatic(g: THREE.Group): void {
  const saved = g.position.clone();
  g.position.set(0, 0, 0);
  g.updateMatrixWorld(true);
  const buckets = new Map<string, { geos: THREE.BufferGeometry[]; material: THREE.Material; cast: boolean; receive: boolean; detail: boolean }>();
  const originals: THREE.Mesh[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    originals.push(m);
    const geo = m.geometry.clone();
    geo.deleteAttribute('uv'); // custom roof prism has no uv; Lambert needs none
    geo.applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox();
    const size = new THREE.Vector3();
    geo.boundingBox!.getSize(size);
    const dims = [size.x, size.y, size.z].sort((a, b) => b - a);
    const detail = dims[1] <= 1.2; // thin/small minute detail
    const key = `${(m.material as THREE.Material).uuid}|${m.castShadow}|${m.receiveShadow}|${detail}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { geos: [], material: m.material as THREE.Material, cast: m.castShadow, receive: m.receiveShadow, detail }));
    b.geos.push(geo);
  });
  for (const m of originals) { m.removeFromParent(); m.geometry.dispose(); }
  const detailGroup = new THREE.Group();
  detailGroup.name = 'detail-fwu';
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((geo) => geo.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    (b.detail ? detailGroup : g).add(mesh);
  }
  if (detailGroup.children.length) g.add(detailGroup);
  g.position.copy(saved);
}
