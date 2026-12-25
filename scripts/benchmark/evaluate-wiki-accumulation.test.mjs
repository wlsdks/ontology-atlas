import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { accumulationCases, distractors, negativeRetrieval } from '../../tests/fixtures/wiki-accumulation-cases.mjs';

/** A saved oracle report, from the pages the app's Compile turn builds (its Rust golden test holds them). */
async function savedReport() {
  const recorded = JSON.parse(await readFile(new URL('../../src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/typescript/wiki-accumulation.json', import.meta.url), 'utf8'));
  return {
    version: 1, mode: 'deterministic-oracle',
    corpusSha256: createHash('sha256').update(JSON.stringify({ accumulationCases, distractors, negativeRetrieval })).digest('hex'),
    cases: recorded.cases.filter((entry) => entry.page).map(({ name, page, proposals, retrieval }) => ({
      id: name, retrieval, negativeRetrieval: { candidates: [] }, beforeApprovalUnchanged: true, error: null, writes: [page.slug], page: proposals[0].page,
    })),
  };
}

test('wiki evaluation regrades saved revisions and refuses contaminated or overwritten reports', async () => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'atlas-wiki-eval-test-'));
  const run = (...args) => spawnSync(process.execPath, ['scripts/benchmark/evaluate-wiki-accumulation.mjs', ...args], { encoding: 'utf8', timeout: 30000 });
  try {
    const original = path.join(scratch, 'oracle.json');
    const report = await savedReport();
    assert.equal(report.cases.length, 3);
    await writeFile(original, JSON.stringify(report));
    const regraded = run(`--regrade=${original}`, `--out=${scratch}/regraded.json`);
    assert.equal(regraded.status, 0, regraded.stderr);
    const bytes = await readFile(`${scratch}/regraded.json`, 'utf8');
    assert.ok(JSON.parse(bytes).cases.every((entry) => entry.failed.length === 0));
    assert.equal(run(`--regrade=${original}`, `--out=${scratch}/regraded.json`).status, 1);
    assert.equal(run('--case=dated-release', `--out=${scratch}/regraded.json`).status, 1);
    assert.equal(await readFile(`${scratch}/regraded.json`, 'utf8'), bytes);

    report.cases[0].page = '';
    await writeFile(`${scratch}/damaged.json`, JSON.stringify(report));
    assert.equal(run(`--regrade=${scratch}/damaged.json`, `--out=${scratch}/failed.json`).status, 1);
    const failed = JSON.parse(await readFile(`${scratch}/failed.json`, 'utf8'));
    assert.ok(failed.cases[0].failed.includes('humanNoteRetained'));

    report.corpusSha256 = 'different-corpus';
    await writeFile(`${scratch}/contaminated.json`, JSON.stringify(report));
    assert.equal(run(`--regrade=${scratch}/contaminated.json`, `--out=${scratch}/refused.json`).status, 1);
    assert.equal(run('--base-url=https://example.com/v1', `--out=${scratch}/remote.json`).status, 1);
    assert.equal(run('--unknown=true').status, 1);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
