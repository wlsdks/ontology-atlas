import { hookEventStep, hookScriptPath } from '@/entities/agent-files';

import type { SetupItem } from '../model/harness-setup';

/**
 * A hook's config as the detail shows it. A file of several lines is shown exactly as written, so
 * a line number is the line on disk. A one-line JSON file is broken into lines at its brackets and
 * commas with every token kept as written (no number, escape or key is rewritten), and is marked
 * `reformatted`: its line numbers then count nothing on disk. Past `REFORMAT_MAX_CHARS` the file
 * stays one line.
 */
export interface ConfigPreview {
  lines: readonly string[];
  /** Zero-based line of the entry that calls the hook; `null` when none is found. */
  hit: number | null;
  reformatted: boolean;
}

export type HookTarget = Pick<SetupItem, 'label' | 'events' | 'hookStatus'>;

/** A minified settings file this long is shown as written rather than split into rows. */
export const REFORMAT_MAX_CHARS = 256 * 1024;

function asLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Splits valid one-line JSON after `{`, `[` and `,` and before `}` and `]`, two spaces a level,
 * copying each string and number token verbatim. O(characters).
 */
export function splitJsonLines(text: string): string[] {
  const lines: string[] = [];
  let line = '';
  let depth = 0;
  const pad = () => '  '.repeat(depth);
  const breakLine = () => {
    lines.push(line);
    line = pad();
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      line += text.slice(index, end + 1);
      index = end;
    } else if (char === '{' || char === '[') {
      const close = char === '{' ? '}' : ']';
      let next = index + 1;
      while (/\s/.test(text[next] ?? '')) next += 1;
      if (text[next] === close) {
        line += char + close;
        index = next;
        continue;
      }
      line += char;
      depth += 1;
      breakLine();
    } else if (char === '}' || char === ']') {
      depth -= 1;
      line = line.trimEnd();
      if (line.trim() !== '') breakLine();
      else line = pad();
      line += char;
    } else if (char === ',') {
      line += ',';
      breakLine();
    } else if (char === ':') {
      line += ': ';
    } else if (!/\s/.test(char)) {
      line += char;
    }
  }
  if (line.trim() !== '') lines.push(line);
  return lines;
}

function isOneLineJson(path: string, lines: readonly string[], text: string): boolean {
  if (lines.length !== 1 || !/\.json$/i.test(path) || text.length > REFORMAT_MAX_CHARS) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const EVENT_KEY = /^\s*"([A-Za-z]+)"\s*:/;
const COMMAND_VALUE = /"command"\s*:\s*("(?:[^"\\]|\\.)*")/;

function commandOn(line: string): string | null {
  const match = COMMAND_VALUE.exec(line);
  if (!match) return null;
  try {
    return JSON.parse(match[1]!) as string;
  } catch {
    return null;
  }
}

/**
 * The first `"command"` entry under one of the target's events whose command runs the target: its
 * script path as the scan resolves it, or, for a command that runs no script file, the whole
 * command as written. A permission rule or another event naming the same script is never taken.
 * O(lines).
 */
export function hookEntryLine(lines: readonly string[], target: HookTarget): number | null {
  const events = new Set((target.events ?? '').split(' · ').filter(Boolean));
  let event: string | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const key = EVENT_KEY.exec(line)?.[1];
    if (key && (events.has(key) || hookEventStep(key) !== 'other')) event = key;
    if (event === null || !events.has(event)) continue;
    const command = commandOn(line);
    if (command === null) continue;
    // A script behind a link not followed is unresolved by its own path.
    const runs = hookScriptPath(command) === target.label || (target.hookStatus === 'unresolved' && command === target.label);
    if (runs) return index;
  }
  return null;
}

/** O(characters of the file). */
export function configPreview(path: string, text: string, target: HookTarget): ConfigPreview {
  const written = asLines(text);
  const reformatted = isOneLineJson(path, written, text);
  const lines = reformatted ? splitJsonLines(text) : written;
  return { lines, hit: hookEntryLine(lines, target), reformatted };
}

/** Rows a preview draws at most; the rest are counted above and below the window. */
export const PREVIEW_ROWS_MAX = 400;

/** The rows to draw, centred on the hit (or from the top), `[start, end)`. O(1). */
export function previewWindow(lineCount: number, hit: number | null, rows: number = PREVIEW_ROWS_MAX): { start: number; end: number } {
  if (lineCount <= rows) return { start: 0, end: lineCount };
  const start = Math.min(Math.max(0, (hit ?? 0) - Math.floor(rows / 2)), lineCount - rows);
  return { start, end: start + rows };
}

/** Characters of one line drawn before it is cut with an ellipsis. */
export const PREVIEW_LINE_CHARS_MAX = 2000;

/**
 * Bidirectional overrides, zero-width and other invisible format characters, and C0 controls
 * other than tab: drawn as their code point, so text that reads one way cannot run another.
 */
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F­؜᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

export type LineSegment = { text: string } | { codePoint: string };

/** A line as drawn: plain runs and visible code points, cut at `PREVIEW_LINE_CHARS_MAX`. O(characters). */
export function visibleSegments(line: string): { segments: LineSegment[]; cut: boolean } {
  const cut = line.length > PREVIEW_LINE_CHARS_MAX;
  const shown = cut ? line.slice(0, PREVIEW_LINE_CHARS_MAX) : line;
  const segments: LineSegment[] = [];
  let from = 0;
  for (const match of shown.matchAll(INVISIBLE)) {
    if (match.index > from) segments.push({ text: shown.slice(from, match.index) });
    segments.push({ codePoint: `U+${match[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` });
    from = match.index + 1;
  }
  if (from < shown.length || segments.length === 0) segments.push({ text: shown.slice(from) });
  return { segments, cut };
}
