#!/usr/bin/env node
/**
 * Prints one line per improvement, from the frontmatter of the files in `docs/improvements/<group>/`.
 * The list is kept nowhere: while it was, 166 commits of 36 hours rewrote that one file, and two
 * branches that each added an improvement met in it (25 December 2026).
 *
 *   pnpm improvements:index
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { IMPROVEMENT_GROUPS } from '../lib/docs/doc-types.mjs';
import { parseFrontmatter } from '../lib/frontmatter-codec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FOLDER = 'docs/improvements';

const STATE = { historical: 'no longer in use', superseded: 'replaced', draft: 'not finished' };

function groupLines(root, group) {
  const folder = path.join(root, FOLDER, group);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => {
      const { title, result, date, status } = parseFrontmatter(readFileSync(path.join(folder, name), 'utf8')).frontmatter;
      const state = STATE[status] ? `, ${STATE[status]}` : '';
      return `- [${title}](${group}/${name}): ${result} (${date}${state})`;
    });
}

/** The list for the files under `root`, one heading a group. */
export function improvementsList(root = ROOT) {
  return Object.entries(IMPROVEMENT_GROUPS)
    .map(([group, heading]) => ({ heading, lines: groupLines(root, group) }))
    .filter(({ lines }) => lines.length > 0)
    .map(({ heading, lines }) => `## ${heading}\n\n${lines.join('\n')}\n`)
    .join('\n');
}

if (import.meta.main) process.stdout.write(improvementsList());
