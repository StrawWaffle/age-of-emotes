// How each side of a battle looks (src/sim/card.ts Looks): the half of the page it stands
// on, its pen's ink, how its knocked-out emotes leave, and the mark its win leaves. All
// drawn in code on the battle canvas, in the same hand-drawn way as the rest.
import { DEFAULT_CARD, looksOf, type Looks } from '../sim/card';

export const DEFAULT_LOOKS: Looks = looksOf(DEFAULT_CARD);

const HAND = "'Patrick Hand', 'Comic Sans MS', cursive";

/** A pen's colour; black follows the page's own ink so it shows in the dark theme too. */
export function inkColor(ink: Looks['ink'], pageInk: string): string {
  switch (ink) {
    case 'blue': return '#2a5bd7';
    case 'red': return '#d9342b';
    case 'pencil': return '#7d7d78';
    case 'highlighter': return '#e3c21b';
    case 'gold': return '#c9971c';
    default: return pageInk;
  }
}

/** A small seeded random, so patterns stay put from frame to frame. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296;
}

/**
 * One side's half of the page, from x0 to x1, under everything else. Kept faint, so the
 * emotes and ink stay easy to read on it.
 */
export function drawArena(c: CanvasRenderingContext2D, arena: Looks['arena'], x0: number, x1: number, h: number, side: 0 | 1, dark: boolean, tm: number) {
  if (arena === 'page') return;
  const w = x1 - x0;
  c.save();
  c.beginPath();
  c.rect(x0, 0, w, h);
  c.clip();
  const r = rng(side * 977 + 13);
  switch (arena) {
    case 'graph': {
      c.strokeStyle = dark ? '#6f8fd055' : '#7a9ad655';
      c.lineWidth = 1;
      const step = 18;
      c.beginPath();
      for (let x = x0 - (x0 % step); x <= x1; x += step) { c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, h); }
      for (let y = 0; y <= h; y += step) { c.moveTo(x0, y + 0.5); c.lineTo(x1, y + 0.5); }
      c.stroke();
      c.strokeStyle = dark ? '#6f8fd088' : '#7a9ad688';
      c.beginPath();
      for (let x = x0 - (x0 % (step * 5)); x <= x1; x += step * 5) { c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, h); }
      for (let y = 0; y <= h; y += step * 5) { c.moveTo(x0, y + 0.5); c.lineTo(x1, y + 0.5); }
      c.stroke();
      break;
    }
    case 'napkin': {
      c.fillStyle = dark ? '#ffffff10' : '#ffffffb0';
      c.fillRect(x0, 0, w, h);
      // The pressed pattern of a paper napkin: small diamonds, and a border.
      c.strokeStyle = dark ? '#ffffff1c' : '#00000014';
      c.lineWidth = 1;
      const s = 14;
      c.beginPath();
      for (let x = x0 - (x0 % s); x <= x1 + s; x += s) {
        for (let y = 0; y <= h + s; y += s) { c.moveTo(x, y - 3); c.lineTo(x + 3, y); c.lineTo(x, y + 3); c.lineTo(x - 3, y); c.closePath(); }
      }
      c.stroke();
      c.lineWidth = 2;
      c.strokeRect(x0 + 10, 10, w - 20, h - 20);
      break;
    }
    case 'receipt': {
      // A long till receipt down the middle of the half, with a jagged torn foot.
      const rw = Math.min(w * 0.7, 260);
      const rx = x0 + (w - rw) / 2;
      c.fillStyle = dark ? '#ffffff12' : '#ffffffcc';
      c.beginPath();
      c.moveTo(rx, 0);
      c.lineTo(rx + rw, 0);
      const foot = h * 0.92;
      c.lineTo(rx + rw, foot);
      for (let x = rx + rw, k = 0; x >= rx; x -= 8, k++) c.lineTo(x, foot + (k % 2 ? 7 : 0));
      c.closePath();
      c.fill();
      c.fillStyle = dark ? '#ffffff22' : '#00000018';
      for (let y = 26; y < foot - 20; y += 16) {
        const lw = rw * (0.35 + r() * 0.4);
        c.fillRect(rx + 14, y, lw, 3);
        c.fillRect(rx + rw - 14 - rw * 0.15, y, rw * 0.15, 3);
      }
      break;
    }
    case 'whiteboard': {
      c.fillStyle = dark ? '#ffffff14' : '#ffffffd8';
      c.fillRect(x0 + 6, 6, w - 12, h - 12);
      c.strokeStyle = dark ? '#ffffff30' : '#9aa0a6';
      c.lineWidth = 4;
      c.strokeRect(x0 + 6, 6, w - 12, h - 12);
      // Half-wiped marker: a few grey smears.
      c.strokeStyle = dark ? '#ffffff12' : '#5b6b7a1c';
      c.lineCap = 'round';
      for (let k = 0; k < 5; k++) {
        c.lineWidth = 10 + r() * 14;
        const y = h * (0.12 + r() * 0.5);
        c.beginPath();
        c.moveTo(x0 + w * (0.1 + r() * 0.3), y);
        c.quadraticCurveTo(x0 + w * 0.5, y + (r() - 0.5) * 30, x0 + w * (0.6 + r() * 0.3), y + (r() - 0.5) * 20);
        c.stroke();
      }
      break;
    }
    case 'desk': {
      c.fillStyle = dark ? '#5a3d2340' : '#b9874f55';
      c.fillRect(x0, 0, w, h);
      // Wood grain: long wavy lines and the odd knot.
      c.strokeStyle = dark ? '#00000040' : '#6b442330';
      c.lineWidth = 1.5;
      for (let y = 8; y < h; y += 11 + r() * 8) {
        c.beginPath();
        const amp = 2 + r() * 4;
        const ph = r() * 6;
        for (let x = x0; x <= x1; x += 10) {
          const yy = y + Math.sin(x * 0.012 + ph) * amp;
          if (x === x0) c.moveTo(x, yy); else c.lineTo(x, yy);
        }
        c.stroke();
      }
      for (let k = 0; k < 2; k++) {
        c.beginPath();
        c.ellipse(x0 + w * (0.2 + r() * 0.6), h * (0.15 + r() * 0.5), 10 + r() * 8, 4 + r() * 3, 0, 0, Math.PI * 2);
        c.stroke();
      }
      break;
    }
    case 'chat': {
      // A chat window: a faint panel with chat lines (a coloured name, then words) drifting up.
      c.fillStyle = dark ? '#00000026' : '#1d222c0c';
      c.fillRect(x0, 0, w, h);
      const hues = ['#4a8fd9', '#d9534f', '#5cb85c', '#c58af9', '#e0a030', '#3fb8b0'];
      const lh = 24;
      const step = Math.floor((tm * 0.012) / lh);
      const drift = (tm * 0.012) % lh;
      for (let row = -1; row * lh < h + lh; row++) {
        const y = h - (row * lh + drift);
        const rr = rng((row + step) * 31 + side * 7 + 1);
        const nameW = 26 + rr() * 34;
        c.globalAlpha = dark ? 0.35 : 0.3;
        c.fillStyle = hues[Math.floor(rr() * hues.length)]!;
        c.fillRect(x0 + 14, y - 7, nameW, 5);
        c.globalAlpha = dark ? 0.16 : 0.12;
        c.fillStyle = dark ? '#ffffff' : '#1d222c';
        let x = x0 + 20 + nameW;
        const words = 2 + Math.floor(rr() * 4);
        for (let k = 0; k < words && x < x1 - 30; k++) {
          const ww = 14 + rr() * 34;
          c.fillRect(x, y - 7, Math.min(ww, x1 - 20 - x), 5);
          x += ww + 6;
        }
        c.globalAlpha = 1;
      }
      break;
    }
    case 'gold': {
      const g = c.createLinearGradient(x0, 0, x1, h);
      g.addColorStop(0, dark ? '#c9971c22' : '#f3dc8c66');
      g.addColorStop(0.5, dark ? '#e2b84f30' : '#f6e7a888');
      g.addColorStop(1, dark ? '#c9971c22' : '#e2b84f66');
      c.fillStyle = g;
      c.fillRect(x0, 0, w, h);
      // A slow glint crossing the leaf.
      const gx = x0 + ((tm * 0.05) % (w * 3)) - w;
      const gl = c.createLinearGradient(gx - 60, 0, gx + 60, h * 0.3);
      gl.addColorStop(0, '#ffffff00');
      gl.addColorStop(0.5, dark ? '#ffffff14' : '#ffffff55');
      gl.addColorStop(1, '#ffffff00');
      c.fillStyle = gl;
      c.fillRect(x0, 0, w, h);
      break;
    }
  }
  c.restore();
}

