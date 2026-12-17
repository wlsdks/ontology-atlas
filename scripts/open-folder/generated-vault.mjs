/**
 * Notes put together at random, the same on every run, for the answers `write-golden.mjs` records:
 * each slot of a note (a frontmatter key, a paragraph, a link) draws from the spellings a person, an
 * agent or another program writes, so two readers that differ on one of them differ here.
 */

/** A 32-bit generator (xorshift); the same seed draws the same notes everywhere. */
export function createDraws(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 2 ** 32;
  };
  const below = (limit) => Math.floor(next() * limit);
  return { below, chance: (share) => next() < share, pick: (items) => items[below(items.length)] };
}

const KIND_FOLDERS = [['domains', 'domain'], ['capabilities', 'capability'], ['elements', 'element'], ['projects', 'project'], ['documents', 'document']];
const WORDS = ['order', 'Payment Flow', 'refund', '\u{ACB0}\u{C81C}', '\u{D658}\u{BD88} \u{C815}\u{CC45}', 'cart', 'Ångström', 'search', '\u{AC80}\u{C0C9}\u{C5B4}', 'ship-ping', 'tax_rate', 'ID', 'résumé', '\u{AC00}\u{ACA9}', '\u{C7A5}\u{BC14}\u{AD6C}\u{B2C8}', 'x2', '10', '2'];
const TITLES = ['Payment flow', 'Keeps the cart (checkout, legacy)', '\u{ACB0}\u{C81C} \u{D750}\u{B984}', '"Quoted: title"', "'single'", 'src/features/user-auth/index.ts', '.claude/skills/ontology-sync/SKILL.md', 'mcp/src/index.js', 'lib/utils/api/http.ts', 'A (b) (c)', '2048', 'true', ' (leading)', 'Σίσυφος ΟΔΟΣ', 'src/parseHTTPBody2Json.ts', 'docs/a b.md'];
const PARAGRAPHS = [
  'Takes an order from the cart to a paid receipt, and gives the money back when it fails twice.',
  'Short.',
  'First line\nsecond line with `code` and **bold**.\n\nAnother paragraph.',
  '    indented code first',
  'A line\n    continued with an indent\nand a third',
  '> A quote first\n\nthen prose that defines the thing in more than eight words here.',
  '- a list first\n- second\n\nprose after',
  '| a | b |\n|---|---|\n| 1 | 2 |',
  'Setext title\n===\n\nProse under it, with enough words to count as a definition of something new.',
  '![image](a.png)\n\nafter the image',
  '<div>html</div>',
  '[ref]: https://example.com\n\ntext',
  '---\n\nafter a rule',
  '***\n\nafter stars',
  '1. one\n2. two',
  '\u{B450} \u{BB38}\u{C7A5}\u{C73C}\u{B85C} \u{B41C} \u{C124}\u{BA85}\u{C774}\u{B2E4}. \u{C8FC}\u{BB38}\u{C744} \u{BC1B}\u{C544} \u{C601}\u{C218}\u{C99D}\u{AE4C}\u{C9C0} \u{C774}\u{C5B4} \u{C900}\u{B2E4}.',
  'tabs\tand no-break　spaces   collapse',
  '```js\n# not a title\n## Includes\n```\n\nafter a fence',
  '~~~\n## Excludes\n~~~\n\nafter tildes',
  'Reads `src/a.ts:L10-L20` and src/b.ts:L3, Note:L1.',
  'Reads app/[locale]/page.tsx:L4.',
  'Note:L1 only',
  '',
];
const SECTIONS = [
  '## Definition\n\nThe ability to move money between two accounts without losing a cent on the way.',
  '## Definition ##\n\nShort one.',
  '## Definition\n- a list, not a paragraph, yet prose that says what this thing really does',
  '## Includes\n\n- Charging a card',
  '## Includes\n\n- <one thing this capability can do>',
  '## Out of scope\n\n- Refunds were not read in this pass.',
  '## Excludes\n\n- Does not ship goods.',
  '## Uncertainty\n\n- The retry limit.',
  '## Uncertainty\n\nNot mapped yet: 3 of 12 areas, 40 of 210 abilities.\n',
  '## Uncertainty\n\n- Not mapped yet: 3 of 12 areas\n- Not mapped yet: 1 of 2 areas, 1 of 3 abilities.',
  '## uncertainty\n\n  * not mapped yet: 13 of 12 areas, 40 of 210 abilities.',
  '## What it is:\n\nA place for words that say what the thing is, in more than eight words.',
  '### Open questions\n\n> none so far',
  '## Competency answers\n\n- Evidence: `src/pay.ts`, `docs/a.md`\n- Paths: `z/last.ts`, `B/first.ts`, `a/second.ts`\n\n### Deeper\n\n- Paths: `still/inside.ts`\n\n## Next\n\n- Paths: `out/side.ts`',
  '## Competency answers\n- Evidence: `source:src/pay.ts#L1-L9@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef`',
  '## Competency answers\n- Paths: `../up.ts`',
  '# Second title\n\nlead again after a title',
];
const LINKS = [
  (slug) => `[link](./${slug}.md)`,
  (slug) => `[link](../${slug}.md#anchor)`,
  (slug) => `[[${slug}]]`,
  (slug) => `[[${slug}|shown]]`,
  (slug) => `[[${slug}#part]] and [[ ${slug} ]]`,
  () => '[web](https://example.com/a.md) [anchor](#x) [pdf](a.pdf)',
  () => '[[src:sources/plan.pdf#1]]',
  () => '[up](../../../../outside.md) [odd](a/./b//c.md)',
  (slug) => `[bracket [in] side](${slug}.md) ![img](${slug}.md)`,
  (slug) => `[[${slug}\n]] [multi\nline](${slug}.md)`,
];
const RELATION_KEYS = ['domains', 'capabilities', 'elements', 'contains', 'relates', 'describes', 'dependencies', 'depends_on', 'broader'];
/** The spellings every JavaScript engine reads alike: what another text means is left to each. */
const DATES = ['2026-01-02', '2026-01-02T03:04:05Z', '2026-01-02T03:04:05.678+09:00', '2026-01', '2026', 'not a date', '2026-13-01', '1700000000000', '"2026-01-02 03:04"', '-000001-01-01T00:00:00Z', '"2026/1/2"'];

