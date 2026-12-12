#!/usr/bin/env node
// Folds the pre-push unit run's Vitest report into the pass record `prepush-unit-plan` reads.
// It never fails a push: a missing or unreadable report keeps the earlier record, which still
// holds for its own tree.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  PENDING_NAME, RECORD_NAME, RESULTS_NAME, nextRecord, passedFiles, readJson, removeFile, writeJson,
} from '../lib/prepush/unit-pass-record.mjs';

export function foldUnitRun({ gitDir, root }) {
  const [pendingPath, resultsPath] = [join(gitDir, PENDING_NAME), join(gitDir, RESULTS_NAME)];
  const pending = readJson(pendingPath);
  const report = readJson(resultsPath);
  removeFile(pendingPath);
  removeFile(resultsPath);
  if (!pending || !report || !Array.isArray(pending.reused)) return null;
  const record = nextRecord({ tree: pending.tree, node: pending.node, reused: pending.reused, passed: passedFiles(report, root) });
  writeJson(join(gitDir, RECORD_NAME), record);
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    foldUnitRun({ gitDir: git(['rev-parse', '--absolute-git-dir']), root: git(['rev-parse', '--show-toplevel']) });
  } catch (error) {
    process.stderr.write(`[prepush-unit-record] kept the earlier record: ${error.message}\n`);
  }
}
