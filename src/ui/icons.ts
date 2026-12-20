/**
 * Inline SVG icon set for the HUD, radial menus, overlays and tooltips.
 * Every icon uses `currentColor` so CSS controls its tint and glow.
 * Unknown icon names fall back to a safe default (`blood`) instead of undefined.
 */

type IconName =
  | 'blood'
  | 'gate'
  | 'pause'
  | 'play'
  | 'speed'
  | 'speed2'
  | 'sound'
  | 'mute'
  | 'map'
  | 'restart'
  | 'spire'
  | 'cauldron'
  | 'obelisk'
  | 'beam'
  | 'tesla'
  | 'ballista'
  | 'furnace'
  | 'mist'
  | 'swoop'
  | 'nova'
  | 'bloodmoon'
  | 'winery'
  | 'apothecary'
  | 'belfry'
  | 'militia'
  | 'torchbearer'
  | 'knight'
  | 'witch_hunter'
  | 'crossbowman'
  | 'zealot'
  | 'cleric'
  | 'paladin'
  | 'battering_ram'
  | 'inquisitor'
  | 'up'
  | 'branchA'
  | 'branchB'
  | 'sell'
  | 'target'
  | 'lock'
  | 'lock_open'
  | 'check'
  | 'coin'
  | 'skull'
  | 'clock'
  | 'shield'
  | 'swords'
  | 'heart'
  | 'close'
  | 'trophy'
  | 'bats'
  | 'range'
  | 'execute'
  | 'impale'
  | 'moon'
  | 'tree'
  | 'star'
  | 'essence'
  | 'sliders'
  | 'music'
  | 'settings'
  | 'flame'
  | 'bolt'
  | 'crown'
  | 'info'
  | 'arrow_right'
  | 'arrow_left'
  | 'reset'
  | 'save'
  | 'flock'
  | 'meteor'
  | 'pact'
  | 'veil'
  | 'crusader'
  | 'seraph'
  | 'grimoire'
  | 'swap';

