// Architectural Noir Studio colour system: crisp, readable mid-dark slate
// architecture, rich material contrast, restrained functional signal tokens,
// and six distinct grounded facility palettes (zero neon slop, zero murky blackness).

export const UI = Object.freeze({
  void: '#0C0F14',
  ink: '#0F131A',
  surface: '#12161E',
  panel: '#161B24',
  panelHi: '#1E2532',
  rule: 'rgba(255,255,255,0.10)',
  ruleHi: 'rgba(255,255,255,0.20)',
  text: '#F0F2F6',
  dim: '#A3ACBC',
  faint: '#727C8E',
  runner: '#7EC4E8',
  runnerHi: '#B4DDF4',
  ai: '#8AC4E6',
  amber: '#E6B24C',
  orange: '#DF8B3E',
  red: '#E05263',
  green: '#52C78C',
  violet: '#A492E8',
  white: '#F6F7FA',
  black: '#07090C',
  shadow: '#080A0E',
  cyan: '#7EC4E8',
  blue: '#70A8D4',
  pink: '#A492E8',
  purple: '#A492E8',
});

export const GRADE_COLORS = ['#CBD4E1', '#E6B24C', '#E05263'];
export const GRADE_NAMES = ['STANDARD', 'INTERCEPTOR', 'ELITE'];

// Room-role wayfinding: ceiling-light tint, wall stripe, and floor stencil code.
export const ROLE_TINTS = Object.freeze({
  office: '#E9D8B8', lounge: '#E2BE98', lab: '#9FE0D8', server: '#7EB8EC', security: '#CDA1A8',
  vault: '#E6B24C', utility: '#D9A35A', corridor: '#A9BCD4', extraction: '#52C78C',
});
export const ROLE_CODES = Object.freeze({
  office: 'OFC', lounge: 'LNG', lab: 'LAB', server: 'SRV', security: 'SEC',
  vault: 'VLT', utility: 'UTL', corridor: 'COR', extraction: 'EXT',
});

function sectorTheme(definition) {
  return Object.freeze({ ...definition });
}

