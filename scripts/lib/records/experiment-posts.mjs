// Experiment posts (`docs/experiments/*.md`): one permanent post per measured test. Two facts
// live here so the gate, the metadata check and the metrics listing agree: what a post's
// frontmatter may say, including the machine it ran on, and the only edit a committed post
// accepts: an appended `Follow-up` line, or a rewording that keeps what was measured.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { parseFrontmatter } from '../frontmatter-codec.mjs';

const EXPERIMENTS_DIR = 'docs/experiments';
export const EXPERIMENT_AREAS = Object.freeze(['naming', 'agents', 'formation', 'gate', 'harness', 'docs', 'product']);
const EXPERIMENT_METHODS = Object.freeze(['five-second-test', 'audit', 'bar', 'team-vs-single', 'incident', 'trial', 'research']);
const EXPERIMENT_VERDICTS = Object.freeze(['adopted', 'rejected', 'inconclusive', 'fixed']);
/** Keys a post carries beyond the common `title`, `doc_type`, `status`, `area`. */
export const EXPERIMENT_KEYS = Object.freeze(['id', 'date', 'subjects', 'method', 'metrics', 'verdict', 'links']);
/** Keys a post may carry that the kind does not require of every post: see `environmentProblems`. */
export const EXPERIMENT_OPTIONAL_KEYS = Object.freeze(['environment']);

/**
 * The first post date that must name its environment. Nobody can measure a past run's machine, so
 * the posts written before the key existed stay valid without it.
 */
export const ENVIRONMENT_REQUIRED_FROM = '2026-12-21';
/** Environment keys that hold a number, or `none` when they do not apply. */
export const ENVIRONMENT_NUMBERS = Object.freeze([
  'cpu_cores', 'performance_cores', 'memory_gb', 'load_avg_1m_start', 'load_avg_1m_max', 'concurrent_agent_sessions', 'worktrees',
]);
/** Environment keys that hold a string, or `none` when they do not apply. */
export const ENVIRONMENT_STRINGS = Object.freeze(['chip', 'os', 'node', 'pnpm', 'rustc', 'models', 'ci_runner', 'base_commit']);

const POST = /^docs\/experiments\/(\d{4}-\d{2}-\d{2}-[a-z0-9-]+)\.md$/;

/** A post is any dated Markdown file directly in `docs/experiments/`; the README is the index. */
export function isExperimentPost(repoPath) {
  return POST.test(repoPath.split('\\').join('/'));
}

/**
 * The one edit a committed post accepts: `Follow-up (YYYY-MM-DD): ... [text](YYYY-MM-DD-slug.md)`,
 * a dated line that links a newer post in the same folder.
 */
const FOLLOW_UP = /^Follow-up \((\d{4}-\d{2}-\d{2})\): .*\]\((?:\.\/)?(\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.md)\)\.?$/;

const DATE_LENGTH = 'YYYY-MM-DD'.length;
const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/**
 * Why `head` is not `base` plus appended follow-up lines, or null when it is. `postExists` answers
 * whether a linked post is present on the head side, so a follow-up cannot point at nothing; `self`
 * is the post's own path: a linked post is another one, of the same day or later. Two posts of one
 * day carry no order, since their names sort by title.
 */
export function appendOnlyProblem(base, head, { postExists = () => true, self = '' } = {}) {
  const before = normalize(base).trimEnd();
  const after = normalize(head);
  if (!after.startsWith(before)) return 'its committed text changed';
  const added = after.slice(before.length).split('\n').filter((line) => line.trim() !== '');
  for (const line of added) {
    const match = FOLLOW_UP.exec(line.trim());
    if (!match) return `appended a line that is not a dated Follow-up linking a newer post: ${line.trim().slice(0, 80)}`;
    const own = path.posix.basename(self);
    if (match[2] === own) return 'its follow-up links the post itself';
    if (match[2].slice(0, DATE_LENGTH) < own.slice(0, DATE_LENGTH)) return `its follow-up links ${match[2]}, which is older than the post itself`;
    if (!postExists(`${EXPERIMENTS_DIR}/${match[2]}`)) return `its follow-up links ${match[2]}, which does not exist`;
  }
  return null;
}

