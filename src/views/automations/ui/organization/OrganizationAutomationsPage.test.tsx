import { readFileSync } from 'node:fs';
import path from 'node:path';

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import type { AutomationListing, ListedAutomation } from '@/shared/lib/automations/automation-listing';

const GOLDEN = path.resolve(__dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
const READY_MADE = ['after-a-meeting', 'weekly-note', 'promise-follow-up', 'scope-answer-no', 'product-team-note', 'handover'];
const listed = (name: string) =>
  ({ path: `automations/${name}.md`, name, answer: JSON.parse(readFileSync(path.join(GOLDEN, `${name}.json`), 'utf8')) }) as ListedAutomation;
const REFUSED = {
  path: 'automations/old-draft.md',
  name: 'old-draft',
  answer: { state: 'refused', refusals: [{ refusal: 'unknownChoice', block: 'differs', field: 'test', choice: 'maybe-empty' }], more: 0 },
} as unknown as ListedAutomation;

const bridge = vi.hoisted(() => ({
  listing: { automations: [], notListed: 0 } as AutomationListing,
  adds: [] as Array<{ rootPath: string; name: string; locale: string }>,
  refuseAddAs: null as string | null,
}));

vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ handle: { kind: 'native' }, manifest: null }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: () => '/Users/probe/company' }));
vi.mock('@/shared/lib/automations/tauri-automations', () => ({
  AUTOMATION_ALREADY_THERE: 'automation-already-there',
  listAutomations: async () => bridge.listing,
  readyMadeAutomations: async () => READY_MADE.map(listed),
  addReadyMadeAutomation: async (rootPath: string, name: string, locale: string) => {
    bridge.adds.push({ rootPath, name, locale });
    if (bridge.refuseAddAs) throw bridge.refuseAddAs;
    bridge.listing = { automations: [READY_MADE.map(listed).find((automation) => automation.name === name)!, REFUSED], notListed: 0 };
  },
}));

const { OrganizationAutomationsPage } = await import('./OrganizationAutomationsPage');

function renderPage() {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      <OrganizationAutomationsPage />
    </IntlProvider>,
  );
}

beforeEach(() => {
  bridge.listing = { automations: [], notListed: 0 };
  bridge.adds = [];
  bridge.refuseAddAs = null;
});

describe('OrganizationAutomationsPage', () => {
  it('offers the ready-made automation that fits first, adds it by its name alone, and lists it with the refused file beside it', async () => {
    renderPage();
    const page = screen.getByTestId('organization-automations');
    await waitFor(() => expect(page).toHaveAttribute('data-automations-state', 'empty'));
    const fits = screen.getByTestId('ready-made-fits');
    expect(fits).toHaveAttribute('data-name', 'after-a-meeting');
    expect(within(fits).getAllByTestId('automation-chain-block')).toHaveLength(8);
    expect(within(fits).getByTestId('ready-made-sentence')).toHaveTextContent('When a source file arrives');
    expect(screen.getAllByTestId('ready-made-other')).toHaveLength(5);

    fireEvent.click(within(fits).getByTestId('ready-made-add'));
    await waitFor(() => expect(page).toHaveAttribute('data-automations-state', 'list'));
    expect(bridge.adds).toEqual([{ rootPath: '/Users/probe/company', name: 'after-a-meeting', locale: 'en' }]);
    expect(screen.getAllByTestId('organization-automation-row')).toHaveLength(2);
    expect(screen.getByTestId('organization-automation')).toHaveTextContent('automations/after-a-meeting.md');
    expect(screen.getByTestId('organization-automation-sentence')).toHaveTextContent('asks you first, then makes the draft “Meeting summary” in Deliverables');
    expect(screen.getByTestId('organization-automations-not-run')).toBeInTheDocument();

    fireEvent.click(screen.getAllByTestId('organization-automation-row')[1]!);
    expect(screen.getByTestId('organization-automation-refusals')).toHaveTextContent('“maybe-empty” is not a choice for “test”');
  });

  it('leaves a file the folder already holds as it is and says so beside its button', async () => {
    bridge.refuseAddAs = 'automation-already-there';
    renderPage();
    const page = screen.getByTestId('organization-automations');
    await waitFor(() => expect(page).toHaveAttribute('data-automations-state', 'empty'));
    const fits = screen.getByTestId('ready-made-fits');
    fireEvent.click(within(fits).getByTestId('ready-made-add'));
    expect(await within(fits).findByTestId('ready-made-add-failed')).toHaveTextContent('automations/after-a-meeting.md');
    expect(page).toHaveAttribute('data-automations-state', 'empty');
  });
});
