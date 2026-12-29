import { describe, expect, it } from 'vitest';

import { answersStillOpen } from './answers-still-open';

describe('answersStillOpen', () => {
  const answers = new Map([['s:1', 'sent'], ['s:2', 'answeredThere']]);

  it('keeps the same record while every press has an open request or a row on the list', () => {
    expect(answersStillOpen(answers, new Map([['s:1', {}], ['s:2', {}]]), [])).toBe(answers);
    expect(answersStillOpen(answers, new Map([['s:1', {}]]), ['s:2'])).toBe(answers);
  });

  it('drops a press once its request is closed and its row has left', () => {
    expect([...answersStillOpen(answers, new Map(), ['s:2'])]).toEqual([['s:2', 'answeredThere']]);
    expect(answersStillOpen(answers, new Map(), []).size).toBe(0);
  });
});
