import type { CityData } from '../data/types';
import type { LocalProjection } from '../geo/projection';
import { bazaarCentre } from './bazaar';
import { marketLanesZone } from './marketLanes';
import { busParkCentre } from './busPark';
import { busStationZone } from './busStation';
import { municipalAnchors, municipalZone } from './municipal';
import { districtAdminAnchors, districtAdminZone } from './districtAdmin';
import { mahendraParkAnchors, mahendraParksZone } from './mahendraParks';
import { madannChowkAnchors, madannChowkZone } from './madannChowk';
import { eyeHospitalAnchors, eyeHospitalZone } from './eyeHospital';
import { highwayAnchors, highwayZone } from './highwayFrontage';
import { airportRoadAnchors, airportRoadZone } from './airportRoad';
import { hospitalRoadAnchors, hospitalRoadZone } from './hospitalRoad';
import { universityRoadAnchors, universityRoadZone } from './universityRoad';
import { residentialBlockAnchors, residentialBlockZone } from './residentialBlocks';
import { westernFrontageAnchors, westernFrontageZone } from './westernFrontage';
import { madanChowkAnchors, madanChowkZone } from './madanChowk';
import { mahakaliRiverfrontAnchors, mahakaliRiverfrontZone } from './mahakaliRiverfront';

/**
 * The district zones Traffic reads, in its constructor's argument order.
 * Plain data (structured-cloneable), so the build worker can compute them
 * alongside the geometry and the main thread need not repeat ~50 ms of
 * zone derivation inside the Traffic construction slice.
 */
export function trafficZones(data: CityData, proj: LocalProjection) {
  const bazaar = bazaarCentre(data, proj);
  return {
    bazaar,
    marketLanes: marketLanesZone(data, proj, bazaar),
    busStation: busStationZone(data, proj, busParkCentre(data, proj)),
    municipal: municipalZone(data, proj, municipalAnchors(data, proj)),
    districtAdmin: districtAdminZone(data, proj, districtAdminAnchors(data, proj)),
    mahendraParks: mahendraParksZone(data, proj, mahendraParkAnchors(data, proj)),
    madannChowk: madannChowkZone(data, proj, madannChowkAnchors(data, proj)),
    eyeHospital: eyeHospitalZone(data, proj, eyeHospitalAnchors(data, proj)),
    highway: highwayZone(data, proj, highwayAnchors(data, proj)),
    airportRoad: airportRoadZone(data, proj, airportRoadAnchors(data, proj)),
    hospitalRoad: hospitalRoadZone(data, proj, hospitalRoadAnchors(data, proj)),
    universityRoad: universityRoadZone(data, proj, universityRoadAnchors(data, proj)),
    residentialBlock: residentialBlockZone(data, proj, residentialBlockAnchors(data, proj)),
    westernFrontage: westernFrontageZone(data, proj, westernFrontageAnchors(data, proj)),
    madanChowk: madanChowkZone(data, proj, madanChowkAnchors(data, proj)),
    mahakaliRiverfront: mahakaliRiverfrontZone(data, proj, mahakaliRiverfrontAnchors(data, proj)),
  };
}
export type TrafficZones = ReturnType<typeof trafficZones>;
