#!/usr/bin/env node
// Checks an experiment post before it is published as a blog post: no secret, no personal data
// (home-directory paths, emails, handles, internal host names, addresses), no blockquote, no
// quotation longer than a few words, no image loaded from another site, and a limits section.
// Names of companies, products and people are a writer rule (`tech-writer`, Publication hygiene):
// no pattern finds them without a list of them. The writer runs it; it is not a CI gate.
//
//   pnpm experiments:publish-check [-- <post>...]   (default: posts changed against origin/main)
//
// A post already on the base may change only by an appended Follow-up line, so a changed post is
// checked on its added lines; text nobody may edit is not reported again.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { stripFencedBlocks } from '../lib/docs/doc-links.mjs';
import { isExperimentPost } from '../lib/records/experiment-posts.mjs';
import { wordsOf } from '../lib/research/research-file.mjs';

/** A quotation of more words than this is someone's expression, not a label: paraphrase it. */
export const QUOTE_MAX_WORDS = 6;
/** The heading `docs/experiments/README.md` gives the limits section. */
const LIMITS_HEADING = /^##\s+What it does not show\s*$/;

// Secret formats, by shape rather than issuer: key blocks, prefixed access tokens, signed web
// tokens, bearer headers, credentials or signatures in a URL, and a long value assigned to a
// secret-named key. A finding prints the kind and a masked start, never the value.
const SECRETS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['access token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|[a-z]{2,10}_pat_[A-Za-z0-9_]{30,}|glpat-[A-Za-z0-9_-]{20,}|xox[abposr]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})/],
  ['signed web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['bearer credential', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ['credential in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ['signed URL', /[?&](?:x-[a-z]+-signature|signature|sig|token|access_token|api_?key|key)=[^&\s)]{8,}/i],
  ['assigned secret', /\b(?:api[_-]?key|client[_-]?secret|secret|token|password|passwd)["']?\s*[:=]\s*["']?(?=[A-Za-z0-9/+_.-]*\d)(?=[A-Za-z0-9/+_.-]*[A-Za-z])[A-Za-z0-9/+_.-]{16,}/i],
];

// Reserved names for examples, which identify no one.
const EXAMPLE_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid|localhost)$/i;
const EXAMPLE_ADDRESS = /^(?:127\.|0\.0\.0\.0$|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/;

const PERSONAL = [
  ['home-directory path', /(?:\/Users\/|\/home\/|\b[A-Za-z]:\\Users\\)(?!<)[^\s/\\`'")\]]+/g, () => true],
  ['email address', /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g, (match) => !EXAMPLE_DOMAIN.test(match[1])],
  ['handle', /(?<![\w.@/:+-])@[A-Za-z0-9][A-Za-z0-9-]{0,38}\b(?!\/)/g, () => true],
  ['internal host name', /\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:local|internal|lan|corp|intranet)\b(?!\.?[\w-])/g, () => true],
  ['IP address', /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g, (match) => match[0].split('.').every((octet) => Number(octet) <= 255) && !EXAMPLE_ADDRESS.test(match[0])],
];

// Names whose owners ask for a notice at the foot of the page (`docs/experiments/README.md`,
// Publishing); a notice line names them, saying whose trademarks they are.
const NOTICE_NAMES = ['Node.js', 'Tauri', 'Git'];
const NOTICE = /\btrademarks? of\b/i;

const EXTERNAL_IMAGE = [/!\[[^\]]*\]\(\s*<?(?:[a-z][a-z0-9+.-]*:)?\/\//i, /<img\b[^>]*\bsrc\s*=\s*["']?(?:[a-z][a-z0-9+.-]*:)?\/\//i];
const QUOTE = /“([^”]+)”|"([^"]+)"/g;

const mask = (value) => `${value.slice(0, 4)}…`;
const blankInlineCode = (line) => line.replace(/`[^`]*`/g, (code) => ' '.repeat(code.length));

/** The number of frontmatter lines, so body findings keep the file's line numbers. */
function frontmatterLines(lines) {
  if (lines[0]?.replace(/^\uFEFF/, '') !== '---') return 0;
  const end = lines.indexOf('---', 1);
  return end === -1 ? 0 : end + 1;
}

/**
 * Every finding in one post, as `{ line, kind, message }` in line order; empty when it may go out.
 * With `addedLines` (1-based line numbers) only findings on those lines count, and the post-level
 * limits rule is skipped: the rest of the post was checked when it was added.
 */
export function publishFindings(text, { addedLines } = {}) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const findings = [];
  const isChecked = (line) => !addedLines || addedLines.has(line);
  const report = (line, kind, message) => {
    if (isChecked(line)) findings.push({ line, kind, message });
  };

  // Secrets and personal data: every line, frontmatter and code blocks included.
  lines.forEach((line, index) => {
    for (const [kind, pattern] of SECRETS) {
      const match = pattern.exec(line);
      if (match) report(index + 1, 'secret', `${kind} (${mask(match[0])}); remove it, and rotate it if it was real`);
    }
    for (const [kind, pattern, counts] of PERSONAL) {
      const scanned = kind === 'handle' ? blankInlineCode(line) : line;
      for (const match of scanned.matchAll(pattern)) {
        if (counts(match)) report(index + 1, 'personal data', `${kind} ${match[0]}; use a role or a placeholder`);
      }
    }
  });

  // Prose: the body outside code, as the reader sees it.
  const skip = frontmatterLines(lines);
  const body = stripFencedBlocks(lines.join('\n')).map((line, index) => (index < skip ? '' : blankInlineCode(line)));
  body.forEach((line, index) => {
    if (/^ {0,3}>/.test(line)) report(index + 1, 'blockquote', 'a blockquote reads as a quotation; say it in our own words');
    if (EXTERNAL_IMAGE.some((pattern) => pattern.test(line))) report(index + 1, 'external image', 'an image from another site; use only our own pictures, committed beside the post');
  });
  let start = 0;
  for (let index = 0; index <= body.length; index += 1) {
    if (index < body.length && body[index].trim() !== '') continue;
    const paragraph = body.slice(start, index).join('\n');
    for (const match of paragraph.matchAll(QUOTE)) {
      const quoted = match[1] ?? match[2];
      const count = wordsOf(quoted).length;
      if (count <= QUOTE_MAX_WORDS) continue;
      const line = start + paragraph.slice(0, match.index).split('\n').length;
      const lastLine = line + match[0].split('\n').length - 1;
      const addedLine = Array.from({ length: lastLine - line + 1 }, (_, offset) => line + offset).find(isChecked);
      if (addedLine !== undefined) report(addedLine, 'quotation', `"${quoted.replace(/\s+/g, ' ').trim().slice(0, 40)}..." has ${count} words (at most ${QUOTE_MAX_WORDS}); paraphrase it`);
    }
    start = index + 1;
  }
  const notices = lines.filter((line) => NOTICE.test(line));
  for (const name of NOTICE_NAMES) {
    const mention = new RegExp(`(?<![\\w.])${name.replace('.', '\\.')}(?![\\w])`);
    const first = body.findIndex((line, index) => isChecked(index + 1) && mention.test(line) && !NOTICE.test(line));
    if (first !== -1 && !notices.some((line) => mention.test(line))) {
      report(first + 1, 'trademark notice', `names ${name} but no footer line says "${name}® ... trademarks of their respective owners"`);
    }
  }
  if (!addedLines && !lines.some((line) => LIMITS_HEADING.test(line))) {
    const sources = lines.findIndex((line) => /^##\s+Sources\s*$/.test(line));
    report(sources === -1 ? lines.length : sources + 1, 'limits', 'no "## What it does not show" section; every post names its limits');
  }
  return findings.sort((a, b) => a.line - b.line);
}

function git(args, root) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** The working tree's line numbers that `git diff -U0` output adds, from its hunk headers. */
export function addedLinesOf(diff) {
  const added = new Set();
  for (const [, start, count = '1'] of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let offset = 0; offset < Number(count); offset += 1) added.add(Number(start) + offset);
  }
  return added;
}

/**
 * Posts added or changed against the merge base with `base`, committed or not, untracked included,
 * as `{ post, addedLines }`: `addedLines` is null for a post to check whole (added, renamed or
 * untracked) and the added line numbers for a post that was already on the base.
 */
export function changedPosts(root, base = 'origin/main') {
  const from = git(['merge-base', 'HEAD', base], root);
  const posts = new Map();
  const changed = git(['diff', '--name-status', '--diff-filter=AMR', from, '--', 'docs/experiments'], root);
  for (const entry of changed.split('\n').filter(Boolean)) {
    const fields = entry.split('\t');
    const post = fields.at(-1);
    if (!isExperimentPost(post)) continue;
    const addedLines = fields[0] === 'M' ? addedLinesOf(git(['diff', '-U0', '--no-ext-diff', '--no-color', from, '--', post], root)) : null;
    posts.set(post, addedLines);
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', 'docs/experiments'], root);
  for (const post of untracked.split('\n').filter(isExperimentPost)) posts.set(post, null);
  return [...posts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([post, addedLines]) => ({ post, addedLines }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  const base = args.find((arg) => arg.startsWith('--base='))?.slice('--base='.length) ?? 'origin/main';
  const named = args.filter((arg) => !arg.startsWith('--base='));
  const unknown = named.find((arg) => arg.startsWith('--'));
  if (unknown) {
    console.error(`[publish-check] unknown option ${unknown} (usage: pnpm experiments:publish-check [-- --base=<ref>] [-- <post>...])`);
    process.exit(2);
  }
  // pnpm runs a script from the repository root, so the working directory is the repository.
  const root = process.cwd();
  const posts = named.length > 0 ? named.map((post) => ({ post, addedLines: null })) : changedPosts(root, base);
  if (posts.length === 0) {
    console.error(`[publish-check] no experiment post changed against ${base}; name the posts to check`);
    process.exit(1);
  }
  let total = 0;
  for (const { post, addedLines } of posts) {
    const file = path.resolve(root, post);
    if (!existsSync(file)) {
      console.error(`[publish-check] ${post}: no such file`);
      process.exit(2);
    }
    const shown = path.relative(root, file).startsWith('..') ? post : path.relative(root, file);
    const findings = publishFindings(readFileSync(file, 'utf8'), { addedLines: addedLines ?? undefined });
    total += findings.length;
    for (const { line, kind, message } of findings) console.error(`${shown}:${line}: ${kind}: ${message}`);
  }
  if (total > 0) {
    console.error(`[publish-check] ${total} finding(s) in ${posts.length} post(s). The rules: .claude/agents/tech-writer.md, Publication hygiene`);
    process.exitCode = 1;
  } else console.log(`[publish-check] ok · ${posts.length} post(s)`);
}
