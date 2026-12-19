#!/usr/bin/env node
/**
 * `pnpm decisions:find <terms...>`: finds the decision record to cite or overturn without reading
 * the ledger. Records begin `## YYYY-MM-DD (n)? - title` and cite each other as `YYYY-MM-DD (n)`
 * or `(n)`; fragments cite by id. Each record shows the later records whose `**Prior**` field
 * overturns, supersedes, replaces or narrows it. Prints records, writes nothing.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readLedgerSource } from '../lib/records/record-ledgers.mjs';

const HEADING = /^## (\d{4}-\d{2}-\d{2})(?: \((\d+)\))? [—–-]+ (.+)$/;
// A field opens with a bold label (`**Decision**: …`) or, in some records, a
// level-3 sub-heading carrying the same word; both shapes are live in the ledger.
const LABEL = /^\*\*([^*]+)\*\*[:：]?\s*(.*)$/;
const SUBHEADING = /^#{3,4}\s+(.+?)\s*$/;
const REF = /(\d{4}-\d{2}-\d{2}) \((\d+)\)|(?:^|[\s(（,·])\((\d{1,3})\)(?=[\s,.;:)）]|$)/g;

// Order matters: "Dissent and falsifier" is dissent, "Observed falsifier" is a falsifier. The
// Korean spellings are the ledger's own labels for decided, falsifier, dissent and prior.
const FIELD_KINDS = [
  { kind: 'dissent', test: /dissent|반대/i },
  { kind: 'prior', test: /^(prior|standing decision|이전 결정|선행 (결정|기록))/i },
  { kind: 'falsifier', test: /falsifier|반증|옳았다면/i },
  { kind: 'decision', test: /^(decision|결정|정한 것|final decision|결론)/i },
];

function kindOf(label) {
  const clean = label.trim().toLowerCase();
  for (const { kind, test } of FIELD_KINDS) if (test.test(clean)) return kind;
  return null;
}

function firstSentence(text, max = 180) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const cut = flat.search(/[.。]\s|[.。]$/);
  let sentence = cut === -1 ? flat : flat.slice(0, cut + 1);
  // A list-shaped field ("1." or "(▲ = …): 1.") has no useful first sentence;
  // show the opening instead of a fragment.
  if (sentence.length < 24 && flat.length > sentence.length) sentence = flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1)}…` : sentence;
}

/** Split the ledger into records; the preamble before the first dated heading is dropped. */
export function parseLedger(text) {
  // As in `parseChangelog`: `\r` is a regex line terminator, so `HEADING`'s `(.+)$` cannot
  // reach end-of-input on a CRLF checkout and every record heading stops matching. This
  // one is caught by its own test's "hundreds of records" floor rather than passing empty.
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const records = [];
  let current = null;
  for (let i = 0; i < lines.length; i += 1) {
    const heading = HEADING.exec(lines[i]);
    if (heading) {
      current = {
        line: i + 1,
        date: heading[1],
        number: heading[2] ? Number(heading[2]) : null,
        title: heading[3].trim(),
        bodyLines: [],
      };
      records.push(current);
      continue;
    }
    if (current) current.bodyLines.push(lines[i]);
  }
  for (const record of records) {
    const body = record.bodyLines.join('\n');
    record.body = body;
    record.fields = extractFields(record.bodyLines);
    record.refs = extractRefs(body, record);
    delete record.bodyLines;
  }
  return records;
}

/** Bold-labelled paragraphs, keyed by the kind the label maps to (first wins). */
function extractFields(lines) {
  const fields = {};
  let open = null;
  for (const line of lines) {
    const label = LABEL.exec(line) ?? SUBHEADING.exec(line);
    if (label) {
      const kind = kindOf(label[1]);
      open = kind && !fields[kind] ? kind : null;
      if (open) fields[open] = (label[2] ?? '').trim();
      continue;
    }
    if (open) {
      if (line.trim() === '') {
        // A sub-heading field starts after a blank line; keep waiting for text.
        if (fields[open] !== '') open = null;
      } else fields[open] = `${fields[open]} ${line.trim()}`.trim();
    }
  }
  for (const kind of Object.keys(fields)) if (fields[kind] === '') delete fields[kind];
  return fields;
}

