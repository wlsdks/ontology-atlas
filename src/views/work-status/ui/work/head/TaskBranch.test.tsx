import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import ko from '@/messages/ko.json';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import { TaskBranch } from './TaskBranch';

const branch = (isInGit: boolean) => <IntlProvider locale="ko" messages={ko}><TaskBranch task={{ branch: 'feat/refund notes' }} isInGit={isInGit} /></IntlProvider>;

it('leads to the branch in Git where Git shows its repository', async () => {
  await renderInAppRouter(branch(true), { address: '/ko/work-status/' });
  const link = screen.getByRole('link', { name: 'Git에서 feat/refund notes 브랜치 보기' });
  expect(new URL(link.getAttribute('href')!, 'http://x').searchParams.get('at')).toBe('branch:feat/refund notes');
});

it('is words alone for another repository', () => {
  render(branch(false));
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.getByText('feat/refund notes')).toBeVisible();
});
