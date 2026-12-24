import { createTranslator } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';

/* English chooses its words by the count, so the catalog rules let a language drop it unseen. */
it.each(Object.entries({ en, ja, ko, zh }))('the ruling toast says how many other answers were ruled out, in %s', (locale, messages) => {
  expect(createTranslator({ locale, messages, namespace: 'organization' })('ruledOutToast', { count: 3 })).toContain('3');
});
