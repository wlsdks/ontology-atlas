#!/usr/bin/env node
// Holds the files of `docs/research/` to their rules; `pnpm docs:meta` runs it over the folder. The
// web-researcher runs it on a draft before handing it back.
//
//   pnpm research:check [-- <file>...]

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { researchFileProblems } from '../lib/research/research-file.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FOLDER = 'docs/research';

/** Every problem in the folder, as `pnpm docs:meta` reports them. */
export function researchProblems(root = ROOT) {
  const folder = path.join(root, FOLDER);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.md') && name !== 'README.md').sort().flatMap((name) => {
    const file = `${FOLDER}/${name}`;
    const problems = researchFileProblems(file, readFileSync(path.join(folder, name), 'utf8'));
    if (!/^20\d{2}-\d{2}-\d{2}-[a-z0-9-]+\.md$/.test(name)) problems.push({ file, key: 'path', message: 'is named <date>-<topic>.md' });
    return problems;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = process.argv.slice(2).filter((arg) => arg !== '--');
  const problems = files.length === 0 ? researchProblems() : files.flatMap((file) => researchFileProblems(file, readFileSync(file, 'utf8')));
  for (const { file, key, message } of problems) console.error(`  - ${file}: \`${key}\` ${message}`);
  if (problems.length > 0) {
    console.error(`[research:check] ${problems.length} problem(s). The rules: docs/research/README.md`);
    process.exitCode = 1;
  } else console.log(`[research:check] ok${files.length > 0 ? ` · ${files.length} file(s)` : ''}`);
}
