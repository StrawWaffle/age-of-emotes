/**
 * Sound: era music, effects and voice lines.
 *
 * - Nothing loads or plays before the first click or key press (browsers block audio
 *   before a user gesture anyway). A track asked for before that starts on the gesture.
 * - Music is one MP3 per era in public/audio/music/, fetched only when that era is
 *   reached and crossfaded in. Only the playing track and the next one are kept.
 * - Effects are made in code with Web Audio: no files to download.
 * - Voice lines play public/audio/voice/<id>.mp3 when that file exists and stay silent
 *   when it doesn't (lines are rendered one by one, after the owner approves them).
 * - Mute and the three volumes (music, effects, voice) are kept in localStorage.
 */

export type Track = 'menu' | 'ancient' | 'igor' | 'cyver' | 'prsek';
export const ERA_TRACKS: Track[] = ['ancient', 'igor', 'cyver', 'prsek'];

export type Sfx =
  | 'hit' | 'throw' | 'shot' | 'death' | 'turret' | 'baseHit' | 'train' | 'deny'
  | 'ageUp' | 'victory' | 'defeat' | 'taunt'
  // The shop and the heavier battle moments (VOD).
  | 'heavy' | 'buy' | 'slide' | 'roll' | 'sell' | 'coin' | 'merge' | 'levelUp' | 'pen'
  // An ability going off, and the toys on the shop page.
  | 'trigger' | 'penClick' | 'dice' | 'squeak' | 'staple' | 'clink';

/** Every effect, for the dev sound board (sfx.html). */
export const SFX_NAMES: Sfx[] = ['hit', 'heavy', 'throw', 'shot', 'death', 'buy', 'slide', 'roll', 'sell', 'coin', 'merge', 'levelUp', 'pen', 'trigger', 'penClick', 'dice', 'squeak', 'staple', 'clink', 'deny', 'train', 'baseHit', 'turret', 'taunt', 'ageUp', 'victory', 'defeat'];

type Settings = { muted: boolean; music: number; sfx: number; voice: number };
const KEY = 'aoe.audio';
const DEFAULTS: Settings = { muted: false, music: 0.5, sfx: 0.7, voice: 0.7 };
const FADE_S = 1.6;

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const v = JSON.parse(raw) as Partial<Settings>;
    const vol = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);
    const sfx = vol(v.sfx, DEFAULTS.sfx);
    // The voice used to follow the effects slider: a saved setting from then keeps its level.
    return { muted: v.muted === true, music: vol(v.music, DEFAULTS.music), sfx, voice: vol(v.voice, sfx) };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Least time between two plays of the same effect, so a big fight doesn't turn into noise. */
const GAP_MS: Partial<Record<Sfx, number>> = { hit: 45, throw: 60, shot: 50, death: 55, turret: 70, baseHit: 250, train: 60, deny: 200, heavy: 120, buy: 40, slide: 40, roll: 80, sell: 60, coin: 40, merge: 60, pen: 120 };

