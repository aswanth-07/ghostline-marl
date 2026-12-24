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
  grow_bed: P(96, 34), thicket: P(84, 40, 'sth'), palm: P(26, 26, 'st'), cactus: P(24, 24, 'st'), potting_bench: P(88, 28), soil_bin: P(42, 36, 'sh'), hive: P(28, 28, 'st'), trellis: P(80, 10, 'st'), pond: P(118, 74), boulder: P(52, 44, 'st'), fern: P(40, 34, 'h'),
  // industry
  shelf: P(84, 24, 'st'), crate: P(36, 36, 'st'), pallet: P(46, 36), drum: P(24, 24, 'st'), forklift: P(62, 36, 'st'), lathe: P(86, 34), press: P(58, 48, 'st'), workbench: P(92, 28), tool_chest: P(38, 22), crucible: P(70, 70, 'st'), mould: P(44, 30), conveyor: P(124, 30), ladle: P(46, 46, 'st'), coil: P(48, 40, 'st'), wagon: P(120, 50, 'st'), rails: P(120, 40, ''), turntable: P(190, 190, ''), hopper: P(64, 64, 'st'),
  // building
  column: P(24, 24, 'st'), lift: P(58, 12, ''), stairs: P(60, 70, 'st'), railing: P(40, 6), light_switch: P(10, 4, ''), vent: P(26, 20, ''), extinguisher: P(10, 10, ''), bin: P(16, 16), mat: P(60, 30, ''), poster: P(30, 3, ''),
  // somewhere to put a sleeper
  skip: P(62, 34, 'sh'), hamper: P(40, 30, 'sh'), trunk: P(52, 30, 'sh'), chute: P(36, 10, ''),
  // the night's event
  dust_sheet: P(64, 38, 'sh'), scaffold: P(92, 26), ladder: P(20, 34), tape: P(70, 4, ''), wet_sign: P(12, 12, ''), cart: P(38, 24, 'sh'), buffet: P(112, 28), balloons: P(20, 20, ''), work_lamp: P(18, 18), gift: P(16, 16, ''),
});

