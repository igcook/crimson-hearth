import type { EnemyType, SpellId, TowerType, VillageBuildingType } from '../types';

export const ICONS = {
  blood: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 2C12 2 4.5 10 4.5 15a7.5 7.5 0 0 0 15 0C19.5 10 12 2 12 2Z" fill="#9e0a26" stroke="#ffd66b" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M12 4.8C12 4.8 7 10.8 7 14.8a5 5 0 0 0 10 0C17 10.8 12 4.8 12 4.8Z" fill="#ff1e46"/>
    <path d="M12 7.2c1.2 1.8 3.2 4.7 3.2 7.4 0 1.8-1 3.3-2.5 3.9" stroke="#ff7a92" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>
    <path d="M9.1 14.6a3.1 3.1 0 0 0 2.7 3" stroke="#fff0f3" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`,

  gate: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3 20V8.2L12 3l9 5.2V20H3Z" fill="#1d1a2c" stroke="#c9a24d" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M5 19V9.3L12 5.2l7 4.1V19H5Z" fill="#2e2a42"/>
    <path d="M8.5 20v-6.6a3.5 3.5 0 0 1 7 0V20" fill="#5e3020" stroke="#ffd66b" stroke-width="1.4"/>
    <path d="M12 10v10M9.3 15.2h5.4" stroke="#241512" stroke-width="1.1"/>
    <circle cx="6.8" cy="11.2" r="1.2" fill="#ffb85c"/>
    <circle cx="17.2" cy="11.2" r="1.2" fill="#ffb85c"/>
    <path d="M12 2.4l1.1 1.7-1.1 1.4-1.1-1.4L12 2.4Z" fill="#ff1e46"/>
  </svg>`,

  pause: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="6" y="4.5" width="4.5" height="15" rx="0.8" fill="currentColor"/>
    <rect x="13.5" y="4.5" width="4.5" height="15" rx="0.8" fill="currentColor"/>
  </svg>`,

  play: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <polygon points="6,4 20.5,12 6,20" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>
  </svg>`,

  fast: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <polygon points="2.5,5 12,12 2.5,19" fill="currentColor"/>
    <polygon points="11.5,5 21,12 11.5,19" fill="currentColor"/>
  </svg>`,

  soundOn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11,5 6,9 2.5,9 2.5,15 6,15 11,19" fill="currentColor" stroke="none"/>
    <path d="M15.2 8.6a5 5 0 0 1 0 6.8"/>
    <path d="M18.6 5.4a9.2 9.2 0 0 1 0 13.2"/>
  </svg>`,

  soundOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11,5 6,9 2.5,9 2.5,15 6,15 11,19" fill="currentColor" stroke="none"/>
    <line x1="21.5" y1="8.5" x2="15.5" y2="15.5"/>
    <line x1="15.5" y1="8.5" x2="21.5" y2="15.5"/>
  </svg>`,

  map: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
    <polygon points="3,6 9,3.2 15,6 21,3.2 21,18 15,20.8 9,18 3,20.8" fill="rgba(201,162,77,0.12)"/>
    <line x1="9" y1="3.2" x2="9" y2="18"/>
    <line x1="15" y1="6" x2="15" y2="20.8"/>
    <circle cx="6.2" cy="12.5" r="1" fill="#ff5e78" stroke="none"/>
    <circle cx="17.8" cy="10.2" r="1" fill="#ffd66b" stroke="none"/>
  </svg>`,

  restart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2L3.5 8.5"/>
    <polyline points="3.5,3.5 3.5,8.5 8.5,8.5"/>
  </svg>`,

  upgrade: `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="12,3 20,12 16,12 16,20.5 8,20.5 8,12 4,12" fill="rgba(255,214,107,0.22)" stroke="#ffd66b" stroke-width="1.7"/>
    <polyline points="8.5,10.5 12,6.8 15.5,10.5" stroke="#fff6db" stroke-width="1.5"/>
    <line x1="12" y1="12.5" x2="12" y2="18" stroke="#ffd66b" stroke-width="1.6"/>
  </svg>`,

  target: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="7.5" stroke="#ffd66b" stroke-width="1.6"/>
    <circle cx="12" cy="12" r="4" stroke="#ff5e78" stroke-width="1.1" stroke-dasharray="2 2"/>
    <circle cx="12" cy="12" r="2" fill="#ff1e46"/>
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" stroke="#ffd66b" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,

  sell: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <polygon points="12,2.5 20.5,7.3 20.5,16.7 12,21.5 3.5,16.7 3.5,7.3" fill="#4f161f" stroke="#ff855e" stroke-width="1.6" stroke-linejoin="round"/>
    <polygon points="12,5.5 17.5,8.6 17.5,15.4 12,18.5 6.5,15.4 6.5,8.6" fill="#2b0c14"/>
    <path d="M12 7.5v9M14.5 9.8c0-1.1-1.1-1.6-2.5-1.6s-2.5.6-2.5 1.6c0 1.2 1.1 1.6 2.5 2s2.5.8 2.5 2c0 1.1-1.1 1.8-2.5 1.8s-2.5-.6-2.5-1.8" stroke="#ffd66b" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`,

  damage: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M18.5 3.5L20.5 5.5 10.5 15.5 8.5 13.5 18.5 3.5Z" fill="#ff5e78" stroke="#ffd66b" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M6.5 11.5L12.5 17.5" stroke="#ffd66b" stroke-width="2" stroke-linecap="round"/>
    <path d="M8.5 15.5L4.5 19.5" stroke="#c9a24d" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="4.3" cy="19.7" r="1.2" fill="#ffd66b"/>
  </svg>`,

  range: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="#78b8ff" stroke-width="1.4" stroke-dasharray="3 2"/>
    <circle cx="12" cy="12" r="5" stroke="#cfe6ff" stroke-width="1.4"/>
    <circle cx="12" cy="12" r="2" fill="#ffd66b"/>
  </svg>`,

  speed: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <polygon points="13.5,2.5 5,13.5 11.2,13.5 9.8,21.5 19,10.2 12.6,10.2" fill="#ffd66b" stroke="#fff3cf" stroke-width="1" stroke-linejoin="round"/>
  </svg>`,

  skull: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3C7.6 3 4.5 6 4.5 10c0 2.5 1.2 4.5 3 5.7V19a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5v-3.3c1.8-1.2 3-3.2 3-5.7 0-4-3.1-7-7.5-7Z" fill="#e5d9c5" stroke="#4a403a" stroke-width="1.3"/>
    <ellipse cx="9.2" cy="10.8" rx="1.9" ry="2.2" fill="#18121e"/>
    <ellipse cx="14.8" cy="10.8" rx="1.9" ry="2.2" fill="#18121e"/>
    <path d="M12 12.8l-1.1 2h2.2L12 12.8Z" fill="#18121e"/>
    <path d="M9.8 17.5v2.5M12 17.5v2.5M14.2 17.5v2.5" stroke="#4a403a" stroke-width="1.1"/>
  </svg>`,

  crown: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M3 18L4.5 7l4.8 4.4L12 4.5l2.7 6.9L19.5 7 21 18H3Z" fill="#e5b140" stroke="#fff2b2" stroke-width="1.4" stroke-linejoin="round"/>
    <rect x="4" y="18" width="16" height="2.8" rx="0.6" fill="#9e0a26" stroke="#ffd66b" stroke-width="1.1"/>
    <circle cx="12" cy="14" r="1.6" fill="#ff1e46" stroke="#fff2b2" stroke-width="0.9"/>
    <circle cx="7.4" cy="14.5" r="1" fill="#fff2b2"/>
    <circle cx="16.6" cy="14.5" r="1" fill="#fff2b2"/>
  </svg>`,

  shield: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 2.5L20 5.8v5.9c0 4.9-3.4 8.5-8 9.8-4.6-1.3-8-4.9-8-9.8V5.8L12 2.5Z" fill="#46536b" stroke="#dbe6f6" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M12 5.2l5.6 2.3v4.2c0 3.4-2.2 6-5.6 7.1V5.2Z" fill="#6f809d" opacity="0.6"/>
  </svg>`,

  spark: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 2.2l2.3 7.1 7.5.4-5.9 4.7 2 7.4L12 17.6 6.1 21.8l2-7.4-5.9-4.7 7.5-.4L12 2.2Z" fill="#ffd66b" stroke="#fff4cc" stroke-width="1"/>
  </svg>`,

  crest: `<svg viewBox="0 0 120 64" fill="none" aria-hidden="true">
    <path d="M12 36C28 22 44 18 60 18s32 4 48 18c-14-2-24 2-32 10-7-5-11-6-16-6s-9 1-16 6c-8-8-18-12-32-10Z" fill="#1d1323" stroke="#c9a24d" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M22 33c10-6 21-9 30-9M98 33c-10-6-21-9-30-9" stroke="#ff3858" stroke-width="1.2" opacity="0.7" stroke-linecap="round"/>
    <path d="M60 4l13 24-13 28-13-28L60 4Z" fill="#2a1122" stroke="#ffd66b" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M60 10l8.5 18L60 47l-8.5-19L60 10Z" fill="#ff1e46"/>
    <path d="M60 14l4.5 13L60 40l-4.5-13L60 14Z" fill="#ff8ea4" opacity="0.65"/>
    <circle cx="60" cy="28" r="3" fill="#fff4d4"/>
    <path d="M40 50l10-4M80 50l-10-4" stroke="#c9a24d" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="38" cy="50.5" r="2" fill="#ffd66b"/>
    <circle cx="82" cy="50.5" r="2" fill="#ffd66b"/>
  </svg>`,
};

export function getTowerIcon(type: TowerType): string {
  switch (type) {
    case 'spire':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 21.5h12l-1.8-3H7.8L6 21.5Z" fill="#1c192a" stroke="#c9a24d" stroke-width="1.2"/>
        <path d="M8.5 18.5L10.3 9h3.4l1.8 9.5H8.5Z" fill="#26243a" stroke="#c9a24d" stroke-width="1.2"/>
        <path d="M7 15.5l2.8-3.2M17 15.5l-2.8-3.2" stroke="#8a7241" stroke-width="1.3" stroke-linecap="round"/>
        <polygon points="12,1.8 15.6,7.6 12,13.6 8.4,7.6" fill="#a80d2a" stroke="#ffd66b" stroke-width="1.2" stroke-linejoin="round"/>
        <polygon points="12,3.4 14,7.6 12,11.6 10,7.6" fill="#ff2952"/>
        <polygon points="12,4.4 13.1,7.3 12,9.2" fill="#ffd6e0" opacity="0.85"/>
      </svg>`;

    case 'cauldron':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7.5 17.5L5.2 21.5M16.5 17.5l2.3 4" stroke="#9e8756" stroke-width="2" stroke-linecap="round"/>
        <path d="M3.8 10.5c-.8-.6-.8-2 .4-2.2M20.2 10.5c.8-.6.8-2-.4-2.2" stroke="#c9a24d" stroke-width="1.4" stroke-linecap="round"/>
        <path d="M4.5 10h15a7.5 7.5 0 0 1-15 0Z" fill="#1e1c2b" stroke="#c9a24d" stroke-width="1.4" stroke-linejoin="round"/>
        <ellipse cx="12" cy="10" rx="7.2" ry="2.6" fill="#c91c22" stroke="#ffd66b" stroke-width="1"/>
        <ellipse cx="12" cy="9.9" rx="5.2" ry="1.5" fill="#ff6a1f"/>
        <circle cx="9.2" cy="6.4" r="1.4" fill="#ff4532" stroke="#ffcf70" stroke-width="0.8"/>
        <circle cx="13.8" cy="4.4" r="1.8" fill="#ff2e4d" stroke="#ffcf70" stroke-width="0.8"/>
        <circle cx="16.4" cy="7.2" r="0.9" fill="#ffd66b"/>
        <path d="M7.5 13.5a5 5 0 0 0 4.5 2.4" stroke="#ff7a45" stroke-width="1.1" stroke-linecap="round" opacity="0.6"/>
      </svg>`;

    case 'prism':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <ellipse cx="12" cy="12" rx="9.4" ry="4.1" transform="rotate(-28 12 12)" stroke="#c9a24d" stroke-width="1.3"/>
        <ellipse cx="12" cy="12" rx="9.4" ry="4.1" transform="rotate(28 12 12)" stroke="#ffd66b" stroke-width="1.1" opacity="0.8"/>
        <path d="M12 1.8l1.2 3M12 19.2l1.2 3M2 12h2.8M19.2 12H22" stroke="#ff5e78" stroke-width="1.3" stroke-linecap="round" opacity="0.75"/>
        <polygon points="12,3.4 17,12 12,20.6 7,12" fill="#5e0c29" stroke="#ffd66b" stroke-width="1.3" stroke-linejoin="round"/>
        <polygon points="12,5.6 15.2,12 12,18.4 8.8,12" fill="#ff2e5f"/>
        <polygon points="12,7.2 13.8,12 12,15.6 10.2,12" fill="#fff3f5"/>
        <path d="M12 7.2v8.4" stroke="#fff" stroke-width="0.9"/>
      </svg>`;

    case 'crypt':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <polygon points="3.5,20.5 5.4,11 7.6,20.5" fill="#d8cbb5" stroke="#453c48" stroke-width="0.9"/>
        <polygon points="16.4,20.5 18.6,11 20.5,20.5" fill="#d8cbb5" stroke="#453c48" stroke-width="0.9"/>
        <path d="M5.8 21V9.5L12 3.2l6.2 6.3V21H5.8Z" fill="#1b1c2a" stroke="#c9a24d" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M8.4 21v-6a3.6 3.6 0 0 1 7.2 0v6" fill="#0d262b" stroke="#42ffd8" stroke-width="1.1"/>
        <path d="M12 6.8c-1.8 0-3 1.2-3 2.7 0 .9.5 1.7 1.2 2.2v1h3.6v-1c.7-.5 1.2-1.3 1.2-2.2 0-1.5-1.2-2.7-3-2.7Z" fill="#e8dcc6"/>
        <circle cx="10.9" cy="9.5" r="0.85" fill="#42ffd8"/>
        <circle cx="13.1" cy="9.5" r="0.85" fill="#42ffd8"/>
        <polygon points="12,13.4 13.8,20.8 10.2,20.8" fill="#42ffd8" opacity="0.8"/>
      </svg>`;

    case 'obelisk':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <ellipse cx="12" cy="19.6" rx="7.6" ry="2.2" fill="#2c0e4a" stroke="#b142ff" stroke-width="1.3"/>
        <polygon points="12,2.2 16.5,8.6 14.8,17.2 9.2,17.2 7.5,8.6" fill="#1c192b" stroke="#ffd66b" stroke-width="1.3" stroke-linejoin="round"/>
        <polygon points="12,4 14.4,8.6 12,13.2 9.6,8.6" fill="#6b24ab"/>
        <path d="M8.7 8.8c1.9-1.7 4.7-1.7 6.6 0-1.9 1.7-4.7 1.7-6.6 0Z" fill="#e9c8ff"/>
        <circle cx="12" cy="8.8" r="1.4" fill="#2c0e4a"/>
        <circle cx="12" cy="8.8" r="0.65" fill="#ffd66b"/>
        <path d="M12 13.4v2.6" stroke="#c77dff" stroke-width="1.2" stroke-linecap="round"/>
      </svg>`;
  }
}

