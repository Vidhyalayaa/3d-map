import { describe, expect, it } from 'vitest';
import {
  JOB_DEFS, NPC_CAPS, agentBudget, capNearest, chooseShelter,
  commuteModeFor, dayPlanFor, driverTheftReaction, drivesOwnVehicle,
  groupOffsets, interiorPresence, isWorkHour, jobForArchetype,
  npcDoorAllowed, occupantPresent, parkingSpotOk, planAt, queueOrder,
  queueSlot, reactionFor, routeAllowed, socialKindFor, stuckDecision,
  transition,
} from '../src/scene/npcLife';
import { Traffic } from '../src/scene/traffic';
import { InteriorStore, type EnterableBuilding } from '../src/scene/interiors';
import type { RoadPath } from '../src/scene/roads';
import type { LifePlace } from '../src/scene/cityLife';

describe('round 82 — jobs and seeded day plans', () => {
  it('archetype jobs are deterministic and tied to real place kinds', () => {
    expect(jobForArchetype('shopkeeper', 5)).toBe('shopkeeper');
    expect(jobForArchetype('police', 9)).toBe('police');
    expect(jobForArchetype('vendor', 3)).toBe('vendor');
    expect(jobForArchetype('studentBoy', 3)).toBe('student');
    for (let seed = 1; seed < 60; seed++) {
      const job = jobForArchetype('kurtaWoman', seed);
      expect(['teacher', 'shopkeeper', 'healthWorker', 'homemaker']).toContain(job);
      expect(JOB_DEFS[job].workplaceKinds.length).toBeGreaterThan(0);
    }
    // Farmer works local fields — no invented named place.
    expect(JOB_DEFS.farmer.workplaceKinds).toEqual([]);
    expect(JOB_DEFS.busDriver.modes).toEqual(['driveBus']);
    expect(JOB_DEFS.shopkeeper.start).toBe(7);
    expect(JOB_DEFS.shopkeeper.end).toBe(21);
  });

  it('day plan runs home → commute → work → break → social → home', () => {
    const plan = dayPlanFor('shopkeeper', 7);
    expect(plan.job).toBe('shopkeeper');
    expect(planAt(plan, 3).phase).toBe('home');
    expect(planAt(plan, 10).phase).toBe('work');
    expect(planAt(plan, 10).destinationKinds).toContain('shop');
    expect(planAt(plan, 10).indoors).toBe(true);
    expect(planAt(plan, 23).phase).toBe('home');
    const phases = plan.segments.map((s) => s.phase);
    expect(phases[0]).toBe('home');
    expect(phases).toContain('commute');
    expect(phases).toContain('work');
    // Segments tile the day without gaps.
    for (let i = 1; i < plan.segments.length; i++) {
      expect(plan.segments[i].from).toBeCloseTo(plan.segments[i - 1].to, 6);
    }
    expect(dayPlanFor('shopkeeper', 7)).toEqual(plan);
  });

  it('students go to school in the morning, socialise in the evening', () => {
    const plan = dayPlanFor('schoolgirl', 4);
    expect(plan.job).toBe('student');
    expect(planAt(plan, 10).activity).toBe('school');
    expect(planAt(plan, 10).destinationKinds).toEqual(['school']);
    expect(['social', 'commute', 'home']).toContain(planAt(plan, 18).phase);
    expect(drivesOwnVehicle(plan.mode)).toBe(false);
  });

  it('commute modes: short trips walk, drivers are a minority', () => {
    expect(commuteModeFor('officeWorker', 3, 200)).toBe('walk');
    expect(commuteModeFor('student', 3, 5000)).not.toBe('car');
    let drivers = 0;
    for (let seed = 1; seed <= 400; seed++) {
      if (drivesOwnVehicle(commuteModeFor('officeWorker', seed, 1500))) drivers++;
    }
    expect(drivers).toBeGreaterThan(20);
    expect(drivers).toBeLessThan(200);
    expect(isWorkHour('teacher', 10)).toBe(true);
    expect(isWorkHour('teacher', 20)).toBe(false);
  });
});

