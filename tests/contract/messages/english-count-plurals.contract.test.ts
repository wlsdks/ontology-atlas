import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../messages/en.json';
import ja from '../../../messages/ja.json';
import ko from '../../../messages/ko.json';
import zh from '../../../messages/zh.json';

const english = createTranslator({ locale: 'en', messages: en });

describe('English counts agree with their noun', () => {
  it.each([
    ['agentFiles.driftCount', { count: 1 }, '1 file out of sync'],
    ['agentFiles.driftCount', { count: 2 }, '2 files out of sync'],
    ['agentActivity.problemUnresolved', { count: 1 }, '1 broken relation'],
    ['agentActivity.problemUnresolved', { count: 3 }, '3 broken relations'],
    ['atlasGit.pushFailed', { remote: 'origin', count: 1 }, "Couldn't reach origin. Your 1 commit is still on this computer."],
    ['changeBriefing.fileMatches', { count: 1, total: 1 }, '1 of 1 file'],
    ['docsVault.header.docCount', { count: 1234 }, '1,234 documents'],
  ] as const)('%s with %o reads "%s"', (key, values, expected) => {
    expect(english(key, values)).toBe(expected);
  });

  it.each([['ko', ko], ['ja', ja], ['zh', zh]] as const)('%s still says the count where English now branches on it', (locale, messages) => {
    const t = createTranslator({ locale, messages });
    expect(t('agentFiles.driftCount', { count: 1 })).toContain('1');
    expect(t('agentActivity.problemUnresolved', { count: 1 })).toContain('1');
  });
});
