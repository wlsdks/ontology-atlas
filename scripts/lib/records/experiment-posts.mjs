// Experiment posts (`docs/experiments/*.md`): one permanent post per measured test. Two facts
// live here so the gate, the metadata check and the metrics listing agree: what a post's
// frontmatter may say, and the only edit a committed post accepts (an appended `Follow-up` line).

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parseFrontmatter } from '../frontmatter-codec.mjs';

const EXPERIMENTS_DIR = 'docs/experiments';
export const EXPERIMENT_AREAS = Object.freeze(['naming', 'agents', 'formation', 'gate', 'harness', 'docs', 'product']);
const EXPERIMENT_METHODS = Object.freeze(['five-second-test', 'audit', 'bar', 'team-vs-single', 'incident', 'trial', 'research']);
const EXPERIMENT_VERDICTS = Object.freeze(['adopted', 'rejected', 'inconclusive', 'fixed']);
/** Keys a post carries beyond the common `title`, `doc_type`, `status`, `area`. */
export const EXPERIMENT_KEYS = Object.freeze(['id', 'date', 'subjects', 'method', 'metrics', 'verdict', 'links']);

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

const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/**
 * Why `head` is not `base` plus appended follow-up lines, or null when it is. `postExists` answers
 * whether a linked post is present on the head side, so a follow-up cannot point at nothing; `self`
 * is the post's own path, whose file name a linked post must sort after (dated names sort by date).
 */
export function appendOnlyProblem(base, head, { postExists = () => true, self = '' } = {}) {
  const before = normalize(base).trimEnd();
  const after = normalize(head);
  if (!after.startsWith(before)) return 'its committed text changed; only an appended `Follow-up (YYYY-MM-DD): ... [newer post](YYYY-MM-DD-slug.md)` line is allowed';
  const added = after.slice(before.length).split('\n').filter((line) => line.trim() !== '');
  for (const line of added) {
    const match = FOLLOW_UP.exec(line.trim());
    if (!match) return `appended a line that is not a dated Follow-up linking a newer post: ${line.trim().slice(0, 80)}`;
    if (match[2] <= path.posix.basename(self)) return `its follow-up links ${match[2]}, which is not newer than the post itself`;
    if (!postExists(`${EXPERIMENTS_DIR}/${match[2]}`)) return `its follow-up links ${match[2]}, which does not exist`;
  }
  return null;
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
      const problem = appendOnlyProblem(readBase(file), readHead(file), { postExists, self: file });
      if (problem) problems.push(`${file}: ${problem}`);
    }
  }
  return problems;
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isList = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && item !== '');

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
  if (frontmatter.status !== 'historical') report('status', 'a post is `historical`: it records a measurement on its date and is never re-statused');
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
      const fields = Object.fromEntries(['id', 'date', 'title', 'area', ...EXPERIMENT_KEYS.slice(2)].map((key) => [key, frontmatter[key] ?? null]));
      return { file, ...fields, problems };
    });
}
