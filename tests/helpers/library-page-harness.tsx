/**
 * The Library in jsdom on the browser fakes' native bridge (`library-bridge.ts`): the workspace as its
 * route draws it, a folder open on the bridge's files, and the providers the app shell puts around
 * it. Import it first, so the runtime is installed before the page's modules ask whether they run in
 * the app. A write the bridge reports reads the folder again, as the watcher does. `leave()` unmounts
 * the page and `visit()` draws it again, which is what a route away and back does.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { expect } from 'vitest';

import { LibraryWorkspace } from '@/app-providers/library-workspace';
import { buildLocalManifestWithEntries } from '@/entities/docs-vault/lib/local-manifest/build-local-manifest';
import { applyFirstRunSeen } from '@/shared/lib/preferences/first-run-seen';
import { librarySearch, type LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { LibraryRoundsProvider } from '@/views/library';
import { WorkRunSeat } from '@/features/work-run/ui/WorkRunSeat';
import enMessages from '../../messages/en.json';
import { renderScreenInRouter } from './app-router';
import { createLibraryBridge, type LibraryBridge, type LibraryBridgeOptions } from './library-bridge';
import { FixedLocalVault, type FixedVault } from './fixed-local-vault';
import { MemoryVault } from './memory-vault';

type Runtime = {
  transformCallback: (callback: (payload: unknown) => void) => number;
  unregisterCallback: (id: number) => void;
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  convertFileSrc: (path: string) => string;
};

let current: LibraryBridge | null = null;
const host = window as unknown as {
  isTauri?: boolean;
  __TAURI_INTERNALS__?: Runtime;
  __TAURI_EVENT_PLUGIN_INTERNALS__?: { unregisterListener: (event: string, id: number) => void };
};
host.isTauri = true;
host.__TAURI_INTERNALS__ = {
  transformCallback: (callback) => current!.register(callback),
  unregisterCallback: (id) => current?.unregister(id),
  invoke: (command, args) => current!.invoke(command, args ?? {}),
  convertFileSrc: (path) => `asset://localhost/${encodeURIComponent(path)}`,
};
host.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_event, id) => current?.unregister(id) };

// jsdom lays nothing out; the page's reveals scroll, which here only needs to exist.
Element.prototype.scrollIntoView = function scrollIntoView() {};

/** The folder as the app reads it: a manifest built from the bridge's files, and the handle naming its path. */
async function readFolder(bridge: LibraryBridge): Promise<FixedVault> {
  const memory = new MemoryVault();
  for (const [path, bytes] of bridge.files) memory.write(path, new TextDecoder().decode(bytes), bridge.mtimes.get(path));
  const { build } = await buildLocalManifestWithEntries(memory.root('launch'));
  return {
    status: 'loaded',
    handle: { ...memory.root('launch'), rootPath: bridge.root } as unknown as FileSystemDirectoryHandle,
    manifest: build.manifest,
    fileHandles: build.fileHandles,
    imageHandles: build.imageHandles,
    sourceHandles: build.sourceHandles,
    lastLoadedAt: 1,
    example: false,
    partialTotal: 0,
  };
}

function Folder({ initial, bridge, children }: { initial: FixedVault; bridge: LibraryBridge; children: ReactNode }) {
  const [vault, setVault] = useState(initial);
  useEffect(() => bridge.onChange(() => {
    void readFolder(bridge).then((next) => setVault((previous) => ({ ...previous, ...next, handle: previous.handle })));
  }), [bridge]);
  return <FixedLocalVault vault={vault}>{children}</FixedLocalVault>;
}

const ACTIONS: FixedVault = {
  markSelfWrite: () => {},
  unmarkSelfWrite: () => {},
  consumeSelfWrittenSlugs: () => [],
  consumeReportedConflicts: () => [],
  refresh: async () => {},
  syncWithDisk: async () => {},
} as unknown as FixedVault;

export interface LibraryPage {
  bridge: LibraryBridge;
  /** Draws the Library again at `address`, as a route back to it does. */
  visit: (address?: string) => Promise<void>;
  leave: () => void;
}

export interface LibraryOptions extends LibraryBridgeOptions {
  /** Where the page opens; the Library with its guides off by default. */
  address?: string;
  /** Preferences the person left, written before the page draws. */
  storage?: Record<string, string>;
  /** A first visit on this machine: the guides raise themselves. Seen, as for a returning person, by default. */
  firstVisit?: boolean;
}

/** Opens the Library on a folder holding `files`; storage starts empty, as a fresh profile does. */
export async function openLibrary({ address = '/en/library/', storage = {}, firstVisit = false, ...options }: LibraryOptions = {}): Promise<LibraryPage> {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('library.wikiWriteMode', 'ask');
  localStorage.setItem('atlas.agents.askBeforeEveryWrite', 'on');
  if (!firstVisit) applyFirstRunSeen();
  for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
  const bridge = createLibraryBridge(options);
  current = bridge;
  const initial = { ...ACTIONS, ...(await readFolder(bridge)) };
  const visit = async (to = address) => {
    window.history.replaceState(null, '', to);
    await renderScreenInRouter(
      (search: LibrarySearch) => (
        <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
          <ToastProvider notificationsLabel="Notifications">
            <TooltipProvider delayDuration={0}>
              <Folder initial={initial} bridge={bridge}>
                <LibraryRoundsProvider>
                  <LibraryWorkspace search={search} />
                  <WorkRunSeat />
                </LibraryRoundsProvider>
              </Folder>
            </TooltipProvider>
          </ToastProvider>
        </IntlProvider>
      ),
      { validateSearch: librarySearch as (raw: Record<string, unknown>) => LibrarySearch },
    );
    await screen.findByTestId('library-page');
  };
  await visit();
  return { bridge, visit, leave: () => cleanup() };
}

/** A pointer press as a browser makes it: the control takes focus, then the click lands. */
export function press(element: HTMLElement) {
  element.focus();
  fireEvent.click(element);
}

/** Lets the page take the answers already on their way, as a frame would. */
export async function settle() {
  await act(async () => {});
}

/** Waits until `command` was sent `count` times. */
export async function sentTimes(bridge: LibraryBridge, command: string, count: number) {
  await waitFor(() => expect(bridge.named(command)).toHaveLength(count));
}
