// Makes the spoken-answer clips: one MP3 per spoken answer (letters have two: the letter name
// and the NATO word), in src/browser/spoken-answers/. The clips are committed, so the build doesn't need this script.
//
//   npm run spoken-answers                 makes every clip again
//   npm run spoken-answers -- --missing    makes only the clips that aren't there (delete one to redo it)
//
// Needs python3 (with venv) and ffmpeg. Piper TTS and its en_US-amy-medium voice are downloaded
// into .cache/spoken-answers/ (git-ignored) on the first run.
// Every clip is trimmed of leading and trailing silence, evened out to about -15.5 LUFS (the
// loudness of the recorded Bravo tested on the iPhone), and written as mono 22.05 kHz 48 kbps MP3.
// Listen to every clip after making them: where Piper says a word wrong, add a spelling to
// PIPER_SPELLING below.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALL_CHARACTERS, spokenAnswer, spokenAnswerFile } from '../src/core/forms.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'src/browser/spoken-answers');
const CACHE = join(ROOT, '.cache/spoken-answers');
const VENV = join(CACHE, 'venv');
const PIPER_TTS = 'piper-tts==1.9.2';
const VOICE_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/amy/medium/';
// The voice files, checked by SHA-256. The voice's licence is unclear: see ADR 0002.
const VOICE: Readonly<Record<string, string>> = {
  'en_US-amy-medium.onnx': 'b3a6e47b57b8c7fbe6a0ce2518161a50f59a9cdd8a50835c02cb02bdd6206c18',
  'en_US-amy-medium.onnx.json': '95a23eb4d42909d38df73bb9ac7f45f597dbfcde2d1bf9526fdeaf5466977d77',
};

/** Target integrated loudness (LUFS), and how close to it a clip must come. */
const TARGET_LUFS = -15.5;
const TOLERANCE_LU = 0.5;
/** The limiter's ceiling (linear; about -2 dBFS), leaving room for the MP3 encoder's overshoot. */
const LIMIT = 0.8;

/**
 * What Piper is given in place of the spoken answer, where it says the word wrong: a spelling,
 * or espeak phonemes in [[ ]]. For Piper only: the app's spoken answers (`spokenAnswer()`) don't
 * change. Keyed by spoken answer.
 */
const PIPER_SPELLING: Readonly<Record<string, string>> = {
  Romeo: '[[ ɹˈoʊmiːoʊ ]]', // "Romeo" came out as "Romeho"
  V: '[[ vːˈiː ]]', // a longer "v": it could be mistaken for "B"
  Z: '[[ zːˈiː ]]', // a longer "z": it could be mistaken for "C"
};

function run(cmd: string, args: string[], input?: string): string {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr}`);
  return r.stderr; // ffmpeg reports on stderr
}

const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

async function voice(): Promise<string> {
  mkdirSync(CACHE, { recursive: true });
  for (const [file, hash] of Object.entries(VOICE)) {
    const path = join(CACHE, file);
    if (!existsSync(path)) {
      console.log(`downloading ${file}`);
      const res = await fetch(VOICE_BASE + file);
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    }
    if (sha256(path) !== hash) {
      rmSync(path);
      throw new Error(`${file}: unexpected SHA-256 (deleted; run again to download it again)`);
    }
  }
  return join(CACHE, 'en_US-amy-medium.onnx');
}

function piper(): string {
  const bin = join(VENV, 'bin/piper');
  if (!existsSync(bin)) {
    console.log(`installing ${PIPER_TTS}`);
    execFileSync('python3', ['-m', 'venv', VENV], { stdio: 'inherit' });
    execFileSync(join(VENV, 'bin/pip'), ['install', '--quiet', PIPER_TTS], { stdio: 'inherit' });
  }
  return bin;
}

const TRIM =
  'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse';

/**
 * Integrated loudness (LUFS) and true peak (dBTP) of an audio file. The clip is looped for the
 * measurement: a word shorter than the 400 ms blocks of integrated loudness would read as silence.
 */
function measure(file: string): { lufs: number; peak: number } {
  const args = ['-hide_banner', '-nostats', '-stream_loop', '9', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'];
  const log = run('ffmpeg', args);
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  if (!Number.isFinite(lufs)) throw new Error(`couldn't measure ${file}`);
  return { lufs, peak };
}

async function main() {
  const model = await voice();
  const bin = piper();
  const work = join(CACHE, 'work');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  const onlyMissing = process.argv.includes('--missing');
  if (!onlyMissing) for (const f of readdirSync(OUT_DIR)) if (f.endsWith('.mp3')) rmSync(join(OUT_DIR, f));

  // File name → spoken answer. Only letters differ between the two, so the rest appear once.
  const clips = new Map(
    [true, false].flatMap((nato) => ALL_CHARACTERS.map((ch) => [spokenAnswerFile(ch, nato), spokenAnswer(ch, nato)] as const)),
  );
  for (const [file, spoken] of clips) {
    const out = join(OUT_DIR, file);
    if (onlyMissing && existsSync(out)) continue;
    const text = `${PIPER_SPELLING[spoken] ?? spoken}.`;
    const raw = join(work, `${file}-raw.wav`);
    const trimmed = join(work, `${file}-trimmed.wav`);
    run(bin, ['-m', model, '-f', raw], text);
    run('ffmpeg', ['-hide_banner', '-y', '-i', raw, '-af', TRIM, trimmed]);
    // A gain to the target, with a limiter catching the peaks it pushes too high. The limiter takes
    // some loudness off, so the gain is corrected from the result until the clip is on target.
    let gain = TARGET_LUFS - measure(trimmed).lufs;
    let after = { lufs: NaN, peak: NaN };
    for (let pass = 0; pass < 10; pass++) {
      run('ffmpeg', [
        '-hide_banner', '-y', '-i', trimmed,
        '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${LIMIT}:attack=1:release=10:level=false`,
        '-ac', '1', '-ar', '22050', '-c:a', 'libmp3lame', '-b:a', '48k', out,
      ]);
      after = measure(out);
      if (Math.abs(after.lufs - TARGET_LUFS) <= TOLERANCE_LU) break;
      gain += TARGET_LUFS - after.lufs;
    }
    if (Math.abs(after.lufs - TARGET_LUFS) > TOLERANCE_LU) throw new Error(`${file}: ${after.lufs} LUFS, off target`);
    console.log(
      `${JSON.stringify(text).padEnd(18)} → ${file.padEnd(18)}` +
        ` ${after.lufs.toFixed(1)} LUFS, true peak ${after.peak.toFixed(1)} dBTP, gain ${gain.toFixed(1)} dB`,
    );
  }
}

await main();