export function getVillageIcon(type: VillageBuildingType): string {
  switch (type) {
    case 'winery':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3 11.4L12 4l9 7.4V20.5H3V11.4Z" fill="#3a1624" stroke="#c9a24d" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M2 11.8L12 3.2l10 8.6" stroke="#ffd66b" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 20.5v-5a4 4 0 0 1 8 0v5" fill="#1f0b14" stroke="#c9a24d" stroke-width="1.1"/>
        <circle cx="12" cy="15.8" r="2.7" fill="#b50c2b" stroke="#ff8ea4" stroke-width="0.9"/>
        <circle cx="11.2" cy="15" r="0.8" fill="#ffd6e0"/>
        <circle cx="7" cy="11.5" r="1.1" fill="#ff1e46"/>
        <circle cx="17" cy="11.5" r="1.1" fill="#ff1e46"/>
      </svg>`;

    case 'apothecary':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="8.8" y="3" width="6.4" height="2.4" rx="0.6" fill="#9e7438" stroke="#ffd66b" stroke-width="1"/>
        <path d="M9.6 5.4h4.8v3.2l4.4 7.6a3.8 3.8 0 0 1-3.3 5.7H8.5a3.8 3.8 0 0 1-3.3-5.7l4.4-7.6V5.4Z" fill="#112e28" stroke="#4df0a4" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M7.1 15.8h9.8l1 1.7a2.4 2.4 0 0 1-2.1 3.5H8.2a2.4 2.4 0 0 1-2.1-3.5l1-1.7Z" fill="#23c97d"/>
        <circle cx="10.2" cy="17.8" r="1" fill="#b8ffe0"/>
        <circle cx="13.8" cy="13.5" r="1.1" fill="#4df0a4"/>
        <circle cx="11.4" cy="10.6" r="0.8" fill="#b8ffe0"/>
      </svg>`;

    case 'belfry':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3.5 9.5a8.5 8.5 0 0 1 1.8-4.2M20.5 9.5a8.5 8.5 0 0 0-1.8-4.2" stroke="#ffd66b" stroke-width="1.2" stroke-linecap="round" opacity="0.75"/>
        <path d="M12 1.8v2.4M10.8 3h2.4" stroke="#ffd66b" stroke-width="1.3" stroke-linecap="round"/>
        <path d="M12 4.2a5.5 5.5 0 0 0-5.5 5.5V15L4.3 17.6h15.4L17.5 15V9.7A5.5 5.5 0 0 0 12 4.2Z" fill="#a87c38" stroke="#ffd66b" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M10.2 6.8a3.2 3.2 0 0 0-2 3.2v4.2" stroke="#fff2c2" stroke-width="1.1" stroke-linecap="round" opacity="0.7"/>
        <circle cx="12" cy="19.6" r="2.1" fill="#ffd66b" stroke="#5e3e12" stroke-width="1"/>
      </svg>`;

    case 'foundry':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M8.5 9.2c0-2.8 1.9-5.4 3.5-6.6 1.6 1.2 3.5 3.8 3.5 6.6a3.5 3.5 0 0 1-7 0Z" fill="#ff5a1f"/>
        <path d="M10.3 9.4c0-1.5.9-3 1.7-3.7.8.7 1.7 2.2 1.7 3.7a1.7 1.7 0 0 1-3.4 0Z" fill="#ffd66b"/>
        <path d="M3.5 11.2h17v2.3l-4.2 1.6v2.8l2.5 2.6H5.2l2.5-2.6v-2.8L3.5 13.5v-2.3Z" fill="#2c3040" stroke="#c9a24d" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M7 11.2h10v1.8H7z" fill="#ff7336"/>
        <circle cx="6" cy="5.5" r="0.9" fill="#ffd66b"/>
        <circle cx="18.2" cy="6.6" r="1" fill="#ff6a1f"/>
      </svg>`;

    case 'manor':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 21V9.5L6.5 4 9 9.5V12h6V9.5L17.5 4 20 9.5V21H4Z" fill="#221931" stroke="#c9a24d" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M9 12L12 7.5 15 12" fill="#3a1936" stroke="#ffd66b" stroke-width="1.2" stroke-linejoin="round"/>
        <circle cx="12" cy="13.5" r="2.6" fill="#ff2f59" stroke="#ffd66b" stroke-width="1"/>
        <circle cx="12" cy="13.5" r="1" fill="#fff0f5"/>
        <path d="M10.2 21v-3.2a1.8 1.8 0 0 1 3.6 0V21" fill="#ffcb6e" stroke="#614228" stroke-width="0.9"/>
        <rect x="5.6" y="13" width="1.6" height="2.4" fill="#ffcb6e"/>
        <rect x="16.8" y="13" width="1.6" height="2.4" fill="#ffcb6e"/>
      </svg>`;
  }
}

export function getEnemyIcon(type: EnemyType): string {
  switch (type) {
    case 'militia':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5.5 21l2-8.5h7l2 8.5h-11Z" fill="#7d5840" stroke="#2c1d14" stroke-width="1.1"/>
        <circle cx="11" cy="7.8" r="3" fill="#e6be9e" stroke="#422c1e" stroke-width="1"/>
        <path d="M7.6 7.5c0-2.4 1.6-4.1 3.4-4.1s3.4 1.7 3.4 4.1c-1.5-.8-5.3-.8-6.8 0Z" fill="#5e4030"/>
        <path d="M18.8 6.5v14.5M16.8 3.5v4h4v-4M18.8 3.5v4" stroke="#cfdbe8" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;

    case 'torchbearer':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 20.5l2.5-7.8 4.8.6 1.5 7.2H5Z" fill="#b83227" stroke="#301014" stroke-width="1"/>
        <circle cx="9.6" cy="9.2" r="2.7" fill="#e6be9e"/>
        <path d="M15.8 20.5l1-9.5" stroke="#7a4927" stroke-width="2" stroke-linecap="round"/>
        <path d="M16.8 2.2c2.2 2.4 3.6 4.7 3.6 6.8a3.6 3.6 0 0 1-7.2 0c0-2.1 1.4-4.4 3.6-6.8Z" fill="#ff5a00"/>
        <path d="M16.8 5.2c1.2 1.4 1.9 2.7 1.9 3.9a1.9 1.9 0 0 1-3.8 0c0-1.2.7-2.5 1.9-3.9Z" fill="#ffd66b"/>
      </svg>`;

    case 'knight':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2.4l7.6 3.1v6.2c0 5-3.4 8.6-7.6 10-4.2-1.4-7.6-5-7.6-10V5.5L12 2.4Z" fill="#cfddef" stroke="#2c3547" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M12 3.8l6.2 2.5v5.4c0 4.1-2.6 7-6.2 8.2V3.8Z" fill="#eef5ff" opacity="0.65"/>
        <path d="M12 6.2v12.2M7.6 10.6h8.8" stroke="#d9a43d" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M12 6.2v12.2M7.6 10.6h8.8" stroke="#fff0b0" stroke-width="0.8" stroke-linecap="round"/>
      </svg>`;

    case 'arbalest':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3.8 19.8l3.8-8.2 3.8-2.2-1.6-4.2L4 7.8 2 14.5l1.8 5.3Z" fill="#285442" stroke="#9be4ff" stroke-width="0.8"/>
        <path d="M6.5 9.5C10.5 3.5 16.5 3.5 20.5 9.5" stroke="#c8dcf2" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M6.5 9.5L13.5 11.4 20.5 9.5" stroke="#6c8aa8" stroke-width="1"/>
        <path d="M13.5 3.8v16.4" stroke="#855b3c" stroke-width="2.2" stroke-linecap="round"/>
        <polygon points="13.5,1.8 16.2,6.2 10.8,6.2" fill="#9be4ff" stroke="#fff" stroke-width="0.7"/>
        <path d="M10.4 13.5h6.2" stroke="#c9a24d" stroke-width="1.4" stroke-linecap="round"/>
      </svg>`;

    case 'witch_hunter':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="11.5" r="9.2" stroke="#fff2b2" stroke-width="1.1" stroke-dasharray="2.5 2" opacity="0.75"/>
        <polygon points="12,2.2 15.8,10.6 8.2,10.6" fill="#1e1b29" stroke="#fff2b2" stroke-width="1.2" stroke-linejoin="round"/>
        <rect x="8.8" y="8.8" width="6.4" height="1.5" fill="#d9a43d"/>
        <ellipse cx="12" cy="10.8" rx="8.4" ry="2.2" fill="#282436" stroke="#fff2b2" stroke-width="1.1"/>
        <path d="M8.8 13.2h6.4l1.2 6.8H7.6l1.2-6.8Z" fill="#3a3350" stroke="#181522" stroke-width="1"/>
        <circle cx="12" cy="16.5" r="2.2" fill="#fff2b2"/>
        <circle cx="12" cy="16.5" r="1" fill="#ffffff"/>
      </svg>`;

    case 'inquisitor':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="11" r="9.5" stroke="#ffd66b" stroke-width="1.3" stroke-dasharray="2 2"/>
        <path d="M12 1.2l1.2 3.2M4 5l2.4 2.2M20 5l-2.4 2.2" stroke="#fff2b2" stroke-width="1.4" stroke-linecap="round"/>
        <path d="M6.2 9.4L8.5 5l3.5 3 3.5-3 2.3 4.4V15c0 3.6-2.4 6.2-5.8 7-3.4-.8-5.8-3.4-5.8-7V9.4Z" fill="#f4ecd8" stroke="#f2c249" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M8.4 13h7.2" stroke="#1c1522" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 9.2v8.8M9.5 14.2h5" stroke="#bd1628" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="12" cy="7.3" r="1.2" fill="#ff1e46"/>
      </svg>`;
  }
}