/** A knocked-out emote crumpled into a paper ball that rolls off its side. k: 0 to 1. */
export function crumpleBall(c: CanvasRenderingContext2D, x: number, y: number, size: number, k: number, side: 0 | 1, ink: string, paper: string) {
  const back = side === 0 ? -1 : 1;
  const shrink = Math.min(1, k * 3);
  const rr = size * (1 - 0.55 * shrink);
  const px = x + back * Math.max(0, k - 0.3) * size * 5;
  const py = y - rr - Math.sin(Math.min(1, k * 1.6) * Math.PI) * size * 0.6;
  c.save();
  c.globalAlpha = 1 - Math.max(0, (k - 0.75) / 0.25);
  c.translate(px, py);
  c.rotate(k * back * 9);
  c.fillStyle = paper;
  c.strokeStyle = ink;
  c.lineWidth = 2;
  c.beginPath();
  for (let j = 0; j < 11; j++) {
    const a = (j / 11) * Math.PI * 2;
    const rj = rr * (0.82 + ((j * 37) % 7) / 30);
    if (j === 0) c.moveTo(Math.cos(a) * rj, Math.sin(a) * rj); else c.lineTo(Math.cos(a) * rj, Math.sin(a) * rj);
  }
  c.closePath();
  c.fill();
  c.stroke();
  // Creases.
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(-rr * 0.5, -rr * 0.2); c.lineTo(rr * 0.1, rr * 0.1); c.lineTo(rr * 0.4, -rr * 0.4);
  c.moveTo(-rr * 0.2, rr * 0.5); c.lineTo(0, rr * 0.05);
  c.stroke();
  c.restore();
}

