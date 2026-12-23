import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';

import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import en from '../../../../../messages/en.json';
import type { ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';

const GOLDEN = join(__dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
const readyMade = ['after-a-meeting', 'handover'].map((name) => ({
  name,
  path: `automations/${name}.md`,
  answer: JSON.parse(readFileSync(join(GOLDEN, `${name}.json`), 'utf8')) as ListedAutomation['answer'],
}));
const HANDOVER = 'automations/handover.md';

/** The folder: what is on its disk is what the list answers. */
const folder = vi.hoisted(() => ({ disk: null as unknown as { folder: FileSystemDirectoryHandle; write(path: string, text: string): void; text(path: string): string | undefined; bytes(path: string): Uint8Array | undefined; remove(path: string): void }, held: new Set<string>(), own: false, failNext: false }));
const shown = vi.hoisted(() => [] as Array<{ message: string; tone?: string; action?: { onClick: () => void }; offer?: string }>);
const dismissed = vi.hoisted(() => [] as string[]);
vi.mock('@/shared/ui', async (original) => ({ ...(await original<object>()), useToast: () => ({ show: (message: string, tone?: string, action?: { onClick: () => void }, options?: { offer?: string }) => shown.push({ message, tone, action, offer: options?.offer }), dismiss: (offer: string) => dismissed.push(offer) }) }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to, search, ...rest }: { children: unknown; to: string; search: { slug: string } }) => <a href={`${to}?slug=${search.slug}`} {...rest}>{children as string}</a> }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => '/work/customer' }));
vi.mock('@/shared/lib/automations/tauri-automations', async (original) => ({
  ...(await original<object>()),
  listAutomations: async () => ({ automations: readyMade.filter(({ path }) => folder.held.has(path)), notListed: 0 }),
  readyMadeAutomations: async () => readyMade,
  addReadyMadeAutomation: async (rootPath: string, name: string) => {
    folder.own = wroteInApp(rootPath, Date.now(), `automations/${name}`) && !wroteInApp(rootPath, Date.now(), 'automations/another');
    folder.disk.write(`automations/${name}.md`, `the ${name} plan`);
    folder.held.add(`automations/${name}.md`);
  },
}));
vi.mock('@/entities/vault-session', async (original) => ({
  ...(({ isStillAsLeft, lookAtFile, textLookedAt }) => ({ isStillAsLeft, lookAtFile, textLookedAt }))(await original<typeof import('@/entities/vault-session')>()),
  useLocalVaultState: () => ({ handle: folder.disk.folder, manifest: null }),
  useLocalVaultActions: () => ({
    deleteDoc: async (slug: string, { expectedText }: { expectedText: string }) => {
      if (folder.disk.text(`${slug}.md`)?.replace(/^\uFEFF/u, '') !== expectedText) throw new Error('changed');
      folder.disk.remove(`${slug}.md`);
      folder.held.delete(`${slug}.md`);
    },
    createDoc: async (slug: string, text: string) => {
      if (folder.failNext) {
        folder.failNext = false;
        throw new Error('Too many open files');
      }
      if (folder.disk.text(`${slug}.md`) !== undefined) throw new Error('Document already exists');
      folder.disk.write(`${slug}.md`, text);
      folder.held.add(`${slug}.md`);
    },
  }),
}));

import { OrganizationAutomationsPage } from './OrganizationAutomationsPage';

beforeEach(() => {
  shown.length = 0;
  dismissed.length = 0;
  folder.held.clear();
  folder.disk = openAppDisk({ 'automations/README.md': 'x' });
});

const open = () => render(<IntlProvider locale="en" messages={en}><OrganizationAutomationsPage /></IntlProvider>);
const pressUndo = () => act(async () => shown.at(-1)!.action!.onClick());
const offered = () => screen.queryAllByTestId('ready-made-other').map((card) => card.dataset.name);

it('names every row\'s button by what it does', async () => {
  open();
  await screen.findByTestId('organization-automations-start');
  const rows = screen.getAllByTestId('ready-made-add');
  expect(rows).toHaveLength(readyMade.length);
  rows.forEach((row) => expect(row).toHaveAccessibleDescription('Save as a plan'));
});

it("saves one as the app's own write, keeps offering the others, and takes it back with Undo", async () => {
  open();
  await screen.findByTestId('organization-automations-start');
  fireEvent.click(screen.getAllByTestId('ready-made-add')[1]);
  const file = await screen.findByTestId('organization-automation-open');
  // Otherwise the folder's change toasts announce it as added from outside.
  expect(folder.own).toBe(true);
  expect(file).toHaveAttribute('href', '/$locale/docs/?slug=automations/handover');
  expect(offered()).toEqual(['after-a-meeting']);
  await waitFor(() => expect(shown.at(-1)?.message).toBe(`Added as ${HANDOVER}`));
  await pressUndo();
  await screen.findByTestId('organization-automations-start');
  expect(folder.held.size).toBe(0);
});

