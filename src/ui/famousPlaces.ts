/** Famous places for the search bar. Clicking one flies to the GATE of
 * that place (entrance), not its centre — user request 10 Dec 2026.
 * FWU main gate is the verified entrance pin; Engineering small gate and
 * Central Library compound gate are derived from the hero model local
 * coordinates + FWU_OFFSET (see scene/fwu.ts); Central Park point is the
 * measured mid-park row (landscape.ts), bazaar is the region centre. */
export interface FamousPlace {
  id: string;
  name: string;
  detail: string;
  icon: string;
  /** Gate / entrance coordinates the camera flies to. */
  lat: number;
  lon: number;
  aliases: string[];
}

export const FAMOUS_PLACES: readonly FamousPlace[] = [
  {
    id: 'fwu', name: 'Far Western University', icon: '🎓',
    detail: 'Central Campus · main gate, Mahendranagar',
    lat: 28.9555481, lon: 80.1777107,
    aliases: ['fwu', 'far western', 'university', 'central campus', 'sudhurpaschim', 'sudurpashchim'],
  },
  {
    id: 'engineering', name: 'School of Engineering', icon: '⚙️',
    detail: 'Far Western University · small perimeter gate',
    lat: 28.9525093, lon: 80.1777103,
    aliases: ['engineering', 'soe', 'school of engineering', 'computer engineering'],
  },
  {
    id: 'library', name: 'Central Library', icon: '📚',
    detail: 'Far Western University · library compound gate',
    lat: 28.9533447, lon: 80.1767863,
    aliases: ['library', 'central library', 'pustakalaya'],
  },
  {
    id: 'central-park', name: 'Central Park', icon: '🌳',
    detail: 'Bhimdatta · park entrance',
    lat: 28.96355, lon: 80.17825,
    aliases: ['park', 'central park'],
  },
  {
    id: 'bazaar', name: 'Mahendranagar Bazaar', icon: '🏙️',
    detail: 'Bhimdatta town centre',
    lat: 28.964, lon: 80.178,
    aliases: ['bazaar', 'bazar', 'mahendranagar', 'bhimdatta', 'town'],
  },
] as const;

/** Famous places matching a query (empty query = all, for focus list). */
export function famousMatches(query: string): FamousPlace[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...FAMOUS_PLACES];
  return FAMOUS_PLACES.filter(
    (p) => p.name.toLocaleLowerCase().includes(q) || p.aliases.some((a) => a.includes(q) || q.includes(a)),
  );
}

/** One polished result row: icon chip, name, gate detail, arrow. */
export function famousPlaceRow(p: FamousPlace, onPick: (p: FamousPlace) => void): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'famous-place';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'famous-place-btn';
  const icon = document.createElement('span');
  icon.className = 'famous-place-icon';
  icon.textContent = p.icon;
  const text = document.createElement('span');
  text.className = 'famous-place-text';
  const name = document.createElement('strong');
  name.textContent = p.name;
  const detail = document.createElement('small');
  detail.textContent = p.detail;
  text.append(name, detail);
  const arrow = document.createElement('span');
  arrow.className = 'famous-place-arrow';
  arrow.textContent = '›';
  btn.append(icon, text, arrow);
  btn.addEventListener('click', () => onPick(p));
  li.append(btn);
  return li;
}

export function famousPlacesHeader(): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'famous-places-head';
  li.textContent = '★ Famous places — tap to go to the gate';
  return li;
}

let stylesInstalled = false;
/** Search-bar polish, injected so Mac (whose style.css/index.html are not
 * in the integrated set) gets the same look by copying this file only. */
export function installFamousSearchStyles(): void {
  if (stylesInstalled || typeof document === 'undefined') return;
  stylesInstalled = true;
  const style = document.createElement('style');
  style.id = 'famous-search-styles';
  style.textContent = `
.search{border-radius:16px!important;padding:8px 12px!important;box-shadow:0 10px 34px rgba(0,0,0,.42)!important;transition:border-color .15s,box-shadow .15s}
.search:focus-within{border-color:rgba(255,122,69,.65)!important;box-shadow:0 10px 34px rgba(0,0,0,.42),0 0 0 3px rgba(255,122,69,.18)!important}
.search input{font-size:15px!important;padding:4px 2px}
.search input::placeholder{color:var(--muted,#8b92a5)}
#search-results,#world-results{padding:6px!important;border-radius:16px!important;box-shadow:0 16px 44px rgba(0,0,0,.5)!important;max-height:min(60vh,430px);overflow:auto}
.famous-places-head{padding:8px 10px 4px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent,#ff7a45);cursor:default!important}
.famous-places-head:hover{background:none!important}
.famous-place{padding:0!important}
.famous-place-btn{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:none;border:none;border-radius:12px;padding:9px 10px;cursor:pointer;color:inherit;font:inherit}
.famous-place-btn:hover,.famous-place-btn:focus-visible{background:rgba(255,122,69,.14);outline:none}
.famous-place-icon{flex:none;width:36px;height:36px;display:grid;place-items:center;font-size:18px;border-radius:11px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.09)}
.famous-place-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.famous-place-text strong{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.famous-place-text small{font-size:12px;color:var(--muted,#8b92a5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.famous-place-arrow{flex:none;font-size:20px;line-height:1;color:var(--muted,#8b92a5)}
`;
  document.head.append(style);
}
