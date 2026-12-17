/**
 * Writes CREDITS.md: everything in the game that came from someone else, with destiny.gg's
 * credit for each emote picture (from src/client/sprites.generated.json, which
 * scripts/build-content.ts fills from the emote history). Runs with `npm run content`.
 * The in-game Credits window (src/client/credits.ts) says the same.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITEMS, VOD_ROSTER } from '../src/sim/vod-roster';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sprites = JSON.parse(readFileSync(join(root, 'src/client/sprites.generated.json'), 'utf8')) as Record<string, Record<string, { credit?: string }>>;
const LOOK = { 1: 'Normal', 2: 'Christmas', 3: 'Halloween', 4: 'Pride' } as Record<string, string>;
const names = [...VOD_ROSTER.map((d) => d.emote), ...ITEMS.map((i) => i.id)];
const rows = names.flatMap((n) => Object.entries(sprites[n] ?? {}).map(([t, s]) => `| ${n} | ${LOOK[t]} | ${s.credit ? s.credit.replace(/\|/g, '\\|') : '(none on destiny.gg)'} |`));
const credited = names.filter((n) => Object.values(sprites[n] ?? {}).some((s) => s.credit)).length;

writeFileSync(join(root, 'CREDITS.md'), `# Credits

Everything in Age of Emotes that came from someone else. The game shows the same in its
Credits window (menu) and each emote's credit in the compendium.

## Emote pictures

Every emote picture is destiny.gg's, made by its community, shown as destiny.gg shows it.
The credits below are destiny.gg's own (its right-click menu on an emote), copied per
picture from the emote history; that field can mean who drew it or who added it.
${credited} of the ${names.length} emotes and items have a credit there for at least one
picture. If you made one that isn't credited, say so (in the game's Feedback or an issue)
and it gets added.

| Emote | Picture | Credited on destiny.gg |
|---|---|---|
${rows.join('\n')}

## Music

AI-generated, made with Suno (public/audio/music/).

## Voice lines

AI-generated imitations of DGG voices (Destiny, PRSEK and cyver in VOD). None of them
recorded or wrote these lines. Lines and voices: content/voice-lines.md.

## Sound effects

Made in code as the game runs (src/client/audio.ts); no recordings.

## Fonts

- Patrick Hand by Patrick Wagesreiter, SIL Open Font License 1.1
- Rubik by Hubert and Fischer, SIL Open Font License 1.1
- Share Tech Mono by Carrois Apostrophe, SIL Open Font License 1.1

All three through Fontsource (npm).

## The game

Made by StrawWaffle for the DGG community; not affiliated with destiny.gg. The game's
shape borrows from Super Auto Pets.
`);
console.log(`CREDITS.md: ${rows.length} pictures, ${credited} of ${names.length} emotes and items credited`);
