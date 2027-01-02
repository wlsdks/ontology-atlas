import { expect, it } from 'vitest';

import { agents } from '../../../../../src-tauri/crates/agent-setup/src/listed-agents.json';
import { NAMED_FOR_THEIR_TERMS, whyNotStarted } from './agents-not-started';

it('names agents the list has, so that no reason is lost to another spelling', () => {
  const listed = new Set(agents.map(({ id }) => id));
  expect(NAMED_FOR_THEIR_TERMS.filter((id) => !listed.has(id))).toEqual([]);
});

it('gives the terms with a reason that comes of them, and none to an agent nobody looked at', () => {
  expect(whyNotStarted('cursor')).toEqual({ why: 'termsUnread', terms: 'https://cursor.com/terms-of-service' });
  expect(whyNotStarted('goose')).toEqual({ why: 'notYet', terms: null });
});
