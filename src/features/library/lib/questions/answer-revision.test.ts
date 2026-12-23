import { describe, expect, it, vi } from 'vitest';
import { pageProblemsThroughRust } from '@/tests/helpers/page-write-judge-through-rust';
import { noteTextThroughRust } from '@/tests/helpers/text-commands';
import {
  answerObservation,
  answerRefreshBrief,
  buildAnswerRevision,
  answerHistoryUnreadable,
  isRetainedAnswerPath,
  automaticWikiWriteAllowed,
} from './answer-revision';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

const source = 'sources/plan.md';
const oldHash = 'a'.repeat(64);
const newHash = 'b'.repeat(64);
const previous = 'wiki/answers/original';
const body = `## Summary
The date remains disputed.

## Facts
- The plan names September. [[src:sources/plan.md#l1]]

## Decisions
- Human note: do not announce a date yet.

## Open questions
- The amendment disagrees. [[src:sources/plan.md#l2]]

## Not in sources
- Approval has not been established.
`;
const input = () => ({
  question: 'When can we announce?', previousSlug: previous, thread: previous,
  previousHash: oldHash, response: body, writer: 'agent:test',
  now: new Date('2026-09-10T10:00:00Z'), observedAt: '2026-09-10T09:59:00Z',
  observations: new Map([[source, oldHash]]), knownSources: [source],
  previousAnswerLine: (link: string) => `이전 답: ${link}`,
  filingId: 'ddc9eef2-049d-4178-9e5d-69024a5c9f43',
});