/** Says that a post was reworded, or what it stated wrongly. Both stand below the text. */
const REWORDED = /^Reworded \(\d{4}-\d{2}-\d{2}\): ./;
const CORRECTION = /^Correction \(\d{4}-\d{2}-\d{2}\): ./;
const NUMBER = /\d+(?:[.,:]\d+)*/g;
const REWORDABLE_KEYS = new Set(['title']);
/** Names of a change or a licence, which measure nothing: `#4700`, a commit hash, `CC BY 4.0`. */
const REFERENCE = /#\d+\b|\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b|\bCC BY \d\.\d\b/g;

const numbersIn = (text) => new Set((text.replace(REFERENCE, ' ').match(NUMBER) ?? []).map((number) => number.replace(/,(?=\d{3}(?!\d))/g, '')));
const linesOf = (text) => text.split('\n').map((line) => line.trim());

/**
 * Why `head` is not `base` in better words, or null when it is. What was measured stays: every
 * frontmatter key but the title, each dated line below the text, and no number the committed post
 * did not have. A number that was wrong is put right by a `Correction` line that says so.
 */
export function rewordingProblem(base, head, options = {}) {
  const before = parseFrontmatter(normalize(base)).frontmatter;
  const after = parseFrontmatter(normalize(head)).frontmatter;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!REWORDABLE_KEYS.has(key) && !isDeepStrictEqual(before[key], after[key])) return `its \`${key}\` changed; a rewording keeps every frontmatter key but the title`;
  }
  const lines = linesOf(normalize(head));
  if (!lines.some((line) => REWORDED.test(line))) return 'its text changed without a line `Reworded (YYYY-MM-DD): ...`';
  const kept = new Set(lines);
  const dropped = linesOf(normalize(base)).find((line) => (FOLLOW_UP.test(line) || CORRECTION.test(line)) && !kept.has(line));
  if (dropped) return `it lost a dated line: ${dropped.slice(0, 80)}`;
  const earlier = new Set(linesOf(normalize(base)));
  const followUps = lines.filter((line) => FOLLOW_UP.test(line) && !earlier.has(line));
  const followUpProblem = appendOnlyProblem('', followUps.join('\n'), options);
  if (followUpProblem) return followUpProblem;
  const known = numbersIn(normalize(base));
  const corrected = numbersIn(lines.filter((line) => CORRECTION.test(line)).join('\n'));
  const told = lines.filter((line) => !REWORDED.test(line) && !followUps.includes(line)).join('\n');
  const invented = [...numbersIn(told)].filter((number) => !known.has(number) && !corrected.has(number));
  return invented.length > 0 ? `it states numbers the committed post did not: ${invented.slice(0, 8).join(', ')}` : null;
}

/**
 * Problems for one branch diff. `entries` are `{ status, path }` with renames already expanded
 * into a deletion and an addition; `readBase(path)` returns the base-side text.
 */
export function postHistoryProblems(entries, { readBase, readHead, postExists }) {
  const problems = [];
  for (const { status, path: file } of entries) {
    if (!isExperimentPost(file)) continue;
    if (status === 'A') continue;
    if (status === 'D') problems.push(`${file}: a committed experiment post was deleted or renamed; posts are permanent`);
    else if (status !== 'M') problems.push(`${file}: a committed experiment post changed its file type or state (git status ${status}); posts are permanent`);
    else {
      const [base, head] = [readBase(file), readHead(file)];
      const appended = appendOnlyProblem(base, head, { postExists, self: file });
      const isReworded = appended !== null && !normalize(head).startsWith(normalize(base).trimEnd());
      const problem = isReworded ? rewordingProblem(base, head, { postExists, self: file }) : appended;
      if (problem) problems.push(`${file}: ${problem}`);
    }
  }
  return problems;
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isList = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item !== '');

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** `role: model effort` pairs joined by `; `, the one shape a flat frontmatter map can hold. */
const MODELS = /^[a-z][a-z0-9-]*: [a-z0-9][a-z0-9.-]* [a-z]+(?:; [a-z][a-z0-9-]*: [a-z0-9][a-z0-9.-]* [a-z]+)*$/;
const COMMIT = /^[0-9a-f]{7,40}$/;

