/**
 * Entry lobby (game-lobby layout): shown before the world opens.
 * Left: the selected character and mode. Right: the squad (friends who
 * joined the room), a place search, Ready and Start. Only the streets
 * around the chosen place stream in once the round starts.
 */

import { APP_ROOT } from '../config';

const EMBLEM = new URL('assets/icons/mahakali-emblem/mahakali-emblem.webp', APP_ROOT).href;

/**
 * Travel mode icons, generated directly in code as inline SVG.
 * Paths from Tabler Icons (MIT), stroke 1.5 so they stay light at
 * large lobby size. Colour comes from CSS currentColor, so no
 * image files are loaded for modes.
 */
const MODE_ICON_PATHS: Record<string, string> = {
  walk: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M11 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 21l3-4m6 4l-2-4l-3-3l1-6"/><path d="m6 12l2-3l4-1l3 3l3 1"/></g>',
  race: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0m10 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M5 17H3v-6l2-5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0H9m-6-6h15m-6 0V6"/></g>',
  tuktuk: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M16 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 16v1a2 2 0 0 0 4 0v-5H6a3 3 0 0 0-3 3v1h10a6 6 0 0 1 5-4V7a2 2 0 0 0-2-2h-1M6 9h3"/>',
  bike: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M2 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0m14 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0m-8.5-2h5l4-4H6m1.5 4l4-4"/><path d="M13 6h2l1.5 3l2 4"/></g>',
  helicopter: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m3 10l1 2h6m2-3a2 2 0 0 0-2 2v3c0 1.1.9 2 2 2h7a2 2 0 0 0 2-2c0-3.31-3.13-5-7-5zm1 0V6M5 6h15"/><path d="M15 9.1V13h5.5M15 19v-3m4 3h-8"/></g>',
  jet: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M16 10h4a2 2 0 0 1 0 4h-4l-4 7H9l2-7H7l-2 2H2l2-4l-2-4h3l2 2h4L9 3h3z"/>',
};

const modeIcon = (id: string): string => MODE_ICON_PATHS[id]
  ? `<svg class="lobby-chip-icon" viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">${MODE_ICON_PATHS[id]}</svg>`
  : '';

export interface LobbyPlace { name: string; lon: number; lat: number }

export interface LobbyChoice { mode: string; characterId: string; location: LobbyPlace | null }

export interface LobbyPeer { id: string; name: string; ready: boolean; isHost: boolean }

export interface LobbyRoom {
  code: string;
  selfId: string;
  isHost: boolean;
  players: LobbyPeer[];
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onInvite: () => void;
}

export interface LobbyOptions {
  modes: { id: string; label: string }[];
  characters: { id: string; label: string }[];
  defaultMode?: string;
  defaultCharacter?: string;
  /** Pre-filled drop point (e.g. where you went last time). */
  defaultLocation?: LobbyPlace | null;
  searchPlaces: (query: string) => Promise<LobbyPlace[]>;
  /** Pick a random hidden place to explore (optional). */
  onRandom?: () => Promise<LobbyPlace | null>;
  /** Shown as soon as the search is focused: recent and popular places. */
  suggestDefault?: () => LobbyPlace[];
  onEnter: (choice: LobbyChoice) => void | Promise<void>;
  room?: LobbyRoom;
}

