#!/usr/bin/env node
// Appends one push's lane times to `atlas-push-times.tsv` in the common Git folder (format 1,
// `scripts/lib/prepush/push-times-record.mjs`). It never decides or fails a push: the hook discards
// its output and exit code, and a hook interrupted mid-run (its lane folder gone) records nothing.
// Two pushes at once can lose one push's lines when a trim's rename replaces the file between the
// other's open and append; the record is never truncated or corrupted by it.
import {
  closeSync, constants, fstatSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  PUSH_TIMES_NAME, parseSkipped, pushTimesLines, trimmedRecord,
} from '../lib/prepush/push-times-record.mjs';

const NEWLINE = 0x0a;
// A file past this is past the line cap whatever its lines, so only its end is read and kept.
const TAIL_BYTES = 1024 * 1024;

function readLaneFile(lanesDir, name, extension) {
  try {
    return readFileSync(join(lanesDir, `${name}.${extension}`), 'utf8').trim();
  } catch {
    return null;
  }
}

/** A lane with no exit code is a failure, as the hook's summary reads it. */
function ranLane(lanesDir, name) {
  const code = readLaneFile(lanesDir, name, 'code');
  return { name, exitCode: code === '0' ? 0 : 1, seconds: readLaneFile(lanesDir, name, 'secs') ?? 0 };
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Appends `text` in one write, after a line break when the file ends torn, then past 1,200 lines
 * keeps the last 1,000 from a whole push on (`trimmedRecord`), reading at most the last 1 MiB,
 * through a temporary file and a rename. A symbolic or hard link at the name is refused.
 */
export function appendPushTimes(gitDir, text) {
  const path = join(gitDir, PUSH_TIMES_NAME);
  const fd = openSync(path, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o644);
  let end;
  let fromTail;
  try {
    const { size, nlink } = fstatSync(fd);
    // A second name for the same file would carry this append into another file.
    if (nlink !== 1) throw new Error(`${PUSH_TIMES_NAME} has ${nlink} links; nothing written`);
    let tornEnd = false;
    if (size > 0) {
      const last = Buffer.alloc(1);
      readSync(fd, last, 0, 1, size - 1);
      tornEnd = last[0] !== NEWLINE;
    }
    writeSync(fd, tornEnd ? `\n${text}` : text);
    const total = fstatSync(fd).size;
    fromTail = total > TAIL_BYTES;
    end = Buffer.alloc(Math.min(total, TAIL_BYTES));
    readSync(fd, end, 0, end.length, total - end.length);
  } finally {
    closeSync(fd);
  }
  const kept = trimmedRecord(end.toString('utf8'), { appendedLines: text.split('\n').length - 1, fromTail });
  if (kept === null) return;
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, kept, { flag: 'wx', mode: 0o644 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** What the hook knows at its end, turned into lines and appended; returns the text written. */
export function recordPushTimes({ gitDir, lanesDir, ran, skipped, refs, outcome, startedSeconds, budgetSeconds, nowSeconds }) {
  if (!gitDir || !isDirectory(lanesDir)) return null;
  const text = pushTimesLines({
    ran: ran.map((name) => ranLane(lanesDir, name)),
    skipped,
    outcome,
    endedSeconds: nowSeconds,
    seconds: nowSeconds - startedSeconds,
    remoteRefs: refs,
    budgetSeconds,
  });
  if (text === null) return null;
  appendPushTimes(resolve(gitDir), text);
  return text;
}

function argumentsOf(argv) {
  const values = {};
  for (const argument of argv) {
    const match = /^--([a-z-]+)=([\s\S]*)$/.exec(argument);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

const words = (value) => String(value ?? '').split(/\s+/).filter(Boolean);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const values = argumentsOf(process.argv.slice(2));
    recordPushTimes({
      gitDir: values['git-dir'],
      lanesDir: values['lanes-dir'],
      ran: words(values.ran),
      skipped: parseSkipped(values.skipped ?? ''),
      refs: words(values.refs),
      outcome: values.outcome,
      startedSeconds: Number(values.started),
      budgetSeconds: Number(values.budget),
      nowSeconds: Math.floor(Date.now() / 1000),
    });
  } catch (error) {
    process.stderr.write(`[prepush-times-record] recorded nothing: ${error.message}\n`);
  }
}
