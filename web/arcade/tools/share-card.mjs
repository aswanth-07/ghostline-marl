// Draws the picture that links to the game show, from the real game.
//   node share-card.mjs out.png [seed difficulty seconds]
// Needs a canvas for Node, like film.mjs.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { createCanvas } = createRequire(`${process.env.GHOSTLINE_CANVAS || join(process.cwd(), 'node_modules')}/`)('@napi-rs/canvas');
globalThis.document = { createElement: () => createCanvas(1, 1) };
await import('../src/heist/shell/mind.js');
const { App } = await import('../src/heist/shell/app.js'), { Store } = await import('../src/heist/shell/store.js');
const { Ui, INK } = await import('../src/heist/shell/ui.js'), { logo } = await import('../src/heist/shell/logo.js');

const [out, seed = '170', difficulty = '3', seconds = '16.6'] = process.argv.slice(2), W = 1200, H = 630, WIDE = 1680;
// Filmed wider than the picture and cut on the right, so the runner stands clear of the title.
const canvas = createCanvas(WIDE, H), ctx = canvas.getContext('2d'), app = new App({ store: new Store(null), seed: Number(seed) });
app.mission.difficulty = Number(difficulty);
const run = (s) => { for (let i = 0; i < s * 60; i++) app.frame(ctx, WIDE, H, { dt: 1 / 60, dpr: 1 }); };
run(2); app.press('watch'); run(Number(seconds));

// The same moment again, without the display.
app.renderer.draw(ctx, WIDE, H, app.run.shown, {});
const card = createCanvas(W, H), pen = card.getContext('2d'); pen.drawImage(canvas, 0, 0);
const ui = new Ui(); ui.still = true; ui.begin(pen, W, H, 2);
ui.scrim(0, 0, 420, ui.h, 'left', 0.96); ui.scrim(0, 0, 300, ui.h, 'left', 0.7);
logo(ui, 24, 92, 3, 0, true);
ui.text('Get in. Take it. Vanish.', 25, 138, { color: INK.white });
ui.dial(25, 172, 200, { value: 3, f: 0.4, label: 'Difficulty', text: '3.0' });
ui.end();
writeFileSync(out, card.toBuffer('image/png'));
