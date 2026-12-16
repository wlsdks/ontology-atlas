#!/usr/bin/env node
// What the Library's source search costs the screen over 200 generated files of about 20 MiB, as it
// was and as it is. Usage: pnpm benchmark:source-search [-- --build-only]
//
// `before`: the screen asked `read_source_units` for every file (its reply's bytes, from the same
// Rust code through `site-data serve`) and lower-cased and matched every unit in JavaScript on each
// keystroke. That loop is timed here in Node's V8; the installed app runs it in WebKit.
// `after`: `search_source_units` answers from kept text. An ignored test
// (`source_search_measured_over_a_folder`) runs the command's own body in a release build without
// LTO, in its own target folder; the first build takes minutes.
// Bytes are exact and repeat; times are medians of nine and hold only on a quiet machine, so the
// load average is printed beside them.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { startSourceTextProgram } from '../design/look/source-text-program.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = 200;
const TOTAL_BYTES = 20 * 1024 * 1024;
/** The first query reads the files; the others are the keystrokes measured. */
const NEEDLES = ['s', 'settlement', '정산', '수수료', 't', 'no such words'];
const KEYSTROKES = 9;
/** A file younger than this is read again at the next keystroke (`confined-files`, `SETTLE_NANOSECONDS`). */
const SETTLE_MS = 2_100;

const ENGLISH = 'The Settlement policy states that Card payments settle on T+2 business days while Bank transfers clear the same day when the KST cutoff holds Finance reviews every Exception and Records the Decision'.split(' ');
const KOREAN = '정산 정책은 카드 결제를 영업일 기준 이틀 안에 처리하고 계좌 이체는 마감 시간 전이면 당일 완료한다 재무 담당자가 예외를 검토하고 결정을 기록한다 API 수수료'.split(' ');

/** The same files every run: a third English lines, a third Korean lines, a third CSV records. */
function writeFolder(folder) {
  mkdirSync(join(folder, 'sources'), { recursive: true });
  let seed = 7;
  const below = (limit) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((seed / 2 ** 32) * limit);
  };
  const word = (words) => words[below(words.length)];
  const sentence = (words) => Array.from({ length: 6 + below(10) }, () => word(words)).join(' ');
  const kinds = [
    { extension: 'txt', line: () => sentence(ENGLISH) },
    { extension: 'txt', line: () => sentence(KOREAN) },
    { extension: 'csv', line: () => `${below(200)},${below(1_000_000)},${word(ENGLISH)},${word(KOREAN)},KR` },
  ];
  const room = Math.floor(TOTAL_BYTES / FILES);
  for (let file = 0; file < FILES; file += 1) {
    const { extension, line } = kinds[file % kinds.length];
    let text = '';
    let bytes = 0;
    for (;;) {
      const next = `${line()}\n`;
      bytes += Buffer.byteLength(next);
      if (bytes > room) break;
      text += next;
    }
    writeFileSync(join(folder, 'sources', `${String(file).padStart(3, '0')}.${extension}`), text);
  }
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

async function measureBefore(folder) {
  const program = startSourceTextProgram(ROOT);
  const files = [];
  let sentBytes = 0;
  for (const name of readdirSync(join(folder, 'sources')).toSorted()) {
    const { ok } = await program.ask({ command: 'read_source_units', relativePath: `sources/${name}`, mtimeMs: 1, content: readFileSync(join(folder, 'sources', name)) });
    sentBytes += Buffer.byteLength(JSON.stringify(ok));
    files.push(ok.units);
  }
  const keystrokes = NEEDLES.slice(1).map((needle) => {
    const times = [];
    let passages = 0;
    for (let turn = 0; turn < KEYSTROKES; turn += 1) {
      passages = 0;
      const started = performance.now();
      for (const units of files) for (const unit of units) if (unit.text.toLowerCase().includes(needle)) passages += 1;
      times.push(performance.now() - started);
    }
    return { needle, passages, ms: median(times) };
  });
  return { sentBytes, keystrokes };
}

/** Builds the measurement, or runs it over `folder` and returns its JSON lines. */
function runMeasurement(folder) {
  const output = execFileSync('cargo', [
    'test', '--release', '--quiet', '--manifest-path', join(ROOT, 'src-tauri/Cargo.toml'), '-p', 'ontology-atlas', '--lib',
    ...(folder ? ['--', '--ignored', '--nocapture', '--exact', 'source_search::tests::source_search_measured_over_a_folder'] : ['--no-run']),
  ], {
    env: {
      ...process.env,
      ATLAS_SOURCE_SEARCH_FOLDER: folder ?? '',
      ATLAS_SOURCE_SEARCH_NEEDLES: JSON.stringify(NEEDLES),
      CARGO_TARGET_DIR: join(ROOT, 'src-tauri/target/benchmark-source-search'),
      CARGO_PROFILE_RELEASE_LTO: 'false',
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16',
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
}

runMeasurement(null);
if (!process.argv.includes('--build-only')) {
  const folder = mkdtempSync(join(tmpdir(), 'atlas-source-search-'));
  try {
    writeFolder(folder);
    await new Promise((settled) => setTimeout(settled, SETTLE_MS));
    const loadBefore = loadavg()[0];
    const before = await measureBefore(folder);
    const loadAfter = loadavg()[0];
    const [first, ...keystrokes] = runMeasurement(folder);
    console.log(`first query ${JSON.stringify(first.needle)}: reads the ${FILES} files in ${first.ms.toFixed(1)} ms`);
    console.log(`  bytes to the screen: before ${before.sentBytes.toLocaleString('en')}, after ${(first.replyBytes + first.progressBytes).toLocaleString('en')} (reply ${first.replyBytes}, progress ${first.progressBytes})`);
    console.log(`  text the app keeps: ${(first.keptBytes / 2 ** 20).toFixed(1)} MiB`);
    console.log(`each later keystroke, median of ${KEYSTROKES} (load ${loadBefore.toFixed(1)} before, ${loadAfter.toFixed(1)} after):`);
    for (const [at, after] of keystrokes.entries()) {
      const was = before.keystrokes[at];
      if (was.passages !== after.passages) throw new Error(`${after.needle}: ${was.passages} passages before, ${after.passages} after`);
      console.log(`  ${JSON.stringify(after.needle)} (${after.passages} passages in ${after.files} files): before ${was.ms.toFixed(1)} ms on the screen's thread (timed in V8); after ${after.ms.toFixed(1)} ms off it and ${after.replyBytes.toLocaleString('en')} bytes`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