class AudioSystem {
  settings = load();
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  /** A small room: effects send a little here so they sit in a space instead of on top of the music. */
  private room!: GainNode;
  private voiceBus!: GainNode;
  private noise!: AudioBuffer;
  private wanted: Track | null = null;
  private next: Track | null = null;
  private playing: { track: Track; src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private buffers = new Map<Track, Promise<AudioBuffer | null>>();
  private lastSfx = new Map<Sfx, number>();
  private voices = new Map<string, Promise<AudioBuffer | null>>();
  private voiceBusyUntil = 0;
  private listeners = new Set<() => void>();
  /** Ducks the music under a sting or the slow-motion beat. */
  private duckUntil = 0;

  constructor() {
    const unlock = () => {
      this.start();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    // On a phone or as an installed app, sound stops while the game isn't on screen
    // (another app, the home screen, the screen off) and picks up where it was on return.
    // A desktop browser tab keeps playing, like any other page.
    const quietInBackground = () => matchMedia('(pointer: coarse), (display-mode: standalone)').matches;
    const away = () => { if (this.ctx && quietInBackground()) void this.ctx.suspend(); };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) away();
      else if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    });
    window.addEventListener('pagehide', away);
  }

  get started() { return this.ctx !== null; }

  /** Called on the first user gesture. */
  private start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.voiceBus = ctx.createGain();
    // A gentle limiter so stacked effects don't clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 8;
    this.sfxBus.connect(comp).connect(this.master);
    // The room is made, not loaded: half a second of decaying stereo noise as its echo.
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2);
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    this.room = ctx.createGain();
    this.room.gain.value = 0.16;
    this.room.connect(verb).connect(this.sfxBus);
    this.musicBus.connect(this.master);
    this.voiceBus.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applySettings();
    if (this.wanted) this.music(this.wanted);
  }

  // ---- settings ------------------------------------------------------------------

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  set(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* private mode: keep it for this visit */ }
    this.applySettings();
    for (const fn of this.listeners) fn();
  }

  toggleMute() { this.set({ muted: !this.settings.muted }); }

  private applySettings() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.settings;
    this.master.gain.setTargetAtTime(s.muted ? 0 : 1, t, 0.03);
    this.musicBus.gain.setTargetAtTime(s.music * s.music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfx * s.sfx, t, 0.03);
    this.voiceBus.gain.setTargetAtTime(Math.min(1, s.voice * s.voice * 1.3), t, 0.03);
  }

  // ---- music ---------------------------------------------------------------------

  private loadTrack(track: Track) {
    let p = this.buffers.get(track);
    if (!p) {
      p = this.fetchBuffer(`${import.meta.env.BASE_URL}audio/music/${track}.mp3`);
      this.buffers.set(track, p);
    }
    return p;
  }

  private async fetchBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const r = await fetch(url);
      if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('audio/')) return null;
      return await this.ctx.decodeAudioData(await r.arrayBuffer());
    } catch {
      return null;
    }
  }

  /** Switch to a track, crossfading from whatever plays. Same track again: nothing happens. */
  music(track: Track | null) {
    this.wanted = track;
    if (!this.ctx) return;
    if (this.playing?.track === track) return;
    if (!track) { this.fadeOut(); return; }
    void this.loadTrack(track).then((buf) => {
      if (!buf || !this.ctx || this.wanted !== track || this.playing?.track === track) return;
      this.fadeOut();
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE_S);
      src.connect(gain).connect(this.musicBus);
      src.start();
      this.playing = { track, src, gain };
      // Keep only what plays and the era after it in memory (decoded audio is big).
      for (const k of this.buffers.keys()) if (k !== track && k !== this.next) this.buffers.delete(k);
    });
  }

  /** Fetch the next era's track ahead of time, so the crossfade on age-up is instant. */
  prefetch(track: Track) {
    if (!this.ctx || this.next === track) return;
    this.next = track;
    void this.loadTrack(track);
  }

  private fadeOut() {
    const p = this.playing;
    if (!p || !this.ctx) return;
    const t = this.ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + FADE_S);
    p.src.stop(t + FADE_S + 0.05);
    this.playing = null;
  }

  /** Lower the music for a moment (stings, age-up). */
  duck(seconds: number, level = 0.3) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.musicBus.gain;
    const full = this.settings.music * this.settings.music;
    this.duckUntil = Math.max(this.duckUntil, t + seconds);
    g.cancelScheduledValues(t);
    g.setTargetAtTime(full * level, t, 0.05);
    g.setTargetAtTime(full, this.duckUntil, 0.4);
  }

  // ---- voice lines ---------------------------------------------------------------

  /**
   * Plays audio/voice/<id>.mp3 if it exists. One line at a time: a line asked for while
   * another plays is skipped unless `force`. Missing files are remembered, not re-fetched.
   */
  voice(id: string, force = false) {
    if (!this.ctx || this.settings.muted) return;
    if (!force && this.ctx.currentTime < this.voiceBusyUntil) return;
    let p = this.voices.get(id);
    if (!p) {
      p = this.fetchBuffer(`${import.meta.env.BASE_URL}audio/voice/${id}.mp3`);
      this.voices.set(id, p);
    }
    const asked = this.ctx.currentTime;
    void p.then((buf) => {
      if (!buf || !this.ctx || this.ctx.currentTime - asked > 1.5) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.voiceBus);
      src.start();
      this.voiceBusyUntil = this.ctx.currentTime + buf.duration + 0.4;
      this.duck(buf.duration, 0.55);
    });
  }

  /**
   * Plays voice clips one after another (`gap` seconds between), e.g. the battle intro's
   * team names: paths under audio/voice/ without .mp3. Missing clips are left out.
   * With `all`, nothing plays unless every clip is there. Resolves to how long it takes
   * in all (0 when muted or nothing plays).
   */
  async voiceSequence(ids: string[], gap = 0.25, all = false): Promise<number> {
    if (!this.ctx || this.settings.muted) return 0;
    const bufs = await Promise.all(ids.map((id) => {
      let p = this.voices.get(id);
      if (!p) { p = this.fetchBuffer(`${import.meta.env.BASE_URL}audio/voice/${id}.mp3`); this.voices.set(id, p); }
      return p;
    }));
    const ctx = this.ctx;
    if (!ctx || (all && bufs.some((b) => !b))) return 0;
    let at = ctx.currentTime + 0.05;
    const start = at;
    for (const buf of bufs) {
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.voiceBus);
      src.start(at);
      at += buf.duration + gap;
    }
    const total = at - start;
    if (total > gap) { this.voiceBusyUntil = at + 0.2; this.duck(total, 0.55); }
    return Math.max(0, total - gap);
  }

  // ---- effects -------------------------------------------------------------------

  /** `pan` from -1 (left of the screen) to 1 (right); `age` picks the era's flavour. */
  /**
   * Play an effect. The game says how big the moment is, and the recipe follows:
   * - `power` 0 to 1: how hard (a hit's damage). Deeper, longer, louder and more echo.
   * - `step` 0, 1, 2…: where in a run of them (a knockout streak, copies stacked, a level,
   *   gold paid). Each step higher.
   * - `age` the era (0 to 3): later eras ring brighter.
   * - `pan` -1 (left) to 1 (right): where on screen it happens.
   * - `old` plays the recipe from before the 17 Dec sound pass, for the dev sound board only.
   */
  sfx(name: Sfx, opts: { pan?: number; age?: number; old?: boolean; power?: number; step?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.sfx === 0) return;
    const now = performance.now();
    const gap = GAP_MS[name] ?? 0;
    if (gap && now - (this.lastSfx.get(name) ?? -1e9) < gap) return;
    this.lastSfx.set(name, now);
    const out = ctx.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, opts.pan ?? 0));
    out.connect(this.sfxBus);
    const p = Math.max(0, Math.min(1, opts.power ?? 0));
    const step = Math.max(0, opts.step ?? 0);
    // A bigger moment sends more to the room: it fills the space.
    if (!opts.old) { const send = ctx.createGain(); send.gain.value = 1 + 2.5 * p; out.connect(send).connect(this.room); }
    const t = ctx.currentTime + 0.005;
    const age = opts.age ?? 0;
    // A little pitch and level variety so repeats don't sound copied; each step a whole tone up.
    const vary = (0.92 + Math.random() * 0.16) * Math.pow(2, Math.min(step, 8) / 6);
    if (opts.old) {
      switch (name) {
        case 'hit': this.noiseHit(out, t, 0.08, 1800 + Math.random() * 900, 0.5); this.thump(out, t, 140, 60, 0.07, 0.5); return;
        case 'death': this.blip(out, t, 'square', 620, 150, 0.16, 0.16); this.noiseHit(out, t + 0.02, 0.12, 1100, 0.25); return;
        case 'throw': this.sweepNoise(out, t, 0.16, 900, 3200, 0.22); return;
        case 'heavy': case 'baseHit': this.thump(out, t, 70, 30, 0.3, 0.8); this.noiseHit(out, t, 0.2, 500, 0.3); return;
        case 'buy': case 'slide': case 'roll': case 'sell': case 'merge': case 'train': this.blip(out, t, 'triangle', 520, 780, 0.07, 0.18); return;
        default: break;
      }
    }
    switch (name) {
      // A blow: a sharp click, a body that drops in pitch, a short scuff of noise.
      // With power it drops lower, lasts longer and hits harder; later eras are brighter.
      case 'hit':
        this.click(out, t, 0.5 + 0.3 * p);
        this.thump(out, t, (190 - 70 * p) * vary, 62 - 22 * p, 0.09 + 0.14 * p, 0.55 + 0.3 * p);
        this.noiseHit(out, t, 0.07 + 0.06 * p, (1600 + 450 * age) * vary, 0.32);
        this.lowNoise(out, t + 0.01, 0.12 + 0.22 * p, 900 - 350 * p, 0.18 + 0.22 * p);
        if (p > 0.35) this.crunch(out, t, 0.06 + 0.1 * p, 0.12 + 0.3 * (p - 0.35));
        this.material(out, t, age, p, vary);
        break;
      // A heavy blow or a slam: the same, deeper and longer, with a sub drop and some grit.
      case 'heavy':
        this.click(out, t, 0.7);
        this.thump(out, t, 120 * vary, 34, 0.32 + 0.15 * p, 0.8 + 0.15 * p);
        this.thump(out, t, 62, 28, 0.42 + 0.2 * p, 0.45 + 0.25 * p);
        this.crunch(out, t, 0.14, 0.3 + 0.15 * p);
        this.lowNoise(out, t + 0.01, 0.38 + 0.2 * p, 420, 0.4);
        break;
      // A paper note slapped down.
      case 'buy':
        this.click(out, t, 0.35);
        this.lowNoise(out, t, 0.07, 1500 * vary, 0.38);
        this.thump(out, t, 240, 130, 0.05, 0.25);
        break;
      // A card slid along the paper.
      case 'slide': this.sweepNoise(out, t, 0.13, 1400 * vary, 700, 0.16); break;
      // A fresh shop: notes shuffled, three quick flicks.
      case 'roll':
        for (let k = 0; k < 3; k++) this.sweepNoise(out, t + k * 0.045, 0.06, 3800 * vary, 2200, 0.16 - k * 0.03);
        this.click(out, t + 0.15, 0.25);
        break;
      // Crumpled up: a handful of small crackles.
      case 'sell':
        for (let k = 0; k < 7; k++) this.noiseHit(out, t + k * 0.028 + Math.random() * 0.015, 0.025, 2200 + Math.random() * 2600, 0.22);
        break;
      // A coin: two bright metal tones with a quick ring-off.
      // One ring per gold paid (step + 1), climbing.
      case 'coin':
        for (let k = 0; k <= Math.min(step, 4); k++) {
          const up = Math.pow(2, (k * 2) / 12);
          this.bell(out, t + k * 0.07, 1975 * up, 0.16, 0.09);
          this.bell(out, t + k * 0.07 + 0.05, 2637 * up, 0.24, 0.07);
        }
        break;
      // Two the same become one: a pop that rises.
      case 'merge':
        this.click(out, t, 0.3);
        this.blip(out, t, 'sine', 320, 980, 0.09, 0.28);
        this.blip(out, t + 0.05, 'triangle', 660, 1320, 0.08, 0.12);
        break;
      // A level up: a short bright arpeggio.
      // Level 2 (step 0) climbs four notes; level 3 (step 1) climbs higher and rings a chord on top.
      case 'levelUp': {
        const notes = step >= 1 ? [784, 988, 1175, 1568, 1976, 2349] : [784, 988, 1175, 1568];
        notes.forEach((f, k) => this.bell(out, t + k * 0.06, f, 0.35, 0.07));
        if (step >= 1) for (const f of [1568, 1976, 2349]) this.bell(out, t + notes.length * 0.06, f, 0.9, 0.05);
        break;
      }
      // A pen stroke (a life crossed out, a tally mark).
      case 'pen': this.sweepNoise(out, t, 0.11, 5200, 3400, 0.12); break;
      // An ability goes off: a quick rising two-note chime, brighter with power.
      case 'trigger':
        this.blip(out, t, 'triangle', 880 * vary, 1320 * vary, 0.07, 0.1 + 0.06 * p);
        this.bell(out, t + 0.05, 1760 * vary, 0.18 + 0.1 * p, 0.05 + 0.04 * p);
        break;
      // The ballpoint on the shop page: click down, click up.
      case 'penClick': this.click(out, t, 0.35); this.click(out, t + 0.09, 0.22); break;
      // The die on the shop page tumbling to a stop: knocks closer together and softer.
      case 'dice':
        for (let k = 0, at = 0; k < 5; k++) {
          this.click(out, t + at, 0.4 * Math.pow(0.72, k));
          this.thump(out, t + at, 520 * vary, 300, 0.03, 0.12 * Math.pow(0.7, k));
          at += 0.11 * Math.pow(0.78, k);
        }
        break;
      // A whoosh: rising, then falling away.
      case 'throw':
        this.sweepNoise(out, t, 0.1, 700 * vary, 2600, 0.2);
        this.sweepNoise(out, t + 0.08, 0.12, 2600 * vary, 1200, 0.12);
        break;
      case 'shot': this.noiseHit(out, t, 0.05, 4200, 0.35); this.thump(out, t, 320, 90, 0.04, 0.3); break;
      // Knocked out: a falling squeak and a paper rip.
      case 'death':
        this.blip(out, t, 'square', 620 * vary, 150, 0.16, 0.12);
        this.sweepNoise(out, t + 0.02, 0.16, 3200, 900, 0.24);
        this.thump(out, t + 0.04, 160, 60, 0.12, 0.3);
        break;
      case 'turret': this.thump(out, t, 120 + age * 25, 40, 0.18, 0.7); this.noiseHit(out, t, 0.1, 900 + age * 500, 0.35); break;
      case 'baseHit': this.thump(out, t, 70, 30, 0.3, 0.8); this.noiseHit(out, t, 0.2, 500, 0.3); this.lowNoise(out, t, 0.3, 300, 0.25); break;
      case 'train': this.blip(out, t, 'triangle', 520, 780, 0.07, 0.18); break;
      case 'deny': this.blip(out, t, 'square', 180, 150, 0.12, 0.12); break;
      // Desk toys: a rubber duck squeezed (up and back down), a stapler snapping shut, a mug tapped.
      case 'squeak': this.blip(out, t, 'triangle', 1100 * vary, 1700 * vary, 0.09, 0.2); this.blip(out, t + 0.09, 'triangle', 1600 * vary, 950 * vary, 0.12, 0.17); break;
      case 'staple': this.click(out, t, 0.5); this.thump(out, t + 0.01, 260, 120, 0.05, 0.25); this.click(out, t + 0.05, 0.25); break;
      case 'clink': this.blip(out, t, 'sine', 2350 * vary, 2300 * vary, 0.35, 0.1); this.blip(out, t, 'sine', 3900 * vary, 3850 * vary, 0.2, 0.04); break;
      case 'taunt': this.blip(out, t, 'sine', 700, 1100, 0.08, 0.25); this.blip(out, t + 0.07, 'sine', 900, 1500, 0.08, 0.2); break;
      case 'ageUp': this.fanfare(out, t, age); break;
      case 'victory': this.duck(4.5, 0.15); this.victory(out, t); break;
      case 'defeat': this.duck(4.5, 0.15); this.defeat(out, t); break;
    }
  }

  /** The era's special, each with its own sound. */
  special(age: number, pan = 0) {
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.sfx === 0) return;
    const out = ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.sfxBus);
    const t = ctx.currentTime + 0.01;
    switch (age) {
      case 0: { // AngelThump: a bright choir-like chord from above, then thuds.
        for (const [i, f] of [523.25, 659.25, 783.99, 1046.5].entries()) this.pad(out, t + i * 0.06, f, 1.6, 0.09, 'sine', 6);
        this.sweepNoise(out, t, 1.2, 6000, 1500, 0.08);
        for (let k = 0; k < 3; k++) this.thump(out, t + 0.75 + k * 0.5, 90, 35, 0.3, 0.6);
        break;
      }
      case 1: { // MALARKEY: a brassy honk stab and a rumbling stampede.
        for (const f of [174.6, 220, 261.6]) this.pad(out, t, f, 0.45, 0.16, 'sawtooth', 0, 1400);
        for (const f of [196, 246.9, 293.7]) this.pad(out, t + 0.5, f, 0.6, 0.16, 'sawtooth', 0, 1600);
        for (let k = 0; k < 10; k++) this.thump(out, t + 0.3 + k * 0.12, 110 - k * 3, 40, 0.12, 0.35);
        break;
      }
      case 2: { // RIPBOZO: a funeral bell toll, organ chord and a low boom.
        for (let k = 0; k < 3; k++) this.bell(out, t + k * 0.55, 196, 1.4, 0.25);
        for (const f of [130.8, 155.6, 196]) this.pad(out, t + 0.1, f, 2.0, 0.07, 'triangle', 0, 900);
        this.thump(out, t + 1.6, 60, 25, 0.6, 0.9);
        break;
      }
      default: { // ALARMA: a siren wail and a bass drop.
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        const g = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2600;
        for (let k = 0; k < 4; k++) {
          o.frequency.setValueAtTime(620, t + k * 0.42);
          o.frequency.linearRampToValueAtTime(1050, t + k * 0.42 + 0.21);
          o.frequency.linearRampToValueAtTime(620, t + k * 0.42 + 0.42);
        }
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.13, t + 0.05);
        g.gain.setValueAtTime(0.13, t + 1.6);
        g.gain.linearRampToValueAtTime(0, t + 1.75);
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.8);
        this.thump(out, t + 1.7, 160, 28, 0.9, 1);
        this.noiseHit(out, t + 1.7, 0.4, 700, 0.4);
        break;
      }
    }
  }

  // ---- synth parts ---------------------------------------------------------------

  private env(g: GainNode, t: number, peak: number, attack: number, dur: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  private noiseHit(out: AudioNode, t: number, dur: number, freq: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.004, dur);
    src.connect(bp).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private sweepNoise(out: AudioNode, t: number, dur: number, from: number, to: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    this.env(g, t, peak, dur * 0.4, dur);
    src.connect(bp).connect(g).connect(out);
    src.start(t, Math.random() * 0.3, dur + 0.05);
  }

  /**
   * What a hit is made of, by era, layered on top of it: Ancient wood and stone (a dull
   * knock), Igor metal (a short clank), cyver digital (a crunchy square blip), PRSEK
   * electric (a falling zap with a shimmer). Louder with power.
   */
  private material(out: AudioNode, t: number, age: number, p: number, vary: number) {
    const lvl = 0.6 + 0.5 * p;
    switch (Math.max(0, Math.min(3, age))) {
      case 0:
        this.resonance(out, t, 330 * vary, 9, 0.11 + 0.08 * p, 0.55 * lvl);
        this.resonance(out, t, 720 * vary, 7, 0.06, 0.25 * lvl);
        break;
      case 1:
        for (const [ratio, amp] of [[1, 1], [2.32, 0.6], [3.91, 0.4], [5.2, 0.25]] as const) {
          this.blip(out, t, 'sine', 860 * ratio * vary, 820 * ratio * vary, 0.18 + 0.15 * p, 0.07 * amp * lvl);
        }
        break;
      case 2:
        this.blip(out, t, 'square', 1300 * vary, 260, 0.06 + 0.04 * p, 0.09 * lvl);
        this.crushed(out, t, 0.08 + 0.06 * p, 0.22 * lvl);
        break;
      default:
        this.blip(out, t, 'sawtooth', 2600 * vary, 160, 0.08 + 0.06 * p, 0.08 * lvl);
        this.blip(out, t + 0.01, 'sine', 3400 * vary, 5200, 0.12, 0.04 * lvl);
        break;
    }
  }

  /** Noise rung through a narrow band: a knock on wood or stone at `freq`. */
  private resonance(out: AudioNode, t: number, freq: number, q: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, peak * q * 0.6, 0.002, dur);
    src.connect(bp).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** Noise cut down to a few loudness steps: an old digital crunch. */
  private crushed(out: AudioNode, t: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.25;
    const shape = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.round(((i / 255) * 2 - 1) * 3) / 3;
    shape.curve = curve;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.002, dur);
    src.connect(shape).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** The first few milliseconds of an impact: a bright tick that makes it feel sharp. */
  private click(out: AudioNode, t: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
    src.connect(hp).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, 0.03);
  }

  /** A dull rumble of noise under a hit: lowpassed, decaying. */
  private lowNoise(out: AudioNode, t: number, dur: number, freq: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(freq, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.3), t + dur);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.003, dur);
    src.connect(lp).connect(g).connect(out);
    src.start(t, Math.random() * 0.4, dur + 0.05);
  }

  /** Grit for a heavy blow: a short burst of noise driven into a soft clip. */
  private crunch(out: AudioNode, t: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 700;
    bp.Q.value = 0.7;
    const shape = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 255) * 2 - 1; curve[i] = Math.tanh(x * 4); }
    shape.curve = curve;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.002, dur);
    src.connect(bp).connect(shape).connect(g).connect(out);
    src.start(t, Math.random() * 0.4, dur + 0.05);
  }

  private thump(out: AudioNode, t: number, from: number, to: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.005, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private blip(out: AudioNode, t: number, type: OscillatorType, from: number, to: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    this.env(g, t, peak, 0.005, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** A held note: `vibrato` in Hz depth, optional lowpass for brass-like saws. */
  private pad(out: AudioNode, t: number, freq: number, dur: number, peak: number, type: OscillatorType, vibrato = 0, lowpass = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    let node: AudioNode = o;
    if (vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
    }
    if (lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(lowpass * 0.4, t);
      lp.frequency.linearRampToValueAtTime(lowpass, t + 0.06);
      node.connect(lp);
      node = lp;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.04);
    g.gain.setValueAtTime(peak, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private bell(out: AudioNode, t: number, freq: number, dur: number, peak: number) {
    for (const [ratio, amp] of [[1, 1], [2.76, 0.5], [5.4, 0.25], [0.5, 0.6]] as const) {
      const ctx = this.ctx!;
      const o = ctx.createOscillator();
      o.frequency.value = freq * ratio;
      const g = ctx.createGain();
      this.env(g, t, peak * amp, 0.003, dur / ratio ** 0.3);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  /** The age-up fanfare: a rising brass arpeggio into a held chord, brighter each era. */
  private fanfare(out: AudioNode, t: number, age: number) {
    this.duck(2.6, 0.2);
    const root = [261.63, 293.66, 329.63, 349.23][Math.min(3, age)]!;
    const steps = [1, 1.25, 1.5, 2];
    steps.forEach((r, i) => this.pad(out, t + i * 0.11, root * r, 0.2, 0.14, 'sawtooth', 0, 2400));
    for (const r of [1, 1.25, 1.5, 2]) this.pad(out, t + 0.46, root * r, 1.3, 0.1, 'sawtooth', 4, 2000 + age * 600);
    this.thump(out, t + 0.46, 110, 45, 0.5, 0.8);
    this.sweepNoise(out, t + 0.46, 1.2, 8000, 3000, 0.12);
  }

  private victory(out: AudioNode, t: number) {
    const notes = [[523.25, 0], [659.25, 0.14], [783.99, 0.28], [1046.5, 0.42]] as const;
    for (const [f, d] of notes) this.pad(out, t + d, f, 0.16, 0.13, 'square', 0, 3000);
    for (const f of [523.25, 659.25, 783.99, 1046.5]) this.pad(out, t + 0.62, f, 1.8, 0.09, 'sawtooth', 5, 2600);
    this.thump(out, t + 0.62, 120, 40, 0.6, 0.8);
    this.sweepNoise(out, t + 0.62, 1.6, 9000, 3000, 0.1);
  }

  /** The sad trombone: three falling notes and a long wobbling last one. */
  private defeat(out: AudioNode, t: number) {
    const notes = [[293.66, 0, 0.42], [277.18, 0.45, 0.42], [261.63, 0.9, 0.42], [246.94, 1.35, 1.5]] as const;
    for (const [f, d, len] of notes) this.pad(out, t + d, f, len, 0.16, 'sawtooth', d > 1 ? 9 : 2, 1100);
  }
}

export const audio = new AudioSystem();

/** The age a track belongs to. */
export function eraTrack(age: number): Track { return ERA_TRACKS[Math.max(0, Math.min(ERA_TRACKS.length - 1, age))]!; }

/**
 * Mute button and the volume sliders (music, effects, voice), for the menu and the top bars. Returns the
 * element; it keeps itself in step with the settings. M toggles mute anywhere.
 */
export function audioControls(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'audio-controls';
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.title = 'Sound on or off (M)';
  const slider = (label: string, key: 'music' | 'sfx' | 'voice') => {
    const l = document.createElement('label');
    l.className = 'vol';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    input.setAttribute('aria-label', `${label} volume`);
    input.addEventListener('input', () => audio.set({ [key]: Number(input.value) / 100, muted: false }));
    l.append(label, input);
    return { l, input };
  };
  const m = slider('Music', 'music');
  const s = slider('Effects', 'sfx');
  const v = slider('Voice', 'voice');
  const sync = () => {
    const st = audio.settings;
    mute.textContent = st.muted ? 'Sound off' : 'Sound on';
    mute.setAttribute('aria-pressed', String(!st.muted));
    m.input.value = String(Math.round(st.music * 100));
    s.input.value = String(Math.round(st.sfx * 100));
    v.input.value = String(Math.round(st.voice * 100));
  };
  mute.addEventListener('click', () => audio.toggleMute());
  audio.onChange(sync);
  sync();
  wrap.append(mute, m.l, s.l, v.l);
  return wrap;
}

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement)) audio.toggleMute();
});
