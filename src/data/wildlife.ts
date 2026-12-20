import { HABITAT_LABELS, type HabitatClass } from './habitat';

/**
 * ROUND 152 — Shuklaphanta wildlife database (code/data).
 * Source: goal hidden_files/SHUKLAPHANTA-RESEARCH-DB.md, cross-checked
 * 2026-12-20 (DNPWC-derived summaries, journals, census reporting).
 * Species presence = VERIFIED credible record; counts dated =
 * APPROXIMATION; in-world animals = SIMULATED behaviour inside mapped
 * habitat only, generalised, never a pinned sighting/location.
 * Sensitive species (tiger/rhino/elephant) are info-only here: no
 * geometry, no location, by design.
 */
export interface SpeciesRecord {
  id: string; common: string; scientific: string; status: string;
  habitat: HabitatClass[]; population?: string; label: 'VERIFIED' | 'APPROXIMATION';
  simulated: 'herd' | 'birds' | 'info-only';
  note: string;
}

export const SHUKLAPHANTA_SPECIES: SpeciesRecord[] = [
  { id: 'swamp-deer', common: 'Swamp deer (barasingha)', scientific: 'Rucervus duvaucelii duvaucelii', status: 'Vulnerable',
    habitat: ['phanta-grassland', 'wetland'], population: '>2,000; ~2,313 (2022), ~2,182 (2024-25)', label: 'APPROXIMATION',
    simulated: 'herd', note: "World's largest population; grazes wet phanta. Herd simulated, unpinned." },
  { id: 'bengal-tiger', common: 'Bengal tiger', scientific: 'Panthera tigris tigris', status: 'Endangered',
    habitat: ['sal-forest', 'riverine-forest', 'phanta-grassland'], population: '36 (2022) to 50 (2026 census reporting)', label: 'APPROXIMATION',
    simulated: 'info-only', note: 'Generalised SIMULATED info only; no location/geometry.' },
  { id: 'one-horned-rhino', common: 'Greater one-horned rhino', scientific: 'Rhinoceros unicornis', status: 'Vulnerable',
    habitat: ['phanta-grassland', 'wetland', 'riverine-forest'], population: '17 (2021), reintroduced from Chitwan', label: 'APPROXIMATION',
    simulated: 'info-only', note: 'Generalised SIMULATED info only; no location/geometry.' },
  { id: 'asian-elephant', common: 'Asian elephant', scientific: 'Elephas maximus', status: 'Endangered',
    habitat: ['sal-forest', 'riverine-forest', 'phanta-grassland'], population: 'seasonal/transboundary with India', label: 'VERIFIED',
    simulated: 'info-only', note: 'Generalised SIMULATED info only; no location/geometry.' },
  { id: 'bengal-florican', common: 'Bengal florican', scientific: 'Houbaropsis bengalensis', status: 'Critically Endangered',
    habitat: ['phanta-grassland'], label: 'VERIFIED', simulated: 'birds', note: 'Grassland specialist; spring display. Birds simulated generically.' },
  { id: 'swamp-francolin', common: 'Swamp francolin', scientific: 'Ortygornis gularis', status: 'Vulnerable',
    habitat: ['phanta-grassland', 'wetland'], label: 'VERIFIED', simulated: 'birds', note: 'Tall wet grass.' },
  { id: 'sarus-crane', common: 'Sarus crane', scientific: 'Antigone antigone', status: 'Vulnerable',
    habitat: ['wetland', 'tal-lake'], label: 'VERIFIED', simulated: 'birds', note: 'Wetland/tal visitor.' },
  { id: 'fishing-cat', common: 'Fishing cat', scientific: 'Prionailurus viverrinus', status: 'Vulnerable',
    habitat: ['wetland', 'tal-lake', 'riverine-forest'], label: 'VERIFIED', simulated: 'info-only',
    note: 'Wetland specialist (2019 transect study around tals/rivers).' },
  { id: 'hispid-hare', common: 'Hispid hare', scientific: 'Caprolagus hispidus', status: 'Endangered',
    habitat: ['phanta-grassland'], label: 'VERIFIED', simulated: 'info-only', note: 'Tall-grass specialist.' },
  { id: 'mugger-crocodile', common: 'Mugger crocodile', scientific: 'Crocodylus palustris', status: 'Vulnerable',
    habitat: ['tal-lake', 'river-water'], label: 'VERIFIED', simulated: 'info-only', note: 'Recorded at Rani Tal.' },
  { id: 'gharial', common: 'Gharial', scientific: 'Gavialis gangeticus', status: 'Critically Endangered',
    habitat: ['river-water'], label: 'VERIFIED', simulated: 'info-only',
    note: 'Extinct in park 1993; reintroduced to Chaudhar River Mar 2024.' },
  { id: 'hog-deer', common: 'Hog deer', scientific: 'Axis porcinus', status: 'Endangered',
    habitat: ['phanta-grassland', 'riverine-forest'], label: 'VERIFIED', simulated: 'info-only', note: 'Shares phanta with swamp deer.' },
];

export const PARK_BIRD_SPECIES_COUNT = '450+ recorded (APPROXIMATION)';
export const PARK_REPTILE_SPECIES_COUNT = '56 recorded (2019)';

/** Species credibly using a habitat class (info panel / labels). */
export function speciesForHabitat(h: HabitatClass): SpeciesRecord[] {
  return SHUKLAPHANTA_SPECIES.filter((s) => s.habitat.includes(h));
}

/** Interactive info text for park POIs; SIMULATED disclaimer built in. */
export function parkInfoText(poiKind: string, name = ''): string | null {
  if (poiKind === 'national_park' || poiKind === 'nature_reserve') {
    return `${name || 'Shuklaphanta National Park'} — 305 km2 + 243.5 km2 buffer, ` +
      `largest continuous grassland in Nepal (Shukla Phanta ~16 km2), sal + riverine forest, tals/wetlands. ` +
      `Swamp deer >2,000 (world's largest population), tiger/rhino/elephant present (generalised info only), 450+ birds. ` +
      `Wildlife in this twin is SIMULATED inside mapped habitat — not a sighting or real location.`;
  }
  if (poiKind === 'lake') {
    return `${name || 'Tal'} — park wetland lake; waterbirds, mugger crocodile recorded at Rani Tal. ` +
      `Birds here are SIMULATED, not a sighting.`;
  }
  if (poiKind === 'watchtower' || poiKind === 'gate' || poiKind === 'government_office') {
    return `${name} — mapped in OpenStreetMap; permits/HQ at Majhgaun entrance. ` +
      `Safari with compulsory guide; grassland best at dawn in cool-dry season.`;
  }
  return null;
}

/**
 * ROUND 153 interactive habitat label text: mapped habitat class +
 * evidence label + credibly-recorded species for that habitat +
 * SIMULATED disclaimer. Sensitive species stay generalised info;
 * no location/sighting claim. Null for non-habitat cover.
 */
export function habitatInfoText(h: HabitatClass): string | null {
  if (h === 'other') return null;
  const meta = HABITAT_LABELS[h];
  const species = speciesForHabitat(h).map((s) => s.common).join(', ');
  return `${h.replace(/-/g, ' ')} (${meta.label}: ${meta.evidence}).` +
    (species ? ` Recorded here: ${species}.` : '') +
    ` Wildlife in this twin is SIMULATED inside mapped habitat — not a sighting or real location;` +
    ` boundary APPROXIMATION (OSM polygon, not gazette survey).`;
}