/**
 * Why a post's `environment` cannot reproduce the run, as messages. Every key is present: one
 * that does not apply says `none`, so a missing key is a forgotten fact, not a silent default.
 */
function environmentProblems(environment, dated) {
  if (environment === undefined) {
    return dated >= ENVIRONMENT_REQUIRED_FROM
      ? [`is required on a post dated ${ENVIRONMENT_REQUIRED_FROM} or later; \`pnpm experiments:env\` prints it`]
      : [];
  }
  if (!isMap(environment)) return ['must be a map of the machine and tools the run used; `pnpm experiments:env` prints it'];
  const problems = [];
  for (const key of ENVIRONMENT_NUMBERS) {
    const value = environment[key];
    if (value === undefined) problems.push(`${key} is missing; write \`none\` when it does not apply`);
    else if (!isNumber(value) && value !== 'none') problems.push(`${key} is not a number or \`none\`: ${JSON.stringify(value)}`);
  }
  for (const key of ENVIRONMENT_STRINGS) {
    const value = environment[key];
    if (value === undefined) problems.push(`${key} is missing; write \`none\` when it does not apply`);
    else if (typeof value !== 'string' || value.trim() === '') problems.push(`${key} is not a string or \`none\`: ${JSON.stringify(value)}`);
  }
  if (typeof environment.models === 'string' && environment.models !== 'none' && !MODELS.test(environment.models)) {
    problems.push('models is not `role: model effort` pairs joined by `; `, for example "lead: opus xhigh; implementer: opus high"');
  }
  if (typeof environment.base_commit === 'string' && environment.base_commit !== 'none' && !COMMIT.test(environment.base_commit)) {
    problems.push(`base_commit is not a commit hash: ${environment.base_commit}`);
  }
  const known = new Set([...ENVIRONMENT_NUMBERS, ...ENVIRONMENT_STRINGS]);
  for (const key of Object.keys(environment)) {
    if (!known.has(key)) problems.push(`${key} is not an environment key (allowed: ${[...known].join(', ')})`);
  }
  return problems;
}

/** Frontmatter problems of one post, as `{ key, message }`. */
export function postSchemaProblems(repoPath, frontmatter) {
  const problems = [];
  const report = (key, message) => problems.push({ key, message });
  const id = POST.exec(repoPath)?.[1];
  if (!id) report('path', 'a post is named docs/experiments/YYYY-MM-DD-slug.md');
  if (id && frontmatter.id !== id) report('id', `must equal the file name, ${id}`);
  if (id && String(frontmatter.date) !== id.slice(0, 10)) report('date', `must equal the file name's date, ${id.slice(0, 10)}`);
  if (frontmatter.area !== undefined && !EXPERIMENT_AREAS.includes(frontmatter.area)) report('area', `"${frontmatter.area}" is not one of ${EXPERIMENT_AREAS.join(', ')}`);
  if (!EXPERIMENT_METHODS.includes(frontmatter.method)) report('method', `"${frontmatter.method}" is not one of ${EXPERIMENT_METHODS.join(', ')}`);
  if (!EXPERIMENT_VERDICTS.includes(frontmatter.verdict)) report('verdict', `"${frontmatter.verdict}" is not one of ${EXPERIMENT_VERDICTS.join(', ')}`);
  if (!isList(frontmatter.subjects)) report('subjects', 'must be a non-empty list of the agents, tabs or gates tested');
  if (!isList(frontmatter.links)) report('links', 'must be a non-empty list of pull requests, specs, decisions or records');
  const metrics = frontmatter.metrics;
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics) || Object.keys(metrics).length === 0) {
    report('metrics', 'must be a map of named numbers');
  } else {
    for (const [name, value] of Object.entries(metrics)) {
      if (!/^[a-z][a-z0-9_]*$/.test(name)) report('metrics', `${name} is not a snake_case name`);
      if (!isNumber(value)) report('metrics', `${name} is not a number`);
    }
  }
  if (id) for (const message of environmentProblems(frontmatter.environment, id.slice(0, 10))) report('environment', message);
  if (frontmatter.status !== 'historical') report('status', 'a post is `historical`: it records a measurement on its date and is never re-statused');
  return problems;
}

