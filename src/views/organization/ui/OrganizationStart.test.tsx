import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import { OrganizationStart } from './OrganizationStart';
import type { StartReading } from './reading-press';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to, onClick, 'data-testid': testId }: { children: React.ReactNode; to: string; onClick?: () => void; 'data-testid'?: string }) => <a href={to} onClick={onClick} data-testid={testId}>{children}</a> }));

afterEach(cleanup);

type Props = Parameters<typeof OrganizationStart>[0];
const [A, B, C] = ['sources/a.md', 'sources/b.md', 'sources/c.md'] as const;
const NO_JOBS: Props['jobs'] = { value: { jobs: [], notRead: [] }, failed: false, reading: false, staleAfterFailure: false, failedReason: null, retry: () => undefined, reread: async () => null };
const reading = (over: Partial<StartReading>): StartReading => ({ sent: [A, B], read: new Set(), written: 0, phase: 'running', ...over });

function show(over: Partial<Props>, locale: 'en' | 'ja' = 'en') {
  const props: Props = {
    rootPath: '/acme', agent: 'Claude Agent', agentMissing: false, blockedReason: null, waiting: [A, B], toSend: [A, B], isBusy: false, reading: null, isOver: false,
    jobs: NO_JOBS, readPress: <button type="button">read</button>, onAdd: () => undefined, onOpen: () => undefined, onStop: () => undefined, ...over,
  };
  render(<IntlProvider locale={locale} messages={locale === 'en' ? en : ja} timeZone="UTC"><OrganizationStart {...props} /></IntlProvider>);
}
const says = () => screen.getByTestId('organization-start-says').textContent;
const jobs = () => screen.getByTestId('organization-start-jobs');

it.each([
  ['asks', { phase: 'asking' }, 'Claude Agent is waiting for your answer in the conversation. 1 more waits and can be read after this.', false],
  ['was read whole', { read: new Set([A, B]) }, 'All read. Writing the documents. 1 more waits and can be read after this.', false],
  ['is being stopped', { phase: 'stopping' }, null, true],
  ['ran on while the page was closed', { sent: null }, 'Reading your sources', false],
] as const)('says so when the reading %s', (_, over, words, isStopOff) => {
  show({ reading: reading(over as Partial<StartReading>), waiting: [A, B, C], isBusy: true });
  if (words) expect(says()).toBe(words);
  else expect(says()).not.toContain('can be read after this');
  expect(screen.getByTestId('organization-stop')).toHaveProperty('disabled', isStopOff);
  expect(document.querySelector('.motion-writing-dot') !== null).toBe((over as Partial<StartReading>).phase === undefined);
  expect(screen.queryByTestId('organization-add-by-hand')).toBeNull();
});

it('keeps Stop and the rows while a file is held over a reading', () => {
  show({ reading: reading({}), isOver: true, isBusy: true });
  expect(says()).toBe('Drop to copy into this folder.');
  expect(screen.getByTestId('organization-stop')).toBeInTheDocument();
  expect(screen.getAllByTestId('organization-waiting-source')).toHaveLength(2);
});

it('sets no space between two Japanese sentences', () => {
  show({ reading: reading({ read: new Set([A]) }), waiting: [A, B, C] }, 'ja');
  expect(says()).toBe('Claude Agentが資料2件中1件を読みました。待っている1件は、この読み取りが終わると読めます。');
  cleanup();
  show({ reading: reading({}), waiting: [A, B, C] }, 'ja');
  expect(says()).toContain('。待っている1件は');
});

it('says why nothing can be read now, and how many a press leaves for later', () => {
  show({ blockedReason: 'Another request is running.' });
  expect(says()).toBe('Another request is running.');
  cleanup();
  show({ toSend: [A] });
  expect(says()).toMatch(/^Reads up to 1 at a time\. The 1 left can be read next\. Claude Agent reads them\./);
});

it('never says that no job was taught when their files could not be read', () => {
  show({ jobs: { ...NO_JOBS, value: null } });
  expect(screen.queryByTestId('organization-start-jobs')).toBeNull();
  cleanup();
  show({ jobs: { ...NO_JOBS, value: { jobs: [], notRead: [{} as never] } } });
  expect(jobs().textContent).not.toContain('None yet');
  expect(screen.getByTestId('organization-start-teach').textContent).toBe('Teach the AI');
  cleanup();
  const retry = vi.fn();
  show({ jobs: { ...NO_JOBS, value: null, failed: true, retry } });
  fireEvent.click(screen.getByRole('button', { name: en.organization.readAgain }));
  expect(jobs().textContent).not.toContain('None yet');
  expect(retry).toHaveBeenCalledOnce();
});
