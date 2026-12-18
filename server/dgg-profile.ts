// Reads a public destiny.gg profile (destiny.gg/u/<name>) for the opponent card,
// the way dgg-awards does (src/server/dgg-profile.ts there). There's no API, so
// the page is parsed by its id-card__* class names; if destiny.gg changes the card,
// fields come back null instead of anything breaking.
//
// Only what the card shows is kept: name, sub tier, team, member since, bio and the
// signature's stroke paths. Nationality, gender and age are on the page too and are
// not read. The profile photo isn't passed on either: the card shows the player's
// team emote, so the browser never asks destiny.gg's CDN for anything.
import type { VodProfile } from '../src/sim/vod';

export const DGG_NAME = /^[A-Za-z0-9_]{1,30}$/;
export const profileUrl = (name: string) => `https://www.destiny.gg/u/${encodeURIComponent(name)}`;

/** Fetch and parse a profile. null when there's no such user. */
export async function fetchDggProfile(name: string): Promise<VodProfile | null> {
  if (!DGG_NAME.test(name)) return null;
  const url = profileUrl(name);
  const res = await fetch(url, { headers: { 'User-Agent': 'age-of-emotes' }, signal: AbortSignal.timeout(5000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`destiny.gg answered ${res.status} for ${url}`);
  return parseDggProfile(await res.text(), url);
}

const cache = new Map<string, { at: number; profile: Promise<VodProfile | null> }>();
const CACHE_MS = 6 * 3600 * 1000;
/** A failed fetch is remembered too, for less time, so a destiny.gg outage isn't asked about every match. */
const FAILED_MS = 10 * 60 * 1000;

/** `fetchDggProfile`, kept six hours per name so destiny.gg is asked once per player, not per match. */
export function cachedDggProfile(name: string): Promise<VodProfile | null> {
  const key = name.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.profile;
  const profile = fetchDggProfile(name);
  cache.set(key, { at: Date.now(), profile });
  profile.catch(() => cache.set(key, { at: Date.now() - CACHE_MS + FAILED_MS, profile }));
  return profile;
}

/** The text inside the first element with this class, tags stripped. */
function textOf(html: string, cls: string): string | null {
  const open = new RegExp(`<([a-z0-9]+)\\b[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'i').exec(html);
  if (!open) return null;
  const tag = open[1]!;
  // Same-name tags nested inside are counted so the right closing tag ends it.
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = open.index + open[0].length;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      const v = decodeEntities(html.slice(open.index + open[0].length, m.index).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
      return v || null;
    }
  }
  return null;
}

function decodeEntities(s: string) {
  return s
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Parse the profile page HTML. Exported for tests. */
export function parseDggProfile(html: string, url: string): VodProfile | null {
  const name = textOf(html, 'id-card__name');
  if (!name || !DGG_NAME.test(name)) return null; // not a profile page (or the layout changed)
  const tierBadge = /class="[^"]*\bid-card__tier\b[^"]*"[^>]*>([\s\S]*?)<\/span>\s*<\/span>/.exec(html)?.[0] ?? '';
  const teamBadge = /class="[^"]*\bid-card__team\b[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[0] ?? '';
  const tier = textOf(tierBadge, 'badge__text')?.replace(/\s*Subscriber$/i, '') ?? null;
  const team = textOf(teamBadge, 'badge__text');
  return {
    name,
    url,
    photo: /pepe/i.test(team ?? '') ? 'PEPE' : /yee/i.test(team ?? '') ? 'YEE' : 'Chatting',
    tier,
    team,
    since: textOf(html, 'id-card__since')?.replace(/^Member since\s*/i, '') ?? null,
    bio: textOf(html, 'id-card__bio-text'),
    signature: readSignature(html),
    cpu: false,
  };
}

/**
 * The signature is SVG from another site, and SVG can carry scripts, so none of it is
 * passed on as markup: only the viewBox numbers and path data checked to be plain path
 * commands. The client builds its own SVG from those.
 */
export function readSignature(html: string): VodProfile['signature'] {
  const svg = /<svg[^>]*class="id-card__signature-image"[^>]*>([\s\S]*?)<\/svg>/.exec(html);
  if (!svg) return null;
  const viewBox = /viewBox="(\d+(?:\.\d+)? \d+(?:\.\d+)? \d+(?:\.\d+)? \d+(?:\.\d+)?)"/.exec(svg[0])?.[1];
  const paths = [...svg[1]!.matchAll(/<path\b[^>]*\bd="([^"]*)"/g)]
    .map((m) => m[1]!)
    .filter((d) => /^[MLHVCSQTAZmlhvcsqtaz0-9 .,eE-]+$/.test(d));
  if (!viewBox || paths.length === 0) return null;
  return { viewBox, paths };
}
