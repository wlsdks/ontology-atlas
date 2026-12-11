import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { scanHarness, type HarnessScanPort } from '@/entities/agent-files';

import { buildHarnessSetup } from './harness-setup';

/** Shared with `src-tauri/src/harness_improve/memory/instructions.rs`, which must read the same bytes. */
const FIXTURE = path.join(process.cwd(), 'src-tauri/src/harness_improve/memory/fixtures/instruction-bytes.json');

interface FixtureCase {
  name: string;
  files: Record<string, string>;
  links?: Record<string, string>;
  expected: number | null;
}

/**
 * The repository as `harness_source` serves it: a link is never listed, a requested root file is
 * read through a link, and a file holding a NUL is not text.
 */
function fixturePort({ files, links = {} }: FixtureCase): HarnessScanPort {
  const listed = Object.keys(files);
  return {
    async listDir(relativePath) {
      const prefix = relativePath ? `${relativePath}/` : '';
      const names = new Map<string, 'file' | 'directory'>();
      for (const file of listed) {
        if (!file.startsWith(prefix)) continue;
        const rest = file.slice(prefix.length);
        const slash = rest.indexOf('/');
        names.set(slash === -1 ? rest : rest.slice(0, slash), slash === -1 ? 'file' : 'directory');
      }
      if (relativePath === '') return [...names].map(([name, kind]) => ({ name, kind }));
      return names.size > 0 ? [...names].map(([name, kind]) => ({ name, kind })) : null;
    },
    async readText(relativePath) {
      const text = files[relativePath] ?? files[links[relativePath] ?? ''];
      if (text === undefined || text.includes('\0')) return null;
      return { text, lastModified: null, bytes: new TextEncoder().encode(text).length };
    },
  };
}

const cases = (JSON.parse(readFileSync(FIXTURE, 'utf8')) as { cases: FixtureCase[] }).cases;

describe('always-loaded instruction bytes, shared with the Rust port', () => {
  it.each(cases.map((fixtureCase) => [fixtureCase.name, fixtureCase] as const))('%s', async (_name, fixtureCase) => {
    const report = await scanHarness(fixturePort(fixtureCase));
    expect(buildHarnessSetup(report).claudeSessionBytes).toBe(fixtureCase.expected);
  });
});
