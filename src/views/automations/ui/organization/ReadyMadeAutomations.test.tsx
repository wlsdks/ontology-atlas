import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { ToastProvider } from '@/shared/ui';

import { ReadyMadeAutomations } from './ReadyMadeAutomations';

const GOLDEN = join(__dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
const readyMade = ['after-a-meeting', 'handover'].map((name) => ({
  name,
  path: `automations/${name}.md`,
  answer: JSON.parse(readFileSync(join(GOLDEN, `${name}.json`), 'utf8')) as ListedAutomation['answer'],
}));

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
