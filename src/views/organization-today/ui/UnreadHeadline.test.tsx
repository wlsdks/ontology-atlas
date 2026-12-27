import { render, screen } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';

const agent = vi.hoisted(() => ({ route: 'unavailable' }));
vi.mock('@/widgets/agent-talk-panel', () => ({ useOrganizationAgent: () => agent }));
vi.mock('@/widgets/organization-claim', () => ({ SourceQuoteDialog: () => null, WaitingSourceRows: () => null }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to }: { children: string; to: string }) => <a href={to}>{children}</a> }));

import { UnreadHeadline } from './TodaySections';
import type { TodayWords } from './today-words';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'organization' });
const link = () => {
  const view = render(<IntlProvider locale="en" messages={en}><UnreadHeadline sources={['sources/a.md']} rootPath="/acme" words={{ t } as unknown as TodayWords} /></IntlProvider>);
  const href = screen.getByRole('link').getAttribute('href');
  view.unmount();
  return href;
};

it('leads to connecting an agent while none is connected, and to the read once one is', () => {
  agent.route = 'unavailable';
  expect(link()).toContain('/agents/');
  agent.route = 'conversation';
  expect(link()).toBe('/$locale/organization/');
});

it('names no button in what a kept note says, since the button is there only with an agent', () => {
  for (const { organization } of [ko, en, ja, zh]) {
    for (const line of [organization.today.field.what, organization.today.field.kept]) {
      expect(line).not.toContain(organization.readSources);
      expect(line).not.toContain('{');
    }
  }
});
