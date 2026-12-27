import { describe, expect, it } from 'vitest';
import { createRoom, reduceRoom, tickRoom, type RoomState } from '../src/net/protocol';
import { RoomSession, keyedToSender } from '../src/net/session';
import { broadcastTransport } from '../src/net/transport';

const T0 = 1_000_000;

function lobby(): RoomState {
  let s = createRoom('KTM1', 'host', 'Host');
  s = reduceRoom(s, { type: 'join', id: 'b', name: 'Bina' }, T0);
  s = reduceRoom(s, { type: 'join', id: 'c', name: 'Chen' }, T0);
  s = reduceRoom(s, { type: 'ready', id: 'host', ready: true }, T0);
  s = reduceRoom(s, { type: 'ready', id: 'b', ready: true }, T0);
  s = reduceRoom(s, { type: 'ready', id: 'c', ready: true }, T0);
  return s;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 1000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timeout');
    await wait(5);
  }
}

describe('hide & seek room state', () => {
  it('only the host can start, and only when everyone is ready', () => {
    let s = createRoom('KTM1', 'host', 'Host');
    s = reduceRoom(s, { type: 'join', id: 'b', name: 'Bina' }, T0);
    s = reduceRoom(s, { type: 'start', id: 'host' }, T0);
    expect(s.phase).toBe('lobby'); // nobody ready yet
    s = reduceRoom(s, { type: 'ready', id: 'host', ready: true }, T0);
    s = reduceRoom(s, { type: 'ready', id: 'b', ready: true }, T0);
    s = reduceRoom(s, { type: 'start', id: 'b' }, T0);
    expect(s.phase).toBe('lobby'); // not the host
    s = reduceRoom(s, { type: 'start', id: 'host' }, T0);
    expect(s.phase).toBe('hiding');
    expect(s.round).toBe(1);
  });

  it('assigns exactly one seeker, rotating each round', () => {
    const s1 = reduceRoom(lobby(), { type: 'start', id: 'host' }, T0);
    const seekers = (s: RoomState) => Object.values(s.players).filter((p) => p.role === 'seeker').map((p) => p.id);
    expect(seekers(s1)).toEqual(['b']); // round 1: first id (sorted)
    let s2 = tickRoom(s1, T0 + 20_000); // hiding -> seeking
    s2 = reduceRoom(s2, { type: 'endRound' }, T0 + 200_000);
    s2 = reduceRoom(s2, { type: 'rematch', id: 'host' }, T0 + 201_000);
    s2 = reduceRoom(s2, { type: 'ready', id: 'host', ready: true }, T0);
    s2 = reduceRoom(s2, { type: 'ready', id: 'b', ready: true }, T0);
    s2 = reduceRoom(s2, { type: 'ready', id: 'c', ready: true }, T0);
    s2 = reduceRoom(s2, { type: 'start', id: 'host' }, T0 + 202_000);
    expect(seekers(s2)).toEqual(['c']); // round 2: next id
  });

  it('scores catches and ends the round when every hider is caught', () => {
    let s = reduceRoom(lobby(), { type: 'start', id: 'host' }, T0);
    s = tickRoom(s, T0 + 20_000);
    expect(s.phase).toBe('seeking');
    s = reduceRoom(s, { type: 'catch', by: 'b', target: 'host' }, T0 + 21_000);
    expect(s.players.host.caught).toBe(true);
    expect(s.players.b.score).toBe(1);
    expect(s.phase).toBe('seeking'); // 'c' is still hiding
    s = reduceRoom(s, { type: 'catch', by: 'b', target: 'c' }, T0 + 22_000);
    expect(s.phase).toBe('roundEnd');
  });

  it('ignores a catch from a hider and rewards survivors at the end of a round', () => {
    let s = reduceRoom(lobby(), { type: 'start', id: 'host' }, T0);
    s = tickRoom(s, T0 + 20_000);
    s = reduceRoom(s, { type: 'catch', by: 'host', target: 'c' }, T0 + 21_000);
    expect(s.players.c.caught).toBe(false);
    s = reduceRoom(s, { type: 'endRound' }, T0 + 30_000);
    expect(s.players.host.score).toBe(2);
    expect(s.players.c.score).toBe(2);
    expect(s.players.b.score).toBe(0);
  });

  it('promotes a new host when the host leaves', () => {
    const s = reduceRoom(lobby(), { type: 'leave', id: 'host' }, T0);
    expect(s.hostId).toBe('b');
  });

  it('locks joins during a round', () => {
    const s = tickRoom(reduceRoom(lobby(), { type: 'start', id: 'host' }, T0), T0 + 20_000);
    const joined = reduceRoom(s, { type: 'join', id: 'late', name: 'Late' }, T0);
    expect(joined.players.late).toBeUndefined();
  });
});

describe('RoomSession over BroadcastChannel', () => {
  it('syncs a snapshot to a joining friend and keeps acting as the sender', async () => {
    const code = `test-${Math.random().toString(36).slice(2)}`;
    const host = new RoomSession(broadcastTransport(code, 'h1'), { code, name: 'Host', host: true });
    const friendT = broadcastTransport(code, 'f1');
    const friend = new RoomSession(friendT, { code, name: 'Friend', host: false });

    await until(() => !!friend.state);
    expect(Object.keys(friend.state!.players).sort()).toEqual(['f1', 'h1']);

    friend.dispatch({ type: 'ready', id: 'h1', ready: true }); // tries to act as the host...
    await until(() => host.state?.players.f1.ready === true);
    expect(host.state?.players.h1.ready).toBe(false); // ...but is re-keyed to itself

    const rekeyed = keyedToSender({ type: 'catch', by: 'f1', target: 'h1' }, 'h1');
    expect(rekeyed.type === 'catch' && rekeyed.by).toBe('h1');

    friend.leave();
    host.leave();
  });
});
