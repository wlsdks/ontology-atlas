import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { lazy } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { Feature } from '@/shared/lib/features/define-feature';

import { FeatureSettings } from './FeatureSettings';

const listed = vi.hoisted(() => ({ features: [] as Feature[] }));
vi.mock('@/features/listed', () => ({ get FEATURES() { return listed.features; } }));
const report = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: report }));

const rows = [{ id: 'agentAttention.dock', labelKey: 'agentAttention.settings.testLabel' }] as const;
const settings = (group: NonNullable<Feature['settings']>['group']) => ({ section: 'notify', rows, group }) as const;

const show = (onArrive = () => undefined) =>
  act(async () => void render(
    <IntlProvider locale="en" messages={en}>
      <FeatureSettings section="notify" onArrive={onArrive} />
    </IntlProvider>,
  ));

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  vi.restoreAllMocks();
  report.mockReset();
});

it('says in words which settings could not be shown, beside those of the other features', async () => {
  let broken = true;
  listed.features = [
    { id: 'broken', settings: settings(() => { if (broken) throw new Error('no value'); return <p>mended group</p>; }) },
    { id: 'sound', settings: settings(() => <p>sound group</p>) },
    { id: 'elsewhere', settings: { ...settings(() => <p>another section</p>), section: 'about' } },
  ];
  await show();
  expect(screen.getByText('sound group')).toBeInTheDocument();
  expect(screen.queryByText('another section')).toBeNull();
  const notice = within(screen.getByRole('alert'));
  expect(notice.getByText('These settings could not be shown.')).toBeInTheDocument();
  expect(notice.getByText(/Send a test/)).toBeInTheDocument();
  expect(report).toHaveBeenCalledWith('render', expect.objectContaining({ message: 'no value' }), 'feature broken');

  broken = false;
  fireEvent.click(notice.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('mended group')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('tells the sheet when a group that was still loading is drawn, so a searched row can be opened', async () => {
  const drawn: (Element | null)[] = [];
  listed.features = [{ id: 'late', settings: settings(lazy(() => Promise.resolve({ default: () => <p>late group</p> }))) }];
  await show(() => { drawn.push(screen.queryByText('late group')); return undefined; });
  expect(drawn).toEqual([expect.any(HTMLElement)]);
});
