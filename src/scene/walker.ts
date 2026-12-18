import * as THREE from 'three';

/**
 * The human system: ONE parametric rig, many people.
 *
 * createHuman(params) builds a low-poly person (~60 small
 * meshes on shared geometry) whose proportions genuinely
 * vary: height 1.25-1.95 m, build slim-to-heavy, child /
 * youth / adult / older reads, male and female variants,
 * skin tones, hair styles and colours, and outfit combos
 * (shirt+trousers, t-shirt+shorts or +trousers, dress,
 * jacket). The player character — the boy — is one preset
 * (BOY), so the player and the ambient crowd share the rig
 * and the gait: faces, clothing detail, joint spheres and
 * heel-to-toe foot roll for everyone.
 *
 * Rig (names are the animation contract):
 *   root
 *   ├─ leg-l / leg-r     thigh pivots at the hips
 *   │    └─ shin-l/r     knee pivots (sphere joint)
 *   │         └─ foot-l/r  ankle pivots — the foot ROLLS
 *   └─ body              pelvis + torso; bobs, leans, breathes
 *        ├─ head         face, hair, optional cap
 *        ├─ arm-l / arm-r   shoulder pivots
 *        │    └─ fore-l/r   elbow pivots (sphere joint), hands
 *        └─ skirt        only on the dress outfit; sways
 */

export type HairStyle = 'cap' | 'short' | 'long' | 'bun' | 'ponytail' | 'bald';
export type Outfit = 'shirt-trousers' | 'tshirt-shorts' | 'tshirt-trousers' | 'dress' | 'jacket-trousers';
export type AgeRead = 'child' | 'youth' | 'adult' | 'older';

export interface HumanParams {
  /** Target height in metres (the rig lands within ~2 cm). */
  height: number;
  /** 0 = slim, 1 = heavy. Drives every width, not just the belly. */
  build: number;
  female: boolean;
  age: AgeRead;
  skin: string;
  hairColor: string;
  hair: HairStyle;
  /** Top colour (shirt / t-shirt / dress). */
  top: string;
  /** Bottom colour (trousers / shorts / jacket when outfit is a jacket). */
  bottom: string;
  outfit: Outfit;
  capColor?: string;
}

const AGE_ADULT: Record<AgeRead, number> = { child: 0, youth: 0.55, adult: 1, older: 1 };