describe('round 82 — NPC state machine', () => {
  it('drive → park → exit → door → inside → work → return → drive', () => {
    let s = transition('atHome', 'departDrive');
    expect(s).toBe('driving');
    s = transition(s, 'parked'); expect(s).toBe('exitingVehicle');
    s = transition(s, 'vehicleExited'); expect(s).toBe('walkToDoor');
    s = transition(s, 'arriveDoor'); expect(s).toBe('enteringDoor');
    s = transition(s, 'entered'); expect(s).toBe('indoors');
    s = transition(s, 'workStarted'); expect(s).toBe('working');
    s = transition(s, 'breakStarted'); expect(s).toBe('onBreak');
    s = transition(s, 'breakEnded'); expect(s).toBe('working');
    s = transition(s, 'workDone'); expect(s).toBe('exitingDoor');
    s = transition(s, 'doorExited'); expect(s).toBe('walkToVehicle');
    s = transition(s, 'arriveVehicle'); expect(s).toBe('enteringVehicle');
    s = transition(s, 'vehicleEntered'); expect(s).toBe('driving');
  });

  it('bus, shelter, danger and event transitions; inapplicable events hold', () => {
    expect(transition('atHome', 'departBus')).toBe('waitingBus');
    expect(transition('waitingBus', 'busArrived')).toBe('ridingBus');
    expect(transition('ridingBus', 'busStopped')).toBe('walking');
    expect(transition('walking', 'stormStart')).toBe('sheltering');
    expect(transition('sheltering', 'stormEnd')).toBe('walking');
    expect(transition('walking', 'danger')).toBe('fleeing');
    expect(transition('fleeing', 'dangerClear')).toBe('watching');
    expect(transition('socializing', 'eventStart')).toBe('attendingEvent');
    // Indoors at work: street events do not teleport them out.
    expect(transition('working', 'eventStart')).toBe('working');
    expect(transition('driving', 'stormStart')).toBe('driving');
    expect(transition('driving', 'theftWitnessed')).toBe('fleeing');
  });
});

describe('round 82 — reactions', () => {
  it('storm routes to shelter, rain hurries, sheltered NPCs stay', () => {
    expect(reactionFor({ storm: 0.8 }).kind).toBe('shelter');
    expect(reactionFor({ storm: 0.8, sheltered: true }).kind).toBe('none');
    expect(reactionFor({ storm: 0.8, indoors: true }).kind).toBe('none');
    const rain = reactionFor({ rain: 0.7 });
    expect(rain.kind).toBe('hurry');
    expect(rain.paceMul).toBeGreaterThan(1.2);
    expect(reactionFor({}).kind).toBe('none');
  });

  it('danger flees close, gathers/watch at safe distance', () => {
    const near = reactionFor({ dangerDist: 20 });
    expect(near.kind).toBe('flee');
    expect(near.safeDistance).toBeGreaterThanOrEqual(45);
    expect(reactionFor({ dangerDist: 70 }).kind).toBe('gatherWatch');
    expect(reactionFor({ dangerDist: 20, indoors: true }).kind).toBe('gatherWatch');
    expect(reactionFor({ dangerDist: 300 }).kind).toBe('none');
  });

  it('police chase steps aside, events attract, theft flees + calls', () => {
    expect(reactionFor({ policeDist: 12 }).kind).toBe('stepAside');
    expect(reactionFor({ eventDist: 120 }).kind).toBe('attendEvent');
    expect(reactionFor({ eventDist: 120, storm: 0.9 }).kind).toBe('shelter');
    const theft = reactionFor({ theftDist: 10 });
    expect(theft.kind).toBe('fleeAndCall');
    expect(theft.callPolice).toBe(true);
    expect(driverTheftReaction(true, 2).kind).toBe('fleeAndCall');
    expect(driverTheftReaction(false, 100).kind).toBe('none');
    expect(driverTheftReaction(false, 5).callPolice).toBe(true);
  });

  it('shelter choice prefers real indoor cover over awnings', () => {
    const places: LifePlace[] = [
      { name: 'Bus Stop A', kind: 'bus', x: 30, z: 0 },
      { name: 'Real Shop', kind: 'shop', x: 45, z: 0 },
      { name: 'Far Park', kind: 'park', x: 10, z: 0 },
    ];
    const choice = chooseShelter(places, { x: 0, z: 0 });
    expect(choice?.place.name).toBe('Real Shop');
    expect(choice?.cover).toBe('indoors');
    expect(chooseShelter(places, { x: 0, z: 0 }, 20)).toBeNull();
    expect(chooseShelter([], { x: 0, z: 0 })).toBeNull();
  });
});

