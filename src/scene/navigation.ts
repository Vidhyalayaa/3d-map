/** World axes: +X east, +Z south; true bearings run clockwise from north. */
export function bearingFromVector(east:number,south:number):number|null {
  if(!Number.isFinite(east)||!Number.isFinite(south)||Math.hypot(east,south)<.2)return null;
  return ((Math.atan2(east,-south)*180/Math.PI)%360+360)%360;
}
export function bearingFromYaw(yaw:number):number {
  return ((-yaw*180/Math.PI)%360+360)%360;
}
export function cardinalDirection(bearing:number):string {
  return ['N','NE','E','SE','S','SW','W','NW'][Math.round((((bearing%360)+360)%360)/45)%8];
}
export function movementNavigation(yaw:number,east:number,south:number) {
  return {heading:bearingFromYaw(yaw),course:bearingFromVector(east,south)};
}
