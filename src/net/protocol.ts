/**
 * Multiplayer hide & seek room model (pure, no DOM/network).
 *
 * The host owns the authoritative RoomState: it reduces every action and
 * broadcasts snapshots. Clients send intents and render what they receive.
 * Transports (transport.ts) only move NetMessages around, so the same
 * protocol runs over BroadcastChannel today and WebRTC/WebSocket online.
 */

export type Phase = 'lobby' | 'hiding' | 'seeking' | 'roundEnd';

export type Role = 'hider' | 'seeker' | 'none';

export interface PlayerState {
  id: string;
  name: string;
  ready: boolean;
  role: Role;
  caught: boolean;
  score: number;
  /** Last reported world position (metres, city-local) and facing. */
  x: number;
  z: number;
  heading: number;
  /** Exploration mode, e.g. walk, bike, helicopter. */
  mode: string;
  /** Hidden players are not shown to the seeker until caught. */
  hidden: boolean;
}

export interface RoomSettings {
  hideSeconds: number;
  seekSeconds: number;
  /** Players needed before a round can start. */
  minPlayers: number;
}

export interface RoomState {
  code: string;
  hostId: string;
  phase: Phase;
  round: number;
  /** Epoch ms when the current phase ends; 0 in the lobby. */
  phaseEndsAt: number;
  settings: RoomSettings;
  players: Record<string, PlayerState>;
}

export const DEFAULT_SETTINGS: RoomSettings = { hideSeconds: 20, seekSeconds: 180, minPlayers: 2 };

export type RoomAction =
  | { type: 'join'; id: string; name: string }
  | { type: 'leave'; id: string }
  | { type: 'ready'; id: string; ready: boolean }
  | { type: 'move'; id: string; x: number; z: number; heading: number; mode: string; hidden: boolean }
  | { type: 'settings'; id: string; settings: Partial<RoomSettings> }
  | { type: 'start'; id: string }
  | { type: 'beginSeeking' }
  | { type: 'catch'; by: string; target: string }
  | { type: 'endRound' }
  | { type: 'rematch'; id: string };

const player = (id: string, name: string): PlayerState => ({
  id, name, ready: false, role: 'none', caught: false, score: 0,
  x: 0, z: 0, heading: 0, mode: 'walk', hidden: false,
});

export function createRoom(code: string, hostId: string, hostName: string): RoomState {
  return {
    code, hostId, phase: 'lobby', round: 0, phaseEndsAt: 0,
    settings: { ...DEFAULT_SETTINGS },
    players: { [hostId]: player(hostId, hostName) },
  };
}

const ids = (s: RoomState): string[] => Object.keys(s.players).sort();

/**
 * Round start: one seeker, rotating by round so it is fair and
 * deterministic (unit-testable), everyone else hides.
 */
function assignRoles(s: RoomState): RoomState {
  const order = ids(s);
  const seeker = order[(s.round - 1) % order.length];
  const players: Record<string, PlayerState> = {};
  for (const id of order) {
    players[id] = { ...s.players[id], role: id === seeker ? 'seeker' : 'hider', caught: false, hidden: false };
  }
  return { ...s, players };
}

export function reduceRoom(state: RoomState, action: RoomAction, now: number): RoomState {
  switch (action.type) {
    case 'join': {
      if (state.players[action.id]) return state;
      if (state.phase === 'hiding' || state.phase === 'seeking') return state;
      return { ...state, players: { ...state.players, [action.id]: player(action.id, action.name) } };
    }
    case 'leave': {
      if (!state.players[action.id]) return state;
      const players = { ...state.players };
      delete players[action.id];
      const rest = Object.keys(players).sort();
      if (!rest.length) return { ...state, players, phase: 'lobby', hostId: '', phaseEndsAt: 0 };
      const hostId = action.id === state.hostId ? rest[0] : state.hostId;
      return { ...state, players, hostId };
    }
    case 'ready': {
      const p = state.players[action.id];
      if (!p || state.phase !== 'lobby') return state;
      return { ...state, players: { ...state.players, [action.id]: { ...p, ready: action.ready } } };
    }
    case 'settings': {
      if (action.id !== state.hostId || state.phase !== 'lobby') return state;
      return { ...state, settings: { ...state.settings, ...action.settings } };
    }
    case 'start': {
      if (action.id !== state.hostId || state.phase !== 'lobby' && state.phase !== 'roundEnd') return state;
      const list = Object.values(state.players);
      if (list.length < state.settings.minPlayers || !list.every((p) => p.ready)) return state;
      const started: RoomState = { ...state, phase: 'hiding', round: state.round + 1, phaseEndsAt: now + state.settings.hideSeconds * 1000 };
      return assignRoles(started);
    }
    case 'beginSeeking': {
      if (state.phase !== 'hiding') return state;
      return { ...state, phase: 'seeking', phaseEndsAt: now + state.settings.seekSeconds * 1000 };
    }
    case 'catch': {
      if (state.phase !== 'seeking') return state;
      const target = state.players[action.target];
      const by = state.players[action.by];
      if (!target || !by || by.role !== 'seeker' || target.role !== 'hider' || target.caught) return state;
      const players = { ...state.players, [action.target]: { ...target, caught: true, hidden: false }, [action.by]: { ...by, score: by.score + 1 } };
      const allCaught = Object.values(players).filter((p) => p.role === 'hider').every((p) => p.caught);
      return { ...state, players, ...(allCaught ? { phase: 'roundEnd' as Phase, phaseEndsAt: 0 } : {}) };
    }
    case 'move': {
      const p = state.players[action.id];
      if (!p) return state;
      return { ...state, players: { ...state.players, [action.id]: { ...p, x: action.x, z: action.z, heading: action.heading, mode: action.mode, hidden: action.hidden } } };
    }
    case 'endRound': {
      if (state.phase !== 'seeking') return state;
      const players: Record<string, PlayerState> = {};
      for (const [id, p] of Object.entries(state.players)) {
        players[id] = { ...p, score: p.score + (p.role === 'hider' && !p.caught ? 2 : 0) };
      }
      return { ...state, players, phase: 'roundEnd', phaseEndsAt: 0 };
    }
    case 'rematch': {
      if (action.id !== state.hostId || state.phase !== 'roundEnd') return state;
      const players: Record<string, PlayerState> = {};
      for (const [id, p] of Object.entries(state.players)) players[id] = { ...p, ready: false, role: 'none', caught: false, hidden: false };
      return { ...state, players, phase: 'lobby', phaseEndsAt: 0 };
    }
  }
}

/** Auto-advance timed phases. Pure: call every frame with the current time. */
export function tickRoom(state: RoomState, now: number): RoomState {
  if (!state.phaseEndsAt || now < state.phaseEndsAt) return state;
  if (state.phase === 'hiding') return reduceRoom(state, { type: 'beginSeeking' }, now);
  if (state.phase === 'seeking') return reduceRoom(state, { type: 'endRound' }, now);
  return state;
}
