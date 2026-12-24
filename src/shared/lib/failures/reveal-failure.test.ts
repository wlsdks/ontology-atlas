import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { revealFailureSentence } from './reveal-failure';

/** One language is enough: `coded-failure-sentences.contract.test.ts` holds the sentence of each code in all four. */
describe('a Show in Finder that failed', () => {
  const t = createTranslator({ locale: 'en', messages: en, namespace: 'library' });
  const catalogue: Record<string, string> = en.failures;
  const lookup = (code: string) => catalogue[code];
  const ownLine = t('sources.revealFailed', { fileManagerName: t('start.fileManagerName', { fileManager: 'other' }) });

  it("says the sentence of the failure's code, whatever words the OS put after it", () => {
    for (const detail of ['the file manager call panicked', 'No such file or directory (os error 2)']) {
      expect(revealFailureSentence(`reveal-failed: ${detail}`, lookup, t)).toBe(catalogue['reveal-failed']);
    }
  });

  it("falls back to the file manager's own line without a code it knows, never the OS's words or the path", () => {
    for (const failure of ['No such file or directory (os error 2)', 'opener-broke: /Users/someone/vault/wiki/a.md']) {
      expect(revealFailureSentence(failure, lookup, t)).toBe(ownLine);
    }
  });
});
