import { expect, it } from 'vitest';

import { loadLaterMessages, loadWorkbenchMessages } from './workbench-catalog';

/** Every translator is remade for a new catalog, and the map lays itself out again for a new translator. */
it('keeps one catalog for a language while the words of later parts arrive', async () => {
  const first = await loadWorkbenchMessages('en', ['nav']);
  await loadLaterMessages('en', ['agentTalk']);
  expect(first).toHaveProperty('agentTalk');
  expect(await loadWorkbenchMessages('en', ['mapDial'])).toBe(first);
  expect(await loadWorkbenchMessages('ko', ['nav'])).not.toBe(first);
});