export function getSpellIcon(id: SpellId): string {
  switch (id) {
    case 'blood_mist':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.2" fill="rgba(160,12,42,0.38)" stroke="#ff3858" stroke-width="1.4"/>
        <path d="M12 5.2a6.8 6.8 0 0 1 6.2 4" stroke="#ff9aad" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M12 18.8a6.8 6.8 0 0 1-6.2-4" stroke="#ff5e78" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M6.8 11.4c1.8-2.4 3.6 2 5.2-.4s3.4 2 5.2-.4" stroke="#ffd6e0" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M7.8 15.2c1.6-1.6 3.1 1.6 4.4-.2s2.8 1.5 4.2-.2" stroke="#ff3858" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="12" cy="12" r="1.7" fill="#fff0f3"/>
      </svg>`;

    case 'crimson_swoop':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3 18.5C6.5 9.2 13 4.2 21 3.8c-5.5 2.4-10.2 6.8-12.5 14.7H3Z" fill="#ff1e46" stroke="#fff2f5" stroke-width="1.1" stroke-linejoin="round"/>
        <path d="M7.2 20.4c2.8-6.4 7.6-10.2 14-11.2-4 2.2-7.3 5.5-9.2 11.2H7.2Z" fill="#ff6983" opacity="0.9"/>
        <path d="M2.6 13.4C5.4 7.5 10.1 4.1 16.5 2.6c-4 2-7.2 4.9-9.8 10.8H2.6Z" fill="#ffd66b" opacity="0.9"/>
        <circle cx="18.2" cy="16.2" r="1.1" fill="#ffd66b"/>
        <circle cx="14.5" cy="19.2" r="0.9" fill="#ff5e78"/>
      </svg>`;

    case 'blood_eclipse':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="10.2" r="6.8" fill="#180611" stroke="#ff3858" stroke-width="1.8"/>
        <circle cx="12" cy="10.2" r="8.2" stroke="#ffd66b" stroke-width="1" stroke-dasharray="2 2.2" opacity="0.8"/>
        <path d="M8.8 5.2a5.5 5.5 0 0 1 7.6 7.8A5.2 5.2 0 1 0 8.8 5.2Z" fill="#ff1e46"/>
        <path d="M6.2 16.2l-2.4 5.2M12.2 16.5l-2 5.4M18.4 15.8l-2.4 5.6" stroke="#ff6b35" stroke-width="1.9" stroke-linecap="round"/>
        <circle cx="3.8" cy="21.4" r="1.1" fill="#ffd66b"/>
        <circle cx="10.2" cy="21.9" r="1.2" fill="#ffd66b"/>
        <circle cx="16" cy="21.4" r="1.1" fill="#ffd66b"/>
      </svg>`;

    case 'coven_verdict':
      return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <polygon points="9.2,2 14.8,2 13.6,20.5 10.4,20.5" fill="rgba(255,214,107,0.38)"/>
        <path d="M12 1.8v18.4" stroke="#fff6d6" stroke-width="2" stroke-linecap="round"/>
        <polygon points="3.5,20.5 6.8,10.2 9.2,20.5" fill="#1d182b" stroke="#ffd66b" stroke-width="1.1"/>
        <polygon points="20.5,20.5 17.2,10.2 14.8,20.5" fill="#1d182b" stroke="#ffd66b" stroke-width="1.1"/>
        <polygon points="7.5,21.4 12,13.6 16.5,21.4" fill="#8f0d2b" stroke="#ffd66b" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M6.5 6.5l11 0" stroke="#ffd66b" stroke-width="1.6" stroke-linecap="round"/>
        <circle cx="12" cy="6.5" r="2.2" fill="#ff1e46" stroke="#fff6d6" stroke-width="1"/>
      </svg>`;
  }
}
