// Renders the voice lines in content/voice-lines.md through VoiceWorkshop's queue into
// public/audio/voice/<id>.mp3 (mono, 64 kbps, silence trimmed, loudness evened out).
// Lines whose MP3 already exists are skipped. The raw takes stay in .cache/voice/.
//
//   node scripts/render-voice.mjs              render every line not rendered yet
//   node scripts/render-voice.mjs start-1,win-2 [--force]   just these ids (--force re-renders)
//   node scripts/render-voice.mjs --seed 7     another take (default seed 5)
//   node scripts/render-voice.mjs --reencode   rebuild the MP3s from the cached takes
//   node scripts/render-voice.mjs --dry        list what would be rendered
//   node scripts/render-voice.mjs --teams [team-0-3,...]   the team-name callouts instead: one
//     per pair of words in src/sim/run-names.ts, into public/audio/voice/team/<a>-<b>.mp3
//
// The API host and token are not in this repo. Host: $VOICEWORKSHOP_URL or
// ~/.secrets/age-of-emotes/voiceworkshop_host. Token: $VOICEWORKSHOP_TOKEN_FILE, else
// ~/.secrets/age-of-emotes/voiceworkshop_token, else ~/.secrets/emotegate/voiceworkshop_token.
// Needs ffmpeg on PATH.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const linesFile = join(root, "content", "voice-lines.md");
const outDir = join(root, "public", "audio", "voice");
const cacheDir = join(root, ".cache", "voice");
const secrets = join(homedir(), ".secrets");
const ORIGIN = "age-of-emotes";
// The announcer table has no voice column. Also sent as the job's base voice: the [alias] tag in the
// text picks the speaker, which is how a built-in voice like aiden gets through a clone job.
const DEFAULT_VOICE = "destiny";

const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : undefined;
};
const flag = (n) => args.includes(`--${n}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function firstFile(...paths) {
  const p = paths.find((x) => x && existsSync(x));
  if (!p) throw new Error(`none of these exist: ${paths.filter(Boolean).join(", ")}`);
  return readFileSync(p, "utf8").trim();
}
const host = () => (process.env.VOICEWORKSHOP_URL ?? firstFile(join(secrets, "age-of-emotes", "voiceworkshop_host"))).replace(/\/$/, "");
let tokenValue;
const token = () =>
  (tokenValue ??= firstFile(
    process.env.VOICEWORKSHOP_TOKEN_FILE,
    join(secrets, "age-of-emotes", "voiceworkshop_token"),
    join(secrets, "emotegate", "voiceworkshop_token"),
  ));

async function api(path, init = {}) {
  const json = typeof init.body === "string";
  const headers = { Authorization: `Bearer ${token()}`, ...(json ? { "content-type": "application/json" } : {}) };
  const res = await fetch(host() + path, { ...init, headers });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res;
}

/** Every table row in voice-lines.md that has an id and a line; voice from the row or the default. */
function readLines() {
  const out = [];
  let cols = null;
  for (const raw of readFileSync(linesFile, "utf8").split(/\r?\n/)) {
    const row = raw.trim();
    if (!row.startsWith("|")) { cols = null; continue; }
    const cells = row.slice(1, row.endsWith("|") ? -1 : undefined).split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!cols) { cols = cells.map((c) => c.toLowerCase()); continue; }
    const get = (name) => cells[cols.indexOf(name)];
    const id = get("id"), text = get("line");
    if (!id || !text || cols.indexOf("id") < 0) continue;
    out.push({ id, voice: get("voice") || DEFAULT_VOICE, text });
  }
  return out;
}

/** Queues a render, waits for it, downloads the WAV and removes the take from the server's history. */
async function render(body, label) {
  const started = Date.now();
  const job = await (await api("/api/queue", { method: "POST", body: JSON.stringify(body) })).json();
  let retries = 0, blips = 0;
  for (;;) {
    await sleep(1500);
    let q;
    try {
      q = await (await api("/api/queue")).json();
      blips = 0;
    } catch (e) {
      if (++blips > 200) throw e;
      continue;
    }
    const mine = q.find((j) => j.id === job.id);
    if (!mine) break;
    if (mine.status === "failed") {
      if (retries++ < 2) {
        console.warn(`  ${label}: failed (${mine.error}); retry ${retries}`);
        await api(`/api/queue/${job.id}/retry`, { method: "POST" });
        continue;
      }
      await api(`/api/queue/${job.id}`, { method: "DELETE" }).catch(() => {});
      throw new Error(`job ${job.id} failed: ${mine.error}`);
    }
  }
  const take = await (await api(`/api/history/${job.id}`)).json();
  const file = take.file ?? take.filename;
  if (!file) throw new Error(`no audio in the finished take: ${JSON.stringify(take).slice(0, 300)}`);
  const audio = Buffer.from(await (await api(`/api/audio/generated/${encodeURIComponent(file)}`)).arrayBuffer());
  await api(`/api/history/${job.id}`, { method: "DELETE" });
  return { audio, seed: take.seed ?? job.seed, warnings: take.warnings ?? [], renderSeconds: (Date.now() - started) / 1000 };
}

const TRIM =
  "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.04," +
  "areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,areverse";
const TARGET = "I=-16:TP=-1.5:LRA=11"; // only measured with; see toMp3

/** Loudness of the trimmed take (first loudnorm pass; ffmpeg prints it on stderr). A take
 * shorter than loudnorm's 400 ms window measures -inf, so it is measured looped instead. */
function measure(wav, loops = 0) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...(loops ? ["-stream_loop", String(loops)] : []), "-i", wav,
    "-af", `${TRIM},loudnorm=${TARGET}:print_format=json`, "-f", "null", "-"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg failed on ${wav}: ${String(r.stderr).slice(-500)}`);
  const m = r.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!m) throw new Error(`no loudnorm measurement for ${wav}`);
  const out = JSON.parse(m[0]);
  if (!Number.isFinite(Number(out.input_i)) || !Number.isFinite(Number(out.target_offset))) {
    if (loops) throw new Error(`could not measure the loudness of ${wav}`);
    return measure(wav, 5);
  }
  return out;
}

