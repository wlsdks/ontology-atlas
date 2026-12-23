import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';
import { ToastProvider } from '@/shared/ui';

import { ReadyMadeAutomations } from './ReadyMadeAutomations';

const add = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/automations/tauri-automations', async (original) => ({ ...(await original<object>()), addReadyMadeAutomation: add }));

const GOLDEN = join(__dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
const readyMade = ['after-a-meeting', 'handover'].map((name) => ({
  name,
  path: `automations/${name}.md`,
  answer: JSON.parse(readFileSync(join(GOLDEN, `${name}.json`), 'utf8')) as ListedAutomation['answer'],
}));

it("saves as the app's own write, so the folder watcher does not announce it as added from outside", async () => {
  let own = false;
  add.mockImplementation(() => {
    own = wroteInApp('/work/customer', Date.now());
    return Promise.resolve();
  });
  const onAdded = vi.fn();
  render(
    <IntlProvider locale="en" messages={en}>
      <ToastProvider>
        <ReadyMadeAutomations readyMade={readyMade} rootPath="/work/customer" onAdded={onAdded} />
      </ToastProvider>
    </IntlProvider>,
  );
  fireEvent.click(screen.getAllByTestId('ready-made-add')[0]);
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('automations/after-a-meeting.md'));
  expect(own).toBe(true);
});

it('says on every button that what it saves does not run yet', () => {
  render(
    <IntlProvider locale="en" messages={en}>
      <ToastProvider>
        <ReadyMadeAutomations readyMade={readyMade} rootPath="/work/customer" onAdded={() => undefined} />
      </ToastProvider>
    </IntlProvider>,
  );
  expect(screen.getAllByTestId('ready-made-add').map((button) => button.textContent)).toEqual(readyMade.map(() => 'Save as a plan (does not run yet)'));
});
