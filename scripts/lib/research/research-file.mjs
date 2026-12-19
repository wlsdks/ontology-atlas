// Reads a file of `docs/research/` and says what breaks its rules: every source has its terms, none
// was read against them, and a quotation stays short. Facts a machine can derive, never the prose.
// `docs/research/README.md` states the shape.

import { stripFencedBlocks } from '../docs/doc-links.mjs';
import { judgeUrl } from './source-verdict.mjs';

const QUOTE_LIMIT = 25;
/** From this many words on, a quotation is recorded, and a shared run counts as an overlap. */
export const SHARED_RUN = 8;

const COLUMNS = ['Id', 'Source', 'Author, published', 'Read', 'Licence or terms', 'What we took', 'Words', 'Strength'];
const READ = /^(\d{4}-\d{2}-\d{2}), (full|part|search result|refused|terms page)(?:, (agent|api|person))?$/;
const WORDS = ['ours', 'quoted', 'none'];
const STRENGTH = ['measured', 'asserted', 'rule', 'none'];

export const wordsOf = (text) => text.normalize('NFKC').toLowerCase().split(/\s+/).map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim());

/** `{ body, sources, header }`: the text above the last `## Sources`, and its table as rows. */
export function readResearch(raw) {
  const text = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const at = text.lastIndexOf('\n## Sources');
  if (at === -1) return { body: text, sources: [], header: null };
  const table = text.slice(at).split('\n').filter((line) => line.trim().startsWith('|'));
  const sources = table.slice(2).map((line) => {
    const [id, source, published, read, terms, took, words, strength] = cells(line);
    const link = /^\[(.+)\]\((https?:\/\/[^\s)]+(?:\([^\s)]*\)[^\s)]*)?)\)$/.exec(source ?? '');
    const state = READ.exec(read ?? '');
    return { id, title: link?.[1], url: link?.[2], published, read, readOn: state?.[1], state: state?.[2], by: state?.[3] ?? 'agent', terms, took, words, strength };
  });
  return { body: text.slice(0, at), sources, header: table[0] ? cells(table[0]) : null };
}

/** Every quotation in a text, with the paragraph it stands in: “…”, "…" and a `>` block. */
export function quotations(markdown) {
  const text = stripFencedBlocks(markdown).join('\n').replace(/`[^`]*`/g, ' ');
  return text.split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.|\|)\s)/).flatMap((paragraph) => {
    if (/^\s*>/.test(paragraph)) return [{ text: paragraph.replace(/^\s*>\s?/gm, ''), paragraph }];
    return [...paragraph.matchAll(/“([^”]+)”|"([^"]+)"|「([^」]+)」/g)].map((match) => ({ text: match[1] ?? match[2] ?? match[3], paragraph }));
  });
}

/** `[{ file, key, message }]`, empty when the file keeps every rule. */
export function researchFileProblems(file, raw, judge = judgeUrl) {
  const problems = [];
  const report = (key, message) => problems.push({ file, key, message });
  const { body, sources, header } = readResearch(raw);
  if (header === null || header.join('|') !== COLUMNS.join('|') || sources.length === 0) {
    report('sources', `ends with "## Sources" and a table with the columns ${COLUMNS.join(' | ')}`);
    return problems;
  }
  const cited = new Set([...body.matchAll(/\bS\d+\b/g)].map(([id]) => id));
  const ids = new Set();
  for (const source of sources) {
    const { id, url, published, state, by, terms, took, words, strength } = source;
    const say = (message) => report(id ?? 'sources', message);
    if (!/^S\d+$/.test(id ?? '')) say('a source id is S and a number');
    if (ids.has(id)) say('is used for two sources');
    ids.add(id);
    if (!cited.has(id)) say('is not cited in the text; remove it or say what it supports');
    if (!url) say('the source is one link, [title](https://...)');
    if (!/^.+, (?:\d{4}(?:-\d{2}){0,2}|undated)$/.test(published ?? '')) say('names the author and the date, "Name, 2026-12-01" or "Name, undated"');
    if (!state) say('"Read" is "2026-12-19, full" (or part, search result, refused, terms page), with ", api" or ", person" when it was not an agent');
    if (!terms || /^(?:[-–—?]*|tbd|unknown|n\/a)$/i.test(terms)) say('names its licence or terms; "no licence seen" is an answer, an empty cell is not');
    if (!took || /^[-–—?]*$/.test(took)) say('says what we took from it, in our words, or "nothing"');
    if (!WORDS.includes(words)) say(`"Words" is one of ${WORDS.join(', ')}`);
    if (!STRENGTH.includes(strength)) say(`"Strength" is one of ${STRENGTH.join(', ')}`);
    if (!url) continue;
    const { refused, host, entry } = judge(url);
    if (!refused) continue;
    if (entry.verdict === 'never') say(`links to ${host}, which is never opened or linked: ${entry.reason}`);
    else if (state === 'terms page') {
      if (url !== entry.terms) say(`${url} is not the page of terms the list names for ${host}`);
    } else if (['full', 'part'].includes(state) && by !== 'person') say(`cites ${host} as read, but the host is ${entry.verdict} for agents; read by ", person" or label it refused`);
  }
  for (const id of cited) if (!ids.has(id)) report(id, 'is cited but not in the table');
  if (/\]\(https?:\/\/|<https?:\/\//.test(stripFencedBlocks(body).join('\n'))) report('links', 'web links stand only in the source table; cite the id in the text');
  for (const quote of quotations(body)) {
    const count = wordsOf(quote.text).length;
    const start = `"${quote.text.trim().slice(0, 40)}..."`;
    if (count > QUOTE_LIMIT) report('quotation', `${start} has ${count} words; the limit is ${QUOTE_LIMIT}`);
    if (count > 1 && /[.!?]["')]?\s+\S/.test(quote.text.trim())) report('quotation', `${start} is more than one sentence`);
    if (count >= SHARED_RUN && !sources.some(({ id, words }) => words === 'quoted' && new RegExp(`\\b${id}\\b`).test(quote.paragraph))) {
      report('quotation', `${start} is not recorded: name its source beside it and set that source's "Words" to quoted`);
    }
  }
  return problems;
}
