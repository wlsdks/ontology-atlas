import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { reportOf } from '../../../../tests/helpers/agent-file-scan-program';

import { buildHarnessSetup } from './harness-setup';

/** Shared with `src-tauri/crates/agent-harness/src/harness_improve/memory/instructions.rs`, which must read the same bytes. */
const FIXTURE = path.join(process.cwd(), 'src-tauri/crates/agent-harness/src/harness_improve/memory/fixtures/instruction-bytes.json');

interface FixtureCase {
  name: string;
  files: Record<string, string>;
  links?: Record<string, string>;
  expected: number | null;
}

/**
 * The repository as the app's read serves it: a link is never listed, but a root file the scan asks
 * for by name is read through its link; a file holding a NUL is not text.
 */
function repositoryOf({ files, links = {} }: FixtureCase) {
  const rootLinks = Object.entries(links).filter(([link]) => !link.includes('/'));
  const served = { ...files, ...Object.fromEntries(rootLinks.map(([link, target]) => [link, files[target] ?? ''])) };
  const refused = Object.fromEntries(
    Object.entries(served).filter(([, text]) => text.includes('\0')).map(([path]) => [path, 'harness-not-text']),
  );
  return { served, refused };
}

const cases = (JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: FixtureCase[] }).cases;

describe('always-loaded instruction bytes, shared with the Rust port', () => {
  it.each(cases.map((fixtureCase) => [fixtureCase.name, fixtureCase] as const))('%s', async (_name, fixtureCase) => {
    const { served, refused } = repositoryOf(fixtureCase);
    const report = await reportOf(served, { refused });
    expect(buildHarnessSetup(report).claudeSessionBytes).toBe(fixtureCase.expected);
  });
});
