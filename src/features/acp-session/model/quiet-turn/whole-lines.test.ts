import { describe, expect, it } from 'vitest';

import { wholeLines } from './whole-lines';

function join(chunks: ReadonlyArray<string | [text: string, messageId: string]>, ended = true): string[] {
  const got: string[] = [];
  const lines = wholeLines((line) => got.push(line));
  for (const chunk of chunks) {
    if (typeof chunk === 'string') lines.add(chunk, null);
    else lines.add(...chunk);
  }
  if (ended) lines.end();
  return got;
}

describe('wholeLines', () => {
  const answer = '{"id":1,"text":"환불해 드릴게요 🙂"}\n{"id":2,"text":"확인할게요"}';
  const whole = answer.split('\n');

  it('gives the same lines wherever the answer is cut, inside a decomposed syllable or an emoji too', () => {
    for (const text of [answer, answer.normalize('NFD')]) {
      for (let at = 0; at <= text.length; at += 1) {
        expect(join([text.slice(0, at), text.slice(at)])).toEqual(text.split('\n'));
      }
      expect(join(text.split(''))).toEqual(text.split('\n'));
    }
  });

  it('hands over no line that has not ended', () => {
    expect(join([answer], false)).toEqual([whole[0]]);
  });

  it('leaves out blank lines and a carriage return', () => {
    expect(join(['a\r\n\r', '\n  \nb\r\n'])).toEqual(['a', 'b']);
  });

  it('starts a new line with a new message', () => {
    expect(join([['Here they are.', 'm1'], ['{"id":', 'm2'], ['1}', 'm2']])).toEqual(['Here they are.', '{"id":1}']);
  });
});
