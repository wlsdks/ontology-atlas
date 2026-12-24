import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readSkillProcedure } from '../../helpers/read-skill-procedure';
import { repositoryFiles } from '../../helpers/repository-files';

/**
 * Checks that the `/ui-build` recipe **points only at things that exist**.
 *
 * This repository's documentation discipline (`documentation.md`): **check only
 * what a machine can generate; never check a sentence a person wrote.** So this
 * file pins none of the recipe's prose — it checks **referential integrity**
 * only: do the primitives, instruments, and gates the recipe tells you to use
 * actually exist?
 *
 * It is needed because the recipe's failure mode is peculiar. Rename a primitive
 * or delete a gate and **the document still passes** — then the next agent reads
 * it, reaches for something that is not there, and fails. That is exactly where
 * trust in "just ask and a screen appears" breaks.
 */

const ROOT = process.cwd();
describe.each(['.claude', '.agents'])('design-build references in %s', (tree) => {
  const recipe = readSkillProcedure(join(ROOT, `${tree}/skills/ui-build/SKILL.md`));

  /** Backticked tokens, the shape the recipe cites a file or a gate in. */
  const cited = [...recipe.matchAll(/`([^`\s]+)`/g)].map((match) => match[1]);

  it('every backticked repo path the recipe cites exists', () => {
    // Only tokens under a tracked top-level entry count as repo paths, so a gitignored
    // folder or a word pair such as `light/dark` never reads as a citation.
    const tracked = repositoryFiles([], { tracked: true });
    const trackedSet = new Set(tracked);
    const topLevel = new Set(tracked.map((file) => file.split('/')[0]));
    const paths = [
      ...new Set(
        cited.filter((token) => /^\.?[a-z][\w.-]*\/[\w./-]*$/i.test(token) && topLevel.has(token.split('/')[0])),
      ),
    ];
    expect(paths.length, 'recipe cites no repo path').toBeGreaterThanOrEqual(1);
    const missing = paths.filter(
      (p) => !trackedSet.has(p.replace(/\/$/, '')) && !tracked.some((file) => file.startsWith(p.endsWith('/') ? p : `${p}/`)),
    );
    expect(missing, 'recipe cites paths that do not exist').toEqual([]);
  });

  it('every backticked ratchet the recipe names resolves to a test file', () => {
    const tests = [
      ...readdirSync(join(ROOT, 'tests/contract'), { recursive: true, encoding: 'utf8' }),
      ...readdirSync(join(ROOT, 'tests/e2e'), { recursive: true, encoding: 'utf8' }),
    ].map((file) => basename(file));
    const ratchets = [...new Set(cited.filter((token) => /^[a-z0-9-]+-ratchet$/.test(token)))];
    expect(ratchets.length, 'recipe names no ratchet').toBeGreaterThanOrEqual(1);
    const missing = ratchets.filter(
      (name) => !tests.some((file) => file === `${name}.contract.test.ts` || file === `${name}.spec.ts`),
    );
    expect(missing, 'recipe names ratchets with no test file').toEqual([]);
  });
});
