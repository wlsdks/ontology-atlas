import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { revealFailureSentence } from './reveal-failure';

const CATALOGS = { en, ko, ja, zh } as const;

describe.each(Object.entries(CATALOGS))('a Show in Finder that failed, in %s', (locale, messages) => {
  const t = createTranslator({ locale, messages, namespace: 'library' });
  const catalogue: Record<string, string> = messages.failures;
  const lookup = (code: string) => catalogue[code];

  it('says the failure in words, with nothing of the machine\'s detail', () => {
    const sentence = revealFailureSentence('reveal-failed: the file manager call panicked', lookup, t);
    expect(sentence).toBe(catalogue['reveal-failed']);
    expect(sentence).not.toMatch(/reveal-failed|panicked|file manager call/);
  });

  it('never guesses from the OS\'s words: a moved file is the reveal that failed', () => {
    const sentence = revealFailureSentence('reveal-failed: No such file or directory (os error 2)', lookup, t);
    expect(sentence).toBe(catalogue['reveal-failed']);
    const uncoded = revealFailureSentence('No such file or directory (os error 2)', lookup, t);
    expect(uncoded).toBe(t('sources.revealFailed', { fileManagerName: t('start.fileManagerName', { fileManager: 'other' }) }));
  });

  it('falls back to the file manager\'s own line for a failure with no sentence, never the path', () => {
    const sentence = revealFailureSentence('opener-broke: /Users/someone/vault/wiki/a.md', lookup, t);
    expect(sentence).toBe(t('sources.revealFailed', { fileManagerName: t('start.fileManagerName', { fileManager: 'other' }) }));
    expect(sentence).not.toContain('/Users/someone');
  });
});
