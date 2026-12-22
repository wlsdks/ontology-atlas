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

const PROJECT = { en: /project/i, ja: /プロジェクト/, ko: /프로젝트/, zh: /项目/ };

it.each(Object.entries({ en, ja, ko, zh }))('the line for code out of reach does not place it outside the project in %s, since a connected subfolder is out of reach too', (locale, { construction }) => {
  expect(construction.outOfReach).not.toMatch(PROJECT[locale as keyof typeof PROJECT]);
});
