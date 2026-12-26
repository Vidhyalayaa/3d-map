# Multiplayer: friends exploring together + hide & seek

## Goal

Small private rooms (friends, room code) where players share the same Kanchanpur
world, roam together, and can start a hide & seek round.

## Architecture

- **Host-authoritative rooms.** One player's client owns the `RoomState`; it
  reduces actions and broadcasts snapshots. Members send intents only.
  Implemented today: `src/net/protocol.ts` (pure reducer), `src/net/session.ts`
  (`RoomSession`), `src/net/transport.ts` (`Transport` interface).
- **Transport is swappable.** `broadcastTransport` (same browser, cross-tab) is
  in place for local testing. Online transport is the next step:
  - **Recommended: WebRTC data channels (PeerJS-style signalling)** - the app
    stays a static site on Vercel, host is authoritative, no game server to run.
    Needs a public STUN server (default) and optionally TURN for strict NATs.
  - Alternative: a hosted realtime service (Supabase Realtime, Ably, Colyseus
    Cloud) if TURN/peer reliability becomes a problem.
- **Deterministic world, synced actors.** Every client builds the same city from
  the same data; only players (and round state) cross the network.

## Round model

`lobby -> hiding -> seeking -> roundEnd -> (rematch) lobby`

- One seeker per round, rotating through sorted player ids (fair, deterministic).
- Hiders get `hideSeconds` to hide; the seeker then gets `seekSeconds`.
- Seeker scores +1 per catch; surviving hiders score +2 at round end.
- Round ends when every hider is caught or the seek timer runs out.

## Privacy rule (important for the next step)

The snapshot currently contains every player's position. For real hide & seek the
host must send each member a filtered view: a seeker must not receive hider
positions while they are hidden. Do this in `RoomSession.broadcast()` before
online play ships.

## Integration phases

- [x] Room protocol + host-authoritative session over BroadcastChannel (tested)
- [ ] Online transport: WebRTC signalling + room codes; reconnect/heartbeat
- [ ] Remote avatars in the scene (reuse `cameoCharacter` / `nepaliCast` models), name tags, interpolation
- [ ] Lobby / round HUD (reuse the existing menu + HUD chips)
- [ ] Seeker filtering of hidden players server-side (see Privacy rule)
- [ ] Hide spots: allow hiding inside interiors / behind buildings
- [ ] Vercel deploy (`vercel.json` is ready; static output, no server needed for P2P)

## Testing

Unit: reducer transitions, roles, scoring, timers, host migration
(`tests/multiplayer.test.ts`). Integration: two `RoomSession`s over
BroadcastChannel in the same process. Browser: two tabs with the same room code.
