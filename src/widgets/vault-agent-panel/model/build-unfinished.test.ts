import { expect, it } from 'vitest';

import en from '../../../../messages/en/vaultAgentPanel.json';
import ja from '../../../../messages/ja/vaultAgentPanel.json';
import ko from '../../../../messages/ko/vaultAgentPanel.json';
import zh from '../../../../messages/zh/vaultAgentPanel.json';

it.each(Object.entries({ en, ja, ko, zh }))('a build in %s reads the map before it adds, since a second one meets what the first wrote', (_locale, { construction }) => {
  const read = construction.request.indexOf('list_concepts');
  expect(read).toBeGreaterThan(-1);
  expect(read).toBeLessThan(construction.request.indexOf('add_concepts'));
});
