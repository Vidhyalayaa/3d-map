/**
 * Entry lobby (game-lobby layout): the first screen. It opens straight away
 * while the world loads behind it, so players pick a mode, a character and a
 * drop point instead of watching a blank loader. The PLAY button doubles as
 * the loading bar; pressing it early queues the start for the moment the
 * world is ready. Only the streets around the chosen place stream in once
 * the round starts.
 *
 * Layout: top bar (brand, room) · left mode cards · centre character
 * showcase · right squad + drop point · bottom PLAY bar. On phones the
 * columns stack and the PLAY bar stays pinned to the bottom.
 */

import { APP_ROOT } from '../config';

const EMBLEM = new URL('assets/icons/mahakali-emblem/mahakali-emblem.webp', APP_ROOT).href;

/** Existing mode artwork (256 px WebP, ~25 KB each): no extra heavy downloads. */
const MODE_ART: Record<string, string> = {
  walk: 'mode-walk', bike: 'mode-bike', helicopter: 'mode-helicopter', jet: 'mode-jet', race: 'mode-car', tuktuk: 'mode-tuktuk',
};
const modeArt = (id: string): string | null => MODE_ART[id]
  ? new URL(`assets/icons/${MODE_ART[id]}/${MODE_ART[id]}.webp`, APP_ROOT).href
  : null;

const MODE_BLURB: Record<string, string> = {
  walk: 'Explore the streets on foot',
  bike: 'Ride the town roads',
  helicopter: 'Take off from the airport',
  jet: 'Fly fast from the airstrip',
  race: 'Drive the connected roads',
  tuktuk: 'Ride a tuk-tuk through town',
};

/** Generic character figure for the showcase (no model download in the lobby). */
const FIGURE = `
  <svg class="lobby-figure" viewBox="0 0 120 230" aria-hidden="true">
    <defs>
      <linearGradient id="lobby-fig-grad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffe3e7"/><stop offset=".5" stop-color="#e0475e"/><stop offset="1" stop-color="#2b0a12"/>
      </linearGradient>
    </defs>
    <circle cx="60" cy="30" r="20" fill="url(#lobby-fig-grad)"/>
    <path d="M60 54c-20 0-33 10-36 28l-8 56c-1 6 3 10 8 10s8-3 9-8l6-40v118c0 6 5 10 11 10s10-4 10-10V160h0v58c0 6 4 10 10 10s11-4 11-10V100l6 40c1 5 4 8 9 8s9-4 8-10l-8-56c-3-18-16-28-36-28z" fill="url(#lobby-fig-grad)"/>
  </svg>`;

/** Everyday fabric colours offered for every character, after its own palette. */
const FABRICS = ['#111827', '#f5f5f4', '#1e3a8a', '#4d5d3a', '#7f1d1d', '#c2a878', '#3b5b8c', '#6b7280', '#c08a1e', '#dc143c'];
const LOOK_NAMES = ['Everyday', 'Market day', 'Evening', 'Weekend', 'Festival'];

export interface LobbyPlace { name: string; lon: number; lat: number }

export interface LobbyCharacter {
  id: string;
  label: string;
  /** The character's own clothing palette (first = default look). */
  tops?: readonly string[];
  bottoms?: readonly string[];
}

/** Live 3D preview of the chosen character (optional; see LobbyPreview). */
export interface LobbyPreviewSlot {
  element: HTMLElement;
  set: (characterId: string, top: string | null, trousers: string | null) => void;
  /** Travel mode: the preview seats the character on that vehicle. */
  setMode?: (mode: string) => void;
  /** Bike ride settings reflected in the lobby preview. */
  setBike?: (opts: { headlight: boolean; smoke: boolean; tyreSpeed: number }) => void;
  dispose: () => void;
}

export interface LobbyChoice {
  mode: string;
  characterId: string;
  location: LobbyPlace | null;
  /** Clothing colours (hex) or null = the character's default. */
  top: string | null;
  trousers: string | null;
  /** Motorbike feel: headlight, exhaust smoke and tyre spin speed (0 = stopped). */
  bikeHeadlight: boolean;
  bikeSmoke: boolean;
  bikeTyreSpeed: number;
}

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

/** World loading shown inside the PLAY button (null = ready). */
export interface LobbyLoading { f: number; label: string }

