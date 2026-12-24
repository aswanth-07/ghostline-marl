// Six buildings, told apart by shadow colour, stone, and the light they keep on.
// Every ramp runs line, shade, base, light, glint, with the hue turning from the
// theme's shadow colour toward its lamp colour as it brightens.
import { ramp } from './color.js';

const T = (o) => { const f = o.floor; f.brick ??= f.tile; f.sand ??= f.wood; f.grass ??= o.prop.leaf; f.glow = o.prop.screen; f.glow2 = o.prop.trim; o.prop.moss ??= o.prop.leaf; for (const k in f) f[k] = ramp(f[k]); for (const k of ['face', 'trim', 'cap', 'roof']) o.wall[k] = ramp(o.wall[k]); return o; };
const goldRamp = '5a3410 a8691c e8b23c ffe07a fffbe0';

export const THEMES = {
  skyline: T({ // a tower over a sleeping city: walnut, marble, tungsten
    ambient: '#434d98', fog: '#10143a', lamp: '#ffdfae', sky: '#0b1030', moon: '#a8c4ff', accent: '#ffc45c', weather: 'city', walls: 'panel',
    floor: { stone: '4a4c78 767ba6 989fc4 b4bcd9 dde5f5', wood: '4c2a34 7e4a42 a2684e bc845c deae7e', cloth: '2a3364 3b4a86 4a5e9e 5c73b2 8498d0', tile: '5a658e 8c9ac0 b2bfda ced9ea f0f5fd', metal: '222a4c 3c4a74 54658f 7084ac 9ab0d2', brass: '4c2e24 8a5c34 b07f3e cfa254 f4d48a', soil: '2c2030 4c3438 6a4c44 886a54 b09070' },
    wall: { face: '2a2550 554e86 7d78ac a29fca d4d4ee', trim: '2a1428 5c3038 8c5044 bd7c58 f0ba88', cap: '15173a 2b3064 3f4886 6f7cba c6d2f6', roof: '0c0e28 161a3e 1f2550 2b3366 45508a' },
    prop: { wood: '26121e 5c2f34 8e4f3e c07c52 f2bc86', metal: '141a34 38456c 6a7ca4 a4b8d6 eaf4ff', cloth: '0e2140 1d4570 2f74a2 66b0d0 bce8f4', leaf: '0a2a30 14564a 2c8c58 74c868 d4f49c', trim: goldRamp, screen: '0c2440 1c6ea0 48b8e8 a4ecff f4ffff', white: '3a3a60 8a8eb4 c4cae2 eef2fc ffffff' },
  }),
  neon: T({ // a night market station: violet dark, wet tile, pink and cyan signs
    ambient: '#523f9e', fog: '#1a0c38', lamp: '#ffb4e4', sky: '#140a2e', moon: '#7ce0ff', accent: '#ff5cc0', weather: 'rain', walls: 'neon',
    floor: { stone: '34265e 54428c 6e5ca8 8a78c0 b8a8e4', wood: '3e1c44 6c3264 8e4a78 ae688c dc9cb0', cloth: '3c1658 602684 7e38a0 9c4cb6 cc80dc', tile: '1e2e60 324e94 4870b4 6494d0 9cd0f4', metal: '201a40 3a3268 544a88 7066a6 a096d0', brass: '4a1c40 8a3a5c b85c6c dc8a80 ffcca8', soil: '241834 40284e 5c3c62 7c567a a884a0' },
    wall: { face: '1c1440 3c2e78 5a4a9e 7e70c4 c0b4f4', trim: '30104a 7a1e78 d63ca4 ff86cc ffdcf4', cap: '140c34 2c1e5c 463482 7a60c0 d8b8ff', roof: '0e0826 1a103c 26184e 362468 5a3e94' },
    prop: { wood: '2a1030 5c2454 8c3c70 c4648c ffa8b8', metal: '16122e 363060 645c96 a29ccc ece8ff', cloth: '2c0c3c 6a1a68 b0308c f468b4 ffc4e4', leaf: '0a2438 14505c 249080 6cd8a4 d8ffd0', trim: '0c3048 1c7c9c 3cc8dc a0f4f4 f4ffff', screen: '3c0c48 a4248c ff54b8 ffb0e0 fffaff', white: '2e2658 7466a4 b4a8d8 e6deF8 ffffff' },
  }),
  greenhouse: T({ // a glasshouse laboratory: limestone, terracotta, leaves, grow lamps
    ambient: '#34696a', fog: '#06262a', lamp: '#fff0b8', sky: '#0a2a30', moon: '#b4f4d8', accent: '#c4f060', weather: 'garden', walls: 'glass',
    floor: { stone: '4c6660 7c9a88 a0b89c bccfb0 e4eed0', wood: '4e4030 80683e a68c50 c6ac68 ecd89a', cloth: '1c4c42 2e7050 44905c 62ac6c 98d090', grass: '1a4a3c 2c7044 429050 66b05c aadc84', sand: '6c5838 a0844c c4a664 dcc484 f6e8b4', tile: '5e3234 984e3e bc6e4e d68e66 f4bc92', metal: '1c3a40 34605e 4e8078 6ca092 9cc8b0', brass: '4e3a20 84683a ac8e4e ccb268 f0dc9c', soil: '2c2022 4c3430 684a3e 84664e ac906e' },
    wall: { face: '1c4444 4c847a 80b4a0 b4d8c0 ecfae0', trim: '14383c 2c6a60 54a086 98d0a8 e4fad0', cap: '0c2c30 1e524e 38786a 74b494 d4f4c4', roof: '082022 103234 1a4442 285a52 48826c' },
    prop: { wood: '3a2018 70442a a87040 d8a462 fce0a0', metal: '10302e 2e5c56 5c9080 9cc8ac e8fae0', cloth: '4a1838 8c3050 d0586a f89888 ffdcb8', leaf: '08302c 125c40 30984c 84d058 e4fc94', trim: '40280c 8c5c1c d09c38 f8d470 fffcd4', screen: '0a3430 1a7c60 4cd090 b0fcc0 fafff0', white: '2c5450 7ca89c bcd8c8 ecf8ec ffffff' },
  }),
  cryo: T({ // cold storage on an ice shelf: pale, clean, blue, the bright one
    ambient: '#4c6cae', fog: '#16305e', lamp: '#e4f8ff', sky: '#1a3c70', moon: '#e0f4ff', accent: '#5ce0ff', weather: 'snow', walls: 'ice',
    floor: { stone: '6488bc 94b8de b6d6ee d2e9f8 f6fdff', wood: '5e6c94 909fc2 b4c3dc d0dcec f2f8ff', cloth: '305494 4a78b8 6698d0 88b8e4 bce0f8', tile: '7090bc a2c0e0 c6dcf0 dfeefa ffffff', metal: '324a70 5474a0 7898be 9cbcd8 cce6f6', brass: '46608c 7898c0 a0c0dc c6dff0 f6ffff', soil: '4c6490 7c98c0 a4c0dc c8def0 f0faff' },
    wall: { face: '3c5c94 7ca4d2 acd0ec d6ecfa ffffff', trim: '1c4080 2c78c0 4cb4ec 9ce4ff f0ffff', cap: '20407c 4470ac 74a4d4 b4dcf6 ffffff', roof: '1c386c 2e5088 44689e 6488b8 a0c4e4' },
    prop: { wood: '30446c 5c78a8 8cacd0 c0dcf0 f8ffff', metal: '1c3058 48689c 84a8d0 c0dcf4 ffffff', cloth: '6c2430 b04840 f08050 ffb878 fff0c8', leaf: '14404c 28786c 58b488 a8e4ac f4ffdc', trim: '0c3c70 1884c4 3cd0f8 a4f8ff ffffff', screen: '0c3064 1c7cc8 4cd0ff b4f8ff ffffff', moss: '2c5c9c 4c90d0 7cc4ec c0f0ff ffffff', white: '4c70a4 9cc0e4 d4e8f8 f8feff ffffff' },
  }),
  foundry: T({ // a smelter that never cools: brick, iron, orange light from below
    ambient: '#835264', fog: '#2a0e20', lamp: '#ffb870', sky: '#2c0c14', moon: '#ff9c5c', accent: '#ff8c34', weather: 'embers', walls: 'brick',
    floor: { stone: '46282f 754542 98614f b57d5f dcaa82', wood: '3c1e24 6a3a30 8c543c ac744e d8a474', cloth: '4c1428 7c2434 a03a3e c0584c e88c6c', tile: '2e2430 52424c 6e5c60 8c7874 b8a498', metal: '281e2e 483a48 645460 82707a b09ca0', brass: '4a2018 8c4820 bc7228 e09e3c ffd87c', brick: '46282f 754542 98614f b57d5f dcaa82', soil: '281820 48282a 663e34 845a44 b0845e' },
    wall: { face: '3a1626 6c2c30 984840 c47050 f4b47c', trim: '1c1424 40303e 685460 a08a8c e8d8c8', cap: '1e0e1e 402030 623844 a06458 ffb878', roof: '180a16 281220 381c2a 502c36 7c4c48' },
    prop: { wood: '2c1218 60302a 985438 d08c50 ffd48c', metal: '18121e 40343e 746468 b4a49c fcf0e0', cloth: '38101c 78202c c04434 f88444 ffd088', leaf: '1c2424 3c4c34 6c7c40 acb458 f0f0a0', trim: '50200c a4481c ec842c ffc45c fff8c0', screen: '4c1408 b03c10 ff8420 ffd060 fffce0', white: '442e3c 98808a d0bcb8 f4e8dc ffffff' },
  }),
  core: T({ // the vault under everything: obsidian, ivory, gold and one mint line
    ambient: '#6257a0', fog: '#140c2c', lamp: '#fff0d0', sky: '#0a0618', moon: '#8cffd8', accent: '#5cf0c0', weather: 'shaft', walls: 'slab',
    floor: { stone: '2a2348 463c6c 5f548c 7a6eaa a89fd2', wood: '32203c 583c5c 785874 987890 c8a8b8', cloth: '30143c 50245a 6c3672 8a4e8a b880b0', tile: '4e4470 80749c a89cbc cac0d2 f2ecf0', metal: '1a1834 302e58 464676 606294 8c92c0', brass: '4c301c 8e6430 bc8e40 dcb45c fae49c', soil: '1e1630 382a4a 524064 6e5a7e 9884a4' },
    wall: { face: '3c2e54 7c6c94 b4a6be dcd2d8 fffaf0', trim: '50340c a4701c e4b040 ffe080 fffce4', cap: '1a1230 382c58 5c4e84 a898c4 f8ecf4', roof: '0a0618 120c26 1c1436 2a204a 443870' },
    prop: { wood: '241428 503050 805474 b48898 ecc8c0', metal: '14102a 36305c 686094 aca4cc f8f4ff', cloth: '1c0c34 44206c 7844a4 b480d8 ecd0ff', leaf: '0a2434 145054 28907c 70d8a8 e0ffd8', trim: '50340c a4701c e4b040 ffe080 fffce4', screen: '08302c 148068 3ce0a8 b0ffd8 f8fffc', white: '40345c 94869c d4c8cc f8f2ec ffffff' },
  }),
};
export const THEME_IDS = Object.keys(THEMES);
export const themeOf = (id) => THEMES[id] || THEMES.skyline;
