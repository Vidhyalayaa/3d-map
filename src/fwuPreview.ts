/** Dev-only visual-proof harness: renders the FWU monument alone in
 * daylight from fixed cameras (?view=gate-out|gate-in|engineering|library|aerial)
 * so model screenshots can be compared with latest photos. Not in build inputs. */
import * as THREE from 'three';
import { LocalProjection } from './geo/projection';
import { applyFwuTextures, buildFwu, FWU_CENTER } from './scene/fwu';

const bbox = { west: FWU_CENTER.lon - 0.006, east: FWU_CENTER.lon + 0.006, south: FWU_CENTER.lat - 0.004, north: FWU_CENTER.lat + 0.004 };
const proj = new LocalProjection(bbox);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#bcd6e8');
scene.fog = new THREE.Fog('#bcd6e8', 700, 1600);
const sun = new THREE.DirectionalLight('#fff2dd', 2.6);
sun.position.set(-180, 260, -120);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -380; sun.shadow.camera.right = 380;
sun.shadow.camera.top = 380; sun.shadow.camera.bottom = -380;
scene.add(sun, new THREE.HemisphereLight('#cfe4f5', '#8a7a5c', 0.9));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1200), new THREE.MeshStandardMaterial({ color: '#b3a37e' }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true;
scene.add(ground);
const fwu = buildFwu(proj, bbox);
if (fwu) { applyFwuTextures(fwu); scene.add(fwu); }

// World coords: FWU group at offset (-29, 80) from centre; gate local (30,-163).
const VIEWS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  'gate-out': { pos: [1, 4, -122], look: [1, 5, -83] },
  'gate-in': { pos: [1, 4, -44], look: [1, 5, -83] },
  engineering: { pos: [1, 5, 288], look: [1, 6, 222] },
  library: { pos: [-89, 5, 128], look: [-89, 5, 176] },
  aerial: { pos: [-260, 300, -240], look: [0, 0, 60] },
};
const view = VIEWS[new URLSearchParams(location.search).get('view') ?? 'aerial'] ?? VIEWS.aerial;
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 3000);
camera.position.set(...view.pos);
camera.lookAt(...view.look);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap /* R107: PCFSoft removed in three 0.186 */;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
renderer.render(scene, camera);
(window as unknown as { __fwuReady: boolean }).__fwuReady = true;