const textOr = (draws, share, line) => (draws.chance(share) ? [line()] : []);

/** One way to spell a reference to `slug`: whole, by its last part, with `.md`, or as a name. */
function reference(draws, slug) {
  const tail = slug.slice(slug.lastIndexOf('/') + 1);
  return draws.pick([slug, slug, slug, tail, tail, `${slug}.md`, ` ${slug} `, draws.pick(WORDS), `domains/${draws.pick(WORDS)}`, `elements/src/${tail}.ts`, `nowhere/${tail}`, tail.toUpperCase()]);
}

function listOf(draws, items) {
  if (draws.chance(0.4)) return ` [${items.map((item) => (/[,\]]/.test(item) ? JSON.stringify(item) : item)).join(', ')}]`;
  return `\n${items.map((item) => `  - ${draws.chance(0.2) ? JSON.stringify(item) : item}`).join('\n')}`;
}

/** The text of a note at `slug` that may name any of `slugs`. */
export function drawnNote(draws, slug, kind, slugs) {
  const lines = [];
  if (kind && !draws.chance(0.03)) lines.push(`kind: ${draws.chance(0.04) ? `" ${kind} "` : draws.chance(0.03) ? 'Custom Kind' : kind}`);
  if (draws.chance(0.8)) lines.push(`title: ${draws.chance(0.7) ? `${draws.pick(WORDS)} ${draws.below(900)}` : draws.pick(TITLES)}`);
  if (draws.chance(0.25)) lines.push(`slug: ${draws.pick([slug, slug.slice(slug.lastIndexOf('/') + 1), `named-${draws.below(40)}`, '" "', '12'])}`);
  if (draws.chance(0.3)) lines.push(`display_ko: ${draws.pick(['\u{ACB0}\u{C81C}', '" \u{D658}\u{BD88} "', '""', 'bad\u0085name', '7'])}`);
  if (draws.chance(0.2)) lines.push(`display_en: ${draws.pick(['Payment', 'Cart line'])}`);
  if (draws.chance(0.06)) lines.push(`display: ${draws.pick(['Short name', '" "', '9'])}`);
  if (draws.chance(0.2)) lines.push(`description: ${draws.pick(['What it says it does.', '" padded "', '""', '12', '|\n  two\n  lines'])}`);
  if (draws.chance(0.3)) lines.push(`tags: ${draws.pick(['[a, b]', 'one two  three', '"a, b , c"', '\n  - \u{D55C}\u{AE00}\n  - a', '5', '[]', '[a, a]'])}`.replace(': \n', ':\n'));
  if (draws.chance(0.1)) lines.push(`created_by: ${draws.pick(['human', 'agent:codex', '" agent:x "', '3'])}`);
  if (slugs.length > 0) {
    if (draws.chance(0.5)) lines.push(`domain: ${reference(draws, draws.pick(slugs))}`);
    const named = [];
    for (const key of RELATION_KEYS) {
      if (!draws.chance(0.22)) continue;
      const items = Array.from({ length: 1 + draws.below(3) }, () => reference(draws, draws.pick(slugs)));
      named.push(...items);
      lines.push(draws.chance(0.05) ? `${key}: ${items[0]}` : `${key}:${listOf(draws, items)}`);
    }
    if (named.length > 0 && draws.chance(0.3)) lines.push(`relation_notes:\n${named.slice(0, 2).map((name) => `  ${JSON.stringify(name)}: ${draws.pick(['because it calls it', '" "', '"why, at length"'])}`).join('\n')}`);
  }
  if (kind === 'project' || slug.startsWith('projects/')) {
    lines.push(...textOr(draws, 0.3, () => `name: ${draws.pick(['Store', '2048', '" "'])}`));
    lines.push(...textOr(draws, 0.3, () => `category: ${draws.pick(['" tools "', 'web', '1'])}`));
    lines.push(...textOr(draws, 0.3, () => `status: ${draws.pick(['active', '""'])}`));
    lines.push(...textOr(draws, 0.3, () => `isHub: ${draws.pick(['true', 'True', '"TRUE"', 'false', '1'])}`));
    lines.push(...textOr(draws, 0.3, () => `stack: ${draws.pick(['[rust, react]', '"a , b,c"', 'one'])}`));
    lines.push(...textOr(draws, 0.2, () => `detail: ${draws.pick(['long text', '4'])}`));
    lines.push(...textOr(draws, 0.2, () => `owner: ${draws.pick(['"@me"', '4'])}`));
    lines.push(...textOr(draws, 0.1, () => 'icon: box'));
    for (const key of ['createdAt', 'updatedAt', 'startedAt', 'launchedAt']) lines.push(...textOr(draws, 0.35, () => `${key}: ${draws.pick(DATES)}`));
    if (draws.chance(0.2)) lines.push(`positionX: ${draws.pick(['10', '"12.5"', 'abc', '""', '0x10', '1e3'])}`, `positionY: ${draws.pick(['-4', '"7"', 'true'])}`);
    if (draws.chance(0.2)) lines.push(`position: ${draws.pick(['{ x: 1, y: 2.5 }', '{ x: "3", y: 4 }', '{ x: 1 }', '5'])}`);
  }
  if (draws.chance(0.03)) lines.push('not a key line');
  const frontmatter = lines.length > 0 && !draws.chance(0.02) ? `---\n${lines.join('\n')}\n---\n` : '';
  const body = [];
  const title = /^title: (.*)$/m.exec(frontmatter)?.[1];
  if (draws.chance(0.6)) body.push(`# ${draws.chance(0.8) && title ? title : draws.pick(TITLES)}`);
  if (draws.chance(0.2)) body.push(draws.pick(SECTIONS));
  body.push(draws.pick(PARAGRAPHS));
  for (let count = draws.below(4); count > 0; count -= 1) body.push(draws.pick(SECTIONS));
  if (slugs.length > 0) for (let count = draws.below(3); count > 0; count -= 1) body.push(draws.pick(LINKS)(draws.pick(slugs)));
  const text = `${frontmatter}${draws.chance(0.9) ? '\n' : ''}${body.join('\n\n')}${draws.chance(0.8) ? '\n' : ''}`;
  if (draws.chance(0.03)) return `﻿${text}`;
  return draws.chance(0.05) ? text.replace(/\n/g, '\r\n') : text;
}