/** Eraser crumbs where an emote was rubbed out. age in ms. */
export function eraserCrumbs(c: CanvasRenderingContext2D, x: number, y: number, size: number, age: number, seed: number) {
  const r = rng(seed);
  c.save();
  c.globalAlpha = Math.max(0, 1 - age / 1400);
  c.fillStyle = '#d98b9a';
  for (let j = 0; j < 9; j++) {
    const a = r() * Math.PI;
    const v = 0.04 + r() * 0.06;
    const cx = x + (r() - 0.5) * size + Math.cos(a) * v * age * (r() < 0.5 ? -1 : 1);
    const cy = y - size * 0.3 + age * age * 0.00015 * (0.6 + r());
    c.fillRect(cx, cy, 3 + r() * 3, 2 + r() * 2);
  }
  c.restore();
}

/** A label left where an emote was: "<message deleted>" in chat grey, or a BANNED stamp. age in ms, life in ms. */
export function koLabel(c: CanvasRenderingContext2D, kind: 'deleted' | 'banned', x: number, y: number, size: number, age: number, life: number) {
  const a = age < life - 500 ? 1 : Math.max(0, (life - age) / 500);
  c.save();
  c.globalAlpha = a;
  c.translate(x, y - size * 0.6);
  if (kind === 'deleted') {
    c.font = `italic ${Math.round(size * 0.36)}px ${HAND}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#8a8a86';
    c.fillText('<message deleted>', 0, 0);
  } else {
    // Slammed down: big for a moment, then pressed flat.
    const s = age < 120 ? 1.6 - 0.6 * (age / 120) : 1;
    c.scale(s, s);
    c.rotate(-0.18);
    const fs = Math.round(size * 0.42);
    c.font = `900 ${fs}px ${HAND}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const tw = c.measureText('BANNED').width;
    c.strokeStyle = '#c8241c';
    c.lineWidth = Math.max(2.5, fs * 0.1);
    c.strokeRect(-tw / 2 - 8, -fs * 0.7, tw + 16, fs * 1.4);
    c.fillStyle = '#c8241c';
    c.fillText('BANNED', 0, 1);
  }
  c.restore();
}

