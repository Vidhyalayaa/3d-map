import { createRoom, reduceRoom, tickRoom, type RoomAction, type RoomState } from './protocol';
import type { NetMessage, Transport } from './transport';

/**
 * Host-authoritative room session over any Transport.
 *
 * The host reduces actions and broadcasts snapshots; members send intents
 * and render the latest snapshot. Player-scoped actions are re-keyed to the
 * sender, so a member cannot act as somebody else.
 */
export class RoomSession {
  state: RoomState | null = null;
  readonly id: string;
  private readonly host: boolean;
  private readonly code: string;
  private readonly name: string;
  private readonly transport: Transport;
  private readonly listeners = new Set<(state: RoomState | null) => void>();

  constructor(transport: Transport, opts: { code: string; name: string; host: boolean }) {
    this.transport = transport;
    this.id = transport.id;
    this.code = opts.code;
    this.name = opts.name;
    this.host = opts.host;
    transport.onMessage((msg) => this.receive(msg));
    if (this.host) {
      this.state = createRoom(this.code, this.id, this.name);
      this.broadcast();
    } else {
      transport.send({ t: 'hello', from: this.id, name: this.name });
    }
  }

  get isHost(): boolean { return this.host; }

  onState(cb: (state: RoomState | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Send a player intent (host applies it locally). */
  dispatch(action: RoomAction): void {
    if (this.host) this.apply(action);
    else this.transport.send({ t: 'intent', from: this.id, action });
  }

  /** Call every frame: advances timed phases on the host. */
  tick(now = Date.now()): void {
    if (!this.host || !this.state) return;
    const next = tickRoom(this.state, now);
    if (next !== this.state) {
      this.state = next;
      this.broadcast();
    }
  }

  leave(): void {
    this.transport.send({ t: 'bye', from: this.id });
    this.transport.close();
    this.state = null;
    this.emit();
  }

  private apply(action: RoomAction): void {
    if (!this.state) return;
    const next = reduceRoom(this.state, action, Date.now());
    if (next === this.state) return;
    this.state = next;
    this.broadcast();
  }

  private receive(msg: NetMessage): void {
    if (msg.from === this.id) return;
    if (this.host) {
      if (msg.t === 'hello') this.apply({ type: 'join', id: msg.from, name: msg.name });
      else if (msg.t === 'intent') this.apply(keyedToSender(msg.action, msg.from));
      else if (msg.t === 'bye' && this.state) this.apply({ type: 'leave', id: msg.from });
    } else if (msg.t === 'snapshot') {
      this.state = msg.state;
      this.emit();
    } else if (msg.t === 'bye' && this.state?.hostId === msg.from) {
      this.state = null; // host left: the room is gone
      this.emit();
    }
  }

  private broadcast(): void {
    if (this.state) this.transport.send({ t: 'snapshot', from: this.id, state: this.state });
    this.emit();
  }

  private emit(): void {
    for (const cb of this.listeners) cb(this.state);
  }
}

/** Re-key an action to the sender so nobody can act as another player. */
export function keyedToSender(action: RoomAction, from: string): RoomAction {
  if ('id' in action) return { ...action, id: from };
  if (action.type === 'catch') return { ...action, by: from };
  return action;
}
