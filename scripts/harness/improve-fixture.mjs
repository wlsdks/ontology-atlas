#!/usr/bin/env node
/**
 * Writes the largest session-folder shape Harness Improve was measured against (274 session files,
 * 2.9 GB, one of 603 MB; `docs/specs/2026-11-27-harness-self-improvement.md`, acceptance
 * criterion 3) into a folder that stands in for Claude Code's config home:
 * `<out>/projects/<repository folder name>/<session>.jsonl`, with subagent runs under
 * `<session>/subagents/agent-<id>.jsonl`.
 *
 * Every record has the fields the check reads (usage, tool calls and results, turn durations,
 * hook timings, typed messages), and every text in it is digits only: nothing anyone wrote. The
 * same seed writes the same bytes; file times spread over the last 30 days, the newest an hour old.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, realpathSync, utimesSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE =
  'Usage: pnpm harness:improve-fixture -- --out=<empty folder> [--repo=<path the sessions ran in>] [--files=274] [--total-bytes=2900000000] [--largest-bytes=603000000] [--subagents=64] [--seed=1] [--now=<ms>]';

export const LARGEST_SHAPE = Object.freeze({
  files: 274,
  totalBytes: 2_900_000_000,
  largestBytes: 603_000_000,
  subagents: 64,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** The check skips a line over 4 MiB and counts it; the largest file carries one. */
const OVER_LIMIT_LINE = 5 * 1024 * 1024;
const LINE_CAP = 1024 * 1024;
const MIN_FILE_BYTES = 8 * 1024;
const TOOLS = ['Bash', 'Read', 'Grep', 'Edit', 'Agent', 'WebFetch'];
const HOOKS = ['PreToolUse:Bash', 'PostToolUse:Edit', 'UserPromptSubmit'];

const DIGITS = Buffer.alloc(LINE_CAP, '0123456789');

export function parseArgs(argv) {
  const options = { out: '', repo: '', seed: 1, now: null, ...LARGEST_SHAPE };
  const whole = (arg, name) => {
    const value = Number(arg.slice(name.length + 3));
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`--${name} takes a whole number`);
    return value;
  };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg.startsWith('--out=')) options.out = arg.slice('--out='.length);
    else if (arg.startsWith('--repo=')) options.repo = arg.slice('--repo='.length);
    else if (arg.startsWith('--files=')) options.files = whole(arg, 'files');
    else if (arg.startsWith('--total-bytes=')) options.totalBytes = whole(arg, 'total-bytes');
    else if (arg.startsWith('--largest-bytes=')) options.largestBytes = whole(arg, 'largest-bytes');
    else if (arg.startsWith('--subagents=')) options.subagents = whole(arg, 'subagents');
    else if (arg.startsWith('--seed=')) options.seed = whole(arg, 'seed');
    else if (arg.startsWith('--now=')) options.now = whole(arg, 'now');
    else throw new Error(`unknown option ${arg}`);
  }
  if (!options.out) throw new Error('--out is required');
  if (options.files < 1) throw new Error('--files must be at least 1');
  if (options.subagents >= options.files) throw new Error('--subagents must leave at least one main session');
  if (options.largestBytes < MIN_FILE_BYTES) throw new Error(`--largest-bytes must be at least ${MIN_FILE_BYTES}`);
  const rest = options.totalBytes - options.largestBytes;
  if (rest < (options.files - 1) * MIN_FILE_BYTES) throw new Error('--total-bytes leaves too little for the other files');
  if (options.files > 1 && rest / (options.files - 1) > options.largestBytes) {
    throw new Error('--largest-bytes must be the largest file');
  }
  return options;
}

/** Mulberry32: a small seeded generator, so a seed always writes the same fixture. */
export function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Claude Code's folder name for a working folder: every UTF-16 unit outside `[A-Za-z0-9]` is `-`. */
export function folderName(cwd) {
  let name = '';
  for (const char of cwd) name += /[A-Za-z0-9]/.test(char) ? char : '-'.repeat(char.length);
  return name;
}