describe('round 82 — doors, parking, queues, groups, social', () => {
  it('NPC door rules by role, lock and hours', () => {
    expect(npcDoorAllowed({ locked: true, buildingKind: 'shop', role: 'staff', hour: 8 })).toBe(true);
    expect(npcDoorAllowed({ locked: true, buildingKind: 'shop', role: 'customer', hour: 10 })).toBe(false);
    expect(npcDoorAllowed({ locked: false, buildingKind: 'shop', role: 'customer', hour: 10 })).toBe(true);
    expect(npcDoorAllowed({ locked: false, buildingKind: 'shop', role: 'customer', hour: 23 })).toBe(false);
    expect(npcDoorAllowed({ locked: false, buildingKind: 'school', role: 'student', hour: 9 })).toBe(true);
    expect(npcDoorAllowed({ locked: false, buildingKind: 'house', role: 'customer', hour: 12 })).toBe(false);
    expect(npcDoorAllowed({ locked: false, buildingKind: 'house', role: 'visitor', hour: 12 })).toBe(true);
  });

  it('parking spots need width, junction clearance and spawn keep-out', () => {
    const base = { roadWidth: 8, distToJunctionM: 40, distToPlayerM: 60, occupied: false, kind: 'car' as const };
    expect(parkingSpotOk(base)).toBe(true);
    expect(parkingSpotOk({ ...base, roadWidth: 6 })).toBe(false);
    expect(parkingSpotOk({ ...base, kind: 'moto', roadWidth: 6 })).toBe(true);
    expect(parkingSpotOk({ ...base, distToJunctionM: 5 })).toBe(false);
    expect(parkingSpotOk({ ...base, distToPlayerM: 5 })).toBe(false);
    expect(parkingSpotOk({ ...base, occupied: true })).toBe(false);
  });

  it('queues advance nearest-first; groups walk side by side', () => {
    expect(queueSlot(0)).toBe(0);
    expect(queueSlot(3)).toBeCloseTo(2.55);
    expect(queueOrder([9, 2, 5, Infinity], 2)).toEqual([1, 2]);
    expect(queueOrder([3, 3], 5)).toEqual([0, 1]);
    const offs = groupOffsets(3);
    expect(offs).toEqual([-0.75, 0, 0.75]);
    expect(groupOffsets(9)).toHaveLength(5);
  });

  it('social kinds: queues, family park, children play safely', () => {
    expect(['queueBus', 'benchSit']).toContain(socialKindFor({ placeKind: 'bus', hour: 8, seed: 2 }));
    expect(['familyPark', 'benchSit']).toContain(socialKindFor({ placeKind: 'park', hour: 17.5, seed: 2 }));
    expect(['childrenPlay', 'pairWalk']).toContain(
      socialKindFor({ placeKind: 'park', hour: 10, seed: 2, child: true }));
    // Children do not play at night or at the bus stop.
    expect(socialKindFor({ placeKind: 'bus', hour: 22, seed: 2, child: true })).toBe('pairWalk');
  });
});

describe('round 82 — interior presence', () => {
  it('shopkeeper behind the counter during hours only', () => {
    expect(occupantPresent('shop', 'shopkeeper', 10)).toBe(true);
    expect(occupantPresent('shop', 'shopkeeper', 23)).toBe(false);
    expect(occupantPresent('shop', 'customer', 12)).toBe(true);
    expect(occupantPresent('office', 'clerk', 11)).toBe(true);
    expect(occupantPresent('office', 'clerk', 20)).toBe(false);
    expect(occupantPresent('school', 'student', 10)).toBe(true);
    expect(occupantPresent('school', 'teacher', 18)).toBe(false);
    expect(occupantPresent('hospital', 'health worker', 12)).toBe(true);
    expect(interiorPresence('shop', 10)).toContain('shopkeeper');
    expect(interiorPresence('shop', 23)).toEqual([]);
    // Unknown roles are never hidden by accident.
    expect(occupantPresent('shop', 'future-role', 3)).toBe(true);
  });

  it('InteriorStore NPC door use opens/closes the shared door', () => {
    const eb = {
      id: 'b1', kind: 'shop', name: 'Real Shop', cx: 0, cz: 0, yaw: 0,
      width: 8, depth: 6, height: 4, floors: 1, doorX: 0,
      door: { x: 0, z: 3, outX: 0, outZ: 1 }, locked: false,
      keyId: 'key:b1', hash: 7,
    } as EnterableBuilding;
    const store = new InteriorStore();
    expect(store.npcUseDoor(eb, 'customer', 23)).toBe(false);
    expect(store.doorState(eb)).toBe('closed');
    expect(store.npcUseDoor(eb, 'customer', 10)).toBe(true);
    expect(store.doorState(eb)).toBe('open');
    store.npcCloseDoor(eb);
    expect(store.doorState(eb)).toBe('closed');
  });
});

