import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ORGANIZATION_TEMPLATE, ORGANIZATION_TEMPLATE_PATH } from '@/shared/lib/vault-folder/organization-template';
import { openAppDisk, type AppDisk } from '@/tests/helpers/app-disk';
import messages from '../../../../messages/en.json';

type Shown = { message: string; tone: string; action?: { label: string; onClick: () => void } };

const world = vi.hoisted(() => ({
  folder: null as FileSystemDirectoryHandle | null,
  docs: [] as { slug: string }[],
  scaffold: vi.fn(),
  refresh: vi.fn(async () => undefined),
  navigate: vi.fn(async () => undefined),
  shown: [] as Shown[],
}));

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => world.navigate,
}));
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<typeof import('@/entities/vault-session')>()),
  useLocalVaultState: () => ({ handle: world.folder, manifest: { docs: world.docs } }),
  useLocalVaultActions: () => ({ markSelfWrite: vi.fn(), refresh: world.refresh, scaffoldOntology: world.scaffold }),
}));
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<typeof import('@/shared/ui')>()),
  useToast: () => ({ show: (message: string, tone: string, action?: Shown['action']) => world.shown.push({ message, tone, action }), dismiss: vi.fn() }),
}));

import { useOrganizationOffer } from './use-organization-offer';

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={messages}>{children}</IntlProvider>;
const NOTES = { 'kickoff.md': '# Kickoff', 'notes/standup.md': '# Standup' };

let disk: AppDisk;

async function press() {
  const { result } = renderHook(() => useOrganizationOffer({ map: false, wiki: false, organization: false, organizationDocuments: false, sources: false }, '/acme'), { wrapper });
  await act(async () => {
    await result.current?.turnIntoOrganization();
  });
  return world.shown.at(-1)!;
}

describe('using a folder of notes as an organization folder', () => {
  beforeEach(() => {
    disk = openAppDisk(NOTES);
    world.folder = disk.folder;
    world.docs = Object.keys(NOTES).map((path) => ({ slug: path.slice(0, -3) }));
    world.shown = [];
    world.scaffold.mockReset().mockImplementation(async () => disk.write(ORGANIZATION_TEMPLATE_PATH, ORGANIZATION_TEMPLATE));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('copies the documents it counted into sources, says so, and Undo leaves the folder as it was', async () => {
    const toast = await press();
    expect(toast.message).toBe('This is now an organization folder. 2 documents were copied into sources; the originals are untouched.');
    expect(disk.paths()).toEqual(['kickoff.md', 'notes/standup.md', ORGANIZATION_TEMPLATE_PATH, 'sources/kickoff.md', 'sources/notes/standup.md']);

    await act(async () => toast.action?.onClick());
    await vi.waitFor(() => expect(world.shown).toHaveLength(2));
    expect(disk.paths()).toEqual(['kickoff.md', 'notes/standup.md']);
    expect(world.shown[1]).toMatchObject({ message: 'The copies are gone, and this is a plain folder again.', tone: 'success' });
  });

  it('keeps a copy changed since and says how many it kept', async () => {
    const toast = await press();
    disk.write('sources/kickoff.md', '# Kickoff, with a note');
    await act(async () => toast.action?.onClick());
    await vi.waitFor(() => expect(world.shown).toHaveLength(2));
    expect(disk.paths()).toEqual(['kickoff.md', 'notes/standup.md', 'sources/kickoff.md']);
    expect(world.shown[1].message).toContain('1 file was changed since, so it stays.');
  });

  it('leaves no copies behind when the folder could not be turned', async () => {
    world.scaffold.mockRejectedValue(new Error('disk full'));
    const toast = await press();
    expect(toast.tone).toBe('error');
    expect(disk.paths()).toEqual(['kickoff.md', 'notes/standup.md']);
  });
});
