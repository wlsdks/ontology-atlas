/**
 * Runs the unit tests of the palette's ranker and the question desk with `record-calls.setup.ts`
 * and returns every call they made, arguments and answer, in test order.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const TEST_FILES = [
  'src/widgets/docs-vault/lib/search.test.ts',
  'src/widgets/docs-vault/lib/body-index.test.ts',
  'src/widgets/docs-vault/lib/use-vault-text-search.test.ts',
  'src/features/library/lib/questions/question-desk.test.ts',
];

export function recordTestCalls(root) {
  return recordCalls(root, TEST_FILES);
}

/** Every call the unit tests in `files` make of the two searches, arguments and answer, in test order. */
export async function recordCalls(root, files) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'document-search-calls-'));
  const out = path.join(scratch, 'calls.jsonl');
  process.env.DOCUMENT_SEARCH_CALLS = out;
  const { startVitest } = await import('vitest/node');
  // The repository's projects set their own setup files, so this run is configured alone.
  const vitest = await startVitest('test', files.map((file) => path.join(root, file)), {
    root,
    config: false,
    environment: 'jsdom',
    globals: true,
    run: true,
    watch: false,
    reporters: ['dot'],
    fileParallelism: false,
    setupFiles: [path.join(root, 'vitest.setup.ts'), path.join(root, 'scripts/document-search/record-calls.setup.ts')],
  }, { resolve: { tsconfigPaths: true } });
  await vitest?.close();
  try {
    return readFileSync(out, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
