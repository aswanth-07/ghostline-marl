// What a building is made of: room uses, furniture and the names on the doors.
// Sizes are art pixels. Every prop faces its local +y: that is the side you
// use it from, and the side turned into the room when it stands at a wall.

// kind: [w, h, flags]   s = solid, t = tall (blocks sight), h = hiding place
const P = (w, h, f = 's') => Object.freeze({ w, h, solid: f.includes('s'), tall: f.includes('t'), hide: f.includes('h') });
export const PROPS = Object.freeze({
  // work
  desk: P(60, 30), lead_desk: P(74, 32), chair: P(16, 16, ''), stool: P(13, 13, ''), printer: P(38, 24), cabinet: P(44, 20, 'sth'), bookshelf: P(66, 18, 'st'),
  screen_wall: P(72, 8, 'st'), whiteboard: P(64, 6, ''), meeting_table: P(130, 46), side_table: P(36, 20), console: P(92, 26), monitor_wall: P(110, 10, 's'), safe: P(30, 28),
  // public
  reception: P(122, 30), kiosk: P(26, 22, 'st'), turnstile: P(12, 38), sofa: P(66, 26), armchair: P(28, 26), low_table: P(42, 24), rug: P(130, 86, ''), bench: P(64, 18),
  plant: P(20, 20), planter: P(74, 24), hedge: P(74, 26, 'sth'), tree: P(34, 34, 'st'), statue: P(34, 34, 'st'), fountain: P(74, 74), display: P(48, 28), plinth: P(26, 26), art_wall: P(96, 10, 'st'), painting: P(44, 4, ''),
  counter: P(60, 24), till: P(28, 24), table: P(40, 40), long_table: P(110, 34), vending: P(30, 24, 'st'), cooler: P(16, 16), fridge: P(30, 28, 'st'), stove: P(60, 26), island: P(96, 36), sink: P(48, 20), cubicle: P(36, 46, 'sth'),
  bar: P(140, 26), back_bar: P(110, 14, 'st'), booth: P(62, 46), arcade: P(28, 28, 'st'), pool_table: P(82, 46), jukebox: P(28, 20, 'st'), speaker: P(28, 26, 'st'), dj_booth: P(84, 32), stage: P(200, 90, ''), dancefloor: P(150, 150, ''),
  seats: P(92, 20), piano: P(62, 54, 'st'), drape: P(90, 8, 'th'), clothes_rail: P(66, 20, 'sth'), mirror_desk: P(56, 22), camera_rig: P(26, 26), light_stand: P(16, 16), set_wall: P(120, 10, 'st'), mixing_desk: P(104, 30), mannequin: P(18, 18, 'st'),
  // secure and technical
  locker: P(28, 22, 'sth'), rack: P(64, 26, 'st'), cooling: P(54, 34, 'st'), battery: P(40, 26, 'st'), panel: P(42, 12, 'st'), generator: P(96, 46, 'st'), tank: P(48, 48, 'st'), pipes: P(84, 16), pump: P(38, 32), deposit_boxes: P(66, 16, 'st'), pedestal: P(30, 30), gate_desk: P(66, 28), scanner: P(16, 44, 'st'),
  // science
  lab_bench: P(112, 34), fume_hood: P(66, 28, 'st'), microscope: P(40, 24), freezer: P(52, 28, 'st'), core_rack: P(82, 24, 'st'), specimen: P(34, 34, 'st'), bed: P(34, 70), bunk: P(38, 72, 'st'), curtain: P(74, 6, 'th'), cryo_tank: P(38, 38, 'st'), suit_rack: P(66, 22, 'sth'), treadmill: P(30, 58),
  // plants
  grow_bed: P(96, 34), thicket: P(84, 40, 'sth'), palm: P(26, 26, 'st'), cactus: P(24, 24, 'st'), potting_bench: P(88, 28), soil_bin: P(42, 36), hive: P(28, 28, 'st'), trellis: P(80, 10, 't'),
  // industry
  shelf: P(84, 24, 'st'), crate: P(36, 36, 'st'), pallet: P(46, 36), drum: P(24, 24, 'st'), forklift: P(62, 36, 'st'), lathe: P(86, 34), press: P(58, 48, 'st'), workbench: P(92, 28), tool_chest: P(38, 22), crucible: P(70, 70, 'st'), mould: P(44, 30), conveyor: P(124, 30), ladle: P(46, 46, 'st'), coil: P(48, 40, 'st'), wagon: P(120, 50, 'st'), rails: P(120, 40, ''),
  // building
  column: P(24, 24, 'st'), lift: P(58, 12, ''), stairs: P(60, 70, 'st'), railing: P(40, 6), light_switch: P(10, 4, ''), vent: P(26, 20, ''), extinguisher: P(10, 10, ''), bin: P(16, 16), mat: P(60, 30, ''), poster: P(30, 3, ''),
  // the night's event
  dust_sheet: P(64, 38), scaffold: P(92, 26), ladder: P(20, 34), tape: P(70, 4, ''), wet_sign: P(12, 12, ''), cart: P(38, 24, 'sh'), buffet: P(112, 28), balloons: P(20, 20, ''), work_lamp: P(18, 18), gift: P(16, 16, ''),
});