/** Where note `at` of `count` lies, and its kind. */
function place(draws, at) {
  const name = `${draws.pick(WORDS).replace(/ /g, draws.pick([' ', '-']))}-${at}`;
  if (draws.chance(0.05)) return { slug: name, kind: draws.pick(['project', 'document', null]) };
  if (draws.chance(0.04)) return { slug: `wiki/${name}`, kind: null };
  if (draws.chance(0.04)) return { slug: `ontology/capabilities/${name}`, kind: 'capability' };
  const [folder, kind] = KIND_FOLDERS[draws.pick([0, 1, 1, 1, 2, 2, 2, 2, 4]) ?? 0];
  const nested = draws.chance(0.15) ? `${folder}/${draws.pick(WORDS)}` : folder;
  return { slug: `${nested}/${name}`, kind };
}

/** `count` notes at random places, as `[path, text]`, the paths all different in any letter case. */
export function generatedNotes(seed, count) {
  const draws = createDraws(seed);
  const places = Array.from({ length: count }, (_, at) => place(draws, at));
  places.push({ slug: 'projects/store', kind: 'project' }, { slug: 'projects/second', kind: 'project' });
  const slugs = places.map(({ slug }) => slug);
  return places.map(({ slug, kind }) => [`${slug}.md`, drawnNote(draws, slug, kind, slugs)]);
}