/** The mark a win leaves by the banner, in the winner's style. age in ms; the stars are thrown elsewhere. */
export function winMark(c: CanvasRenderingContext2D, kind: Looks['win'], x: number, y: number, size: number, age: number, life: number, color: string) {
  if (kind === 'stars') return;
  const a = age < life - 600 ? 1 : Math.max(0, (life - age) / 600);
  c.save();
  c.globalAlpha = a;
  if (kind === 'confetti') {
    // Hole-punch dots raining down over the page.
    const r = rng(7);
    const colors = ['#f2c94c', '#6fcf97', '#eb5757', '#56ccf2', '#bb6bd9'];
    for (let j = 0; j < 46; j++) {
      const cx = x + (r() - 0.5) * size * 9 + Math.sin(age * 0.004 + j) * 8;
      const cy = y - size * 2 + age * (0.12 + r() * 0.12);
      c.fillStyle = colors[j % colors.length]!;
      c.beginPath();
      c.arc(cx, cy, 3 + r() * 2.5, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    return;
  }
  // Slapped on beside the banner: big for a moment, then pressed flat.
  const s = age < 140 ? 1.8 - 0.8 * (age / 140) : 1;
  c.translate(x, y);
  c.scale(s, s);
  if (kind === 'sticker') {
    c.rotate(-0.25);
    c.fillStyle = '#f2c230';
    c.strokeStyle = '#a77d0a';
    c.lineWidth = 2;
    c.beginPath();
    for (let j = 0; j < 10; j++) {
      const ang = -Math.PI / 2 + (j * Math.PI) / 5;
      const rr = j % 2 ? size * 0.42 : size;
      if (j === 0) c.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else c.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#ffffff88';
    c.beginPath();
    c.ellipse(-size * 0.2, -size * 0.25, size * 0.18, size * 0.08, -0.6, 0, Math.PI * 2);
    c.fill();
  } else if (kind === 'aplus') {
    c.rotate(-0.12);
    c.strokeStyle = '#d9342b';
    c.fillStyle = '#d9342b';
    c.lineWidth = Math.max(2.5, size * 0.09);
    c.beginPath();
    c.ellipse(0, 0, size * 1.05, size * 0.85, 0, 0, Math.PI * 2);
    c.stroke();
    c.font = `${Math.round(size * 1.05)}px ${HAND}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('A+', 0, 2);
  } else if (kind === 'stamp') {
    c.rotate(-0.2);
    const fs = Math.round(size * 0.55);
    c.font = `900 ${fs}px ${HAND}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const tw = c.measureText('APPROVED').width;
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = Math.max(2.5, fs * 0.1);
    c.strokeRect(-tw / 2 - 10, -fs * 0.75, tw + 20, fs * 1.5);
    c.fillText('APPROVED', 0, 1);
  } else if (kind === 'trophy') {
    // A gold cup with handles on a dark base, a glint sweeping over it.
    c.rotate(-0.08);
    c.lineWidth = 2;
    c.strokeStyle = '#7a5a08';
    c.fillStyle = '#e8b931';
    const w = size * 0.75;
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.ellipse(sx * w * 0.95, -size * 0.35, w * 0.35, size * 0.3, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(-w, -size * 0.75);
    c.lineTo(w, -size * 0.75);
    c.quadraticCurveTo(w * 0.9, size * 0.15, size * 0.12, size * 0.3);
    c.lineTo(size * 0.12, size * 0.55);
    c.lineTo(-size * 0.12, size * 0.55);
    c.lineTo(-size * 0.12, size * 0.3);
    c.quadraticCurveTo(-w * 0.9, size * 0.15, -w, -size * 0.75);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#3a2f22';
    c.fillRect(-w * 0.6, size * 0.55, w * 1.2, size * 0.28);
    c.fillStyle = '#ffffffaa';
    const gx = -w + ((age / 6) % (w * 3));
    c.beginPath();
    c.ellipse(gx, -size * 0.3, size * 0.08, size * 0.32, 0.3, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
