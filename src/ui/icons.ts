/** Locally authored outline icons. No remote fonts, assets, or user-supplied markup. */
const SHAPES = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  pin: '<path d="M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9" r="2.5"/>',
  navigation: '<path d="m21 3-7 18-3.5-7.5L3 10l18-7Z"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m9 21 2-6-3-4 3-4 3 1 2 5 4 1M12 10l1 6 4 5M8 11l-4 2"/>',
  helicopter: '<path d="M7 10h8a4 4 0 0 1 0 8H9a4 4 0 0 1-4-4v-1l-3-2V7l5 3ZM11 10V6M4 4h16M11 2v4M8 18v3m7-3v3M5 21h13l2-2M12 10v5h7M2 7l2-3"/>',
  jet: '<path d="m12 2 2 8 7 5v3l-7-2-.5 4 2.5 2H8l2.5-2-.5-4-7 2v-3l7-5 2-8Z"/>',
  bike: '<circle cx="5" cy="17" r="4"/><circle cx="19" cy="17" r="4"/><path d="m5 17 5-7 5 7H5Zm10 0-3-10H9m3 0h4l3 10M8 10h5M16 4h3l2 3"/>',
  tuktuk: '<circle cx="6" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M4 17V6h11l4 5h2v6M3 6V3h12l2 3M4 11h11V6m0 5 2 6H4m4-6v6m7 0h4"/>',
  car: '<path d="m4 10 2-6h12l2 6M3 10h18v9H3v-9ZM6 19v2m12-2v2M7 14h2m6 0h2M9 17h6"/>',
  traffic: '<rect x="7" y="2" width="10" height="17" rx="3"/><circle cx="12" cy="6" r="1.1"/><circle cx="12" cy="10.5" r="1.1"/><circle cx="12" cy="15" r="1.1"/><path d="M12 19v3M4 6h3m10 0h3M4 13h3m10 0h3"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  palette: '<path d="M21 11a9 9 0 1 0-9 10h1a2 2 0 0 0 1.5-3.3 1.6 1.6 0 0 1 1.2-2.7H18a3 3 0 0 0 3-4Z"/><circle cx="7" cy="10" r=".7"/><circle cx="10" cy="6.5" r=".7"/><circle cx="15" cy="6.5" r=".7"/><circle cx="6.5" cy="14.5" r=".7"/>',
  pixel: '<path d="M3 3h6v6H3V3Zm12 0h6v6h-6V3ZM3 15h6v6H3v-6Zm12 0h6v6h-6v-6Z"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 11 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z"/>',
  rain: '<path d="M6 15a4 4 0 0 1-.5-8 6 6 0 0 1 11.6-1A4.5 4.5 0 0 1 18.5 15M8 17l-1 4m6-4-1 4m6-4-1 4"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6.5h14M5 17.5h14"/>',
  camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3V7Z"/><circle cx="12" cy="13" r="4"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  fullscreen: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  play: '<path d="m8 4 12 8-12 8V4Z"/>',
  pause: '<path d="M7 4v16M17 4v16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  rotateLeft: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  rotateRight: '<path d="M21 10a9 9 0 1 0-2 8m0-14v6h-6"/>',
  topView: '<path d="M3 3h18v18H3V3Zm4 4h10v10H7V7ZM3 12h4m10 0h4M12 3v4m0 10v4"/>',
  reset: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  restart: '<path d="M4 9a8 8 0 1 1 0 7M4 3v6h6"/>',
  arrowUp: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
  arrowDown: '<path d="M12 4v16m-6-6 6 6 6-6"/>',
  arrowLeft: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  arrowRight: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  cloud: '<path d="M6 19a5 5 0 0 1-.5-10A6.5 6.5 0 0 1 18 7a6 6 0 0 1 0 12H6Z"/>',
  snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-1-1-4m10 14-1-4 4-1M4 14l4 1-1 4M17 5l-1 4 4 1"/>',
  wind: '<path d="M3 8h12a3 3 0 1 0-3-3M2 12h17a3 3 0 1 1-3 3M4 16h5a3 3 0 1 1-3 3"/>',
  settings: '<path d="m9 3-.6 2.6-2 .9L4 5.7 2 9l1.8 1.8v2.4L2 15l2 3.3 2.4-.8 2 .9L9 21h6l.6-2.6 2-.9 2.4.8 2-3.3-1.8-1.8v-2.4L22 9l-2-3.3-2.4.8-2-.9L15 3H9Z"/><circle cx="12" cy="12" r="3"/>',
  map: '<path d="m3 5 6-3 6 3 6-3v17l-6 3-6-3-6 3V5Zm6-3v17m6-14v17"/>',
  go: '<path d="M4 12h15m-6-6 6 6-6 6"/><path d="M3 5h4M3 19h4"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  loader: '<path d="M12 3a9 9 0 1 1-9 9"/>',
  square: '<rect x="4" y="5" width="16" height="14" rx="1.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 14h10l1-14"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  building: '<path d="M4 21V5h7v16M11 21V9h9v12M4 21h17M7 8h1m-1 4h1m-1 4h1m7-6h1m-1 4h1m-1 4h1"/>',
} as const;

export type IconName = keyof typeof SHAPES;

/** Returns trusted SVG markup only; runtime-invalid names and dimensions use safe defaults. */
export function icon(name: IconName, size = 20): string {
  const key: IconName = Object.prototype.hasOwnProperty.call(SHAPES, name) ? name : 'info';
  const dimension = Number.isFinite(size) ? Math.round(Math.min(96, Math.max(12, size))) : 20;
  return `<svg class="ui-icon ui-icon-${key}" xmlns="http://www.w3.org/2000/svg" width="${dimension}" height="${dimension}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${SHAPES[key]}</svg>`;
}
