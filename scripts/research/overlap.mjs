#!/usr/bin/env node
// Compares files with the sources they list and reports wording they share.
//
//   pnpm research:overlap -- <file>...
//
// It opens again only what an agent may open: a source whose host is `open` in
// `scripts/data/research-sources.json`, or is not listed there but stands in a research file's table
// as read. The sources of every file given count for all of them, so a post is checked together with
// the research file it was written from. Robots.txt is honoured, one page at a time, one request per
// site in three seconds. Pages stay in memory and are gone when the command ends.
//
// The unit is a word between spaces, for Korean too; Chinese and Japanese write none, so they are
// not compared. A run counts from eight words (our starting value), unless it stands in quotation
// marks in the file. It sees wording only: not structure, not a translation, not a paraphrase.
// Exit 1: a shared run was found. Exit 2: no source could be compared.

import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { collectMarkdownLinks } from '../lib/docs/doc-links.mjs';
import { SHARED_RUN, quotations, readResearch, wordsOf } from '../lib/research/research-file.mjs';
import { robotsAllow } from '../lib/research/robots.mjs';
import { judgeUrl } from '../lib/research/source-verdict.mjs';

const AGENT = 'research-overlap-check';
const GAP_MS = 3_000;
const LIMIT_MS = 20_000;
const MAX_BYTES = 8 * 1024 * 1024;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' };

/** The text of an HTML page, without its scripts and markup. */
export function pageText(html) {
  return html
    .replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, ' ')
    .replace(/<\/?(?:b|i|em|strong|a|span|code|mark|sup|sub|u|small)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
      const code = decimal ? Number(decimal) : parseInt(hex ?? '', 16);
      return ENTITIES[name?.toLowerCase()] ?? (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole);
    });
}

/** A file's own sentences: no frontmatter, addresses, link titles or recorded quotations. A quotation and a paragraph end break a run. */
export function ownText(raw) {
  const { body, sources } = readResearch(raw);
  let text = [body, ...sources.map(({ took }) => took ?? '')].join('\n\n');
  for (const { text: quote } of quotations(text)) text = text.replace(quote, '\n\n');
  return text.replace(/\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/g, '\n\n').split(/\n\s*\n/);
}

/** The longest runs of `least` words or more that stand in both texts. */
export function sharedRuns(paragraphs, source, least = SHARED_RUN) {
  const theirs = ` ${wordsOf(source).join(' ')} `;
  const runs = new Set();
  for (const paragraph of paragraphs) {
    const words = wordsOf(paragraph);
    for (let at = 0; at + least <= words.length; at += 1) {
      let size = least;
      if (!theirs.includes(` ${words.slice(at, at + size).join(' ')} `)) continue;
      while (at + size < words.length && theirs.includes(` ${words.slice(at, at + size + 1).join(' ')} `)) size += 1;
      runs.add(words.slice(at, at + size).join(' '));
      at += size - 1;
    }
  }
  return [...runs];
}

/** The sources to open again, and those left out with the reason. */
export function chooseSources(files) {
  const open = new Map();
  const left = new Map();
  for (const { raw } of files) {
    const { body, sources } = readResearch(raw);
    const known = new Map(sources.filter(({ url }) => url).map((source) => [source.url, source]));
    for (const url of new Set([...known.keys(), ...collectMarkdownLinks(body).map(({ target }) => target).filter((target) => /^https?:/.test(target))])) {
      const { refused, host, entry } = judgeUrl(url);
      const source = known.get(url);
      if (refused) left.set(url, `${host} is ${entry.verdict}`);
      else if (source && !['full', 'part'].includes(source.state)) left.set(url, `recorded as ${source.state}`);
      else if (entry === null && !source) left.set(url, 'not listed as open and not recorded in a source table');
      else open.set(url, source?.id ?? host);
    }
  }
  for (const url of open.keys()) left.delete(url);
  return { open, left };
}

const lastAsk = new Map();
const robots = new Map();

async function ask(url) {
  const { host } = new URL(url);
  await wait(Math.max(0, (lastAsk.get(host) ?? -Infinity) + GAP_MS - Date.now()));
  lastAsk.set(host, Date.now());
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(LIMIT_MS), headers: { 'user-agent': `${AGENT}/1`, accept: 'text/html, text/markdown, text/plain' } });
}

async function follow(url, { judge = true } = {}) {
  for (let hop = 0; hop < 5; hop += 1) {
    const verdict = judgeUrl(url);
    if (verdict.refused) throw new Error(`it leads to ${verdict.host}, which is ${verdict.entry.verdict}`);
    if (judge) await mayRead(url);
    const response = await ask(url);
    const next = response.status >= 300 && response.status < 400 && response.headers.get('location');
    if (!next) return response;
    url = new URL(next, url).href;
  }
  throw new Error('it redirects too often');
}

async function mayRead(url) {
  const { origin, pathname, search } = new URL(url);
  if (!robots.has(origin)) {
    const answer = await follow(`${origin}/robots.txt`, { judge: false });
    if (!answer.ok && !(answer.status >= 400 && answer.status < 500)) throw new Error(`its robots.txt answered ${answer.status}`);
    robots.set(origin, answer.ok ? await answer.text() : '');
  }
  if (!robotsAllow(robots.get(origin), AGENT, pathname + search)) throw new Error('its robots.txt asks programs to stay out');
}

async function readPage(url) {
  const response = await follow(url);
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (!/html|text\/|markdown|xml/.test(type)) throw new Error(`it is ${type.split(';')[0] || 'of no stated type'}, not a text page`);
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error('it is too long');
  return /html/.test(type) ? pageText(text) : text;
}

export async function main(argv, { read = readPage, log = console.log } = {}) {
  const names = argv.filter((arg) => arg !== '--');
  if (names.length === 0) {
    log('Usage: pnpm research:overlap -- <file>... (give a post together with the research file it was written from)');
    return 2;
  }
  const files = names.map((name) => ({ name, raw: readFileSync(name, 'utf8') }));
  const { open, left } = chooseSources(files);
  let compared = 0;
  let found = 0;
  for (const [url, id] of open) {
    let page;
    try {
      page = await read(url);
    } catch (error) {
      left.set(url, error.message);
      continue;
    }
    compared += 1;
    for (const { name, raw } of files) {
      for (const run of sharedRuns(ownText(raw), page)) {
        found += 1;
        log(`  ${name} shares ${run.split(' ').length} words with ${id} (${url}):\n    ${run}`);
      }
    }
  }
  for (const [url, reason] of left) log(`  not compared: ${url}: ${reason}`);
  const day = new Date().toISOString().slice(0, 10);
  log(`[research:overlap] ${found} shared run(s) of ${SHARED_RUN} words or more. Checked against ${compared} of ${open.size + [...left.keys()].filter((url) => !open.has(url)).length} listed source(s) on ${day}; wording only, so this does not show that a text is original.`);
  if (compared === 0) return 2;
  return found > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