describe('retained answer evidence', () => {
  it('distinguishes a changed original, a missing original, and absent observations', () => {
    const fm = { sources: [source], answer_source_observations: { [source]: oldHash } };
    expect(answerObservation(fm, new Set([source]), new Map([[source, newHash]]))).toMatchObject({ state: 'changed', changed: [source] });
    expect(answerObservation(fm, new Set(), new Map())).toMatchObject({ state: 'missing', missing: [source] });
    expect(answerObservation({ sources: [source] }, new Set([source]), new Map([[source, newHash]]))).toMatchObject({ state: 'unmeasured' });
    expect(answerObservation(fm, new Set([source]), new Map([[source, oldHash]]))).toMatchObject({ state: 'unchanged' });
    expect(answerObservation({ ...fm, answer_scope_sources: [source] }, new Set([source, 'sources/amendment.md']), new Map([[source, oldHash]]))).toMatchObject({ state: 'new-sources', added: ['sources/amendment.md'] });
  });

  /* The observation is immutable, so only the page's `source_hash` can say it caught up. */
  it('reads a page rewritten from the new bytes as caught up, not as drifted', () => {
    const fm = {
      sources: [source],
      answer_source_observations: { [source]: oldHash },
      source_hash: { [source]: newHash },
    };
    expect(answerObservation(fm, new Set([source]), new Map([[source, newHash]]))).toMatchObject({
      state: 'rewritten', changed: [], rewritten: [source],
    });
    // A page whose recorded hash is still the observed one has not caught up.
    expect(answerObservation({ ...fm, source_hash: { [source]: oldHash } }, new Set([source]), new Map([[source, newHash]]))).toMatchObject({ state: 'changed', changed: [source] });
    // `unmeasured` is what a filed answer starts with, and it never means caught up.
    expect(answerObservation({ ...fm, source_hash: { [source]: 'unmeasured' } }, new Set([source]), new Map([[source, newHash]]))).toMatchObject({ state: 'changed', changed: [source] });
    expect(answerObservation(fm, new Set([source]), new Map([[source, oldHash]]))).toMatchObject({ state: 'unchanged', rewritten: [] });
  });

  it('preserves cited uncertainty and human sections instead of classifying every citation as a fact', async () => {
    const result = await buildAnswerRevision(input());
    expect(result.problems).toEqual([]);
    const parsed = await noteTextThroughRust(result.text);
    expect(parsed.body).toContain(body.trim());
    expect(parsed.frontmatter.source_hash).toEqual({ [source]: 'unmeasured' });
    expect(parsed.frontmatter.answer_source_observations).toEqual({ [source]: oldHash });
    expect(parsed.frontmatter.answer_previous).toBe(previous);
    expect(parsed.frontmatter.answer_previous_hash).toBe(oldHash);
    expect(result.slug).not.toBe(previous);
  });

  it('refuses a response missing the wiki sections or citing a missing original', async () => {
    const problemsOf = async (page: Awaited<ReturnType<typeof buildAnswerRevision>>, sources: string[]) =>
      (await pageProblemsThroughRust(page.path, page.text, sources)).map((problem) => problem.code);
    expect(await problemsOf(await buildAnswerRevision({ ...input(), response: 'September. [[src:sources/plan.md#l1]]' }), [source])).toContain('section-order');
    expect(await problemsOf(await buildAnswerRevision({ ...input(), knownSources: [] }), [])).toContain('citation-target-missing');
    expect(await problemsOf(await buildAnswerRevision(input()), [source])).toEqual([]);
  });

  it.each([
    `Previous retained answer: [[${previous}]].`, `이전 답: [[${previous}]]`,
  ])('ends in one line that links the answer before it, whichever copy the draft holds: %s', async (copied) => {
    const latest = 'wiki/answers/latest';
    const result = await buildAnswerRevision({ ...input(), previousSlug: latest,
      response: `${body}\n${copied}\n` });
    expect(result.problems).toEqual([]);
    expect(result.text).not.toContain(`[[${previous}]]`);
    expect(result.text.trimEnd().endsWith(`\n\n이전 답: [[${latest}]]`)).toBe(true);
    expect((await noteTextThroughRust(result.text)).frontmatter).toMatchObject({ answer_previous: latest, summary: 'The date remains disputed.' });
    expect((await noteTextThroughRust(result.text)).body).toContain(body.trim());
  });

  it('recognizes retained paths without accepting path escapes', () => {
    expect(isRetainedAnswerPath('wiki/answers/one.md')).toBe(true);
    expect(isRetainedAnswerPath('wiki/answers/one')).toBe(true);
    expect(isRetainedAnswerPath('wiki/answers/../../project.md')).toBe(false);
    expect(isRetainedAnswerPath('wiki/plans.md')).toBe(false);
    expect(automaticWikiWriteAllowed('wiki/plans.md')).toBe(true);
    for (const path of ['wiki/answers/one.md', 'wiki/answers//one.md', 'wiki/notes/../answers/one.md', 'wiki/answers/./one.md', 'wiki/Answers/one.md', 'wiki/An\u017Fwers/one.md']) {
      expect(automaticWikiWriteAllowed(path)).toBe(false);
    }
  });
  it('refuses a refresh on a malformed thread edge', () => {
    // The same object `prepareAnswerRefresh` reads back from the file.
    const malformed = { title: 'When?', answer_thread: 'dispute-records' };
    expect(answerHistoryUnreadable(previous, malformed), 'the press would still be offered').toBe(true);

    // A thread edge that reads cleanly is offered, so this is not a gate that always refuses.
    const clean = { title: 'When?', answer_thread: previous };
    expect(answerHistoryUnreadable(previous, clean)).toBe(false);

    // The other two facts `prepareAnswerRefresh` refuses on, named before the press as well.
    expect(answerHistoryUnreadable(previous, { title: '   ' })).toBe(true);
    expect(answerHistoryUnreadable(previous, { title: 'When?', kind: 'capability' })).toBe(true);
  });
});

describe('answerRefreshBrief', () => {
  it('asks for a proposal and writes no file', () => {
    const brief = answerRefreshBrief({ question: 'q', previousSlug: previous, previousText: body, vaultRoot: '/v', sources: [source] });
    expect(brief).toContain('Do not write, edit or delete any file');
  });
});
