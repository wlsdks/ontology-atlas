/**
 * The Changes page in jsdom on the browser fake's native bridge (`change-briefing-bridge.ts`): a folder
 * with the Storefront project, its checkout capability, and the bridge answering Git, PRs and the model.
 * Import it first, so its mocks are registered before the page loads. `leave()` unmounts the page and
 * `visit()` draws it again, which is what a route away and back does: arrival memory outlives both.
 */
import { useSearch } from '@tanstack/react-router';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { expect, vi } from 'vitest';

import { resetGitAnswers } from '@/features/vault-ontology/model/git-answers';
import { clearPublicPullLedger } from '@/shared/lib/git/public-pull-ledger';
import { reviewSearch } from '@/shared/lib/navigation/screen-searches';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import enMessages from '../../messages/en.json';
import { renderInAppRouter } from './app-router';
import { createBriefingBridge, type BriefingBridge } from './change-briefing-bridge';
import { invokeOf, type OperationFakes } from './fake-operations';
import { FixedLocalVault, type FixedVault } from './fixed-local-vault';
import { heldVaultThroughRust } from './held-vault-through-rust';

const native = vi.hoisted(() => ({
  bridge: null as null | { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> },
}));

vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: (command: string, args?: Record<string, unknown>) => native.bridge!.invoke(command, args ?? {}),
}));

vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {}, emit: async () => {} }));

const { ChangeBriefingPage } = await import('@/views/change-briefing');
type UnverifiedTab = ComponentProps<typeof ChangeBriefingPage>['unverified'];

/** Review's Unverified tab when a spec does not draw one: no count and nothing drawn. */
const NO_UNVERIFIED: UnverifiedTab = { count: null, render: () => null };

// jsdom lays nothing out; the page's reveals scroll, which here only needs to exist.
Element.prototype.scrollIntoView = function scrollIntoView() {};

/** Where `site-data serve` holds the repository around the folder. */
export const VAULT_ROOT = '/repository';

const NOTES = {
  'storefront.md': '---\nkind: project\nuid: 11111111-1111-4111-8111-111111111111\ntitle: Storefront\ncontains: [domains/orders]\n---\n',
  'domains/orders.md': '---\nkind: domain\nuid: 33333333-3333-4333-8333-333333333333\ntitle: Orders\ncapabilities: [capabilities/checkout]\n---\n',
  'capabilities/checkout.md': '---\nkind: capability\nuid: 22222222-2222-4222-8222-222222222222\ntitle: Checkout\ndomain: domains/orders\nelements: [elements/checkout-service]\n---\n',
  'elements/checkout-service.md': '---\nkind: element\nuid: 44444444-4444-4444-8444-444444444444\ntitle: Checkout service\npath: src/features/checkout/service.ts\n---\n',
};

/** Native commands outside the briefing fake: the page's other reads answer as an idle folder would. */
const idleFolder = async (): Promise<unknown> => null;

const IDLE: OperationFakes = {
  last_work: () => ({ kind: 'unread', why: 'no-history' }),
  merged_since: () => ({ kind: 'unread', why: 'no-history' }),
};

export interface ChangesPage {
  bridge: BriefingBridge;
  visit: () => Promise<void>;
  leave: () => void;
  /** The browser's Back, on the page as it stands. */
  back: () => Promise<void>;
  /** The query the address holds now. */
  query: () => string;
  /** How many steps the address stands above the first one. */
  step: () => number;
  /** A route away and back: the page unmounts and draws again, arrival memory kept. */
  leaveAndReturn: () => Promise<void>;
  /** A window reload: arrival memory is gone, `localStorage` stays. */
  reload: () => Promise<void>;
  setMode: (mode: string) => void;
}

