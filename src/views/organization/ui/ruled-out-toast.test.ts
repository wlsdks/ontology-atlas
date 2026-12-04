import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';

const toast = (locale: string, messages: typeof en, count: number) =>
  createTranslator({ locale, messages, namespace: 'organization' })('ruledOutToast', { count });

describe('the ruling toast', () => {
  it('says the other answers were ruled out, in each locale and count', () => {
    expect(toast('en', en, 1)).toBe('Ruled out the other answer');
    expect(toast('en', en, 3)).toBe('Ruled out the other 3 answers');
    expect(toast('ko', ko, 2)).toBe('다른 답 2개를 제외했어요');
    expect(toast('ja', ja, 2)).toBe('ほかの答え2件を除外しました');
    expect(toast('zh', zh, 2)).toBe('已排除其他 2 个答案');
  });
});