const BOX = new THREE.BoxGeometry(1, 1, 1);
const BALL = new THREE.SphereGeometry(1, 10, 8);
const MATS = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, roughness = .85): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}`;
  let m = MATS.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness }); MATS.set(key, m); }
  return m;
}
function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

function part(material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(BOX, material);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
function ball(material: THREE.Material, r: number, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(BALL, material);
  m.scale.setScalar(r);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

export function createHuman(p: HumanParams): THREE.Group {
  const s = p.height / 1.775; // vertical scale against the boy's frame
  const wf = THREE.MathUtils.lerp(.82, 1.32, p.build); // width factor
  const headBoost = THREE.MathUtils.lerp(1.30, 1.0, AGE_ADULT[p.age]);
  const hs = s * headBoost; // head-internal scale
  const skin = mat(p.skin, .8);
  const top = mat(p.top);
  const topDark = mat(shade(p.top, .78));
  const bottom = mat(p.bottom, .9);
  const bottomDark = mat(shade(p.bottom, .8), .9);
  const hairM = mat(p.hairColor, .95);
  const dark = mat('#191411', .6);
  const shoeM = mat('#3a332c', .65);
  const soleM = mat('#cbb9a0', .9);
  const beltM = mat('#33261a', .7);
  const buckleM = new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: .35, metalness: .7 });

  const fem = p.female ? 1 : 0;
  const chestW = .335 * wf * (fem ? .95 : 1);
  const pelvisW = .285 * wf * (fem ? 1.10 : 1);
  const thighW = .12 * THREE.MathUtils.lerp(.9, 1.3, p.build);
  const dress = p.outfit === 'dress';
  const shorts = p.outfit === 'tshirt-shorts';
  const jacket = p.outfit === 'jacket-trousers';

  const root = new THREE.Group();
  root.name = 'human';
  root.userData.human = p;

  // --- Legs ---
  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'l' : 'r';
    const hip = new THREE.Group();
    hip.name = `leg-${tag}`;
    hip.position.set(side * 0.10 * wf, 0.95 * s, 0);
    if (dress) {
      part(skin, thighW, .44 * s, thighW, 0, -.21 * s, 0, hip); // bare thigh under the skirt
    } else if (shorts) {
      part(bottom, thighW + .012, .26 * s, thighW + .012, 0, -.12 * s, 0, hip); // shorts leg
      part(skin, thighW - .01, .20 * s, thighW - .01, 0, -.335 * s, 0, hip); // bare thigh below
    } else {
      part(bottom, thighW, .44 * s, thighW, 0, -.21 * s, 0, hip);
      part(bottomDark, .014, .40 * s, .004, 0, -.21 * s, -thighW / 2 - .002, hip); // crease
    }
    const knee = new THREE.Group();
    knee.name = `shin-${tag}`;
    knee.position.set(0, -.44 * s, 0);
    ball(dress || shorts ? skin : bottom, .062 * wf, 0, 0, 0, knee);
    if (dress || shorts) {
      part(skin, thighW - .018, .40 * s, thighW - .018, 0, -.19 * s, 0, knee); // bare shin
    } else {
      part(bottom, thighW - .018, .40 * s, thighW - .018, 0, -.19 * s, 0, knee);
      part(bottomDark, .012, .36 * s, .004, 0, -.19 * s, -(thighW - .018) / 2 - .002, knee);
    }
    const foot = new THREE.Group();
    foot.name = `foot-${tag}`;
    foot.position.set(0, -.42 * s, 0);
    part(soleM, .115 * wf, .03 * s, .26 * s, 0, -.075 * s, -.045 * s, foot);
    part(beltM, .11 * wf, .045 * s, .06 * s, 0, -.067 * s, .075 * s, foot);
    part(shoeM, .105 * wf, .065 * s, .17 * s, 0, -.035 * s, -.02 * s, foot);
    part(shoeM, .105 * wf, .05 * s, .09 * s, 0, -.045 * s, -.115 * s, foot);
    // ROUND 112 shoe detail: toe cap + two lace strips (plain
    // two-box shoes read as blocks at street distance).
    part(mat('#2c2620', .6), .107 * wf, .04 * s, .035 * s, 0, -.05 * s, -.145 * s, foot);
    part(soleM, .07 * wf, .012 * s, .02 * s, 0, -.004 * s, -.055 * s, foot);
    part(soleM, .07 * wf, .012 * s, .02 * s, 0, -.008 * s, -.095 * s, foot);
    knee.add(foot);
    hip.add(knee);
    root.add(hip);
  }

  // --- Body ---
  const body = new THREE.Group();
  body.name = 'body';
  if (!dress) part(bottom, pelvisW, .17 * s, .18 * wf, 0, .925 * s, 0, body); // pelvis
  if (p.outfit === 'shirt-trousers' || jacket) {
    part(beltM, pelvisW + .02, .055 * s, .195 * wf, 0, 1.03 * s, 0, body);
    part(buckleM, .07, .038 * s, .012, 0, 1.03 * s, -.10 * wf, body);
  }
  part(top, .295 * wf, .22 * s, .185 * wf, 0, 1.16 * s, 0, body); // waist
  const chest = part(top, chestW, .30 * s, .20 * wf, 0, 1.37 * s, 0, body);
  chest.name = 'chest';
  chest.userData.baseScale = chest.scale.clone();
  if (fem) { // a gentle bust line in the silhouette
    const bust = part(top, chestW * .8, .13 * s, .035, 0, 1.435 * s, -.10 * wf, body);
    bust.rotation.x = .18;
  }
  if (p.outfit === 'shirt-trousers') {
    part(topDark, .035, .44 * s, .006, 0, 1.26 * s, -.102 * wf, body); // placket
    for (const by of [1.42, 1.31, 1.20]) part(dark, .016, .016, .008, 0, by * s, -.105 * wf, body);
    part(topDark, .085, .095 * s, .006, .088 * wf, 1.40 * s, -.102 * wf, body); // pocket
    part(topDark, .20 * wf, .05 * s, .03, 0, 1.545 * s, .095 * wf, body); // collar back
    for (const side of [-1, 1] as const) {
      const c = part(topDark, .08, .036 * s, .026, side * .040 * wf, 1.495 * s, -.085 * wf, body);
      c.rotation.y = side * .3;
    }
  }
  if (jacket) { // open jacket over a plain top: back + two front panels
    const jm = mat(p.bottom);
    part(jm, chestW + .035, .56 * s, .02, 0, 1.30 * s, .108 * wf, body);
    for (const side of [-1, 1] as const) {
      const panel = part(jm, .105 * wf, .56 * s, .02, side * (chestW / 2 - .045 * wf), 1.30 * s, -.10 * wf, body);
      panel.rotation.y = -side * .22;
    }
  }
  if (dress) { // sash + a flared four-sided skirt that sways as she walks
    part(topDark, .30 * wf, .05 * s, .20 * wf, 0, 1.06 * s, 0, body);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(.155 * wf, .30 * wf, .52 * s, 4, 1), top);
    skirt.name = 'skirt';
    skirt.rotation.y = Math.PI / 4;
    skirt.position.set(0, .80 * s, 0);
    skirt.castShadow = true;
    body.add(skirt);
  }
  for (const side of [-1, 1] as const) { // sloped shoulders
    const pad = part(jacket ? mat(p.bottom) : top, .18 * wf, .07 * s, .20 * wf, side * .138 * wf, 1.505 * s, 0, body);
    pad.rotation.z = -side * .16;
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.045 * wf, .05 * wf, .08 * s, 8), skin);
  neck.position.set(0, 1.55 * s, 0);
  neck.castShadow = true;
  body.add(neck);

  // --- Head: face, hair style, optional cap ---
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 1.545 * s, 0);
  part(skin, .20 * hs, .21 * hs, .205 * hs, 0, .06 * hs, 0, head);
  part(skin, .03 * hs, .07 * hs, .05 * hs, -.108 * hs, .05 * hs, 0, head); // ears
  part(skin, .03 * hs, .07 * hs, .05 * hs, .108 * hs, .05 * hs, 0, head);
  part(skin, .035 * hs, .05 * hs, .032 * hs, 0, .035 * hs, -.112 * hs, head); // nose
  part(dark, .032 * hs, .032 * hs, .01, -.05 * hs, .085 * hs, -.104 * hs, head); // eyes
  part(dark, .032 * hs, .032 * hs, .01, .05 * hs, .085 * hs, -.104 * hs, head);
  part(hairM, .048 * hs, .013 * hs, .01, -.05 * hs, .128 * hs, -.105 * hs, head); // brows
  part(hairM, .048 * hs, .013 * hs, .01, .05 * hs, .128 * hs, -.105 * hs, head);
  // ROUND 112 face completion: eyelash lines, mouth + lower lip,
  // cheek shading (eyes/brows/nose alone read unfinished close-up;
  // the rigged cast has carried these since R86).
  const lipM = mat(p.female ? '#9a4a44' : '#85503f', .55);
  const cheekM = mat(shade(p.skin, .92), .8);
  for (const side of [-1, 1] as const) {
    part(dark, .04 * hs, .008 * hs, .008, side * .05 * hs, .105 * hs, -.105 * hs, head); // lash line
    part(cheekM, .045 * hs, .04 * hs, .01, side * .068 * hs, .02 * hs, -.098 * hs, head); // cheek
  }
  part(mat(shade(p.female ? '#9a4a44' : '#85503f', .62), .6), .05 * hs, .008 * hs, .01, 0, -.018 * hs, -.104 * hs, head); // mouth line
  part(lipM, .042 * hs, .014 * hs, .012, 0, -.032 * hs, -.102 * hs, head); // lower lip
  const longHair = p.hair === 'long';
  if (p.hair !== 'bald') {
    part(hairM, .215 * hs, longHair ? .30 * hs : .15 * hs, .04 * hs, 0, (longHair ? 0 : .075) * hs, .095 * hs, head); // back
    part(hairM, .03 * hs, (longHair ? .20 : .11) * hs, .19 * hs, -.10 * hs, (longHair ? .04 : .085) * hs, .005 * hs, head); // sides
    part(hairM, .03 * hs, (longHair ? .20 : .11) * hs, .19 * hs, .10 * hs, (longHair ? .04 : .085) * hs, .005 * hs, head);
    part(hairM, .215 * hs, .055 * hs, .225 * hs, 0, .175 * hs, 0, head); // top
  }
  if (p.hair === 'bun') ball(hairM, .05 * hs, 0, .20 * hs, .09 * hs, head);
  if (p.hair === 'ponytail') {
    const tail = part(hairM, .06 * hs, .24 * hs, .06 * hs, 0, .02 * hs, .125 * hs, head);
    tail.rotation.x = .25;
  }
  if (p.hair === 'cap') {
    const capM = mat(p.capColor ?? '#274b73', .8);
    part(capM, .22 * hs, .05 * hs, .23 * hs, 0, .168 * hs, 0, head);
    part(capM, .185 * hs, .032 * hs, .195 * hs, 0, .192 * hs, 0, head);
    ball(capM, .018 * hs, 0, .212 * hs, 0, head);
    const brim = part(capM, .19 * hs, .02 * hs, .11 * hs, 0, .160 * hs, -.138 * hs, head);
    brim.rotation.x = -.10;
    const brimTip = part(capM, .165 * hs, .018 * hs, .055 * hs, 0, .149 * hs, -.20 * hs, head);
    brimTip.rotation.x = -.30;
  }
  body.add(head);

  // --- Arms ---
  const sleeveM = jacket ? mat(p.bottom) : top;
  const tshirt = p.outfit === 'tshirt-shorts' || p.outfit === 'tshirt-trousers';
  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'l' : 'r';
    const shoulder = new THREE.Group();
    shoulder.name = `arm-${tag}`;
    shoulder.position.set(side * (chestW / 2 + .045 * wf), 1.465 * s, 0);
    if (tshirt) { // short sleeve, bare upper arm below it
      part(sleeveM, .088 * wf, .17 * s, .088 * wf, 0, -.075 * s, 0, shoulder);
      part(skin, .078 * wf, .15 * s, .078 * wf, 0, -.235 * s, 0, shoulder);
    } else {
      part(sleeveM, .088 * wf, .32 * s, .088 * wf, 0, -.14 * s, 0, shoulder);
    }
    const elbow = new THREE.Group();
    elbow.name = `fore-${tag}`;
    elbow.position.set(0, -.31 * s, 0);
    ball(sleeveM, .052 * wf, 0, 0, 0, elbow);
    if (!tshirt && !jacket) part(top, .092 * wf, .055 * s, .092 * wf, 0, -.035 * s, 0, elbow); // rolled cuff (shirt only)
    part(skin, .075 * wf, .26 * s, .075 * wf, 0, -.155 * s, 0, elbow);
    part(skin, .07 * wf, .095 * s, .075 * wf, 0, -.325 * s, 0, elbow); // hand
    part(skin, .03, .06 * s, .035, -side * .048 * wf, -.30 * s, -.01, elbow); // thumb
    // ROUND 112 finger grooves on the hand block (mitten before).
    const grooveM = mat(shade(p.skin, .8), .8);
    for (const gz of [-.018, .012]) {
      part(grooveM, .072 * wf, .05 * s, .006, 0, -.345 * s, gz, elbow);
    }
    shoulder.add(elbow);
    body.add(shoulder);
  }

  root.add(body);
  // Land the total height exactly on the target: the head
  // stack varies with hair and age, so measure and rescale
  // uniformly (proportions untouched, feet stay at y=0).
  root.updateMatrixWorld(true);
  const measured = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).y;
  if (measured > 0) root.scale.setScalar(p.height / measured);
  return root;
}

const lerp = THREE.MathUtils.lerp;

/**
 * Pose a human for this frame. Same gait contract as the
 * player: `phase` advances with distance, `blend` 0 at rest
 * to 1 in full stride, `run` 0 walking to 1 running. Older
 * people carry a slight stoop; skirts sway; at rest only
 * the breathing (real time) moves.
 */
export function animateHuman(root: THREE.Group, phase: number, blend: number, run: number): void {
  const legL = root.getObjectByName('leg-l');
  const legR = root.getObjectByName('leg-r');
  const shinL = root.getObjectByName('shin-l');
  const shinR = root.getObjectByName('shin-r');
  const footL = root.getObjectByName('foot-l');
  const footR = root.getObjectByName('foot-r');
  const armL = root.getObjectByName('arm-l');
  const armR = root.getObjectByName('arm-r');
  const foreL = root.getObjectByName('fore-l');
  const foreR = root.getObjectByName('fore-r');
  const body = root.getObjectByName('body');
  const head = root.getObjectByName('head');
  const chest = root.getObjectByName('chest');
  const skirt = root.getObjectByName('skirt');
  if (!legL || !legR || !shinL || !shinR || !footL || !footR || !armL || !armR || !foreL || !foreR || !body) return;
  const p = root.userData.human as HumanParams | undefined;
  const stoop = p?.age === 'older' ? .07 : 0;

  const s = Math.sin(phase);
  const thighAmp = lerp(.55, 1.0, run);
  const armAmp = lerp(.38, .8, run);
  const kneeAmp = lerp(.55, .95, run);

  legL.rotation.x = s * thighAmp * blend;
  legR.rotation.x = -s * thighAmp * blend;
  shinL.rotation.x = -(0.05 + Math.max(0, Math.cos(phase)) * kneeAmp) * blend;
  shinR.rotation.x = -(0.05 + Math.max(0, -Math.cos(phase)) * kneeAmp) * blend;

  const roll = (v: number) => (v > 0 ? .22 * v : .45 * v) * blend;
  footL.rotation.x = roll(s);
  footR.rotation.x = roll(-s);

  // ROUND 112 per-person gait asymmetry (seeded by height/build —
  // mirror-perfect swing was the robotic tell) + breathing
  // shoulder rise at rest.
  const asym = p ? Math.sin(p.height * 37.7 + p.build * 91.3) * .07 : 0;
  const breathW = Math.sin(performance.now() / 1000 * 1.6);
  armL.rotation.x = -s * armAmp * (1 + asym) * blend;
  armR.rotation.x = s * armAmp * (1 - asym) * blend;
  armL.rotation.z = .08 + breathW * .012 * (1 - blend);
  armR.rotation.z = -.08 - breathW * .012 * (1 - blend);
  const elbowBase = lerp(.22, 1.02, run);
  foreL.rotation.x = .12 + (elbowBase + Math.max(0, -s) * .3) * blend;
  foreR.rotation.x = .12 + (elbowBase + Math.max(0, s) * .3) * blend;

  body.position.y = Math.abs(Math.sin(phase)) * lerp(.028, .05, run) * blend;
  body.rotation.x = -lerp(.03, .16, run) * blend - stoop;
  body.rotation.y = s * .05 * blend;
  // Animation Round 1: at rest, shift weight slowly from foot to foot and
  // let the head wander (two slow sines), fading out as the gait takes over.
  const rest = 1 - blend;
  const tNow = performance.now() / 1000;
  body.position.x = Math.sin(tNow * .45) * .02 * rest;
  // ROUND 112 pelvis roll through stance while walking (roll was
  // rest-only, so the gait read stiff from the front).
  body.rotation.z = Math.sin(tNow * .45) * .015 * rest + Math.cos(phase) * .022 * blend;
  if (head) {
    head.rotation.y = (Math.sin(tNow * .31) * .3 + Math.sin(tNow * .13) * .15) * rest;
    head.rotation.z = Math.sin(tNow * .21 + 1.7) * .035 * rest; // R112 idle head tilt
    head.rotation.x = lerp(.03, .16, run) * blend * .65 + Math.sin(phase * 2) * .035 * blend + stoop * .8;
    const baseY = (p ? p.height / 1.775 : 1) * 1.545;
    head.position.y = baseY + Math.abs(Math.sin(phase)) * .012 * blend;
  }
  if (skirt) {
    skirt.rotation.x = Math.sin(phase) * .05 * blend;
    skirt.rotation.z = Math.cos(phase) * .03 * blend;
  }
  if (chest) {
    const base = chest.userData.baseScale as THREE.Vector3;
    const b = Math.sin(performance.now() / 1000 * 1.6) * (1 - blend);
    chest.scale.set(base.x * (1 + .012 * b), base.y * (1 + .02 * b), base.z * (1 + .016 * b));
  }
}

// ---------- Presets: the cast ----------

export const BOY: HumanParams = {
  height: 1.75, build: .36, female: false, age: 'youth',
  skin: '#b07a4f', hairColor: '#2b2119', hair: 'cap', capColor: '#274b73',
  top: '#c8552e', bottom: '#2e3d55', outfit: 'shirt-trousers',
};

export const HUMAN_PRESETS: Record<string, HumanParams> = {
  boy: BOY,
  tallMan: {
    height: 1.88, build: .55, female: false, age: 'adult',
    skin: '#8d5524', hairColor: '#191411', hair: 'short',
    top: '#d8d3c8', bottom: '#3a4a5a', outfit: 'jacket-trousers',
  },
  heavyMan: {
    height: 1.76, build: .95, female: false, age: 'adult',
    skin: '#c68863', hairColor: '#3a2a18', hair: 'short',
    top: '#7a9a52', bottom: '#4a3f30', outfit: 'tshirt-trousers',
  },
  slimMan: {
    height: 1.83, build: .12, female: false, age: 'adult',
    skin: '#e0ac88', hairColor: '#574433', hair: 'short',
    top: '#5a6e46', bottom: '#2f3a4a', outfit: 'jacket-trousers',
  },
  oldMan: {
    height: 1.70, build: .45, female: false, age: 'older',
    skin: '#a0663a', hairColor: '#c9c9c4', hair: 'short',
    top: '#8a8d90', bottom: '#3d3d3a', outfit: 'shirt-trousers',
  },
  shortWoman: {
    height: 1.57, build: .25, female: true, age: 'adult',
    skin: '#c68863', hairColor: '#4a2c14', hair: 'long',
    top: '#a03a5a', bottom: '#a03a5a', outfit: 'dress',
  },
  womanBun: {
    height: 1.66, build: .40, female: true, age: 'adult',
    skin: '#8d5524', hairColor: '#14100c', hair: 'bun',
    top: '#3f7d8c', bottom: '#33393f', outfit: 'shirt-trousers',
  },
  womanLong: {
    height: 1.71, build: .45, female: true, age: 'adult',
    skin: '#e0ac88', hairColor: '#241a10', hair: 'long',
    top: '#4a6a9a', bottom: '#4a6a9a', outfit: 'dress',
  },
  girlYouth: {
    height: 1.60, build: .20, female: true, age: 'youth',
    skin: '#b07a4f', hairColor: '#2b2119', hair: 'ponytail',
    top: '#d9a441', bottom: '#5a7d9a', outfit: 'tshirt-shorts',
  },
  kid: {
    height: 1.30, build: .30, female: false, age: 'child',
    skin: '#e0ac88', hairColor: '#191411', hair: 'short',
    top: '#4a7dc9', bottom: '#c95a3a', outfit: 'tshirt-shorts',
  },
};

export function createPreset(name: keyof typeof HUMAN_PRESETS): THREE.Group {
  return createHuman(HUMAN_PRESETS[name]);
}

// ---------- The player (the boy), on the same rig ----------

export function createWalker(): THREE.Group {
  const g = createHuman(BOY);
  g.name = 'player-walker';
  return g;
}

export function animateWalker(root: THREE.Group, phase: number, blend: number, run: number): void {
  animateHuman(root, phase, blend, run);
}