export const THEMES = {
  skyline: sectorTheme({
    id: 'skyline',
    name: 'Skyline Offices',
    code: 'SEC-01',
    tagline: 'Executive floor · night shift',
    void: '#0C1017',
    floor: {
      office: '#2C3646', lounge: '#313344', lab: '#273944', server: '#222F42',
      security: '#382B33', vault: '#383226', utility: '#2A313C', corridor: '#212834', extraction: '#223A32',
    },
    rug: '#253147',
    gridLine: 'rgba(255,255,255,0.065)',
    wallCap: '#445268',
    wallFace: '#2E394B',
    wallPanel: '#252F3F',
    wallCrown: 'rgba(225,238,255,0.22)',
    wallJoint: 'rgba(8,11,16,0.55)',
    sconce: 'rgba(230,206,168,0.16)',
    doorLight: '#7EC4E8',
    runnerLight: 'rgba(150,205,235,0.14)',
    accent: '#7EC4E8',
    particles: 'dust',
    music: { root: 45, tempo: 96, mode: 'minor' },
  }),
  neon: sectorTheme({
    id: 'neon',
    name: 'Signal Concourse',
    code: 'SEC-02',
    tagline: 'Transit hub · sweeping optics',
    void: '#0D0E17',
    floor: {
      office: '#2D3447', lounge: '#352F45', lab: '#283648', server: '#232C44',
      security: '#3A2B36', vault: '#393228', utility: '#2B303E', corridor: '#222636', extraction: '#223A34',
    },
    rug: '#302A47',
    gridLine: 'rgba(220,228,255,0.065)',
    wallCap: '#464F6B',
    wallFace: '#30374E',
    wallPanel: '#262C40',
    wallCrown: 'rgba(215,224,255,0.22)',
    wallJoint: 'rgba(8,9,16,0.55)',
    sconce: 'rgba(195,188,240,0.15)',
    doorLight: '#A492E8',
    runnerLight: 'rgba(154,205,235,0.14)',
    accent: '#A492E8',
    particles: 'motes',
    music: { root: 48, tempo: 102, mode: 'dorian' },
  }),
  greenhouse: sectorTheme({
    id: 'greenhouse',
    name: 'Botanical Lab',
    code: 'SEC-03',
    tagline: 'Biocontainment · active patrols',
    void: '#0A100E',
    floor: {
      office: '#283735', lounge: '#2F3634', lab: '#263D3A', server: '#213236',
      security: '#382D2E', vault: '#363327', utility: '#293331', corridor: '#1F2A28', extraction: '#223E32',
    },
    rug: '#243C34',
    gridLine: 'rgba(215,245,230,0.062)',
    wallCap: '#3E534E',
    wallFace: '#2A3A36',
    wallPanel: '#21302C',
    wallCrown: 'rgba(205,242,224,0.20)',
    wallJoint: 'rgba(6,11,10,0.56)',
    sconce: 'rgba(184,232,208,0.15)',
    doorLight: '#6CC7A6',
    runnerLight: 'rgba(140,214,198,0.14)',
    accent: '#6CC7A6',
    particles: 'spores',
    music: { root: 43, tempo: 92, mode: 'phrygian' },
  }),
  cryo: sectorTheme({
    id: 'cryo',
    name: 'Cryo Vault',
    code: 'SEC-04',
    tagline: 'Cold storage · twelve sectors',
    void: '#0C1219',
    floor: {
      office: '#2E3B49', lounge: '#323A47', lab: '#2C414E', server: '#263646',
      security: '#3A313A', vault: '#393931', utility: '#2D3843', corridor: '#242F3B', extraction: '#24403C',
    },
    rug: '#293E52',
    gridLine: 'rgba(225,242,255,0.072)',
    wallCap: '#4E6074',
    wallFace: '#364556',
    wallPanel: '#2C3948',
    wallCrown: 'rgba(235,248,255,0.26)',
    wallJoint: 'rgba(8,13,20,0.52)',
    sconce: 'rgba(195,228,252,0.17)',
    doorLight: '#9ED2EE',
    runnerLight: 'rgba(170,218,244,0.15)',
    accent: '#9ED2EE',
    particles: 'frost',
    music: { root: 50, tempo: 90, mode: 'minor' },
  }),
  foundry: sectorTheme({
    id: 'foundry',
    name: 'Ember Foundry',
    code: 'SEC-05',
    tagline: 'Thermal works · lockdown risk',
    void: '#110E0D',
    floor: {
      office: '#36302C', lounge: '#3A3230', lab: '#2F3638', server: '#2A3037',
      security: '#412E2E', vault: '#403628', utility: '#332F2D', corridor: '#282422', extraction: '#273B31',
    },
    rug: '#3E2E26',
    gridLine: 'rgba(255,232,208,0.062)',
    wallCap: '#52453E',
    wallFace: '#3B312C',
    wallPanel: '#302723',
    wallCrown: 'rgba(252,220,185,0.22)',
    wallJoint: 'rgba(12,9,8,0.58)',
    sconce: 'rgba(240,188,116,0.18)',
    doorLight: '#E6B24C',
    runnerLight: 'rgba(165,212,238,0.14)',
    accent: '#E6B24C',
    particles: 'embers',
    music: { root: 40, tempo: 106, mode: 'minor' },
  }),
  core: sectorTheme({
    id: 'core',
    name: 'Ghostline Core',
    code: 'SEC-06',
    tagline: 'Central vault · dense response',
    void: '#0B0F15',
    floor: {
      office: '#2B3544', lounge: '#303343', lab: '#273944', server: '#223042',
      security: '#3A2C33', vault: '#3A3427', utility: '#2A313C', corridor: '#202733', extraction: '#223C33',
    },
    rug: '#243448',
    gridLine: 'rgba(225,238,255,0.065)',
    wallCap: '#435166',
    wallFace: '#2D3849',
    wallPanel: '#242E3D',
    wallCrown: 'rgba(218,236,255,0.22)',
    wallJoint: 'rgba(7,10,16,0.56)',
    sconce: 'rgba(182,216,244,0.16)',
    doorLight: '#7EC4E8',
    runnerLight: 'rgba(152,208,238,0.15)',
    accent: '#7EC4E8',
    particles: 'dust',
    music: { root: 38, tempo: 112, mode: 'phrygian' },
  }),
};

export const THEME_ORDER = ['skyline', 'neon', 'greenhouse', 'cryo', 'foundry', 'core'];

export function hexToRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