/** Draws the Changes page with a folder open; `mode` is the bridge's answer before the first read. */
type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ChangesOptions {
  mode?: string;
  vault?: FixedVault;
  /** The folder's notes by path, in place of the Storefront project's. */
  notes?: Record<string, string>;
  /** Wraps the bridge before the first read, for an answer the browser fake does not give. */
  wrap?: (invoke: Invoke) => Invoke;
  /** Operations of the catalogue, answered in place of Rust. */
  operations?: OperationFakes;
  /** The Unverified tab the route hands the page; its own screen is proven beside it. */
  unverified?: UnverifiedTab;
  address?: string;
}

/** The page as its route draws it, from the address. */
function AddressedPage({ unverified }: { unverified: UnverifiedTab }) {
  const { view, commit, files, read } = reviewSearch(useSearch({ strict: false }));
  return <ChangeBriefingPage runner={null} addressedTab={view} addressedStep={{ commit, files }} addressedRead={read} unverified={unverified} />;
}

export async function openChanges({ mode = 'ready', vault = {}, notes = NOTES, wrap, operations = {}, unverified = NO_UNVERIFIED, address = '/en/changes/' }: ChangesOptions = {}): Promise<ChangesPage> {
  localStorage.clear();
  sessionStorage.clear();
  clearArrivalMemory();
  resetGitAnswers();
  clearPublicPullLedger();
  localStorage.setItem('ontology-atlas:local-endpoint', JSON.stringify({ baseUrl: 'http://localhost:11434', model: 'fixture-text-model' }));
  // The page's questions about the folder it holds are answered by the app's own Rust code.
  const folder = await heldVaultThroughRust(notes);
  const bridge = createBriefingBridge((command, args) => (args && 'at' in args ? folder.invoke(command, args) : idleFolder()));
  bridge.probe.mode = mode;
  const others = wrap ? wrap(bridge.invoke) : bridge.invoke;
  bridge.invoke = invokeOf({ ...IDLE, ...operations }, (command, args) => others(command, args as Record<string, unknown>)) as typeof bridge.invoke;
  native.bridge = bridge;
  const fixed: FixedVault = {
    ...folder.vault(),
    handle: { kind: 'directory', name: 'atlas-vault', rootPath: VAULT_ROOT } as unknown as FileSystemDirectoryHandle,
    lastLoadedAt: 1,
    example: false,
    ...vault,
  };
  let shown: Awaited<ReturnType<typeof renderInAppRouter>>;
  const visit = async () => {
    shown = await renderInAppRouter(
      <FixedLocalVault vault={fixed}>
        <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
          <AddressedPage unverified={unverified} />
        </IntlProvider>
      </FixedLocalVault>,
      { address },
    );
  };
  await visit();
  return {
    bridge,
    visit,
    leave: () => cleanup(),
    back: async () => { await act(async () => shown.history.back()); },
    query: () => shown.router.state.location.searchStr,
    step: () => shown.history.location.state.__TSR_index,
    leaveAndReturn: async () => { cleanup(); await visit(); },
    reload: async () => {
      cleanup();
      clearArrivalMemory();
      clearPublicPullLedger();
      Object.assign(bridge.probe, { mode: 'ready', calls: [], hold: false, holdCommand: '', holdAt: 0, failAt: 0, active: 0, peak: 0 });
      await visit();
    },
    setMode: (next) => { bridge.probe.mode = next; },
  };
}

/** Opens the Merged tab's originals, as `openOriginals` does in the browser fake's specs. */
export async function openOriginals() {
  const merged = screen.queryByTestId('changes-tab-merged');
  if (merged && merged.getAttribute('aria-selected') !== 'true') fireEvent.click(merged);
  const originals = await screen.findByTestId('change-originals');
  if (originals.getAttribute('aria-pressed') !== 'true') fireEvent.click(originals);
  await screen.findByTestId('change-back-to-summary');
}


