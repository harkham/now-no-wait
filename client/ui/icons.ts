// Icônes SVG (24×24, trait).
const s = (body: string, extra = '') =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;

export const ICONS = {
  select: s('<path d="M5 3l13 8.5-5.8 1.3L9.6 19z" fill="currentColor" fill-opacity=".15"/>'),
  wall: s('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 10h18M3 15h18M9 5v5M15 10v5M9 15v4"/>'),
  glass: s('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M12 4v16M3 12h18"/><path d="M6 9l3-3M14 17l3-3" opacity=".6"/>'),
  door: s('<path d="M4 20h16"/><path d="M6 20V4h9v16"/><path d="M15 4l4 2v14"/><circle cx="12.5" cy="12" r=".9" fill="currentColor"/>'),
  erase: s('<path d="M20 20H9L3.8 14.8a2 2 0 010-2.8l8.4-8.4a2 2 0 012.8 0l5 5a2 2 0 010 2.8L13 18.4"/><path d="M8 10l6 6"/>'),
  paint: s('<rect x="4" y="3" width="13" height="6" rx="1.5"/><path d="M17 6h2.5v5H11v3"/><rect x="9.5" y="14" width="3" height="7" rx="1"/>'),
  guard: s('<circle cx="12" cy="9" r="3.3"/><path d="M6.5 8.3c1.5-3 9.5-3 11 0l-5.5 1z" fill="currentColor"/><path d="M5 21c.8-4 3.5-6 7-6s6.2 2 7 6"/><path d="M12 15.5v3" /><circle cx="12" cy="18" r=".6" fill="currentColor"/>'),
  camera: s('<path d="M3 9l11-4 2.5 6.5-11 4z"/><path d="M16.2 10.4l3.8-1.2v5.5l-3-.4"/><path d="M6 15.3L5 20M3 20h5"/><circle cx="7" cy="10.5" r=".8" fill="currentColor"/>'),
  laser: s('<rect x="2.5" y="8" width="3" height="8" rx="1"/><rect x="18.5" y="8" width="3" height="8" rx="1"/><path d="M5.5 12h13" stroke-width="2.4"/><path d="M5.5 12h13" stroke="#fff" stroke-width=".8" opacity=".7"/>'),
  gate: s('<path d="M3 4v16M21 4v16M3 6h18M7 6v14M11 6v14M15 6v14M19 6v14"/>'),
  plate: s('<rect x="3.5" y="8" width="17" height="8" rx="2"/><path d="M8 16v2h8v-2"/><path d="M12 4v2.5M9 5l1 1.5M15 5l-1 1.5"/>'),
  lever: s('<rect x="7" y="14" width="10" height="6" rx="1.5"/><path d="M12 14L16 5"/><circle cx="16.3" cy="4.6" r="1.8" fill="currentColor"/>'),
  console: s('<rect x="2" y="3" width="9" height="7" rx="1"/><rect x="13" y="3" width="9" height="7" rx="1"/><rect x="2" y="12" width="9" height="7" rx="1"/><rect x="13" y="12" width="9" height="7" rx="1"/>'),
  terminal: s('<rect x="3" y="4" width="18" height="12" rx="1.8"/><path d="M7 9l2.5 2L7 13M12 13h4M9 20h6M12 16v4"/>'),
  lockdoor: s('<path d="M5 21V4h10v17"/><path d="M3 21h14"/><rect x="14" y="11" width="7" height="6" rx="1.2"/><path d="M15.7 11V9.4a1.8 1.8 0 013.6 0V11"/>'),
  keycard: s('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/><rect x="6" y="13" width="4" height="2.6" rx=".6"/>'),
  decor: s('<path d="M8 21h8l1-6H7z"/><path d="M12 15c0-5-4-7-7-7 0 4 3 7 7 7zM12 15c0-5 4-8 7-8 0 4-3 8-7 8z"/>'),
  vault: s('<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="12" cy="12" r="5"/><path d="M12 7v10M7 12h10"/><path d="M5.5 7v2M5.5 15v2"/>'),
  entry: s('<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M14 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5"/>'),
  diamond: s('<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 3l3 18 3-18"/>'),
  undo: s('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>'),
  trash: s('<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3"/>'),
  rotate: s('<path d="M20 11A8 8 0 104 13"/><path d="M20 4v7h-7"/>'),
  play: s('<path d="M7 4.5v15l12-7.5z" fill="currentColor" fill-opacity=".2"/>'),
  stop: s('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  check: s('<path d="M4.5 12.5l5 5L20 7"/>'),
  x: s('<path d="M6 6l12 12M18 6L6 18"/>'),
  clock: s('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  coins: s('<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v4c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 14v3c0 1.7 2.7 3 6 3s6-1.3 6-3v-4c0-1.7-2.7-3-6-3"/>'),
  users: s('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>'),
  copy: s('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>'),
  link: s('<path d="M10 14a4.5 4.5 0 006.4 0l3-3a4.5 4.5 0 00-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 00-6.4 0l-3 3a4.5 4.5 0 006.4 6.4l1-1"/>'),
  sound: s('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/>'),
  mute: s('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  help: s('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 015 1c0 1.8-2.5 2.2-2.5 4"/><circle cx="12" cy="17.3" r=".7" fill="currentColor"/>'),
  crown: s('<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor" fill-opacity=".2"/>'),
  eye: s('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  bolt: s('<path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor" fill-opacity=".2"/>'),
  hand: s('<path d="M8 13V5.5a1.5 1.5 0 013 0V12M11 11V4a1.5 1.5 0 013 0v7M14 11V5.5a1.5 1.5 0 013 0V14c0 4-2.5 7-6 7-2.7 0-4.4-1.4-5.8-3.6L3.4 14.6a1.6 1.6 0 012.6-1.8L8 15"/>'),
  exit: s('<path d="M15 12H3M7 8l-4 4 4 4"/><path d="M10 4h9a2 2 0 012 2v12a2 2 0 01-2 2h-9"/>'),
  trophy: s('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0z"/><path d="M17 5h3v2a4 4 0 01-4 4M7 5H4v2a4 4 0 004 4"/>'),
  flag: s('<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>'),
  sparkle: s('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/>'),
  map: s('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'),
  moon: s('<path d="M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z"/>'),
  template: s('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>'),
  gear: s('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/><circle cx="12" cy="12" r="6.5"/>'),
  pause: s('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  ff: s('<path d="M4 6l8 6-8 6zM12 6l8 6-8 6z" fill="currentColor" fill-opacity=".2"/>'),
  back: s('<path d="M15 5l-7 7 7 7"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  lock: s('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  save: s('<path d="M5 3h11l3 3v13a2 2 0 01-2 2H7a2 2 0 01-2-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>'),
  route: s('<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5" stroke-dasharray="2.5 2.5"/>'),
};

export type IconName = keyof typeof ICONS;

export const FOX = `<svg viewBox="0 0 64 64" width="64" height="64"><defs><linearGradient id="fx" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa36c"/><stop offset="1" stop-color="#ff6a2b"/></linearGradient></defs>
<path d="M8 6l14 16h20L56 6l-4 26-20 26L12 32z" fill="url(#fx)"/>
<path d="M12 32l20 26 20-26-12 4-8 6-8-6z" fill="#fff5ea"/>
<path d="M8 6l14 16-6 4zM56 6L42 22l6 4z" fill="#3a1a0c" opacity=".55"/>
<path d="M22 32l5 3-5 2zM42 32l-5 3 5 2z" fill="#1b0f08"/>
<path d="M29 50h6l-3 4z" fill="#1b0f08"/></svg>`;

export const OWL = `<svg viewBox="0 0 64 64" width="64" height="64"><defs><linearGradient id="ow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fdcff"/><stop offset="1" stop-color="#3aa6e8"/></linearGradient></defs>
<path d="M10 8l10 8c8-4 16-4 24 0l10-8-2 18c4 14-4 32-20 32S8 40 12 26z" fill="url(#ow)"/>
<circle cx="23" cy="28" r="9" fill="#eaf7ff"/><circle cx="41" cy="28" r="9" fill="#eaf7ff"/>
<circle cx="23" cy="28" r="4.5" fill="#0b1b2e"/><circle cx="41" cy="28" r="4.5" fill="#0b1b2e"/>
<circle cx="24.5" cy="26.5" r="1.4" fill="#fff"/><circle cx="42.5" cy="26.5" r="1.4" fill="#fff"/>
<path d="M28 36l4 7 4-7z" fill="#ffcc4d"/>
<path d="M20 46c4 3 20 3 24 0" stroke="#1f6f9e" stroke-width="2" fill="none" opacity=".6"/></svg>`;

export const EMBLEMS = [FOX, OWL];