export function openLobby(opts: LobbyOptions): { close: () => void; update: (patch: Partial<LobbyOptions>) => void } {
  let mode = opts.defaultMode ?? opts.modes[0]?.id ?? 'walk';
  let characterId = opts.defaultCharacter ?? opts.characters[0]?.id ?? '';
  let location: LobbyPlace | null = opts.defaultLocation ?? null;
  let query = location?.name ?? '';
  let searchSeq = 0;
  let searchTimer = 0;
  let busy = false;

  const el = document.createElement('div');
  el.id = 'lobby';
  el.className = 'lobby';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Kanchanpur lobby');

  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const self = () => opts.room?.players.find((p) => p.id === opts.room!.selfId);
  const allReady = () => {
    const players = opts.room?.players ?? [];
    return players.length <= 1 || players.every((p) => p.ready);
  };

  const paint = () => {
    const room = opts.room;
    const me = self();
    const modeLabel = opts.modes.find((m) => m.id === mode)?.label ?? mode;
    const squad = room
      ? [...room.players, ...Array.from({ length: Math.max(0, 4 - room.players.length) }, () => null)]
      : [];
    el.innerHTML = `
      <div class="lobby-shell">
        <header class="lobby-top">
          <div class="lobby-brand"><img class="logo logo-img" src="${EMBLEM}" alt="" width="40" height="40" /> KANCHANPUR WORLD</div>
          ${room ? `<div class="lobby-room">
            <span>ROOM</span><b>${esc(room.code)}</b>
            <button type="button" class="ghost" id="lobby-invite">Copy invite</button>
          </div>` : ''}
        </header>

        <div class="lobby-main">
          <section class="lobby-hero">
            <div class="lobby-mode-badge">${esc(modeLabel)}</div>
            <div class="lobby-hero-name">${esc(opts.characters.find((c) => c.id === characterId)?.label ?? 'Explorer')}</div>
            <div class="lobby-hero-sub">Your character in Mahendranagar</div>
            <h3 class="lobby-heading">Mode</h3>
            <div class="lobby-row">
              ${opts.modes.map((m) => `<button type="button" class="ghost lobby-chip${MODE_ICON_PATHS[m.id] ? ' has-icon' : ''}${m.id === mode ? ' on' : ''}" data-mode="${m.id}">${modeIcon(m.id)}${esc(m.label)}</button>`).join('')}
            </div>
            <h3 class="lobby-heading">Character</h3>
            <div class="lobby-row lobby-cast">
              ${opts.characters.map((c) => `<button type="button" class="ghost lobby-chip${c.id === characterId ? ' on' : ''}" data-character="${c.id}">${esc(c.label)}</button>`).join('')}
            </div>
          </section>

          <section class="lobby-side">
            ${room ? `<div class="lobby-squad">
              <div class="lobby-squad-head"><h3>Squad</h3><small>${room.players.length}/4</small></div>
              <ul class="lobby-slots">
                ${squad.map((p) => p
                  ? `<li class="lobby-slot${p.ready ? ' ready' : ''}">
                      <span class="lobby-avatar">${esc(p.name.slice(0, 1).toUpperCase())}</span>
                      <span class="lobby-slot-name">${esc(p.name)}${p.id === room.selfId ? ' (you)' : ''}</span>
                      <span class="lobby-slot-tag">${p.isHost ? 'Host' : p.ready ? 'Ready' : 'Waiting'}</span>
                    </li>`
                  : `<li class="lobby-slot empty"><span class="lobby-avatar">+</span><span class="lobby-slot-name">Open slot</span><span class="lobby-slot-tag">Invite a friend</span></li>`).join('')}
              </ul>
            </div>` : ''}

            <div class="lobby-location">
              <h3 class="lobby-heading">Drop point</h3>
              <div class="lobby-search-row">
                <input id="lobby-location" type="text" value="${esc(query)}" placeholder="Search a place, street, or type lat,lon" autocomplete="off" aria-label="Search a place" />
                ${opts.onRandom ? '<button type="button" class="ghost" id="lobby-random" title="Explore a random hidden place">Surprise me</button>' : ''}
              </div>
              <ul id="lobby-results" class="lobby-results" hidden></ul>
              <p class="lobby-hint">${location ? `Going to <strong>${esc(location.name)}</strong>` : 'No place chosen: you start where the world opens.'} Helicopter and jet start at the airport.</p>
            </div>

            <div class="lobby-actions">
              ${room ? `<button type="button" class="ghost lobby-ready${me?.ready ? ' on' : ''}" id="lobby-ready">${me?.ready ? 'Not ready' : 'Ready'}</button>
              <button type="button" class="primary lobby-enter" id="lobby-enter" ${room.isHost && allReady() ? '' : 'disabled'}>${room.isHost ? (allReady() ? 'Start' : 'Waiting for squad') : 'Only the host can start'}</button>`
              : `<button type="button" class="primary lobby-enter" id="lobby-enter">Enter the world</button>`}
            </div>
          </section>
        </div>
      </div>`;
    wire();
  };

  const showResults = (list: LobbyPlace[]) => {
    const ul = el.querySelector<HTMLUListElement>('#lobby-results');
    if (!ul) return;
    ul.replaceChildren();
    for (const p of list) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = `<strong>${esc(p.name)}</strong><small>${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}</small>`;
      button.addEventListener('click', () => {
        location = p;
        query = p.name;
        ul.hidden = true;
        const hint = el.querySelector('.lobby-hint');
        if (hint) hint.innerHTML = `Going to <strong>${esc(p.name)}</strong>. Helicopter and jet start at the airport.`;
      });
      li.append(button);
      ul.append(li);
    }
    ul.hidden = list.length === 0;
  };

  const showSearching = () => {
    const ul = el.querySelector<HTMLUListElement>('#lobby-results');
    if (!ul) return;
    const li = document.createElement('li');
    li.className = 'lobby-searching';
    li.textContent = 'Searching…';
    ul.replaceChildren(li);
    ul.hidden = false;
  };

  const search = (q: string) => {
    const seq = ++searchSeq;
    window.clearTimeout(searchTimer);
    if (q.trim().length < 2) { showResults([]); return; }
    showSearching();
    searchTimer = window.setTimeout(async () => {
      const results = await opts.searchPlaces(q).catch(() => []);
      if (seq === searchSeq) showResults(results);
    }, 250);
  };

  const wire = () => {
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      b.addEventListener('click', () => { mode = b.dataset.mode!; paint(); });
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-character]')) {
      b.addEventListener('click', () => { characterId = b.dataset.character!; paint(); });
    }
    el.querySelector('#lobby-invite')?.addEventListener('click', () => opts.room?.onInvite());
    el.querySelector('#lobby-ready')?.addEventListener('click', () => opts.room?.onReady(!self()?.ready));
    const input = el.querySelector<HTMLInputElement>('#lobby-location');
    input?.addEventListener('input', () => { query = input.value; location = null; search(input.value); });
    input?.addEventListener('focus', () => {
      if (!input.value.trim() && opts.suggestDefault) showResults(opts.suggestDefault());
    });
    input?.addEventListener('keydown', (e) => {
      const ul = el.querySelector<HTMLUListElement>('#lobby-results')!;
      if (e.key === 'Escape') { ul.hidden = true; return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); ul.querySelector<HTMLButtonElement>('button')?.focus(); }
      if (e.key === 'Enter' && !ul.hidden) { e.preventDefault(); ul.querySelector<HTMLButtonElement>('button')?.click(); }
    });
    const ul = el.querySelector<HTMLUListElement>('#lobby-results');
    ul?.addEventListener('keydown', (e) => {
      const buttons = [...ul.querySelectorAll<HTMLButtonElement>('button')];
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { e.preventDefault(); ul.hidden = true; el.querySelector<HTMLInputElement>('#lobby-location')?.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); buttons[Math.min(buttons.length - 1, i + 1)]?.focus(); }
      else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (i <= 0) el.querySelector<HTMLInputElement>('#lobby-location')?.focus();
        else buttons[i - 1]?.focus();
      } else if (e.key === 'Enter') { e.preventDefault(); buttons[i]?.click(); }
    });

    const enterNow = async () => {
      if (busy) return;
      const button = el.querySelector<HTMLButtonElement>('#lobby-enter');
      if (!button || button.disabled) return;
      busy = true;
      button.disabled = true;
      button.textContent = 'Entering…';
      try {
        if (opts.room?.isHost) opts.room.onStart();
        await opts.onEnter({ mode, characterId, location });
      } finally {
        busy = false;
        if (button.isConnected) { button.disabled = false; button.textContent = 'Enter the world'; }
      }
    };
    el.querySelector<HTMLButtonElement>('#lobby-enter')?.addEventListener('click', () => void enterNow());
    el.querySelector<HTMLButtonElement>('#lobby-random')?.addEventListener('click', async () => {
      if (!opts.onRandom) return;
      const p = await opts.onRandom().catch(() => null);
      if (!p) return;
      location = p;
      query = p.name;
      paint();
      void el.querySelector<HTMLButtonElement>('#lobby-enter')?.click();
    });
  };

  paint();
  document.body.append(el);
  return {
    close: () => el.remove(),
    update: (patch) => { opts = { ...opts, ...patch }; paint(); },
  };
}
