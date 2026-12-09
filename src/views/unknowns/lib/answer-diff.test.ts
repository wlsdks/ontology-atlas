import { describe, expect, it } from 'vitest';

import { answerDiff } from './answer-diff';
import { buildAnswerRequest } from './answer-request';

describe('answerDiff', () => {
  const input = { slug: 'capabilities/checkout', statement: 'Does a declined card retry once?', today: '2026-12-09' };

  it('removes the line and adds the answer as typed with the stamp the request asks for', () => {
    const diff = answerDiff({ ...input, answer: 'Yes, once.', subject: 'question' });
    expect(diff).toEqual({
      path: 'capabilities/checkout.md',
      removed: 'Does a declined card retry once?',
      answer: 'Yes, once.',
      stamp: "(a person's answer, 2026-12-09)",
    });
    // The stamp is the request's own, in every locale.
    for (const locale of ['en', 'ko']) {
      const request = buildAnswerRequest({ slug: input.slug, question: input.statement, answer: 'Yes, once.', today: input.today, vaultRoot: '/v', locale });
      expect(request).toContain(diff.stamp);
    }
  });

  it("stamps a run's result as a person's run, and keeps an empty answer empty", () => {
    const diff = answerDiff({ ...input, answer: '  \n', subject: 'run' });
    expect(diff.answer).toBe('');
    expect(diff.stamp).toBe("(a person's run, 2026-12-09)");
    const request = buildAnswerRequest({ slug: input.slug, question: input.statement, answer: 'x', subject: 'run', today: input.today, vaultRoot: '/v', locale: 'en' });
    expect(request).toContain(diff.stamp);
  });
});