/** Trim, then a plain gain to -16 LUFS with a limiter at -1.5 dBTP, mono 64 kbps MP3.
 * (loudnorm's own second pass drops to its dynamic mode on these short, peaky takes and
 * lands them anywhere from -16 to -24 LUFS.) */
function toMp3(wav, mp3) {
  const gain = -16 - Number(measure(wav).input_i);
  const af = `${TRIM},volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=false:attack=1:release=50`;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-af", af, "-ac", "1", "-ar", "44100", "-b:a", "64k", mp3]);
}

/** Every team name the run-name lists make, as a line for the announcer. */
function teamLines() {
  const src = readFileSync(join(root, "src", "sim", "run-names.ts"), "utf8");
  const list = (name) => [...new RegExp(`${name} = \\[([^\\]]*)\\]`).exec(src)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const first = list("RUN_FIRST"), second = list("RUN_SECOND");
  const out = [];
  first.forEach((a, i) => second.forEach((b, j) => out.push({ id: `team-${i}-${j}`, file: join("team", `${i}-${j}.mp3`), voice: DEFAULT_VOICE, text: `${a} ${b}!` })));
  return out;
}
const outFile = (l) => join(outDir, l.file ?? `${l.id}.mp3`);

async function main() {
  const all = flag("teams") ? teamLines() : readLines();
  const ids = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--seed"));
  const wanted = ids ? ids.split(",") : null;
  const unknown = (wanted ?? []).filter((id) => !all.some((l) => l.id === id));
  if (unknown.length) throw new Error(`no line with id ${unknown.join(", ")}`);
  const chosen = all.filter((l) => !wanted || wanted.includes(l.id));
  mkdirSync(join(outDir, "team"), { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  if (flag("reencode")) {
    for (const l of chosen) {
      const wav = join(cacheDir, `${l.id}.wav`);
      if (!existsSync(wav)) { console.log(`${l.id}: no cached take`); continue; }
      toMp3(wav, outFile(l));
      console.log(`${l.id}: re-encoded`);
    }
    return;
  }

  const todo = chosen.filter((l) => flag("force") || !existsSync(outFile(l)));
  console.log(`${all.length} lines in voice-lines.md; ${todo.length} to render`);
  if (flag("dry")) {
    for (const l of todo) console.log(`  ${l.id} [${l.voice}] ${l.text}`);
    return;
  }
  const seed = Number(opt("seed") ?? 5);
  const failed = [];
  for (const l of todo) {
    try {
      const take = await render({ text: `[${l.voice}] ${l.text}`, mode: "clone", voice: DEFAULT_VOICE, segmentation: "block", origin: ORIGIN, seed }, l.id);
      const wav = join(cacheDir, `${l.id}.wav`);
      writeFileSync(wav, take.audio);
      writeFileSync(join(cacheDir, `${l.id}.json`), JSON.stringify({ ...l, seed: take.seed, warnings: take.warnings }, null, 1));
      toMp3(wav, outFile(l));
      console.log(`${l.id} [${l.voice}]: done in ${take.renderSeconds.toFixed(0)} s${take.warnings.length ? "; warnings: " + take.warnings.join(" | ") : ""}`);
    } catch (e) {
      failed.push(l.id);
      console.error(`${l.id}: ${e.message ?? e}`);
    }
  }
  if (failed.length) {
    console.error(`failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
