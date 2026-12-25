import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { evaluateAccumulation } from '../../../scripts/lib/benchmark/wiki-accumulation-eval.mjs';
import { accumulationCases } from '../../fixtures/wiki-accumulation-cases.mjs';

/**
 * The pages are the ones the app's Compile turn builds from these cases: its `golden_tests.rs` runs
 * each read and the oracle's proposal and holds them, and the suggestions, to this recording.
 */
const recorded = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../src-tauri/crates/vault-agent/src/llm/agent_turn/goldens/typescript/wiki-accumulation.json'), 'utf8'),
) as {
  cases: {
    name: string;
    page: { raw: string };
    sources: Record<string, string>;
    retrieval: { candidates: { slug: string }[] };
    proposals: { ok: boolean; page: string }[];
  }[];
};

describe('wiki accumulation: the omission rubric over the pages Compile builds', () => {
  for (const fixture of accumulationCases) {
    it(`${fixture.id}: the oracle's revision passes and damaged revisions are caught`, () => {
      const built = recorded.cases.find((entry) => entry.name === fixture.id)!;
      expect(built.page.raw).toBe(fixture.existing.raw);
      expect(built.sources).toEqual(fixture.sources);
      expect(built.proposals[0]!.ok).toBe(true);
      const page = built.proposals[0]!.page;
      const evaluate = (text: string, applied = true) => evaluateAccumulation(fixture, { candidates: built.retrieval.candidates, page: text, applied });
      expect(evaluate(page).failed).toEqual([]);
      expect(evaluate(page.replace(fixture.gold.note, '')).failed).toContain('humanNoteRetained');
      expect(evaluate(page.replaceAll(fixture.gold.prior.citation, '[[src:sources/wrong.md#p2]]')).failed).toContain('priorClaimWithCitation');
      expect(evaluate(page.replaceAll(fixture.gold.incoming.citation, fixture.gold.prior.citation)).failed).toContain('incomingClaimWithCitation');
      expect(evaluate(page.replace(/## Summary\n[\s\S]*?## Facts/, '## Summary\n\nThe most recently imported source wins.\n\n## Facts')).failed).toContain('summaryObligation');
      expect(evaluate('', false).failed).toHaveLength(6);
      expect(evaluate(fixture.existing.raw, false).failed).toHaveLength(6);
    });
  }
});
