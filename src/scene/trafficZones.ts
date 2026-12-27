import type { XZ } from './geometry';
import type { MarketLanesZone } from './marketLanes';
import type { BusStationZone } from './busStation';
import type { MunicipalZone } from './municipal';
import type { DistrictAdminZone } from './districtAdmin';
import type { MahendraParksZone } from './mahendraParks';
import type { MadannChowkZone } from './madannChowk';
import type { EyeHospitalZone } from './eyeHospital';
import type { HighwayZone } from './highwayFrontage';
import type { AirportRoadZone } from './airportRoad';
import type { HospitalRoadZone } from './hospitalRoad';
import type { UniversityRoadZone } from './universityRoad';
import type { ResidentialBlockZone } from './residentialBlocks';
import type { WesternFrontageZone } from './westernFrontage';
import type { MadanZone } from './madanChowk';
import type { RiverfrontZone } from './mahakaliRiverfront';

/**
 * The place zones Traffic needs. buildCity already derives every one of them
 * for the scene; carrying them back from the build worker lets CityScene
 * construct Traffic without repeating ~30 ms of main-thread derivation.
 */
export interface TrafficZones {
  bazaar: XZ | null;
  marketLanes: MarketLanesZone | null;
  busStation: BusStationZone | null;
  municipal: MunicipalZone | null;
  districtAdmin: DistrictAdminZone | null;
  mahParks: MahendraParksZone | null;
  chowk: MadannChowkZone | null;
  eyeHospital: EyeHospitalZone | null;
  highway: HighwayZone | null;
  airportRoad: AirportRoadZone | null;
  hospitalRoad: HospitalRoadZone | null;
  universityRoad: UniversityRoadZone | null;
  residential: ResidentialBlockZone | null;
  western: WesternFrontageZone | null;
  madan: MadanZone | null;
  riverfront: RiverfrontZone | null;
}