export interface LobbyOptions {
  modes: { id: string; label: string }[];
  characters: LobbyCharacter[];
  defaultMode?: string;
  defaultCharacter?: string;
  defaultTop?: string | null;
  defaultTrousers?: string | null;
  /** Motorbike settings (previewed in the lobby and carried into the ride). */
  defaultBikeHeadlight?: boolean;
  defaultBikeSmoke?: boolean;
  defaultBikeTyreSpeed?: number;
  /** Pre-filled drop point (e.g. where you went last time). */
  defaultLocation?: LobbyPlace | null;
  searchPlaces: (query: string) => Promise<LobbyPlace[]>;
  /** Pick a random hidden place to explore (optional). */
  onRandom?: () => Promise<LobbyPlace | null>;
  /** Shown as soon as the search is focused: recent and popular places. */
  suggestDefault?: () => LobbyPlace[];
  onEnter: (choice: LobbyChoice) => void | Promise<void>;
  room?: LobbyRoom;
  /** Initial loading state; later changes go through setLoading(). */
  loading?: LobbyLoading | null;
}

export interface LobbyHandle {
  close: () => void;
  update: (patch: Partial<LobbyOptions>) => void;
  /** Live loading progress, updated in place (keeps focus in the search box). */
  setLoading: (loading: LobbyLoading | null) => void;
  /** Show a live 3D preview in the stage (disposed when the lobby closes). */
  attachPreview: (preview: LobbyPreviewSlot) => void;
}

