import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';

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
const folder = vi.hoisted(() => ({ disk: null as unknown as { folder: FileSystemDirectoryHandle; write(path: string, text: string): void; text(path: string): string | undefined }, held: new Set<string>(), own: false }));
const shown = vi.hoisted(() => [] as Array<{ message: string; tone?: string; action?: { onClick: () => void } }>);
vi.mock('@/shared/ui', async (original) => ({ ...(await original<object>()), useToast: () => ({ show: (message: string, tone?: string, action?: { onClick: () => void }) => shown.push({ message, tone, action }) }) }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children, to, search, ...rest }: { children: unknown; to: string; search: { slug: string } }) => <a href={`${to}?slug=${search.slug}`} {...rest}>{children as string}</a> }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => '/work/customer' }));
vi.mock('@/shared/lib/automations/tauri-automations', async (original) => ({
  ...(await original<object>()),
  listAutomations: async () => ({ automations: readyMade.filter(({ path }) => folder.held.has(path)), notListed: 0 }),
  readyMadeAutomations: async () => readyMade,
  addReadyMadeAutomation: async (rootPath: string, name: string) => {
    folder.own = wroteInApp(rootPath, Date.now());
    folder.disk.write(`automations/${name}.md`, `the ${name} plan`);
    folder.held.add(`automations/${name}.md`);
  },
}));
vi.mock('@/entities/vault-session', async (original) => ({
  fileAt: (await original<typeof import('@/entities/vault-session')>()).fileAt,
  useLocalVaultState: () => ({ handle: folder.disk.folder, manifest: null }),
  useLocalVaultActions: () => ({
    deleteDoc: async (slug: string, { expectedText }: { expectedText: string }) => {
      if (folder.disk.text(`${slug}.md`) !== expectedText) throw new Error('changed');
      folder.held.delete(`${slug}.md`);
    },
    createDoc: async (slug: string, text: string) => {
      folder.disk.write(`${slug}.md`, text);
      folder.held.add(`${slug}.md`);
    },
  }),
}));

import { OrganizationAutomationsPage } from './OrganizationAutomationsPage';

beforeEach(() => {
  shown.length = 0;
  folder.held.clear();
  folder.disk = openAppDisk({ 'automations/README.md': 'x' });
});

const open = () => render(<IntlProvider locale="en" messages={en}><OrganizationAutomationsPage /></IntlProvider>);
const pressUndo = () => act(async () => shown.at(-1)!.action!.onClick());
const offered = () => screen.queryAllByTestId('ready-made-other').map((card) => card.dataset.name);

it('says on every button that what it saves does not run yet', async () => {
  open();
  await screen.findByTestId('ready-made-fits');
  expect(screen.getAllByTestId('ready-made-add').map((button) => button.textContent)).toEqual(readyMade.map(() => 'Save as a plan (does not run yet)'));
});

it("saves one as the app's own write, keeps offering the others, and takes it back with Undo", async () => {
  open();
  await screen.findByTestId('ready-made-fits');
  fireEvent.click(screen.getAllByTestId('ready-made-add')[1]);
  const file = await screen.findByTestId('organization-automation-open');
  // Otherwise the folder's change toasts announce it as added from outside.
  expect(folder.own).toBe(true);
  expect(file).toHaveAttribute('href', '/$locale/docs/?slug=automations/handover');
  expect(offered()).toEqual(['after-a-meeting']);
  await waitFor(() => expect(shown.at(-1)?.message).toBe(`Added as ${HANDOVER}`));
  await pressUndo();
  await screen.findByTestId('ready-made-fits');
  expect(folder.held.size).toBe(0);
});

it('keeps a saved plan that was edited since when Undo of its adding is pressed', async () => {
  open();
  await screen.findByTestId('ready-made-fits');
  fireEvent.click(screen.getAllByTestId('ready-made-add')[1]);
  await waitFor(() => expect(shown.at(-1)?.action).toBeDefined());
  folder.disk.write(HANDOVER, 'edited by the person');
  await pressUndo();
  expect(shown.at(-1)).toMatchObject({ tone: 'error' });
  expect(folder.held.has(HANDOVER)).toBe(true);
});

it('removes a plan after a question, offers it again, and Undo puts back the same text', async () => {
  folder.disk.write(HANDOVER, 'my own words');
  folder.held.add(HANDOVER);
  open();
  fireEvent.click(await screen.findByTestId('organization-automation-remove'));
  expect(folder.held.has(HANDOVER)).toBe(true);
  fireEvent.click(screen.getByTestId('automation-remove-confirm'));
  await screen.findByTestId('ready-made-fits');
  folder.disk.write(HANDOVER, '');
  await pressUndo();
  await screen.findByTestId('organization-automation');
  expect(folder.disk.text(HANDOVER)).toBe('my own words');
});