// use: { names, floor, light, area: [least, most], day: wants (1) or avoids (-1)
// a window, access: 0 public, 1 staff, 2 secure, near: belongs beside }
const R = (names, floor, light, area, day, access, near = [], more = {}) => Object.freeze({ names: names.split('|'), floor, light, area, day, access, near, ...more });
export const ROOMS = Object.freeze({
  hall: R('Corridor|Gallery walk|Passage', 'terrazzo', 0.6, [0, 1e9], 0, 0),
  lobby: R('Lobby|Entrance hall|Foyer', 'marble', 0.85, [30000, 1e9], 1, 0),
  liftlobby: R('Lift lobby', 'marble', 0.65, [9000, 30000], -1, 0),
  lounge: R('Lounge|Waiting room|Sky lounge', 'carpet', 0.65, [16000, 50000], 1, 0),
  cafe: R('Café|Coffee bar|Bistro', 'planks', 0.75, [18000, 50000], 1, 0, ['kitchen']),
  gallery: R('Gallery|Exhibition|Art collection', 'parquet', 0.6, [22000, 80000], 0, 0),
  canteen: R('Canteen|Mess hall|Staff restaurant', 'checker', 0.75, [22000, 60000], 1, 1, ['kitchen']),
  kitchen: R('Kitchen|Galley', 'tile', 0.8, [12000, 30000], 0, 1, ['canteen', 'cafe', 'bar'], { limit: 1 }),
  wc: R('Washroom|Toilets', 'tile', 0.7, [8000, 20000], -1, 1, [], { limit: 2 }),
  office: R('Office|Accounts|Legal|Human resources|Planning', 'carpet', 0.55, [12000, 27000], 1, 1, [], { repeat: true }),
  openplan: R('Open office|Trading floor|Design studio|Newsroom', 'carpet', 0.6, [30000, 90000], 1, 1),
  meeting: R('Meeting room|Briefing room|Project room', 'carpet', 0.6, [16000, 32000], 0, 1),
  archive: R('Archive|Records|File store', 'concrete', 0.35, [15000, 48000], -1, 1),
  mail: R('Mail room|Copy room', 'concrete', 0.6, [9000, 20000], -1, 1, [], { limit: 1 }),
  store: R('Store|Cleaning store|Stock room', 'concrete', 0.3, [8000, 24000], -1, 1),
  security: R('Security|Control room|Guard room', 'rubber', 0.5, [13000, 32000], -1, 2, [], { limit: 1 }),
  server: R('Server hall|Data hall|Machine room', 'grate', 0.25, [20000, 80000], -1, 2, ['plant'], { limit: 2 }),
  plant: R('Plant room|Power room|Cooling plant', 'concrete', 0.3, [13000, 42000], -1, 2, ['server'], { limit: 2 }),
  boardroom: R('Boardroom|Council room', 'parquet', 0.55, [22000, 50000], 1, 2, ['executive'], { limit: 1 }),
  executive: R("Director's office|Chairman's office|Partner's office", 'parquet', 0.5, [18000, 40000], 1, 2, ['boardroom'], { limit: 2 }),
  vault: R('Vault|Strongroom', 'brass', 0.5, [14000, 60000], -1, 2),
  anteroom: R('Vault lobby|Antechamber|Airlock', 'steel', 0.5, [9000, 40000], -1, 2),
  terrace: R('Roof terrace|Sky garden', 'paving', 0.45, [14000, 90000], 1, 0),
  court: R('Courtyard|Atrium garden', 'paving', 0.5, [14000, 1e9], 0, 0),
  loading: R('Loading bay|Goods in', 'concrete', 0.6, [18000, 80000], 0, 1),
  stair: R('Fire stair|Service stair', 'concrete', 0.45, [6000, 20000], 0, 1),
});

export const LAMPS = Object.freeze({
  skyline: { hall: '#ffe2b0', public: '#ffd9a0', staff: '#fff0d0', secure: '#8fd0ff' },
  neon: { hall: '#c06bff', public: '#ff5fae', staff: '#6fe3ff', secure: '#ff4d6d' },
  greenhouse: { hall: '#e8ffc8', public: '#d8ffb0', staff: '#fff3c4', secure: '#a6f0ff' },
  cryo: { hall: '#cfeaff', public: '#e2f4ff', staff: '#ffe9c4', secure: '#78c8ff' },
  foundry: { hall: '#ffcf8a', public: '#ffe0b0', staff: '#ffc070', secure: '#ff8a4c' },
  core: { hall: '#9fc4ff', public: '#dfe8ff', staff: '#b8d0ff', secure: '#ff6a5e' },
});