const PATHS: Record<IconName, string> = {
  blood:
    '<path d="M12 2.4c3.3 4.7 6.5 7.6 6.5 12a6.5 6.5 0 0 1-13 0c0-4.4 3.2-7.3 6.5-12z" fill="currentColor"/><path d="M9.2 13.4c.1 2 1.3 3.3 3 3.7" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.5" stroke-linecap="round"/>',
  gate:
    '<path d="M3 21V7.5L6.2 5l3.2 2.5V10h5.2V7.5L17.8 5 21 7.5V21h-5.4v-5.2a3.6 3.6 0 0 0-7.2 0V21H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M3 12.2h5.4M15.6 12.2H21M8.4 17.1v3.9M15.6 17.1v3.9" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="3.4" r="1.1" fill="currentColor"/>',
  pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1" fill="currentColor"/>',
  play: '<path d="M7 4.6 19.4 12 7 19.4V4.6z" fill="currentColor"/>',
  speed: '<path d="M4.5 5.2 12.2 12l-7.7 6.8V5.2z" fill="currentColor"/><path d="M12.8 5.2 20.5 12l-7.7 6.8V5.2z" fill="currentColor"/>',
  speed2:
    '<path d="M2.6 6 9 12l-6.4 6V6z" fill="currentColor"/><path d="M9.2 6 15.6 12l-6.4 6V6z" fill="currentColor"/><path d="M15.8 6 22.2 12l-6.4 6V6z" fill="currentColor"/>',
  sound:
    '<path d="M3.5 9.2h3.6L11.8 5v14l-4.7-4.2H3.5V9.2z" fill="currentColor"/><path d="M15 8.6a4.8 4.8 0 0 1 0 6.8M17.8 6a8.6 8.6 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  mute:
    '<path d="M3.5 9.2h3.6L11.8 5v14l-4.7-4.2H3.5V9.2z" fill="currentColor"/><path d="m15.2 9.2 5.6 5.6M20.8 9.2l-5.6 5.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  map: '<path d="M3 6.2 8.6 4l6.8 2.4L21 4.2v13.6L15.4 20l-6.8-2.4L3 19.8V6.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.6 4v13.6M15.4 6.4V20" stroke="currentColor" stroke-width="1.5"/>',
  restart:
    '<path d="M19.2 12a7.2 7.2 0 1 1-2.3-5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18.2 3.6v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  spire:
    '<path d="M12 2.2 15 6.6 12 21 9 6.6 12 2.2z" fill="currentColor"/><path d="M5.6 12.8 7.4 15.4 6.4 20.4 4.6 16.4 5.6 12.8zM18.4 12.8 17.4 16.4 15.6 20.4 14.6 15.4 16.6 13.4 18.4 12.8z" fill="currentColor" opacity=".7"/><path d="M4 21h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  cauldron:
    '<path d="M4 10.4h16c0 4.4-2.4 7.4-6 8.1V21h-4v-2.5c-3.6-.7-6-3.7-6-8.1z" fill="currentColor"/><path d="M5.2 10.4c0-1 .8-1.8 1.8-1.8M17 8.6c1 0 1.8.8 1.8 1.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="9.4" cy="5.2" r="1.5" fill="currentColor" opacity=".8"/><circle cx="13.4" cy="3.8" r="1.1" fill="currentColor" opacity=".65"/><circle cx="15.8" cy="6.2" r=".9" fill="currentColor" opacity=".8"/>',
  obelisk:
    '<path d="M12 2.4 15.4 6 12 9.6 8.6 6 12 2.4z" fill="currentColor"/><path d="M12 10.6 15.8 14 12 17.4 8.2 14 12 10.6z" fill="currentColor" opacity=".8"/><path d="M12 18.4 16 21.2H8l4-2.8z" fill="currentColor" opacity=".65"/>',
  /* ---- New towers ---- */
  beam:
    '<path d="M12 2.4 16.6 7.2 12 12 7.4 7.2 12 2.4z" fill="currentColor"/><path d="M12 5 13.8 7.2 12 9.4 10.2 7.2 12 5z" fill="#0c0b12" opacity=".55"/><path d="M3.2 7.2h2.6M18.2 7.2h2.6M4.8 3.6l1.9 1.9M19.2 3.6l-1.9 1.9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M12 12.6v6.6M9.2 14.6 12 19.4l2.8-4.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.6 21.6h8.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  tesla:
    '<path d="M13.4 1.8 7.2 9.6h3.6l-1 4.2 6.4-8.2h-3.8l1-3.8z" fill="currentColor"/><path d="M4.8 12.4c1.8 1.4 12.6 1.4 14.4 0M3.4 16c2.2 1.7 15 1.7 17.2 0M5 19.6c1.8 1.4 12.2 1.4 14 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  ballista:
    '<path d="M12 1.8 15.4 6.2h-2.5V20.6h-1.8V6.2H8.6L12 1.8z" fill="currentColor"/><path d="M2.8 8.2c1.6 5 4.6 9 9.2 12.4 4.6-3.4 7.6-7.4 9.2-12.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M2.8 8.2 6 6.6M21.2 8.2 18 6.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  furnace:
    '<path d="M12 1.4c.6 1.9 3 3.2 3 5.6 0 1.3-.8 2.4-2 2.9v1.3h-2V9.9c-1.2-.5-2-1.6-2-2.9 0-2.4 2.4-3.7 3-5.6z" fill="currentColor"/><path d="M4.6 10.4h14.8v8.4L17.6 21H6.4l-1.8-1.8v-8.8zm4.4 10.6h6v-3.4a3 3 0 0 0-6 0V21z" fill="currentColor" fill-rule="evenodd"/><path d="M7.2 21v1.6M16.8 21v1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  mist:
    '<path d="M4 8.2c2-1.6 3.6-.3 5.4 0s3.2-1.4 5.2-.3c1.7.9 3 .5 5.4-.3M3.5 12.4c2.2-1.6 3.8-.2 5.8.1 2 .3 3.3-1.4 5.4-.2 1.6.9 3.4.6 5.8-.2M5 16.6c1.8-1.4 3.2-.3 4.8 0 1.8.3 3.1-1.2 4.8-.1 1.4.9 2.8.6 4.6-.1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><circle cx="7" cy="3.8" r="1.1" fill="currentColor" opacity=".7"/><circle cx="12.5" cy="3.2" r="1.4" fill="currentColor" opacity=".8"/>',
  swoop:
    '<path d="M3.2 17.4C7 8.8 15.4 5.2 21.6 6.2c-3.5 1.4-6 3.7-7.6 6.6 2.5-1.5 4.8-2 6.8-1.8-3.6 3.6-8.6 5.2-13.8 3.8 1-1 2.6-1.4 4.6-1.3-2.8 1.6-5.6 2.8-8.4 3.9z" fill="currentColor"/><path d="M5.2 20.2c4.4-1.2 8.6-1.8 13-1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>',
  nova:
    '<path d="M12 1.6 13.8 8.2 18.6 4.2 15.8 9.6 22.4 12 15.8 14.4 18.6 19.8 13.8 15.8 12 22.4 10.2 15.8 5.4 19.8 8.2 14.4 1.6 12 8.2 9.6 5.4 4.2 10.2 8.2 12 1.6z" fill="currentColor"/><circle cx="12" cy="12" r="2.4" fill="#0c0b12" opacity=".6"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
  bloodmoon:
    '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" fill="currentColor"/><path d="M19.2 1.6l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7.7-1.7z" fill="currentColor" opacity=".85"/>',
  winery:
    '<path d="M8 3.5h8l-1 5.1c2 1.2 3.4 3.2 3.4 5.7 0 3.7-2.8 6.2-6.4 6.2s-6.4-2.5-6.4-6.2c0-2.5 1.4-4.5 3.4-5.7l-1-5.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M7.4 14.6h9.2c-.3 3-2.2 4.6-4.6 4.6s-4.3-1.6-4.6-4.6z" fill="currentColor"/><path d="M12 8.8V4" stroke="currentColor" stroke-width="1.5"/>',
  apothecary:
    '<path d="M9.6 3h4.8M10.4 3v5.4L5.6 17.2A2.8 2.8 0 0 0 8.1 21.2h7.8a2.8 2.8 0 0 0 2.5-4L13.6 8.4V3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.2 15.2h7.6l1.4 2.6c.5 1-.2 2.2-1.3 2.2H8.1c-1.1 0-1.8-1.2-1.3-2.2l1.4-2.6z" fill="currentColor" opacity=".8"/><circle cx="11" cy="13" r="1" fill="currentColor"/><circle cx="13.6" cy="11.8" r=".7" fill="currentColor"/>',
  belfry:
    '<path d="M12 2.2 15.2 6v2.4c1.2.7 2 2 2 3.4V15l1.4 2.2H5.4L6.8 15v-3.2c0-1.4.8-2.7 2-3.4V6L12 2.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.8 14.8c.2 1.6 1 2.6 2.2 3 1.2-.4 2-1.4 2.2-3H9.8z" fill="currentColor"/><path d="M8.4 19.4h7.2M7 21.6h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="18.6" r=".9" fill="currentColor"/>',
  militia:
    '<path d="M12 8.8V21M9 8.8V5.4M12 8.8V4.8M15 8.8V5.4M8.2 9.2h7.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="14" r="2.5" fill="currentColor" opacity=".85"/>',
  torchbearer:
    '<path d="M12 2.6c1 2.2 3.2 3.3 3.2 6a3.2 3.2 0 0 1-6.4 0c0-1.4.7-2.3 1.4-3.2.4 1 1 1.5 1.5 1.7-.3-1.6-.2-3 .3-4.5z" fill="currentColor"/><path d="M10.6 11.8h2.8L12.6 21h-1.2l-.8-9.2z" fill="currentColor" opacity=".82"/><path d="M8.6 21h6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  knight:
    '<path d="M12 2.4 19 5v6.2c0 4.6-2.8 8.1-7 10.3-4.2-2.2-7-5.7-7-10.3V5l7-2.6z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 6v9M8.6 9.2h6.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  witch_hunter:
    '<path d="M12 2.6c1 2.4 2.4 4.4 2.8 6.8h3.8l-2.8 2.8 1 9.6h-9.6l1-9.6-2.8-2.8h3.8C8.6 7 10.8 5 12 2.6z" fill="currentColor"/><path d="M9.6 10.2h4.8" stroke="#0c0b12" stroke-width="1.1"/><circle cx="12" cy="11.3" r="1.9" fill="currentColor"/>',
  /* ---- New enemies ---- */
  crossbowman:
    '<path d="M12 1.8 14.8 5.6h-2v15h-1.6v-15h-2L12 1.8z" fill="currentColor"/><path d="M2.8 6.4c2.8 4 5.8 6 9.2 6.2 3.4-.2 6.4-2.2 9.2-6.2" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M2.8 6.4 12 12.8l9.2-6.4" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".75"/>',
  zealot:
    '<path d="M4.2 19.8 9.6 14.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M9.6 14.4c2-4.4 5.4-6.6 9.8-6.2M9.6 14.4c1.2-4.8 3.8-8 7.6-9.8M9.6 14.4c3.4-2.6 7-3.2 10.6-1.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="19.4" cy="8.2" r="1.3" fill="currentColor"/><circle cx="17.2" cy="4.6" r="1.3" fill="currentColor"/><circle cx="20.2" cy="12.8" r="1.3" fill="currentColor"/>',
  cleric:
    '<path d="M12 2.2c2.6 2.4 5 5.6 4.4 10.4l-1.2 3.2H8.8L7.6 12.6C7 7.8 9.4 4.6 12 2.2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 6.6v6.4M9.9 8.8h4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7.4 16.2h9.2l1 2.6H6.4l1-2.6z" fill="currentColor"/><path d="M9 21.8c1.8-1.6 4.2-1.6 6 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  paladin:
    '<path d="M12 2.8 18.8 5.4v6.2c0 4.4-2.7 7.7-6.8 9.8-4.1-2.1-6.8-5.4-6.8-9.8V5.4L12 2.8z" fill="currentColor"/><path d="M12 6.6v9.6M8.6 10.2h6.8" stroke="#0c0b12" stroke-width="2.1" stroke-linecap="round"/><path d="M2.6 2.8l1.8 1.8M21.4 2.8l-1.8 1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  battering_ram:
    '<path d="M2.8 8.4h11.6v5.2H2.8z" fill="currentColor"/><path d="M14.4 8.4 21.6 6v10l-7.2-2.4V8.4z" fill="currentColor"/><circle cx="6.4" cy="16.8" r="2.6" fill="currentColor"/><circle cx="14.6" cy="16.8" r="2.6" fill="currentColor"/><circle cx="6.4" cy="16.8" r="1" fill="#0c0b12"/><circle cx="14.6" cy="16.8" r="1" fill="#0c0b12"/><path d="M4.8 5.2 10.4 2.4l5.6 2.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  inquisitor:
    '<path d="M10.8 2.2h2.4v3.6H17v2.4h-3.8v10.2L12 22.2l-1.2-3.8V8.2H7V5.8h3.8V2.2z" fill="currentColor"/><path d="M5.2 4.8 3.4 2.8M18.8 4.8l1.8-2M3.6 10.4H1.6M20.4 10.4h2M6 13.6l-1.8 1.6M18 13.6l1.8 1.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="10.2" r="1.4" fill="#0c0b12"/>',
  up: '<path d="M12 4 19 11.4h-4.2V20H9.2v-8.6H5L12 4z" fill="currentColor"/>',
  branchA:
    '<path d="M12 2 15 7l-3 15-3-15 3-5z" fill="currentColor"/><path d="M5 6.5 7.4 10 6.6 16 4.4 11.5 5 6.5zM19 6.5 18.4 11.5 16.4 16 15.6 10 17.8 7.2 19 6.5z" fill="currentColor" opacity=".7"/>',
  branchB:
    '<path d="M4.8 8.2c1.5-2.6 4.2-3.8 7.2-3.8s5.7 1.2 7.2 3.8l-3-1.2c-1.2 1.8-2.6 2.6-4.2 2.6s-3-.8-4.2-2.6l-3 1.2z" fill="currentColor"/><path d="M12 9.8 15 13l-3 7.6L9 13l3-3.2z" fill="currentColor"/><circle cx="6" cy="14" r="1.4" fill="currentColor" opacity=".7"/><circle cx="18" cy="14" r="1.4" fill="currentColor" opacity=".7"/>',
  sell: '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v10M8.8 10.4h4.6a2 2 0 0 1 0 4H9.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  target:
    '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 2.4v3.4M12 18.2v3.4M2.4 12h3.4M18.2 12h3.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  lock: '<rect x="5" y="10.4" width="14" height="10" rx="1.6" fill="currentColor"/><path d="M8 10.4V8a4 4 0 0 1 8 0v2.4" fill="none" stroke="currentColor" stroke-width="2"/>',
  lock_open:
    '<rect x="5" y="10.4" width="14" height="10.2" rx="1.6" fill="currentColor"/><path d="M8.2 10.4V7.8a3.8 3.8 0 0 1 7.3-1.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="14.8" r="1.5" fill="#0c0b12"/><path d="M12 14.8v2.6" stroke="#0c0b12" stroke-width="1.4" stroke-linecap="round"/>',
  check: '<path d="m4.6 12.4 4.8 4.6L19.6 6.6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  coin: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".6"/><path d="M12 7.4v9.2M9.6 9.8c1.8-1 4.8-.6 4.8 1.2s-4.8 1-4.8 2.8 3 1.8 4.8.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  skull:
    '<path d="M12 2.8c4.8 0 8 3.2 8 7.6 0 2.5-1.3 4.3-3 5.4v3.0c0 .7-.5 1.2-1.2 1.2h-1v-2.2h-1.6V20h-2.4v-2.2H9.2V20h-1c-.7 0-1.2-.5-1.2-1.2v-3c-1.7-1.1-3-2.9-3-5.4 0-4.4 3.2-7.6 8-7.6z" fill="currentColor"/><circle cx="8.8" cy="10.8" r="2" fill="#0c0b12"/><circle cx="15.2" cy="10.8" r="2" fill="#0c0b12"/><path d="M12 13.2l-1.2 2.1h2.4L12 13.2z" fill="#0c0b12"/>',
  clock: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 6.8V12l3.6 2.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  shield: '<path d="M12 2.6 19 5.2v6.2c0 4.6-2.7 8-7 10.2-4.3-2.2-7-5.6-7-10.2V5.2L12 2.6z" fill="currentColor"/>',
  swords: '<path d="m4 4 10.6 10.6M4 4l1.2 4L16.6 19.4M20 4 9.4 14.6M20 4l-1.2 4L6.2 19.4M7 21l2.2-2.2M17 21l-2.2-2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="m3.4 18 2.8 2.8M20.6 18l-2.8 2.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  heart: '<path d="M12 20.4C6.4 16.6 3.6 13.6 3.6 10a4.4 4.4 0 0 1 8.4-2 4.4 4.4 0 0 1 8.4 2c0 3.6-2.8 6.6-8.4 10.4z" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  trophy:
    '<path d="M7 3.4h10v2.4h3.4v2.2c0 2.6-1.8 4.4-4.2 4.8-.7 1.2-1.5 1.9-2.4 2.2v2.4h3.4v2.6H6.8v-2.6h3.4V15c-.9-.3-1.7-1-2.4-2.2-2.4-.4-4.2-2.2-4.2-4.8V5.8H7V3.4zm0 2.4H5.4v2c0 1.4.9 2.4 2.2 2.7-.4-1.1-.6-2.4-.6-3.8V5.8zm10 0v.9c0 1.4-.2 2.7-.6 3.8 1.3-.3 2.2-1.3 2.2-2.7v-2H17z" fill="currentColor"/>',
  /* ---- Meta / UI additions ---- */
  bats:
    '<path d="M12 9.2c-1.1 0-2 .9-2 2.2 0 2 .7 4.6 2 7.4 1.3-2.8 2-5.4 2-7.4 0-1.3-.9-2.2-2-2.2z" fill="currentColor"/><path d="M10.4 9.8 9.6 6.8l2 1.4zM13.6 9.8l.8-3-2 1.4z" fill="currentColor"/><path d="M10.3 10.2C8.6 7 5.4 5.4 2 5.8c1.8 1.6 2.6 3.6 2.4 6 1.5-.7 2.9-.6 4.1.4-.1 1.7.7 3.2 2.3 4.4-.5-2.2-.4-4.3-.5-6.4z" fill="currentColor"/><path d="M13.7 10.2C15.4 7 18.6 5.4 22 5.8c-1.8 1.6-2.6 3.6-2.4 6-1.5-.7-2.9-.6-4.1.4.1 1.7-.7 3.2-2.3 4.4.5-2.2.4-4.3.5-6.4z" fill="currentColor"/>',
  range:
    '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3.1 2.5"/><circle cx="12" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><path d="M12 1v2M12 21v2M1 12h2M21 12h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  execute:
    '<circle cx="12" cy="12" r="6.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 1.6v3.6M12 18.8v3.6M1.6 12h3.6M18.8 12h3.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 7.4c2.5 0 4.1 1.6 4.1 3.8 0 1.3-.6 2.1-1.4 2.7v1.5h-1.2v-1.1h-.8v1.1h-1.4v-1.1h-.8v1.1H9.3v-1.5c-.8-.6-1.4-1.4-1.4-2.7 0-2.2 1.6-3.8 4.1-3.8z" fill="currentColor"/><circle cx="10.4" cy="11.2" r="1.05" fill="#0c0b12"/><circle cx="13.6" cy="11.2" r="1.05" fill="#0c0b12"/>',
  impale:
    '<path d="M12 1.4 14.5 6.6 12.9 21.6 12 22.6 11.1 21.6 9.5 6.6 12 1.4z" fill="currentColor"/><path d="M3.4 8.4l4.6 1.6M20.6 8.4l-4.6 1.6M2.8 13.8l4.8-1.2M21.2 13.8l-4.8-1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".72"/>',
  moon:
    '<circle cx="12" cy="12" r="8.6" fill="currentColor"/><circle cx="9" cy="9.4" r="1.9" fill="#0c0b12" opacity=".42"/><circle cx="14.8" cy="8.6" r="1.2" fill="#0c0b12" opacity=".38"/><circle cx="14.6" cy="14.8" r="2.3" fill="#0c0b12" opacity=".42"/><circle cx="9.2" cy="15.6" r="1.1" fill="#0c0b12" opacity=".38"/>',
  tree:
    '<path d="M12 21.6V10.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 13.4c-2.4-3.4-5.6-4.2-8.6-3.6.4 3 3 5 6 5 1 0 1.9-.4 2.6-1.4zM12 12.6c.7 1 1.6 1.4 2.6 1.4 3 0 5.6-2 6-5-3-.6-6.2.2-8.6 3.6z" fill="currentColor"/><circle cx="12" cy="6.2" r="3.4" fill="currentColor"/>',
  star: '<path d="M12 2.2l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.1l-5.9 3.1 1.2-6.5L2.5 9.1l6.6-.9L12 2.2z" fill="currentColor"/>',
  essence:
    '<path d="M12 1.6 16.6 7.2 14.9 16.4 12 22.4 9.1 16.4 7.4 7.2 12 1.6z" fill="currentColor"/><path d="M12 1.6v20.8M7.4 7.2 12 9.8l4.6-2.6M9.1 16.4h5.8" fill="none" stroke="rgba(0,0,0,.4)" stroke-width="1.1" stroke-linejoin="round"/><path d="M8.6 8.4 10 15.4" stroke="rgba(255,255,255,.6)" stroke-width="1.2" stroke-linecap="round"/>',
  sliders:
    '<path d="M4 6.4h3.4M12.6 6.4H20M4 12h8.4M17.6 12H20M4 17.6h1.4M10.6 17.6H20" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="10" cy="6.4" r="2.4" fill="currentColor" stroke="#0c0b12" stroke-width="1.2"/><circle cx="15" cy="12" r="2.4" fill="currentColor" stroke="#0c0b12" stroke-width="1.2"/><circle cx="8" cy="17.6" r="2.4" fill="currentColor" stroke="#0c0b12" stroke-width="1.2"/>',
  music:
    '<path d="M9.4 17.4V6.2l9.2-2.2v11.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><ellipse cx="6.8" cy="17.6" rx="2.8" ry="2.1" fill="currentColor"/><ellipse cx="16" cy="15.4" rx="2.8" ry="2.1" fill="currentColor"/><path d="M9.4 9.2l9.2-2.2" stroke="currentColor" stroke-width="2.3"/>',
  settings:
    '<circle cx="12" cy="12" r="5.4" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><path d="M12 2.2v3.2M12 18.6v3.2M2.2 12h3.2M18.6 12h3.2M5.1 5.1l2.3 2.3M16.6 16.6l2.3 2.3M18.9 5.1l-2.3 2.3M7.4 16.6l-2.3 2.3" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
  flame:
    '<path d="M12 2c3.2 3.4 5 6 5 9a5 5 0 0 1-10 0c0-1.8 1-3.2 2.2-4.6.5 1.2 1.2 1.9 2 2.3C10.8 6.4 11 4 12 2z" fill="currentColor"/><path d="M12 13.2c1.4 1.6 2.1 2.7 2.1 4.2a2.1 2.1 0 0 1-4.2 0c0-1.5.7-2.6 2.1-4.2z" fill="currentColor" opacity=".72"/>',
  bolt: '<path d="M13.4 1.8 5 13.4h5.4L9.4 22.2l8.8-12.2h-5.6l.8-8.2z" fill="currentColor"/>',
  crown:
    '<path d="M3.2 18.2 2 7.4l5.4 3.8L12 3.6l4.6 7.6L22 7.4l-1.2 10.8H3.2z" fill="currentColor"/><path d="M4.2 21h15.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="14.4" r="1.2" fill="#0c0b12"/><circle cx="7.2" cy="15.2" r=".9" fill="#0c0b12"/><circle cx="16.8" cy="15.2" r=".9" fill="#0c0b12"/><circle cx="12" cy="2.6" r="1.2" fill="currentColor"/><circle cx="2" cy="6.4" r="1.1" fill="currentColor"/><circle cx="22" cy="6.4" r="1.1" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="8.8" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="7.8" r="1.3" fill="currentColor"/><path d="M12 11v6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  arrow_right: '<path d="M8.6 4.6 16.2 12l-7.6 7.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  arrow_left: '<path d="M15.4 4.6 7.8 12l7.6 7.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  reset:
    '<path d="M4.8 12a7.2 7.2 0 1 0 2.3-5.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5.8 3.6v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  save:
    '<path d="M4.2 3.6h11.4l4.2 4.2v12.6H4.2V3.6z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M7.6 3.6h7.6v5H7.6z" fill="currentColor"/><path d="M7.2 20.4v-6.2h9.6v6.2" fill="currentColor" opacity=".8"/>',
  /* ---- V2: forbidden spells, miniboss / apocalyptic boss, grimoire UI ---- */
  flock:
    '<g fill="currentColor"><path transform="translate(12 6.4) scale(.78)" d="M0 0c-1.2-1.6-2.9-1.8-3.8-.6-.7 1.6-2.6 2-4.6 1.4 1.2 1.3 1.6 3 1.1 4.6 1.5-.6 2.9-.5 4 .5-.3 1.2 0 2.4.9 3.1.4-1.3 1-2.2 1.9-2.7.9.5 1.5 1.4 1.9 2.7.9-.7 1.2-1.9.9-3.1 1.1-1 2.5-1.1 4-.5-.5-1.6-.1-3.3 1.1-4.6-2 .6-3.9.2-4.6-1.4-.9-1.2-2.6-1-3.8.6z"/><path transform="translate(6 15.6) scale(.6) rotate(-16)" d="M0 0c-1.2-1.6-2.9-1.8-3.8-.6-.7 1.6-2.6 2-4.6 1.4 1.2 1.3 1.6 3 1.1 4.6 1.5-.6 2.9-.5 4 .5-.3 1.2 0 2.4.9 3.1.4-1.3 1-2.2 1.9-2.7.9.5 1.5 1.4 1.9 2.7.9-.7 1.2-1.9.9-3.1 1.1-1 2.5-1.1 4-.5-.5-1.6-.1-3.3 1.1-4.6-2 .6-3.9.2-4.6-1.4-.9-1.2-2.6-1-3.8.6z"/><path transform="translate(18 15.8) scale(.6) rotate(16)" d="M0 0c-1.2-1.6-2.9-1.8-3.8-.6-.7 1.6-2.6 2-4.6 1.4 1.2 1.3 1.6 3 1.1 4.6 1.5-.6 2.9-.5 4 .5-.3 1.2 0 2.4.9 3.1.4-1.3 1-2.2 1.9-2.7.9.5 1.5 1.4 1.9 2.7.9-.7 1.2-1.9.9-3.1 1.1-1 2.5-1.1 4-.5-.5-1.6-.1-3.3 1.1-4.6-2 .6-3.9.2-4.6-1.4-.9-1.2-2.6-1-3.8.6z"/></g><path d="M3.2 11.2c-1-2.6-.6-5.4 1.4-7.4M20.8 11.6c.9-2.4.6-4.8-1-6.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity=".55"/>',
  meteor:
    '<path d="M2.4 21.6c1.4-4.6 4-8.2 8.2-11M2.2 15.4c2.4-1.4 4.4-3.2 6-5.6M9.2 21.8c2.2-1.6 4-3.6 5.4-6.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".6"/><circle cx="16.2" cy="7.8" r="5.4" fill="currentColor"/><circle cx="17.4" cy="6.6" r="2.1" fill="rgba(255,255,255,.78)"/><path d="M16.4 1.8c1 1 1.4 2.2 1.6 3.4M21 4.4c-.9 1-1.9 1.5-3 1.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".8"/>',
  pact:
    '<path d="M5.6 3.4h12.8l-.8 4.2c-.5 2.7-2.5 4.5-4.8 4.5h-1.6c-2.3 0-4.3-1.8-4.8-4.5l-.8-4.2z" fill="currentColor"/><path d="M12 12.1v6.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M7.6 20.6h8.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 4.9c.9 1.3 1.8 2.2 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.2.9-2.1 1.8-3.4z" fill="#0c0b12" opacity=".55"/><circle cx="18.8" cy="16" r="2.9" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M18.8 14.5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  veil:
    '<circle cx="2.8" cy="4.4" r="1.4" fill="currentColor"/><circle cx="21.2" cy="4.4" r="1.4" fill="currentColor"/><path d="M3.8 4.4h16.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M4.8 5.4c.2 5.8-.3 10.6-2 15.2 2.4-1.1 4-2.8 5-5.2.9 2.8 2.4 4.8 4.4 6 2-1.2 3.5-3.2 4.4-6 1 2.4 2.6 4.1 5 5.2-1.7-4.6-2.2-9.4-2-15.2H4.8z" fill="currentColor"/><path d="M12 7.2l1 2.3 2.3 1-2.3 1-1 2.3-1-2.3-2.3-1 2.3-1 1-2.3z" fill="#0c0b12" opacity=".62"/>',
  crusader:
    '<path d="M11.8 3.4c.5-1.4 2-2.2 3.8-1.9.9.1 1.6.5 2.2 1-.5 2.3-1.9 3.8-4.2 4.4-.8.2-1.6.1-2.3-.3.1-1.1.3-2.2.5-3.2z" fill="currentColor" opacity=".92"/><path d="M5.8 8.6c0-2.9 2.7-4.9 6.2-4.9s6.2 2 6.2 4.9v6.6c0 1.8-1.4 3.2-3.2 3.2H9c-1.8 0-3.2-1.4-3.2-3.2V8.6z" fill="currentColor"/><path d="M11 9.2h2v8.2h-2zM8 11h8v1.9H8z" fill="#0c0b12" opacity=".62"/><path d="M6.8 20.6c1.4-1.2 3.2-1.8 5.2-1.8s3.8.6 5.2 1.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  seraph:
    '<circle cx="12" cy="9.4" r="3.2" fill="currentColor"/><path d="M12 1.6v2.4M5.6 3.4 7.2 5.4M18.4 3.4 16.8 5.4M2.6 9.2h2.6M18.8 9.2h2.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M9.9 12.6C7.8 11.8 5.4 12.6 3 15c2.4-.1 4.3.6 5.6 2.1M9.9 14.2c-1.8 1-3.1 2.6-4 4.8 1.7-.8 3.2-1 4.5-.8M14.1 12.6c2.1-.8 4.5 0 6.9 2.4-2.4-.1-4.3.6-5.6 2.1M14.1 14.2c1.8 1 3.1 2.6 4 4.8-1.7-.8-3.2-1-4.5-.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  grimoire:
    '<path d="M5 4.8C5 3.7 5.9 2.8 7 2.8h10.6c.8 0 1.4.6 1.4 1.4v12.4H7.2C6 16.6 5 17.5 5 18.8V4.8z" fill="currentColor"/><path d="M7.2 16.6H19v2.8H7.2a1.4 1.4 0 0 1 0-2.8z" fill="currentColor" opacity=".65"/><path d="M8.6 4.4h2v4.4l-1-.7-1 .7V4.4z" fill="#0c0b12" opacity=".55"/><path d="M12.6 5.2h4.2M12.6 7.6h4.2M12.6 10h3.2" stroke="#0c0b12" stroke-width="1.3" stroke-linecap="round" opacity=".5"/>',
  swap:
    '<path d="M4.4 8.2h14.4M15 4.6l3.8 3.6-3.8 3.6M19.6 15.8H5.2M9 12.2l-3.8 3.6L9 19.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
};

/** Safe default icon (never returns undefined markup). */
const FALLBACK_ICON: IconName = 'blood';

const hasOwn = Object.prototype.hasOwnProperty;

export function icon(name: string, className = ''): string {
  const key = typeof name === 'string' && hasOwn.call(PATHS, name) ? (name as IconName) : FALLBACK_ICON;
  const path = PATHS[key] ?? PATHS[FALLBACK_ICON];
  return `<svg class="svg-icon ${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;
}

export const ICON_NAMES = Object.keys(PATHS) as IconName[];
