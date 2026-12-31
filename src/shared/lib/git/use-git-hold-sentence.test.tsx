import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { useGitHoldSentence } from './use-git-hold-sentence';

it('tells a branch kept for answers that is another’s, one whose name leaves no room, and one a worktree holds', () => {
  const { result } = renderHook(() => useGitHoldSentence(), { wrapper: ({ children }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider> });
  const says = (detail: string) => result.current({ reason: 'aside', detail });
  expect(says('atlas/recheck')).toContain('commits Atlas did not make');
  expect(says('atlas')).toContain('Rename atlas');
  expect(says('atlas/recheck/mine')).toContain('Rename atlas/recheck/mine');
  expect(says('/work/atlas')).toContain('worktree /work/atlas');
});
