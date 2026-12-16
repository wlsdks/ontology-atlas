// What `perf:app-open`'s `search` walk prints: the queries it types over a vault and the figures of
// the samples the page probe (`search-walk.js`) reports.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { keystrokeScript, typedNames } from './keystroke-script.mjs';

/** The names in a document's frontmatter: its title, then every `display_<locale>`. */
export function frontmatterNames(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return [];
  const end = lines.indexOf('---', 1);
  const head = lines.slice(1, end === -1 ? 1 : end).join('\n');
  return [...head.matchAll(/^(?:title|display_\w+):[ \t]*(.+?)[ \t]*$/gm)].map(([, value]) => value.replace(/^(["'])(.*)\1$/, '$2'));
}

/** Every query the walk types over the vault in `directory` whose files, in order, are `files`. */
export function typedQueries(directory, files) {
  return keystrokeScript(typedNames(files.flatMap((file) => frontmatterNames(readFileSync(join(directory, file), 'utf8')))));
}

function spread(values) {
  if (values.length === 0) return { p50: null, p95: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return { p50: at(0.5), p95: at(0.95), max: sorted.at(-1) };
}

/**
 * The walk's figures from its samples: from a keystroke to its rows, the bridge round trip alone,
 * how many answers left the list as it was and how many keystrokes were never answered. Null when
 * the walk did not run.
 */
export function searchFigures(samples) {
  if (!samples || samples.length === 0) return null;
  const answered = samples.filter((sample) => sample.rowsMs !== null);
  return {
    keystrokes: samples.length,
    rows: spread(answered.map((sample) => sample.rowsMs)),
    invoke: spread(answered.map((sample) => sample.invokeMs)),
    unchanged: answered.filter((sample) => sample.unchanged).length,
    unanswered: samples.length - answered.length,
  };
}

/** The sends of one page: how many, the largest body, and the longest frame gap across any of them. */
export function snapshotFigures(snapshots) {
  if (!snapshots || snapshots.length === 0) return null;
  return {
    sends: snapshots.length,
    bytes: Math.max(...snapshots.map((sent) => sent.bytes ?? 0)),
    ms: Math.max(...snapshots.map((sent) => sent.ms ?? 0)),
    longestGapMs: Math.max(...snapshots.map((sent) => sent.longestGapMs)),
  };
}