describe('round 82 — navigation robustness and caps', () => {
  it('routes never cut through buildings or water off-bridge', () => {
    expect(routeAllowed({ throughBuilding: true, crossesWater: false, onBridge: false })).toBe(false);
    expect(routeAllowed({ throughBuilding: false, crossesWater: true, onBridge: false })).toBe(false);
    expect(routeAllowed({ throughBuilding: false, crossesWater: true, onBridge: true })).toBe(true);
    expect(routeAllowed({ throughBuilding: false, crossesWater: false, onBridge: false })).toBe(true);
  });

  it('stuck recovery waits, repaths, teleports only out of view', () => {
    expect(stuckDecision({ stuckSeconds: 2, distToPlayerM: 5, visible: true })).toBe('wait');
    expect(stuckDecision({ stuckSeconds: 10, distToPlayerM: 5, visible: true })).toBe('repath');
    expect(stuckDecision({ stuckSeconds: 30, distToPlayerM: 5, visible: true })).toBe('repath');
    expect(stuckDecision({ stuckSeconds: 30, distToPlayerM: 200, visible: false })).toBe('teleportOutOfView');
  });

  it('distance-tiered budgets and nearest-agent caps', () => {
    expect(agentBudget(20)).toEqual({ tier: 1, decisionIntervalS: 0.5, rich: true });
    expect(agentBudget(150).tier).toBe(2);
    expect(agentBudget(600)).toEqual({ tier: 4, decisionIntervalS: 4, rich: false });
    const capped = capNearest(
      [{ distance: 50 }, { distance: 10 }, { distance: 30 }, { distance: NaN }], 2);
    expect(capped.map((c) => c.distance)).toEqual([10, 30]);
    expect(NPC_CAPS.ownerTrips).toBeLessThanOrEqual(24);
    expect(NPC_CAPS.eventAttendees).toBeLessThanOrEqual(12);
  });
});

describe('round 82 — traffic integration', () => {
  const places: LifePlace[] = Array.from({ length: 12 }, (_, i) => ({
    name: `Real Place ${i}`,
    kind: (['shop', 'market', 'office', 'school', 'hospital', 'bus'] as const)[i % 6],
    x: (i % 3) * 30 - 30,
    z: 120 + i * 60,
  }));
  const makeTraffic = () => {
    const paths = [{
      road: { id: 'road', cls: 'primary', width: 8, lanes: 2, oneway: false, bridge: false, tunnel: false },
      pts: [[0, 0], [0, 1000]], heights: [0, 0], dist: [0, 1000], length: 1000,
    }] as unknown as RoadPath[];
    const t = new Traffic(paths, [], [], 240, 160, 'left',
      null, null, null, null, null, null, null, null,
      null, null, null, null, null, null, null, null, places);
    t.setHour(10);
    return t;
  };

  it('owner-driver trips link a capped minority to their vehicles', () => {
    const t = makeTraffic();
    const life = t.debugLife();
    expect(life.ownerTrips).toBeGreaterThan(0);
    expect(life.ownerTrips).toBeLessThanOrEqual(NPC_CAPS.ownerTrips);
    const owners = life.walkers.filter((w) => w.ownerVehicle >= 0);
    expect(owners.length).toBe(life.ownerTrips);
    expect(owners.every((w) => w.npcState === 'driving')).toBe(true);
    expect(life.walkers.every((w) => typeof w.job === 'string')).toBe(true);
    // Driving owners are not greetable/collidable street walkers.
    for (let i = 0; i < 30; i++) t.update(0.1);
    expect(t.debugLife().ownerTrips).toBe(life.ownerTrips);
  });

  it('storm routes walkers to shelter; clearing releases them', () => {
    const t = makeTraffic();
    for (let i = 0; i < 20; i++) t.update(0.1);
    t.setWeather(1, 0.2, 1, 0.9);
    const sheltered = t.debugLife().walkers.filter((w) => w.sheltered);
    expect(sheltered.length).toBeGreaterThan(0);
    expect(sheltered.length).toBeLessThanOrEqual(NPC_CAPS.shelterRouted);
    t.setWeather(0, 0, 0, 0);
    expect(t.debugLife().walkers.some((w) => w.sheltered)).toBe(false);
  });

  it('event attendance, police step-aside and danger watch ring', () => {
    const t = makeTraffic();
    for (let i = 0; i < 20; i++) t.update(0.1);
    const sent = t.attendEvent(0, 500);
    expect(sent).toBeLessThanOrEqual(NPC_CAPS.eventAttendees);
    expect(t.policeChase(0, 500)).toBeGreaterThanOrEqual(0);
    expect(t.fleeFrom(0, 500)).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 30; i++) t.update(0.1);
  });

  it('taking an owner vehicle releases the driver unharmed', () => {
    const t = makeTraffic();
    const life = t.debugLife();
    const owner = life.walkers.find((w) => w.ownerVehicle >= 0);
    expect(owner).toBeTruthy();
    expect(t.claimVehicle(owner!.ownerVehicle)).toBe(true);
    const after = t.debugLife();
    expect(after.ownerTrips).toBe(life.ownerTrips - 1);
    const driver = after.walkers.find((w) => w.npcState === 'fleeing');
    expect(driver).toBeTruthy();
    for (let i = 0; i < 20; i++) t.update(0.1);
  });
});