/** The reading order of every post; the template is `docs/.templates/experiment.md`. */
export const POST_SECTIONS = Object.freeze([
  'In short', 'Why we asked', 'How we tested', 'What we found', 'What we changed', 'What this does not show', 'Details', 'Sources',
]);
const OPTIONAL_SECTIONS = new Set(['Details']);
const SUMMARY_WORDS = Object.freeze({ least: 35, most: 120 });
const MOST_TITLE_LETTERS = 90;
const FOOTER = 'Written by AI agents from the sources above.';
const asOfLine = (date) => `This post describes our code and our ways of working as they were on ${date}, except where it names a later day.`;

/** What keeps a post from the template's shape, as messages; `body` is its text below the frontmatter. */
export function postShapeProblems({ title, date }, body) {
  const problems = [];
  const lines = linesOf(normalize(body).replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1.*$/gm, ''));
  if (String(title).length > MOST_TITLE_LETTERS) problems.push(`its title has ${String(title).length} letters, at most ${MOST_TITLE_LETTERS}`);
  if (/\?$/.test(String(title))) problems.push('its title asks; it has to say what was found');
  if (lines.find((line) => line !== '') !== `# ${title}`) problems.push('its first line is not `# ` and the title');
  const sections = lines.filter((line) => line.startsWith('## ')).map((line) => line.slice(3));
  const wanted = POST_SECTIONS.filter((section) => !OPTIONAL_SECTIONS.has(section) || sections.includes(section));
  if (!isDeepStrictEqual(sections, wanted)) problems.push(`its sections are "${sections.join('", "')}"; the template has "${wanted.join('", "')}"`);
  const summary = lines.slice(lines.indexOf('## In short') + 1, lines.indexOf('## Why we asked')).filter((line) => line !== '');
  if (summary.some((line) => /^(?:[-*|>#]|\d+\.) ?/.test(line))) problems.push('"In short" has to be sentences, without a list, table or heading');
  const summaryWords = summary.join(' ').split(/\s+/).filter(Boolean).length;
  if (summaryWords < SUMMARY_WORDS.least || summaryWords > SUMMARY_WORDS.most) problems.push(`"In short" has ${summaryWords} words; it takes ${SUMMARY_WORDS.least} to ${SUMMARY_WORDS.most}`);
  for (const line of [FOOTER, asOfLine(date)]) if (!lines.includes(line)) problems.push(`it lacks the closing line "${line}"`);
  return problems;
}

/** Every post's aggregation fields, in file-name order: the data a Harness view reads. */
export function readExperimentPosts(root) {
  let names;
  try {
    names = readdirSync(path.join(root, EXPERIMENTS_DIR));
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  return names
    .map((name) => `${EXPERIMENTS_DIR}/${name}`)
    .filter(isExperimentPost)
    .sort()
    .map((file) => {
      const { frontmatter } = parseFrontmatter(readFileSync(path.join(root, file), 'utf8'));
      const problems = postSchemaProblems(file, frontmatter).map(({ key, message }) => `${key} ${message}`);
      const fields = Object.fromEntries(['id', 'date', 'title', 'area', ...EXPERIMENT_KEYS.slice(2), ...EXPERIMENT_OPTIONAL_KEYS].map((key) => [key, frontmatter[key] ?? null]));
      return { file, ...fields, problems };
    });
}
