import type { RoomAction, RoomState } from './protocol';

/** Everything that crosses the wire between room members. */
export type NetMessage =
  | { t: 'hello'; from: string; name: string }
  | { t: 'bye'; from: string }
  | { t: 'intent'; from: string; action: RoomAction }
  | { t: 'snapshot'; from: string; state: RoomState };

/**
 * Message pipe for one room member. Implementations: BroadcastChannel for
 * same-browser tabs today; WebRTC data channels or a WebSocket relay for
 * online play later - the room logic (session.ts) does not care which.
 */
export interface Transport {
  readonly id: string;
  send(msg: NetMessage): void;
  onMessage(cb: (msg: NetMessage) => void): void;
  close(): void;
}

/** Cross-tab transport: friends on the same machine/browser, no server. */
export function broadcastTransport(roomCode: string, id: string = crypto.randomUUID()): Transport {
  const channel = new BroadcastChannel(`kanchanpur-mp-${roomCode}`);
  const handlers: ((msg: NetMessage) => void)[] = [];
  channel.onmessage = (event: MessageEvent<NetMessage>) => {
    for (const handler of handlers) handler(event.data);
  };
  return {
    id,
    send: (msg) => channel.postMessage(msg),
    onMessage: (cb) => { handlers.push(cb); },
    close: () => channel.close(),
  };
}
