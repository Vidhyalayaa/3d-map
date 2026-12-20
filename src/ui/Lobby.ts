/**
 * Entry lobby: shown before the world opens. Pick a mode, a character and a
 * place; only the streets around that place stream in. Self-contained DOM,
 * the app supplies the data and the enter handler.
 */

export interface LobbyPlace { name: string; lon: number; lat: number }

export interface LobbyChoice { mode: string; characterId: string; location: LobbyPlace | null }

export interface LobbyOptions {
  modes: { id: string; label: string; note?: string }[];
  characters: { id: string; label: string }[];
  defaultMode?: string;
  defaultCharacter?: string;
  searchPlaces: (query: string) => Promise<LobbyPlace[]>;
  onEnter: (choice: LobbyChoice) => void | Promise<void>;
}

export function openLobby(opts: LobbyOptions): { close: () => void } {
  let mode = opts.defaultMode ?? opts.modes[0]?.id ?? 'walk';
  let characterId = opts.defaultCharacter ?? opts.characters[0]?.id ?? '';
  let location: LobbyPlace | null = null;
  let searchSeq = 0;
  let searchTimer = 0;
  let busy = false;

  const el = document.createElement('div');
  el.id = 'lobby';
  el.className = 'lobby';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Start exploring Kanchanpur');

  const chips = (group: string, items: { id: string; label: string; on: boolean }[]) =>
    `<div class="lobby-row" data-group="${group}">${items.map((it) =>
      `<button type="button" class="ghost lobby-chip${it.on ? ' on' : ''}" data-${group}="${it.id}">${it.label}</button>`).join('')}</div>`;

  const paint = () => {
    el.innerHTML = `
      <div class="lobby-panel card">
        <div class="menu-kicker">KANCHANPUR WORLD</div>
        <h1 class="lobby-title">Where do you want to go?</h1>
        <p class="lobby-sub">Pick how you explore, who you are, and a place. Only the streets around it load.</p>

        <h3 class="lobby-heading">Mode</h3>
        ${chips('mode', opts.modes.map((m) => ({ id: m.id, label: m.label, on: m.id === mode })))}

        <h3 class="lobby-heading">Character</h3>
        ${chips('character', opts.characters.map((c) => ({ id: c.id, label: c.label, on: c.id === characterId })))}

        <h3 class="lobby-heading">Location</h3>
        <div class="lobby-location">
          <input id="lobby-location" type="text" placeholder="Search a place, street, or type lat,lon" autocomplete="off" aria-label="Search a place" />
          <ul id="lobby-results" class="lobby-results" hidden></ul>
        </div>

        <button id="lobby-enter" type="button" class="primary lobby-enter">Enter the world</button>
        <p class="lobby-hint">${location ? `Going to <strong>${location.name}</strong>` : 'No place chosen: you start where the world opens.'} Helicopter and jet start at the airport.</p>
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
      button.innerHTML = `<strong>${p.name.replace(/[&<>"']/g, '')}</strong><small>${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}</small>`;
      button.addEventListener('click', () => {
        location = p;
        const input = el.querySelector<HTMLInputElement>('#lobby-location');
        if (input) input.value = p.name;
        ul.hidden = true;
        el.querySelector('.lobby-hint')!.innerHTML = `Going to <strong>${p.name}</strong>. Helicopter and jet start at the airport.`;
      });
      li.append(button);
      ul.append(li);
    }
    ul.hidden = list.length === 0;
  };

  const search = (query: string) => {
    const seq = ++searchSeq;
    window.clearTimeout(searchTimer);
    if (query.trim().length < 2) { showResults([]); return; }
    searchTimer = window.setTimeout(async () => {
      const results = await opts.searchPlaces(query).catch(() => []);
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
    const input = el.querySelector<HTMLInputElement>('#lobby-location')!;
    input.value = location?.name ?? '';
    input.addEventListener('input', () => { location = null; search(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') el.querySelector<HTMLUListElement>('#lobby-results')!.hidden = true;
    });
    el.querySelector<HTMLButtonElement>('#lobby-enter')!.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const button = el.querySelector<HTMLButtonElement>('#lobby-enter')!;
      button.disabled = true;
      button.textContent = 'Entering…';
      try { await opts.onEnter({ mode, characterId, location }); }
      finally { busy = false; button.disabled = false; button.textContent = 'Enter the world'; }
    });
  };

  paint();
  document.body.append(el);
  return { close: () => el.remove() };
}