export function openLobby(opts: LobbyOptions): LobbyHandle {
  let mode = opts.defaultMode && opts.modes.some((m) => m.id === opts.defaultMode) ? opts.defaultMode : opts.modes[0]?.id ?? 'walk';
  let characterId = opts.defaultCharacter && opts.characters.some((c) => c.id === opts.defaultCharacter) ? opts.defaultCharacter : opts.characters[0]?.id ?? '';
  let location: LobbyPlace | null = opts.defaultLocation ?? null;
  let query = location?.name ?? '';
  let top: string | null = opts.defaultTop ?? null;
  let trousers: string | null = opts.defaultTrousers ?? null;
  let bikeHeadlight: boolean = opts.defaultBikeHeadlight ?? true;
  let bikeSmoke: boolean = opts.defaultBikeSmoke ?? true;
  let bikeTyreSpeed: number = Math.min(2, Math.max(0, Number.isFinite(opts.defaultBikeTyreSpeed) ? opts.defaultBikeTyreSpeed! : 1));
  const tyreLabel = () => (bikeTyreSpeed <= 0 ? 'Stopped' : `${Number(bikeTyreSpeed.toFixed(2))}\u00d7`);
  let preview: LobbyPreviewSlot | null = null;
  let loading: LobbyLoading | null = opts.loading ?? null;
  let searchSeq = 0;
  let searchTimer = 0;
  let busy = false;
  /** PLAY pressed while the world was still loading. */
  let queued = false;
  /** The colour theme panel starts closed; the toggle in the wardrobe opens it. */
  let themeOpen = false;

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
  const charIndex = () => Math.max(0, opts.characters.findIndex((c) => c.id === characterId));
  const charLabel = () => opts.characters[charIndex()]?.label ?? 'Explorer';
  const character = () => opts.characters[charIndex()];
  const topPalette = () => [...new Set([...(character()?.tops ?? []), ...FABRICS])];
  const bottomPalette = () => [...new Set([...(character()?.bottoms ?? []), ...FABRICS])];
  const looks = () => {
    const c = character();
    const tops = c?.tops ?? [], bottoms = c?.bottoms ?? [];
    const list: { name: string; top: string | null; trousers: string | null }[] = [{ name: 'Default', top: null, trousers: null }];
    for (let i = 1; i < Math.max(tops.length, bottoms.length) && list.length < LOOK_NAMES.length; i++) {
      list.push({ name: LOOK_NAMES[list.length]!, top: tops[i % tops.length] ?? null, trousers: bottoms[i % bottoms.length] ?? null });
    }
    return list;
  };
  const shownTop = () => top ?? character()?.tops?.[0] ?? '#334155';
  const shownTrousers = () => trousers ?? character()?.bottoms?.[0] ?? '#1f2937';
  const themeSummary = () => (top === null && trousers === null ? 'Default' : 'Custom');
  const swatches = (part: 'top' | 'trousers', palette: string[], current: string | null) =>
    palette.map((hex) => `<button type="button" class="lobby-swatch${current === hex ? ' on' : ''}" data-${part}="${hex}" style="--c:${hex}" aria-label="${part === 'top' ? 'Top' : 'Trousers'} colour ${hex}" aria-pressed="${current === hex}"></button>`).join('');
  const canStart = () => !opts.room || (opts.room.isHost && allReady());
  const pct = () => Math.max(0, Math.min(100, Math.round((loading?.f ?? 1) * 100)));

  /** PLAY button label for the current state. */
  const playText = (): { big: string; small: string } => {
    if (busy && !loading) return { big: 'STARTING', small: 'Dropping you in…' };
    if (loading) return queued
      ? { big: `${pct()}%`, small: 'Starting as soon as the world is ready' }
      : { big: 'PLAY', small: `${loading.label || 'Loading the world'} · ${pct()}%` };
    if (opts.room && !opts.room.isHost) return { big: 'WAITING', small: 'Only the host can start' };
    if (opts.room && !allReady()) return { big: 'WAITING', small: 'Waiting for the squad' };
    return { big: 'PLAY', small: 'World ready' };
  };

  const paint = () => {
    const room = opts.room;
    const me = self();
    const squad = room
      ? [...room.players, ...Array.from({ length: Math.max(0, 4 - room.players.length) }, () => null)]
      : [];
    const play = playText();
    const total = opts.characters.length;
    el.innerHTML = `
      <div class="lobby-bg" aria-hidden="true"></div>
      <div class="lobby-shell">
        <header class="lobby-top">
          <div class="lobby-brand"><img class="logo logo-img" src="${EMBLEM}" alt="" width="40" height="40" /><span>KANCHANPUR <b>WORLD</b></span></div>
          ${room ? `<div class="lobby-room">
            <span>ROOM</span><b>${esc(room.code)}</b>
            <button type="button" class="ghost" id="lobby-invite">Copy invite</button>
          </div>` : ''}
        </header>

        <nav class="lobby-modes" aria-label="Travel mode">
          <h3 class="lobby-heading">Mode</h3>
          <div class="lobby-mode-list">
          ${opts.modes.map((m) => {
            const art = modeArt(m.id);
            return `<button type="button" class="lobby-mode${m.id === mode ? ' on' : ''}" data-mode="${m.id}" aria-pressed="${m.id === mode}">
              ${art ? `<img src="${art}" alt="" width="64" height="64" decoding="async" />` : ''}
              <span class="lobby-mode-text"><b>${esc(m.label)}</b><small>${esc(MODE_BLURB[m.id] ?? '')}</small></span>
            </button>`;
          }).join('')}
          </div>
          ${mode === 'bike' ? `<div class="lobby-panel lobby-bike-settings" id="lobby-bike-settings" aria-label="Bike settings">
            <h3 class="lobby-heading">Bike settings</h3>
            <div class="lobby-bike-toggles">
              <button type="button" class="lobby-bike-toggle${bikeHeadlight ? ' on' : ''}" id="lobby-bike-headlight" aria-pressed="${bikeHeadlight}">
                <span>Headlight</span><b>${bikeHeadlight ? 'On' : 'Off'}</b>
              </button>
              <button type="button" class="lobby-bike-toggle${bikeSmoke ? ' on' : ''}" id="lobby-bike-smoke" aria-pressed="${bikeSmoke}">
                <span>Exhaust smoke</span><b>${bikeSmoke ? 'On' : 'Off'}</b>
              </button>
            </div>
            <div class="lobby-bike-slider">
              <label for="lobby-bike-tyres">Tyre speed</label>
              <input type="range" id="lobby-bike-tyres" min="0" max="2" step="0.25" value="${bikeTyreSpeed}" style="--p:${(bikeTyreSpeed / 2) * 100}%" />
              <output id="lobby-bike-tyres-value" for="lobby-bike-tyres">${tyreLabel()}</output>
            </div>
            <p class="lobby-hint">Previewed on the bike here and kept when you ride (L toggles the headlight in game). Tyre speed 0 stops the wheels.</p>
          </div>` : ''}
          <div class="lobby-panel lobby-wardrobe" aria-label="Wardrobe">
            <h3 class="lobby-heading">Wardrobe</h3>
            <div class="lobby-looks" role="group" aria-label="Outfits">
              ${looks().map((l) => `<button type="button" class="lobby-look${l.top === top && l.trousers === trousers ? ' on' : ''}" data-look-top="${l.top ?? ''}" data-look-trousers="${l.trousers ?? ''}">
                <span class="lobby-look-dot" style="--t:${l.top ?? character()?.tops?.[0] ?? '#334155'};--b:${l.trousers ?? character()?.bottoms?.[0] ?? '#1f2937'}"></span>${esc(l.name)}</button>`).join('')}
            </div>
            <button type="button" class="lobby-theme-toggle" id="lobby-theme-toggle" aria-expanded="${themeOpen}" aria-controls="lobby-theme">
              <span class="lobby-theme-preview" style="--t:${shownTop()};--b:${shownTrousers()}" aria-hidden="true"></span>
              <span class="lobby-theme-label">Colour theme</span>
              <span class="lobby-theme-value">${themeSummary()}</span>
              <span class="lobby-theme-caret" aria-hidden="true">▾</span>
            </button>
            <div class="lobby-theme" id="lobby-theme"${themeOpen ? '' : ' hidden'}>
              <div class="lobby-tint-row"><span>Top</span><div class="lobby-swatches">${swatches('top', topPalette(), top)}</div>
                <label class="lobby-picker" title="Any colour" style="--c:${shownTop()}"><input type="color" id="lobby-top" value="${shownTop()}" aria-label="Pick any top colour" /></label></div>
              <div class="lobby-tint-row"><span>Trousers</span><div class="lobby-swatches">${swatches('trousers', bottomPalette(), trousers)}</div>
                <label class="lobby-picker" title="Any colour" style="--c:${shownTrousers()}"><input type="color" id="lobby-trousers" value="${shownTrousers()}" aria-label="Pick any trousers colour" /></label></div>
            </div>
          </div>
        </nav>

        <section class="lobby-stage" aria-label="Character">
          <div class="lobby-stage-glow" aria-hidden="true"></div>
          <div class="lobby-figure-wrap">${FIGURE}<div class="lobby-podium" aria-hidden="true"></div></div>
          <div class="lobby-stage-info">
            <div class="lobby-mode-badge">${esc(opts.modes.find((m) => m.id === mode)?.label ?? mode)}</div>
            <div class="lobby-hero-name">${esc(charLabel())}</div>
            <div class="lobby-hero-sub">Your character in Mahendranagar${preview ? ' · drag to turn · scroll or double-tap to zoom' : ''}</div>
          </div>
          ${total > 1 ? `<div class="lobby-cast-nav">
            <button type="button" class="lobby-arrow" id="lobby-prev" aria-label="Previous character">‹</button>
            <div class="lobby-cast" role="group" aria-label="Choose character">
              ${opts.characters.map((c) => `<button type="button" class="lobby-cast-chip${c.id === characterId ? ' on' : ''}" data-character="${c.id}" aria-pressed="${c.id === characterId}">${esc(c.label)}</button>`).join('')}
            </div>
            <button type="button" class="lobby-arrow" id="lobby-next" aria-label="Next character">›</button>
          </div>` : ''}
        </section>

        <aside class="lobby-side">
          ${room ? `<div class="lobby-panel lobby-squad">
            <div class="lobby-squad-head"><h3>Squad</h3><small>${room.players.length}/4</small></div>
            <ul class="lobby-slots">
              ${squad.map((p) => p
                ? `<li class="lobby-slot${p.ready ? ' ready' : ''}">
                    <span class="lobby-avatar">${esc(p.name.slice(0, 1).toUpperCase())}</span>
                    <span class="lobby-slot-name">${esc(p.name)}${p.id === room.selfId ? ' (you)' : ''}</span>
                    <span class="lobby-slot-tag">${p.isHost ? 'Host' : p.ready ? 'Ready' : 'Waiting'}</span>
                  </li>`
                : `<li class="lobby-slot empty"><span class="lobby-avatar">+</span><span class="lobby-slot-name">Open slot</span><span class="lobby-slot-tag">Invite</span></li>`).join('')}
            </ul>
          </div>` : ''}

          <div class="lobby-panel lobby-location">
            <h3 class="lobby-heading">Drop point</h3>
            <div class="lobby-search-row">
              <input id="lobby-location" type="text" value="${esc(query)}" placeholder="Search a place or type lat,lon" autocomplete="off" aria-label="Search a place" />
              ${opts.onRandom ? '<button type="button" class="ghost" id="lobby-random" title="Explore a random hidden place">Surprise</button>' : ''}
            </div>
            <ul id="lobby-results" class="lobby-results" hidden></ul>
            <p class="lobby-hint">${location ? `Going to <strong>${esc(location.name)}</strong>.` : 'No place chosen: you start in Bhimdatta.'} Helicopter starts at the airport.</p>
          </div>
        </aside>

        <footer class="lobby-bottom">
          <div class="lobby-map-card">
            <small>MAP</small><b>Kanchanpur District</b><span>Bhimdatta start · open world</span>
          </div>
          <div class="lobby-actions">
            ${room && room.players.length > 1 ? `<button type="button" class="ghost lobby-ready${me?.ready ? ' on' : ''}" id="lobby-ready">${me?.ready ? 'Not ready' : 'Ready'}</button>` : ''}
            <button type="button" class="lobby-play${loading ? ' loading' : ''}${queued ? ' queued' : ''}" id="lobby-enter" style="--p:${pct()}%" ${canStart() && !busy ? '' : 'disabled'}>
              <span class="lobby-play-fill" aria-hidden="true"></span>
              <span class="lobby-play-big">${play.big}</span>
              <span class="lobby-play-small">${esc(play.small)}</span>
            </button>
          </div>
        </footer>
      </div>`;
    if (preview) {
      el.querySelector('.lobby-figure-wrap')?.prepend(preview.element);
      preview.set(characterId, top, trousers);
      preview.setMode?.(mode);
      preview.setBike?.({ headlight: bikeHeadlight, smoke: bikeSmoke, tyreSpeed: bikeTyreSpeed });
    }
    wire();
  };

  /** Clothing change without a repaint (keeps a colour picker open). */
  const setTint = (part: 'top' | 'trousers', hex: string | null) => {
    if (part === 'top') top = hex; else trousers = hex;
    preview?.set(characterId, top, trousers);
    for (const b of el.querySelectorAll<HTMLButtonElement>(`[data-${part}]`)) {
      const on = b.dataset[part] === hex;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-look-top]')) {
      b.classList.toggle('on', (b.dataset.lookTop || null) === top && (b.dataset.lookTrousers || null) === trousers);
    }
    const picker = el.querySelector<HTMLLabelElement>(`#lobby-${part}`)?.parentElement;
    picker?.style.setProperty('--c', part === 'top' ? shownTop() : shownTrousers());
    const previewDot = el.querySelector<HTMLElement>('.lobby-theme-preview');
    previewDot?.style.setProperty('--t', shownTop());
    previewDot?.style.setProperty('--b', shownTrousers());
    const themeValue = el.querySelector<HTMLElement>('.lobby-theme-value');
    if (themeValue) themeValue.textContent = themeSummary();
  };

  /** In-place refresh of the PLAY button (progress ticks must not repaint the form). */
  const paintPlay = () => {
    const button = el.querySelector<HTMLButtonElement>('#lobby-enter');
    if (!button) return;
    const play = playText();
    button.style.setProperty('--p', `${pct()}%`);
    button.classList.toggle('loading', !!loading);
    button.classList.toggle('queued', queued);
    button.disabled = !canStart() || busy;
    button.querySelector('.lobby-play-big')!.textContent = play.big;
    button.querySelector('.lobby-play-small')!.textContent = play.small;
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
        const input = el.querySelector<HTMLInputElement>('#lobby-location');
        if (input) input.value = p.name;
        const hint = el.querySelector('.lobby-hint');
        if (hint) hint.innerHTML = `Going to <strong>${esc(p.name)}</strong>. Helicopter starts at the airport.`;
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

  const enterNow = async () => {
    if (busy || !canStart()) return;
    busy = true;
    queued = !!loading;
    paintPlay();
    try {
      if (opts.room?.isHost) opts.room.onStart();
      await opts.onEnter({ mode, characterId, location, top, trousers, bikeHeadlight, bikeSmoke, bikeTyreSpeed });
    } finally {
      busy = false;
      queued = false;
      if (el.isConnected) paintPlay();
    }
  };

  const stepCharacter = (delta: number) => {
    const n = opts.characters.length;
    if (!n || busy) return;
    characterId = opts.characters[(charIndex() + delta + n) % n]!.id;
    top = null; trousers = null; themeOpen = false;
    paint();
  };

  const wire = () => {
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      b.addEventListener('click', () => { if (!busy) { mode = b.dataset.mode!; paint(); } });
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-character]')) {
      b.addEventListener('click', () => {
        if (busy || b.dataset.character === characterId) return;
        characterId = b.dataset.character!; top = null; trousers = null; themeOpen = false; paint();
      });
    }
    // Repaint without losing keyboard focus on the button that was pressed.
    const repaintFocus = (id: string) => {
      paint();
      el.querySelector<HTMLElement>(`#${id}`)?.focus();
    };
    el.querySelector('#lobby-theme-toggle')?.addEventListener('click', () => {
      if (busy) return;
      themeOpen = !themeOpen;
      repaintFocus('lobby-theme-toggle');
    });
    el.querySelector('#lobby-bike-headlight')?.addEventListener('click', () => {
      bikeHeadlight = !bikeHeadlight;
      repaintFocus('lobby-bike-headlight');
    });
    el.querySelector('#lobby-bike-smoke')?.addEventListener('click', () => {
      bikeSmoke = !bikeSmoke;
      repaintFocus('lobby-bike-smoke');
    });
    const tyres = el.querySelector<HTMLInputElement>('#lobby-bike-tyres');
    tyres?.addEventListener('input', () => {
      bikeTyreSpeed = Math.min(2, Math.max(0, Number(tyres.value)));
      tyres.style.setProperty('--p', `${(bikeTyreSpeed / 2) * 100}%`);
      const out = el.querySelector<HTMLOutputElement>('#lobby-bike-tyres-value');
      if (out) out.textContent = tyreLabel();
      preview?.setBike?.({ headlight: bikeHeadlight, smoke: bikeSmoke, tyreSpeed: bikeTyreSpeed });
    });
    for (const part of ['top', 'trousers'] as const) {
      for (const b of el.querySelectorAll<HTMLButtonElement>(`[data-${part}]`)) {
        b.addEventListener('click', () => setTint(part, b.dataset[part]!));
      }
      el.querySelector<HTMLInputElement>(`#lobby-${part}`)?.addEventListener('input', (e) => setTint(part, (e.target as HTMLInputElement).value));
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-look-top]')) {
      b.addEventListener('click', () => {
        setTint('top', b.dataset.lookTop || null);
        setTint('trousers', b.dataset.lookTrousers || null);
      });
    }
    el.querySelector('#lobby-prev')?.addEventListener('click', () => stepCharacter(-1));
    el.querySelector('#lobby-next')?.addEventListener('click', () => stepCharacter(1));
    el.querySelector<HTMLButtonElement>('#lobby-invite')?.addEventListener('click', (e) => {
      opts.room?.onInvite();
      const b = e.currentTarget as HTMLButtonElement;
      b.textContent = 'Copied';
      window.setTimeout(() => { if (b.isConnected) b.textContent = 'Copy invite'; }, 1600);
    });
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
    el.querySelector<HTMLButtonElement>('#lobby-enter')?.addEventListener('click', () => void enterNow());
    el.querySelector<HTMLButtonElement>('#lobby-random')?.addEventListener('click', async () => {
      if (!opts.onRandom || busy) return;
      const p = await opts.onRandom().catch(() => null);
      if (!p) return;
      location = p;
      query = p.name;
      paint();
      void enterNow();
    });
  };

  // Arrow keys flip characters when focus is not in a text field.
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest('input, textarea')) return;
    if (e.key === 'ArrowLeft') stepCharacter(-1);
    else if (e.key === 'ArrowRight') stepCharacter(1);
  };
  window.addEventListener('keydown', onKey);

  paint();
  document.body.append(el);
  return {
    close: () => { window.removeEventListener('keydown', onKey); preview?.dispose(); preview = null; el.remove(); },
    update: (patch) => {
      opts = { ...opts, ...patch };
      if ('loading' in patch) loading = patch.loading ?? null;
      paint();
    },
    setLoading: (next) => {
      loading = next;
      paintPlay();
    },
    attachPreview: (next) => {
      preview?.dispose();
      if (!el.isConnected) { next.dispose(); preview = null; return; }
      preview = next;
      paint();
    },
  };
}