it('keeps a saved plan that was edited since when Undo of its adding is pressed', async () => {
  open();
  await screen.findByTestId('organization-automations-start');
  fireEvent.click(screen.getAllByTestId('ready-made-add')[1]);
  await waitFor(() => expect(shown.at(-1)?.action).toBeDefined());
  folder.disk.write(HANDOVER, 'edited by the person');
  await pressUndo();
  expect(shown.at(-1)).toMatchObject({ tone: 'error' });
  expect(folder.held.has(HANDOVER)).toBe(true);
});

it('keeps a saved plan the editor holds unsaved words for, and takes it back once they are gone', async () => {
  open();
  await screen.findByTestId('organization-automations-start');
  fireEvent.click(screen.getAllByTestId('ready-made-add')[1]);
  await waitFor(() => expect(shown.at(-1)?.action).toBeDefined());
  const undo = shown.at(-1)!.action!.onClick;
  const release = holdEditorText(documentDraftScope('/work/customer'), HANDOVER.replace('.md', ''));
  await act(async () => undo());
  expect(shown.at(-1)).toMatchObject({ message: 'It could not be undone, and nothing was changed.', tone: 'error' });
  expect(folder.held.has(HANDOVER)).toBe(true);
  release();
  await act(async () => undo());
  expect(folder.held.has(HANDOVER)).toBe(false);
});

it('removes a plan after a question, offers it again, and Undo puts back the same text', async () => {
  folder.disk.write(HANDOVER, 'my own words');
  folder.held.add(HANDOVER);
  open();
  fireEvent.click(await screen.findByTestId('organization-automation-remove'));
  expect(folder.held.has(HANDOVER)).toBe(true);
  fireEvent.click(screen.getByTestId('automation-remove-confirm'));
  await screen.findByTestId('organization-automations-start');
  await pressUndo();
  await screen.findByTestId('organization-automation');
  expect(folder.disk.text(HANDOVER)).toBe('my own words');
});

const hold = (text: string) => {
  folder.disk.write(HANDOVER, text);
  folder.held.add(HANDOVER);
};
const ask = async () => fireEvent.click(await screen.findByTestId('organization-automation-remove'));
const confirm = () => fireEvent.click(screen.getByTestId('automation-remove-confirm'));

it("takes the notice's Undo away once the page's own line undid the removal", async () => {
  hold('my own words');
  open();
  await ask();
  confirm();
  await screen.findByTestId('last-hand-write');
  const offer = shown.at(-1)?.offer;
  expect(offer).toBeTruthy();
  expect(dismissed).not.toContain(offer);
  fireEvent.click(screen.getByTestId('last-hand-write-undo'));
  await screen.findByTestId('organization-automation');
  expect(dismissed).toContain(offer);
});

it('keeps a plan that changed while the question stood, and says so even after Escape', async () => {
  hold('my own words');
  open();
  await ask();
  await act(async () => undefined);
  folder.disk.write(HANDOVER, 'edited meanwhile');
  confirm();
  fireEvent.keyDown(screen.getByTestId('automation-remove-dialog'), { key: 'Escape' });
  expect(await screen.findByTestId('automation-remove-failed')).toBeInTheDocument();
  expect(folder.disk.text(HANDOVER)).toBe('edited meanwhile');
});

it('keeps the Undo of a removal on the page after leaving, through a failed try, and undoes it once', async () => {
  // A byte order mark is no reason to refuse, and comes back with the file.
  hold('\uFEFFmy own words');
  const first = open();
  await ask();
  confirm();
  await screen.findByTestId('last-hand-write');
  first.unmount();
  open();
  folder.failNext = true;
  fireEvent.click(await screen.findByTestId('last-hand-write-undo'));
  await waitFor(() => expect(shown.at(-1)).toMatchObject({ message: 'It could not be undone, and nothing was changed.', tone: 'error' }));
  const undo = screen.getByTestId('last-hand-write-undo');
  fireEvent.click(undo);
  fireEvent.click(undo);
  await screen.findByTestId('organization-automation');
  expect([...folder.disk.bytes(HANDOVER)!.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  await waitFor(() => expect(screen.queryByTestId('last-hand-write')).toBeNull());
  expect(shown.slice(-2).map(({ message }) => message)).toEqual(['It could not be undone, and nothing was changed.', 'Undone']);
});
