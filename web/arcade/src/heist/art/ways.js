// What each kind of way out is made of, and what waits outside. Apart from the
// pictures (rides.js), because the sound needs to know it too.
export const WAYS = {
  front: { leaf: 'swing', ride: 'car' }, 'side-street': { leaf: 'swing', ride: 'bike' }, 'garden-gate': { leaf: 'swing', ride: 'bike' }, 'window-line': { leaf: 'glass', ride: 'glider' },
  'fire-escape': { leaf: 'swing', ride: 'zip' }, 'loading-dock': { leaf: 'roll', ride: 'truck' }, airlock: { leaf: 'lock', ride: 'pod' }, 'ice-tunnel': { leaf: 'lock', ride: 'sled' }, roof: { leaf: 'swing', ride: 'drone' },
};
export const wayOf = (kind) => WAYS[kind] || WAYS.front;