/** Picks `label` in the Period menu, closing the dates dialog first as a person would. */
export async function choosePeriod(label: string) {
  const dialog = datesDialog();
  if (dialog) fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Period' }));
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

/** Types `value` as the date in a preset period and closes the dialog. */
export function setAnchor(value: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Choose dates' }));
  fireEvent.change(screen.getByLabelText('Date in this period'), { target: { value } });
  fireEvent.click(within(datesDialog()!).getByRole('button', { name: 'Close' }));
}

/** The open dates dialog; one that is closing is no longer reachable and is not it. */
export function datesDialog() {
  return screen.queryByRole('dialog', { name: 'Choose dates' });
}

/** Presses the Refresh in the period bar. */
export function refresh() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Refresh' })[0]);
}

/** A pointer press as a browser makes it: the control takes focus, then the click lands. */
export function press(element: HTMLElement) {
  element.focus();
  fireEvent.click(element);
}

/** Opens Changes on the combined commits-and-PRs reading, as the browser fake's `enter` does. */
export async function openMixed(options: ChangesOptions = {}) {
  const page = await openChanges(options);
  await showMixed();
  return page;
}

/** Opens the originals and their combined commits-and-PRs reading on the page drawn now. */
export async function showMixed() {
  await openOriginals();
  press(await screen.findByTestId('briefing-mixed'));
  await screen.findByTestId('briefing-narrative');
  // The reading takes focus a frame after it opens; a press made earlier would lose its focus to it.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Commits and PRs together' })).toHaveFocus());
}

/** Reads the PR descriptions from the combined reading, leaving the mode it was in. */
export async function readDescriptions() {
  const summary = (await screen.findByTestId('briefing-summary-mode')).getAttribute('aria-checked') === 'true';
  const name = /^(Read GitHub PR descriptions|Read latest PR descriptions)$/;
  if (!screen.queryByRole('button', { name })) {
    press(screen.getByTestId('briefing-originals'));
    const list = screen.queryByRole('button', { name: 'Commit and PR list' });
    if (list) press(list);
  }
  press(await screen.findByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Reading PR descriptions/ })).toBeNull());
  if (summary) press(screen.getByTestId('briefing-summary-mode'));
}

/** Opens the summary plan dialog. */
export async function reviewSummary() {
  press(screen.getByTestId('briefing-summary-mode'));
  press(await screen.findByRole('button', { name: /^(Create summary|Rebuild summary)$/ }));
  return screen.findByRole('dialog', { name: 'Summarize this period' });
}

export async function openCoverage() {
  const open = screen.queryByTestId('briefing-coverage-dialog');
  if (open) return open;
  press(await screen.findByTestId('briefing-coverage'));
  return screen.findByTestId('briefing-coverage-dialog');
}

/** Waits until the coverage dialog says `text` (or no longer says it), then closes it. */
export async function expectCoverage(text: string, { absent = false } = {}) {
  const settings = screen.queryByTestId('briefing-settings-dialog');
  if (settings) press(within(settings).getByRole('button', { name: 'Close settings' }));
  const dialog = await openCoverage();
  await waitFor(() => (absent ? expect(dialog).not.toHaveTextContent(text) : expect(dialog).toHaveTextContent(text)));
  press(within(dialog).getByRole('button', { name: 'Close coverage' }));
  await waitFor(() => expect(screen.queryByTestId('briefing-coverage-dialog')).toBeNull());
}

/** Reads the PR descriptions and opens the summary plan, as the browser fake's `prepare` does. */
export async function prepareSummary() {
  await readDescriptions();
  await expectCoverage('1 PR description read');
  return reviewSummary();
}

/** Answers the PR read with `text` and `title` as the first description's, as the browser walks rewrote it. */
export function rewriteFirstPull(page: ChangesPage, text: string, title: string) {
  const invoke = page.bridge.invoke;
  page.bridge.invoke = async (command, args) => {
    const result = await invoke(command, args);
    if (command === 'git_briefing_pull_descriptions') Object.assign((result as { descriptions: { body: string; title: string }[] }).descriptions[0], { body: text, title });
    return result;
  };
}

/** Presses the button named `name` once it is there and enabled, as a pointer waits for it. */
export async function pressButton(name: string | RegExp) {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
  press(screen.getByRole('button', { name }));
}
