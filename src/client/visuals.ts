/**
 * How emotes look in the game, apart from the rules: which animate all the time and
 * which only when they attack, and what each shooter throws. Purely cosmetic: the sim
 * and server never read this.
 */

export type Team = 'PEPE' | 'YEE';

/**
 * 'attack': the animation strip plays once per attack, frame 0 otherwise (default).
 * 'loop': plays all the time (idle wobble emotes, specials).
 */
export const ANIM: Record<string, 'attack' | 'loop'> = {
  glorp: 'loop',
  AngelThump: 'loop',
  MALARKEY: 'loop',
  ALARMA: 'loop',
};

/**
 * Frames to loop while walking (end exclusive), for strips that do more than one
 * thing. Attacks still play the whole strip. FISHIES walks right for frames 0-4,
 * then turns and walks left (owner's note in content/facing-notes.json).
 */
export const WALK_FRAMES: Record<string, [number, number]> = {
  FISHIES: [0, 5],
};

/** What a shot looks like. `team` throws the shooter's side emote (PEPE or YEE). */
export type ShotLook =
  | { kind: 'throw'; emote: string | 'team'; size: number; spin: boolean }
  | { kind: 'bullet'; color: string }
  | { kind: 'beam'; color: string };

export const SHOTS: Record<string, ShotLook> = {
  // Ranged units.
  Klappa: { kind: 'throw', emote: 'team', size: 22, spin: true },       // the PEPE vs YEE war
  DCOLON: { kind: 'throw', emote: 'Cabge', size: 22, spin: true },
  monkaGun: { kind: 'bullet', color: '#f2d36b' },
  BLICKY: { kind: 'bullet', color: '#f2d36b' },
  GameOfThrows: { kind: 'throw', emote: 'team', size: 22, spin: true },
  Abathur: { kind: 'beam', color: '#9bd24a' },                          // zerg spit
  RapThis: { kind: 'bullet', color: '#f0d36b' },
  RaveDoge: { kind: 'beam', color: '#ff5fd2' },                         // rave laser
  CINEMA: { kind: 'beam', color: '#fff3c0' },                           // the projector
  FISHIES: { kind: 'throw', emote: 'FISHIES', size: 18, spin: true },
  GLIZZY: { kind: 'throw', emote: 'GLIZZY', size: 20, spin: true },
  Skip: { kind: 'bullet', color: '#7fc8f8' },
  // Turrets.
  OverRustle: { kind: 'throw', emote: 'NoTears', size: 24, spin: false }, // BasedGod OverRustle NoTears
  COPIUM: { kind: 'throw', emote: 'Sippy', size: 22, spin: true },
  Stare: { kind: 'beam', color: '#e8e8e8' },
  glorp: { kind: 'beam', color: '#7bd66b' },
};

/** Pictures the game needs beyond the roster. The content script reads this list. */
export const EXTRA_EMOTES = ['PEPE', 'YEE', 'Cabge', 'NoTears', 'Sippy', 'PepeLaugh', 'DuckerZ', 'NOTMYTEMPO', 'Hmm'];

/** Numbered taunts (T then 1–8), as in content/voice-lines.md. Taunt n plays voice `taunt-<n>` if rendered. */
export const TAUNTS: { emote: string; text: string }[] = [
  { emote: 'Klappa', text: 'Yeah?' },
  { emote: 'PepeLaugh', text: "You could've played that better." },
  { emote: 'DuckerZ', text: 'Cringe.' },
  { emote: 'GIGACHAD', text: 'GG go next.' },
  { emote: 'NOTMYTEMPO', text: 'Wow. Wow. Okay.' },
  { emote: 'Hmm', text: 'That was a bold strategy.' },
  { emote: 'COPIUM', text: 'Copium levels critical.' },
  { emote: 'JARVIS', text: 'Sir, I believe they are losing.' },
];

/**
 * Emotes the stream chat reacts with (src/client/stream.ts). Not preloaded: a chat
 * line loads its picture when it first shows. The content script reads this list too.
 */
export const CHAT_EMOTES = ['OMEGALUL', 'Pog', 'POGGERS', 'WEEWOO', 'monkaS', 'PepeHands', 'FeelsStrongMan', 'Clap', 'NODDERS', 'LULW', 'OOOO', 'Shrugstiny'];