/** Other records this one cites, as {date?, number?}; self-references are dropped. */
function extractRefs(body, self) {
  const refs = [];
  const seen = new Set();
  for (const match of body.matchAll(REF)) {
    const ref = match[1] ? { date: match[1], number: Number(match[2]) } : { number: Number(match[3]) };
    if (ref.number === self.number && (!ref.date || ref.date === self.date)) continue;
    const key = `${ref.date ?? ''}#${ref.number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

const normalize = (s) => s.toLowerCase();

/** Terms scored against title (weight 3), decision and falsifier (2), and the rest (1). */
export function searchRecords(records, terms, { since = null, limit = 8 } = {}) {
  const needles = terms.map(normalize).filter(Boolean);
  if (needles.length === 0) return [];
  const scored = [];
  for (const record of records) {
    if (since && record.date < since) continue;
    const title = normalize(record.title);
    const core = normalize(`${record.fields.decision ?? ''} ${record.fields.falsifier ?? ''}`);
    const body = normalize(record.body);
    let score = 0;
    let matched = 0;
    for (const needle of needles) {
      const inTitle = title.includes(needle);
      const inCore = core.includes(needle);
      const bodyHits = body.split(needle).length - 1;
      if (inTitle || inCore || bodyHits > 0) matched += 1;
      score += (inTitle ? 3 : 0) + (inCore ? 2 : 0) + Math.min(bodyHits, 5);
    }
    if (matched === 0) continue;
    // Every term matched beats a high count of one term; recency breaks ties.
    scored.push({ record, score: score + matched * 10 });
  }
  scored.sort((a, b) => b.score - a.score || (b.record.date > a.record.date ? 1 : -1));
  return scored.slice(0, limit).map(({ record, score }) => ({ ...record, score }));
}

/**
 * Resolve one citation from `from`. Decision numbers repeat in this ledger, so a bare `(n)` means
 * the nearest record numbered n on or before the citing record's date; a dated citation is exact.
 */
export function resolveRef(records, ref, from) {
  if (ref.date) return records.find((r) => r.date === ref.date && r.number === ref.number) ?? null;
  const candidates = records.filter((r) => r.number === ref.number && r.date <= from.date && r !== from);
  if (candidates.length === 0) return null;
  return candidates.reduce((best, r) => (r.date > best.date || (r.date === best.date && r.line > best.line) ? r : best));
}

/** Later records whose citations resolve to `target`, the cheapest sign it may be overturned. */
export function citedBy(records, target) {
  if (target.number === null) return [];
  return records.filter((record) => record !== target && record.refs.some((ref) => resolveRef(records, ref, record) === target));
}

// One `**Prior**` field, read left to right. A relation verb ("overturns", "narrows") governs
// the record ids after it until a clause ends (`;`, a sentence end) or a verb that leaves a record
// standing ("keeps", "extends") or a connective that introduces a reason ("because 11505f44
// already …", "which 38e33f2e kept") takes over. A passive verb ("(419e3c34) is narrowed")
// governs the ids before it in the same clause. A target is a record id (its 8-hex prefix or the
// whole UUID) or a dated ledger citation `YYYY-MM-DD (n)`.
const PRIOR_TOKEN = new RegExp(
  [
    /(?<stop>;|\.(?=\s|$))/.source,
    /\b(?<uuid>[0-9a-f]{8}(?:-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)\b/.source,
    /(?<dated>\d{4}-\d{2}-\d{2}) \((?<num>\d+)\)/.source,
    /\b(?<negated>(?:not|never|nor|no longer) (?:overturn|supersede|replace|narrow|reverse)\w*)/.source,
    /\b(?:is|are|was|were) (?<passive>overturned|superseded|replaced|narrowed|reversed)\b/.source,
    /\b(?<verb>overturn|supersede|replace|narrow|reverse)[a-z]*/.source,
    /\b(?<neutral>keeps?|keeping|kept|retains?|stands?|extends?|amends?|refines?|appl(?:y|ies)|upholds?|restores?|builds? on|follows?|because|after|since|which|cites?|see|under)\b/.source,
  ].join('|'),
  'gi',
);

const RELATION = { overturn: 'overturned', reverse: 'overturned', supersede: 'superseded', replace: 'replaced', narrow: 'narrowed' };
const relationOf = (word) => RELATION[Object.keys(RELATION).find((stem) => word.toLowerCase().startsWith(stem.slice(0, 6)))];

/** Targets one `**Prior**` text names, each with the relation that governs it. */
export function priorTargets(prior) {
  const targets = [];
  let verb = null;
  let pending = [];
  const add = (target, relation) => {
    if (!targets.some((t) => t.key === target.key && t.relation === relation)) targets.push({ ...target, relation });
  };
  for (const match of prior.matchAll(PRIOR_TOKEN)) {
    const g = match.groups;
    if (g.stop) {
      verb = null;
      pending = [];
    } else if (g.uuid || g.dated) {
      const target = g.uuid
        ? { key: g.uuid.toLowerCase(), id: g.uuid.toLowerCase() }
        : { key: `${g.dated} (${g.num})`, date: g.dated, number: Number(g.num) };
      if (verb) add(target, verb);
      else pending.push(target);
    } else if (g.passive) {
      for (const target of pending) add(target, relationOf(g.passive));
      pending = [];
    } else if (g.verb) {
      verb = relationOf(g.verb);
      pending = [];
    } else {
      verb = null;
    }
  }
  return targets;
}

// One later record that both overturns and narrows a target reports the stronger relation.
const STRENGTH = ['overturned', 'superseded', 'replaced', 'narrowed'];
// Keyed by ledger line: search hits are copies of the parsed records.
const overturnCache = new WeakMap();

/**
 * For every record, the later records whose `**Prior**` field overturns, supersedes, replaces or
 * narrows it. Unlike `citedBy`, this reaches records cited only by id, and it says how.
 */
export function overturnedBy(records, target) {
  let index = overturnCache.get(records);
  if (!index) {
    index = new Map();
    const byPrefix = new Map();
    for (const record of records) if (record.id) byPrefix.set(record.id.slice(0, 8).toLowerCase(), record);
    for (const record of records) {
      if (!record.fields.prior) continue;
      for (const t of priorTargets(record.fields.prior)) {
        const hit = t.id
          ? byPrefix.get(t.id.slice(0, 8))
          : records.find((r) => r.date === t.date && r.number === t.number);
        if (!hit || hit === record) continue;
        const list = index.get(hit.line) ?? [];
        const same = list.find((l) => l.by === record);
        if (!same) list.push({ by: record, relation: t.relation });
        else if (STRENGTH.indexOf(t.relation) < STRENGTH.indexOf(same.relation)) same.relation = t.relation;
        index.set(hit.line, list);
      }
    }
    overturnCache.set(records, index);
  }
  return index.get(target.line) ?? [];
}

const laterPriors = (records, target) =>
  overturnedBy(records, target).map(({ by, relation }) => ({ relation, id: by.id ?? null, date: by.date, number: by.number, title: by.title }));

const shortName = (record) =>
  record.id ? `${record.id.slice(0, 8)} (${record.date})` : record.number === null ? record.date : `${record.date} (${record.number})`;

export function findRecord(records, selector) {
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(selector)) return records.find((r) => r.id === selector) ?? null;
  if (/^\d+$/.test(selector)) return records.find((r) => r.number === Number(selector)) ?? null;
  const dateAndNumber = /^(\d{4}-\d{2}-\d{2})(?: \((\d+)\))?$/.exec(selector);
  if (dateAndNumber) {
    return (
      records.find((r) => r.date === dateAndNumber[1] && (!dateAndNumber[2] || r.number === Number(dateAndNumber[2]))) ??
      null
    );
  }
  return null;
}

export function formatRecord(record, records, { file = 'docs/DECISIONS.md', full = false } = {}) {
  const id = record.number === null ? record.date : `${record.date} (${record.number})`;
  const lines = [`${record.sourceFile ?? file}:${record.sourceLine ?? record.line}  ${record.id ? `${record.id}  ` : ''}${id}  ${record.title}`];
  if (record.fields.decision) lines.push(`  decision:  ${full ? record.fields.decision : firstSentence(record.fields.decision)}`);
  if (record.fields.falsifier) lines.push(`  falsifier: ${full ? record.fields.falsifier : firstSentence(record.fields.falsifier)}`);
  if (record.fields.prior) lines.push(`  prior:     ${firstSentence(record.fields.prior, 140)}`);
  if (full && record.fields.dissent) lines.push(`  dissent:   ${record.fields.dissent}`);
  const relations = new Map();
  for (const { by, relation } of overturnedBy(records, record)) relations.set(relation, [...(relations.get(relation) ?? []), by]);
  for (const [relation, by] of relations) {
    lines.push(`  ${`${relation} by:`.padEnd(15)}${by.map(shortName).join(', ')} — read ${by.length === 1 ? 'it' : 'them'} before citing this as standing`);
  }
  const later = record.number === null ? [] : citedBy(records, record);
  if (later.length > 0) {
    lines.push(`  cited by:  ${later.map((r) => (r.number === null ? r.date : `${r.date} (${r.number})`)).join(', ')} — read these before citing it as standing`);
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = { terms: [], since: null, limit: 8, json: false, record: null, full: false };
  for (const arg of argv) {
    if (arg === '--json') args.json = true;
    else if (arg === '--full') args.full = true;
    else if (arg.startsWith('--since=')) args.since = arg.slice('--since='.length);
    else if (arg.startsWith('--limit=')) args.limit = Number(arg.slice('--limit='.length));
    else if (arg.startsWith('--record=')) args.record = arg.slice('--record='.length);
    else if (arg !== '--') args.terms.push(arg);
  }
  if (!Number.isFinite(args.limit) || args.limit <= 0) throw new Error('--limit must be a positive number');
  if (args.since && !/^\d{4}-\d{2}-\d{2}$/.test(args.since)) throw new Error('--since must be YYYY-MM-DD');
  return args;
}

export function runDecisionsFind(argv, io = console, { cwd = process.cwd() } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    io.error(`[decisions] ${error.message}`);
    return 2;
  }
  const file = 'docs/DECISIONS.md';
  let source;
  try { source = readLedgerSource(file, { root: cwd }); }
  catch (error) { io.error(error.message); return 2; }
  const records = parseLedger(source.content);
  const locations = new Map();
  for (const input of source.inputs.filter((p) => p.startsWith('docs/records/decisions/'))) {
    const raw = readFileSync(join(cwd, input), 'utf8');
    const end = raw.indexOf('\n---\n', 4);
    const id = /^id:\s*(\S+)/m.exec(raw.slice(0, end))?.[1];
    const parsed = parseLedger(raw.slice(end + 5));
    const sourceLine = raw.slice(0, end + 5).split('\n').length;
    if (parsed[0]) locations.set(`${parsed[0].date}\0${parsed[0].title}\0${parsed[0].body}`, { sourceFile: input, sourceLine, id });
  }
  const legacy = parseLedger(readFileSync(join(cwd, file), 'utf8'));
  for (const item of legacy) locations.set(`${item.date}\0${item.title}\0${item.body}`, { sourceFile: file, sourceLine: item.line });
  for (const record of records) Object.assign(record, locations.get(`${record.date}\0${record.title}\0${record.body}`));
  if (args.record !== null) {
    const record = findRecord(records, args.record);
    if (!record) {
      io.error(`[decisions] no record ${args.record}; use a number, a date, or "date (n)"`);
      return 1;
    }
    io.log(
      args.json
        ? JSON.stringify({ ...record, citedBy: citedBy(records, record).map((r) => r.line), overturnedBy: laterPriors(records, record) }, null, 2)
        : formatRecord(record, records, { file, full: true }),
    );
    return 0;
  }
  if (args.terms.length === 0) {
    io.error('[decisions] usage: pnpm decisions:find <terms...> [--since=YYYY-MM-DD] [--limit=N] [--json] | --record=<n|date> [--full]');
    return 2;
  }
  const hits = searchRecords(records, args.terms, { since: args.since, limit: args.limit });
  if (hits.length === 0) {
    io.log(`[decisions] no record matches ${args.terms.join(' ')}; if this is a new question, append a record rather than deciding in prose.`);
    return 1;
  }
  io.log(args.json ? JSON.stringify(hits.map((hit) => ({ ...hit, overturnedBy: laterPriors(records, hit) })), null, 2) : hits.map((hit) => formatRecord(hit, records, { file, full: args.full })).join('\n\n'));
  return 0;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = runDecisionsFind(process.argv.slice(2));
}
