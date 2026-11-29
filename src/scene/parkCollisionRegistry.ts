import type { ParkCollider } from './park';

/** Keep each rendered park's barriers independent of other streamed sections. */
export class ParkCollisionRegistry<Owner> {
  private entries=new Map<Owner,{base:ParkCollider[];gates:ParkCollider[];state:string}>();
  register(owner:Owner,base:ParkCollider[],gates:ParkCollider[]) {this.entries.set(owner,{base,gates,state:''});}
  gateState(owner:Owner,state:string) {const entry=this.entries.get(owner);if(entry)entry.state=state;}
  remove(owner:Owner) {return this.entries.delete(owner);}
  clear() {this.entries.clear();}
  colliders():ParkCollider[] {return [...this.entries.values()].flatMap(e=>[...e.base,...e.gates.filter((_,i)=>e.state[i]!=='1')]);}
}