function uuid(random) {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The size of each file, largest first: one of `largestBytes`, the rest skewed like real sessions
 * (a few long ones, many short) and summing exactly to `totalBytes`.
 */
export function fileSizes({ files, totalBytes, largestBytes }, random) {
  if (files === 1) return [totalBytes];
  const rest = totalBytes - largestBytes;
  const spare = rest - (files - 1) * MIN_FILE_BYTES;
  const weights = Array.from({ length: files - 1 }, () => Math.exp(2 * (random() + random() + random() - 1.5)));
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const cap = largestBytes - MIN_FILE_BYTES;
  const extra = weights.map((weight) => Math.min(cap, Math.floor((spare * weight) / sum)));
  let left = spare - extra.reduce((total, value) => total + value, 0);
  for (let index = 0; left > 0; index = (index + 1) % extra.length) {
    const add = Math.min(left, cap - extra[index]);
    extra[index] += add;
    left -= add;
  }
  return [largestBytes, ...extra.map((value) => value + MIN_FILE_BYTES).sort((a, b) => b - a)];
}

const FILL = '@@fill@@';

/**
 * One JSONL record as head, filler length and tail: `FILL` in `kind` marks where `fillerBytes`
 * digits go, the message or tool result text that is the record's only free text.
 */
function record(kind, fields, fillerBytes) {
  const { sessionId, cwd, atMs, index } = fields;
  const head = { sessionId, cwd, timestamp: new Date(atMs).toISOString(), uuid: `${sessionId.slice(0, 8)}-${index}` };
  const text = JSON.stringify({ ...head, ...kind });
  const at = text.indexOf(`"${FILL}"`);
  if (at < 0) return { head: Buffer.from(`${text}\n`), filler: 0, tail: Buffer.alloc(0) };
  return {
    head: Buffer.from(`${text.slice(0, at)}"`),
    filler: fillerBytes,
    tail: Buffer.from(`"${text.slice(at + FILL.length + 2)}\n`),
  };
}

function bytesOf(line) {
  return line.head.length + line.filler + line.tail.length;
}

/** The records of one turn: a typed message, a tool call and its result, a hook, the turn's time. */
function turn(random, context, state) {
  const tool = TOOLS[Math.floor(random() * TOOLS.length)];
  const toolUseId = `toolu_${state.index}`;
  const contextTokens = Math.floor(20_000 + random() * (random() < 0.15 ? 230_000 : 120_000));
  const calledAtMs = state.atMs + 2_000;
  const longCall = (tool === 'Bash' || tool === 'Agent') && random() < 0.1;
  const resultAtMs = calledAtMs + (longCall ? 200_000 + random() * 300_000 : 1_000 + random() * 20_000);
  const resultBytes = random() < 0.08 ? 15_001 + Math.floor(random() * 120_000) : 50 + Math.floor(random() * 4_000);
  const lines = [
    record({ type: 'user', message: { role: 'user', content: FILL } }, { ...context, atMs: state.atMs, index: state.index }, 20 + Math.floor(random() * 300)),
    record(
      {
        type: 'assistant',
        message: {
          id: `msg_${state.index}`,
          role: 'assistant',
          model: 'claude-model',
          content: [{ type: 'tool_use', id: toolUseId, name: tool, input: { run_in_background: random() < 0.05 } }],
          usage: {
            input_tokens: Math.floor(random() * 4_000),
            cache_creation_input_tokens: Math.floor(contextTokens * 0.1),
            cache_read_input_tokens: Math.floor(contextTokens * 0.9),
            output_tokens: Math.floor(100 + random() * 2_000),
          },
        },
      },
      { ...context, atMs: calledAtMs, index: state.index + 1 },
      null,
    ),
    record(
      { type: 'attachment', attachment: { type: 'hook_success', hookName: HOOKS[state.index % HOOKS.length], durationMs: Math.floor(random() * 900) } },
      { ...context, atMs: calledAtMs + 10, index: state.index + 2 },
      null,
    ),
    record(
      { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: FILL }] } },
      { ...context, atMs: resultAtMs, index: state.index + 3 },
      resultBytes,
    ),
    record(
      { type: 'system', subtype: 'turn_duration', durationMs: Math.floor(resultAtMs - state.atMs + 3_000) },
      { ...context, atMs: resultAtMs + 3_000, index: state.index + 4 },
      null,
    ),
  ];
  state.index += 5;
  state.atMs = resultAtMs + 30_000 + random() * 120_000;
  return lines;
}