// use: { names, floor, light, area: [least, most], day: wants (1) or avoids (-1)
// a window, access: 0 public, 1 staff, 2 secure, near: belongs beside }
// flow: opens wide onto a hall. quiet: never a way through. tech: machines, which
// share side doors with machines. glass: may have a glass wall.
const R = (names, floor, light, area, day, access, near = [], more = {}) => Object.freeze({ names: names.split('|'), floor, light, area, day, access, near, ...more });
export const ROOMS = Object.freeze({
  hall: R('Corridor|Gallery walk|Passage', 'terrazzo', 0.6, [0, 1e9], 0, 0),
  lobby: R('Lobby|Entrance hall|Foyer', 'marble', 0.85, [30000, 1e9], 1, 0, [], { flow: 1 }),
  liftlobby: R('Lift lobby', 'marble', 0.65, [9000, 30000], -1, 0, [], { flow: 1 }),
  lounge: R('Lounge|Waiting room|Sky lounge', 'carpet', 0.65, [16000, 50000], 1, 0, [], { flow: 1, glass: 1 }),
  cafe: R('Café|Coffee bar|Bistro', 'planks', 0.75, [18000, 50000], 1, 0, ['kitchen'], { flow: 1, glass: 1 }),
  gallery: R('Gallery|Exhibition|Art collection', 'parquet', 0.6, [22000, 80000], 0, 0, [], { flow: 1, glass: 1 }),
  canteen: R('Canteen|Mess hall|Staff restaurant', 'checker', 0.75, [22000, 60000], 1, 1, ['kitchen'], { glass: 1 }),
  kitchen: R('Kitchen|Galley', 'tile', 0.8, [12000, 30000], 0, 1, ['canteen', 'cafe', 'bar'], { limit: 1, tech: 1 }),
  wc: R('Washroom|Toilets', 'tile', 0.7, [8000, 20000], -1, 1, [], { limit: 2, quiet: 1 }),
  office: R('Corner office|Accounts office|Legal office|Personnel office|Planning office', 'carpet', 0.55, [12000, 27000], 1, 1, [], { repeat: true, glass: 1 }),
  openplan: R('Open office|Trading floor|Design studio|Newsroom', 'carpet', 0.6, [30000, 90000], 1, 1, [], { glass: 1 }),
  meeting: R('Meeting room|Briefing room|Project room', 'carpet', 0.6, [16000, 32000], 0, 1, [], { glass: 1 }),
  archive: R('Archive|Records room|File store', 'concrete', 0.35, [15000, 48000], -1, 1, [], { tech: 1 }),
  mail: R('Mail room|Copy room', 'concrete', 0.6, [9000, 20000], -1, 1, [], { limit: 1, quiet: 1, tech: 1 }),
  store: R('Store|Cleaning store|Stock room', 'concrete', 0.3, [8000, 24000], -1, 1, [], { quiet: 1, tech: 1 }),
  security: R('Security|Control room|Guard room', 'rubber', 0.5, [13000, 32000], -1, 2, [], { limit: 1, tech: 1, glass: 1 }),
  server: R('Server hall|Data hall|Machine room', 'grate', 0.25, [20000, 80000], -1, 2, ['plant'], { limit: 2, tech: 1 }),
  plant: R('Plant room|Power room|Cooling plant', 'concrete', 0.3, [13000, 42000], -1, 2, ['server'], { limit: 2, tech: 1 }),
  boardroom: R('Boardroom|Council room', 'parquet', 0.55, [22000, 50000], 1, 2, ['executive'], { limit: 1, glass: 1 }),
  executive: R("Director's office|Chairman's office|Partner's office", 'parquet', 0.5, [18000, 40000], 1, 2, ['boardroom'], { limit: 2, glass: 1 }),
  vault: R('Vault|Strongroom', 'brass', 0.5, [14000, 60000], -1, 2),
  anteroom: R('Vault lobby|Antechamber|Airlock', 'steel', 0.5, [9000, 40000], -1, 2),
  terrace: R('Roof terrace|Sky garden', 'paving', 0.45, [14000, 90000], 1, 0, [], { flow: 1, glass: 1 }),
  court: R('Courtyard|Atrium garden', 'paving', 0.5, [14000, 1e9], 0, 0, [], { flow: 1, glass: 1 }),
  loading: R('Loading bay|Goods entrance', 'concrete', 0.6, [18000, 80000], 0, 1, [], { tech: 1 }),
  stair: R('Fire stair|Service stair', 'concrete', 0.45, [6000, 20000], 0, 1, [], { quiet: 1 }),
  works: R('Building site', 'concrete', 0.14, [0, 1e9], 0, 1),
  void: R('Atrium', 'void', 0.5, [0, 1e9], 0, 0),
  // glasshouses and gardens
  palmhouse: R('Palm house|Fern house|Rainforest house|Tropical house', 'moss', 0.5, [24000, 220000], 1, 0, [], { flow: 1, glass: 1, repeat: true }),
  desert: R('Cactus house|Desert house|Succulent house', 'sand', 0.6, [18000, 160000], 1, 0, [], { flow: 1, glass: 1, limit: 2 }),
  orchid: R('Orchid house|Butterfly house|Alpine house', 'deck', 0.55, [14000, 90000], 1, 0, [], { flow: 1, glass: 1, limit: 2 }),
  grow: R('Growing house|Seedling house|Propagation house|Vinery', 'soil', 0.5, [15000, 100000], 1, 1, [], { glass: 1, repeat: true }),
  potting: R('Potting shed|Packing room|Tool shed', 'brick', 0.45, [9000, 34000], 0, 1, ['grow'], { tech: 1, limit: 2 }),
  garden: R('Walled garden|Rose garden|Kitchen garden|Hedge garden', 'grass', 0.4, [30000, 1e9], 1, 0, [], { flow: 1 }),
  lab: R('Laboratory|Research lab|Sample lab', 'tile', 0.6, [14000, 52000], 0, 2, [], { glass: 1, limit: 2 }),
  // nightlife
  club: R('Dance floor|Main room', 'neon', 0.35, [40000, 260000], -1, 0, ['bar'], { flow: 1, limit: 2 }),
  bar: R('Cocktail bar|Long bar|Speakeasy', 'dark', 0.4, [16000, 64000], 0, 0, ['club', 'kitchen'], { flow: 1, limit: 2 }),
  arcade: R('Arcade|Pinball hall|Game room', 'neon', 0.42, [16000, 90000], -1, 0, [], { flow: 1, limit: 2 }),
  karaoke: R('Karaoke booth|Private booth|Red room|Blue room|Gold room', 'carpet', 0.4, [7600, 27000], -1, 0, [], { repeat: true }),
  theatre: R('Auditorium|Grand stage', 'carpet', 0.3, [60000, 320000], -1, 0, ['backstage'], { flow: 1, limit: 1 }),
  backstage: R('Backstage store|Scene dock|Prop store', 'stage', 0.35, [13000, 80000], -1, 1, ['dressing'], { tech: 1, limit: 2 }),
  dressing: R('Dressing room|Wardrobe|Green room|Make-up room', 'carpet', 0.6, [9000, 30000], -1, 1, ['backstage'], { repeat: true }),
  studio: R('Recording studio|Sound stage|Film set|Photo studio', 'concrete', 0.4, [28000, 160000], -1, 1, ['booth'], { repeat: true }),
  booth: R('Sound booth|Edit suite|Mixing room', 'rubber', 0.4, [8000, 26000], -1, 2, ['studio', 'club'], { tech: 1, glass: 1, limit: 2 }),
  diner: R('Noodle bar|Diner|Sushi bar', 'checker', 0.7, [15000, 56000], 0, 0, ['kitchen'], { flow: 1, glass: 1, limit: 2 }),
  shop: R('Record shop|Sneaker shop|Toy shop|Vintage shop|Camera shop|Comic shop', 'planks', 0.6, [11000, 44000], 0, 0, [], { flow: 1, glass: 1, repeat: true }),
  street: R('Neon alley|Lantern street|Midnight row', 'paving', 0.5, [0, 1e9], 0, 0),
  // ice station
  corestore: R('Ice core store|Sample freezer|Cold room', 'ice', 0.28, [13000, 110000], -1, 2, ['lab'], { tech: 1, repeat: true }),
  bunks: R('Bunk room|Sleeping quarters|Berths', 'rubber', 0.3, [9000, 32000], 0, 1, [], { repeat: true }),
  medbay: R('Medical bay|Sick bay', 'tile', 0.65, [10000, 36000], 0, 1, [], { limit: 1 }),
  gym: R('Gym', 'rubber', 0.6, [13000, 44000], 0, 1, [], { glass: 1, limit: 1 }),
  suits: R('Suit room|Boot room|Airlock', 'grate', 0.55, [7600, 28000], 0, 1, [], { tech: 1, limit: 2 }),
  cavern: R('Ice cavern|Blue cave|Crystal cave', 'ice', 0.32, [0, 1e9], 0, 1, [], { flow: 1 }),
  // heavy industry
  casting: R('Casting floor|Furnace hall|Melt shop', 'brick', 0.4, [40000, 400000], 0, 1, [], { tech: 1, limit: 2 }),
  mill: R('Rolling mill|Press shop|Forge', 'plate', 0.4, [36000, 400000], 0, 1, [], { tech: 1, limit: 2 }),
  workshop: R('Machine shop|Pattern shop|Fitting shop|Tool room', 'concrete', 0.55, [15000, 110000], 1, 1, [], { tech: 1, repeat: true }),
  coils: R('Coil store|Ingot store|Scrap bay', 'concrete', 0.35, [15000, 110000], -1, 1, [], { tech: 1, repeat: true }),
  changing: R('Changing room|Locker room', 'tile', 0.6, [9000, 32000], -1, 1, ['wc'], { limit: 1 }),
  siding: R('Rail siding|Rail dock', 'hazard', 0.45, [16000, 260000], 0, 1, ['coils'], { flow: 1, tech: 1 }),
  yard: R('Turntable yard|Works yard|Stock yard', 'hazard', 0.42, [20000, 1e9], 1, 1, [], { flow: 1, tech: 1 }),
  // the machine fortress
  chiller: R('Cooling gallery|Chiller hall|Heat exchange', 'grate', 0.3, [14000, 90000], -1, 2, ['server'], { tech: 1, limit: 2 }),
  clean: R('Clean room|Chip lab|Assembly room', 'glass', 0.75, [15000, 60000], 0, 2, ['suits'], { glass: 1, limit: 2 }),
  cells: R('Quarantine|Isolation ward|Holding cells', 'steel', 0.45, [8000, 32000], -1, 2, ['security'], { tech: 1, limit: 1 }),
});

export const LAMPS = Object.freeze({
  skyline: { hall: '#ffe2b0', public: '#ffd9a0', staff: '#fff0d0', secure: '#8fd0ff' },
  neon: { hall: '#c06bff', public: '#ff5fae', staff: '#6fe3ff', secure: '#ff4d6d' },
  greenhouse: { hall: '#e8ffc8', public: '#d8ffb0', staff: '#fff3c4', secure: '#a6f0ff' },
  cryo: { hall: '#cfeaff', public: '#e2f4ff', staff: '#ffe9c4', secure: '#78c8ff' },
  foundry: { hall: '#ffcf8a', public: '#ffe0b0', staff: '#ffc070', secure: '#ff8a4c' },
  core: { hall: '#9fc4ff', public: '#dfe8ff', staff: '#b8d0ff', secure: '#ff6a5e' },
});
