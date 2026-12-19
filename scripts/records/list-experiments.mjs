#!/usr/bin/env node
// Prints every experiment post's aggregation fields (`docs/experiments/README.md`) as one JSON
// array: id, date, title, area, subjects, method, metrics, verdict, links, environment and any
// schema problems.
// It is the data source a Harness view reads; it exits 1 when a post's frontmatter is unusable.
//
//   pnpm experiments:list

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readExperimentPosts } from '../lib/records/experiment-posts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function listExperiments(root = ROOT) {
  const posts = readExperimentPosts(root);
  return { posts, broken: posts.filter((post) => post.problems.length > 0) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const extra = process.argv.slice(2).filter((arg) => arg !== '--');
  if (extra.length > 0) {
    console.error(`[experiments] unknown argument: ${extra[0]} (usage: pnpm experiments:list)`);
    process.exit(1);
  }
  const { posts, broken } = listExperiments();
  console.log(JSON.stringify(posts, null, 2));
  if (posts.length === 0) {
    console.error('[experiments] no post found under docs/experiments/; the listing read nothing');
    process.exit(1);
  }
  if (broken.length > 0) {
    for (const post of broken) console.error(`[experiments] ${post.file}: ${post.problems.join('; ')}`);
    process.exit(1);
  }
}
