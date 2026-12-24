import { describe, expect, it } from 'vitest';

import { askedAndWhy } from './asked-and-why';

describe('askedAndWhy', () => {
  it('parts the question from the sentences before it', () => {
    expect(askedAndWhy('A shell command is not judged. It shows at the next read. Is that enough?')).toEqual({
      asked: 'Is that enough?',
      why: 'A shell command is not judged. It shows at the next read.',
    });
    expect(askedAndWhy('셸 명령은 검사하지 않아요. 이대로 둘까요?')).toEqual({ asked: '이대로 둘까요?', why: '셸 명령은 검사하지 않아요.' });
    expect(askedAndWhy('検査しません。このままでよいですか？')).toEqual({ asked: 'このままでよいですか？', why: '検査しません。' });
  });

  it('leaves a question of one sentence whole', () => {
    for (const statement of ['Is that enough?', 'Does `src/main.rs` own it, e.g. for the first run?', 'Is `a. B` the rule?', '이대로 둘까요？']) {
      expect(askedAndWhy(statement)).toEqual({ asked: statement, why: null });
    }
  });
});
