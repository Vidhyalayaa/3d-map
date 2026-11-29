const COMPASS_DIRECTIONS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
const COMPASS_SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function compassLabel(bearingDeg: number, short = false): string {
  const i = Math.round((((bearingDeg % 360) + 360) % 360) / 45) % 8;
  return (short ? COMPASS_SHORT : COMPASS_DIRECTIONS)[i];
}