function writeLine(fd, line) {
  writeSync(fd, line.head);
  for (let left = line.filler; left > 0; left -= LINE_CAP) writeSync(fd, DIGITS, 0, Math.min(left, LINE_CAP));
  if (line.tail.length > 0) writeSync(fd, line.tail);
}

/** Writes one session file of exactly `bytes`; returns the last record's time. */
export function writeSession(path, { bytes, sessionId, cwd, startedAtMs, overLimitLine }, random) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    const context = { sessionId, cwd };
    const state = { index: 0, atMs: startedAtMs };
    let left = bytes;
    if (overLimitLine && left > OVER_LIMIT_LINE * 2) {
      const line = record({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_large', content: FILL }] } }, { ...context, atMs: state.atMs, index: 'large' }, OVER_LIMIT_LINE);
      writeLine(fd, line);
      left -= bytesOf(line);
    }
    for (;;) {
      const lines = turn(random, context, state);
      const size = lines.reduce((total, line) => total + bytesOf(line), 0);
      if (size + 1024 > left) break;
      for (const line of lines) writeLine(fd, line);
      left -= size;
    }
    const closing = record({ type: 'user', message: { role: 'user', content: FILL } }, { ...context, atMs: state.atMs, index: state.index }, 0);
    const fixed = bytesOf(closing);
    if (left < fixed) throw new Error(`${path}: ${left} bytes left, under one record`);
    writeLine(fd, { ...closing, filler: left - fixed });
    return state.atMs;
  } finally {
    closeSync(fd);
  }
}

/** Writes the whole folder; returns what it wrote, numbers only. */
export function writeFixture(options) {
  const out = resolve(options.out);
  if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`${out} is not empty`);
  mkdirSync(out, { recursive: true });
  const repo = options.repo ? realpathSync(resolve(options.repo)) : join(realpathSync(out), 'repo');
  mkdirSync(repo, { recursive: true });
  const random = generator(options.seed);
  const now = options.now ?? Date.now();
  const projects = join(out, 'projects', folderName(repo));
  mkdirSync(projects, { recursive: true });

  const sizes = fileSizes(options, random);
  const mains = options.files - options.subagents;
  const sessionIds = Array.from({ length: mains }, () => uuid(random));
  const written = [];
  sizes.forEach((bytes, index) => {
    const subagent = index >= mains;
    const sessionId = subagent ? sessionIds[index % mains] : sessionIds[index];
    const folder = subagent ? join(projects, sessionId, 'subagents') : projects;
    mkdirSync(folder, { recursive: true });
    const name = subagent ? `agent-${uuid(random).replaceAll('-', '').slice(0, 17)}.jsonl` : `${sessionId}.jsonl`;
    const path = join(folder, name);
    // Spread over the last 30 days; the newest is an hour old, past the 30 minutes a session waits.
    const startedAtMs = now - 60 * MINUTE_MS - Math.floor(random() * 29 * DAY_MS);
    const endedAtMs = writeSession(path, { bytes, sessionId, cwd: repo, startedAtMs, overLimitLine: index === 0 }, random);
    const changed = new Date(Math.min(endedAtMs, now - 60 * MINUTE_MS));
    utimesSync(path, changed, changed);
    written.push({ path, bytes, subagent });
  });
  return {
    projects,
    repo,
    files: written.length,
    subagents: written.filter((file) => file.subagent).length,
    totalBytes: written.reduce((total, file) => total + file.bytes, 0),
    largestBytes: Math.max(...written.map((file) => file.bytes)),
  };
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
  const result = writeFixture(options);
  console.log(`Wrote ${result.files} session files (${result.subagents} subagent runs), ${result.totalBytes} bytes, the largest ${result.largestBytes}`);
  console.log(`  config home: ${resolve(options.out)}`);
  console.log(`  sessions ran in: ${result.repo}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
