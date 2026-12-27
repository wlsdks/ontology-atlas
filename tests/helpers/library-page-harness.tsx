/**
 * The Library in jsdom on the browser fakes' native bridge (`library-bridge.ts`): the workspace as its
 * route draws it, a folder open on the bridge's files, and the providers the app shell puts around
 * it. Import it first, so the runtime is installed before the page's modules ask whether they run in
 * the app. The folder is opened by the app's own `HeldOpen`, and a write the bridge reports reaches it as the
 * watcher's does. `leave()` unmounts
 * the page and `visit()` draws it again, which is what a route away and back does.
 */
import { act, cleanup, fireEvent, screen, waitFor as pollFor, within } from '@testing-library/react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { expect, vi } from 'vitest';

import { LibraryWorkspace } from '@/app-providers/library-workspace';
import { folderOnDisk, HeldOpen } from '@/entities/vault-session/model/held-folder/held-open';
import { VaultConflictError } from '@/entities/vault-session/model/local-vault/vault-identity-guards';
import { VAULT_SIDECARS } from '@/entities/vault-session/model/local-vault/sidecar-paths';
import { SidecarReadings } from '@/entities/vault-session/model/local-vault/sidecar-readings';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { applyFirstRunSeen } from '@/shared/lib/preferences/first-run-seen';
import { librarySearch, type LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { LibraryFolderMirror, LibraryRoundsProvider } from '@/views/library';
import { AgentTalkPanelKeeper } from '@/widgets/agent-talk-panel';
import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';
import { useMatch } from '@tanstack/react-router';
import { detectAgentRuntimes } from '@/shared/lib/agent-chat/agent-runtimes';
import { WorkRunSeat } from '@/features/work-run/ui/WorkRunSeat';
import enMessages from '../../messages/en.json';
import koMessages from '../../messages/ko.json';
import { renderScreenInRouter } from './app-router';
import { checkNoteTextIn } from './text-commands';
import { createLibraryBridge, LIBRARY_VAULT_ROOT, type LibraryBridge, type LibraryBridgeOptions } from './library-bridge';

// The toast region captures the pointer on a press inside it. jsdom knows only its mouse (pointer 1)
// and refuses capture for the pointer 0 a dispatched press carries, so capture is a no-op here.
for (const name of ['setPointerCapture', 'releasePointerCapture'] as const) {
  Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined });
}
import { FixedLocalVault, type FixedVault } from './fixed-local-vault';

/*
 * What a leaving panel, a swap or a notice holds for a person's eye takes no time here: a case waits for the
 * state after it, and `LibraryPage.leave-early` stood idle for over half its time, mostly behind those holds. The
 * order stays, since an end still comes in a later task. Deadlines, polls and rests keep their time.
 */
vi.mock('@/shared/lib/scheduling/delays', async (original) => {
  const delays = await original<typeof import('@/shared/lib/scheduling/delays')>();
  return { ...delays, holdFor: (onEnd: () => void) => delays.holdFor(onEnd, 0) } satisfies typeof delays;
});
/* jsdom runs no transition, so the dock is never told its width has settled and would wait out the stand-in each time. */
vi.mock('@/widgets/agent-talk-panel/model/dock-settle', async (original) => ({
  ...(await original<typeof import('@/widgets/agent-talk-panel/model/dock-settle')>()),
  DOCK_SETTLE_FALLBACK_MS: 0,
}));

/* The person's own Claude Code runs in a terminal; here it is the stand-in of the bridge that is open. */
vi.mock('@/features/agent-talk/model/talk/page-talk-wire', async () => {
  const { wireTo } = await import('./talk-through-standin');
  return { pageTalkWire: wireTo(() => current!.claude.wire) };
});
vi.mock('@/features/terminal', () => ({ openTerminal: () => ({ focus: () => {}, close: () => {} }), TerminalPane: () => null }));

type Runtime = {
  transformCallback: (callback: (payload: unknown) => void) => number;
  unregisterCallback: (id: number) => void;
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  convertFileSrc: (path: string) => string;
};

let current: LibraryBridge | null = null;
/** Each open is a folder of its own, so what the app keeps per folder for the tab's life starts empty. */
let opened = 0;

/** Where the app stores each folder's search-by-meaning choice. */
export const VECTOR_CHOICE_KEY = 'ontology-atlas:vault-vectors:v1';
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
// A shown element has a box in a browser; jsdom gives none. Here every element outside `hidden` has one,
// so a popup can hang from its door and a focus rule can tell a drawn row from an undrawn one.
// The reader's box is as wide as `readerWidth`, since the page folds its index beside a narrow reader.
const DESKTOP_READER_WIDTH_PX = 900;
let readerWidthPx = DESKTOP_READER_WIDTH_PX;
const shown = (element: Element) => element.isConnected && element.closest('[hidden]') === null;
const box = (element: Element) => new DOMRect(0, 0, element.matches('[data-testid="library-reader"]') ? readerWidthPx : 120, 24);
Element.prototype.getClientRects = function getClientRects(this: Element) {
  return (shown(this) ? [box(this)] : []) as unknown as DOMRectList;
};
Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element) {
  return shown(this) ? box(this) : new DOMRect();
};

/** The vault's state as the session makes it of the revision `open` holds, with the sidecars read again. */
async function folderState(open: HeldOpen, handle: FileSystemDirectoryHandle): Promise<FixedVault> {
  const sidecars = (await new SidecarReadings().read(handle, VAULT_SIDECARS)).take();
  const { manifest, fileHandles, imageHandles, sourceHandles } = open.held()!;
  return { ...sidecars, status: 'loaded', handle, manifest, fileHandles, imageHandles, sourceHandles, lastLoadedAt: 1, example: false, partialTotal: 0 };
}

/** Opens the bridge's folder as the session does: Rust reads it and tells the app's own `HeldOpen`. */
async function openHeldFolder(bridge: LibraryBridge): Promise<() => Promise<FixedVault>> {
  const handle = createTauriVaultHandle(bridge.root);
  const open = new HeldOpen(folderOnDisk(handle, bridge.root), {
    progress: () => undefined,
    arriving: () => undefined,
    settled: () => undefined,
    failed: (error) => {
      throw new Error(`the folder failed: ${error}`);
    },
  });
  await open.start();
  return () => folderState(open, handle);
}

function Folder({ initial, bridge, read, ownSaves, children }: { initial: FixedVault; bridge: LibraryBridge; read: () => Promise<FixedVault>; ownSaves: ReadonlyMap<string, number>; children: ReactNode }) {
  const [vault, setVault] = useState(initial);
  useEffect(() => bridge.onChange(() => {
    void read().then((next) => setVault((previous) => ({ ...previous, ...next, selfEditTimestamps: new Map(ownSaves) })));
  }), [bridge, ownSaves, read]);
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

const JSDOM_WIDTH = window.innerWidth;
const JSDOM_MATCH_MEDIA = window.matchMedia;

/** A window `width` wide for every width query; other queries keep the setup's answer. */
function setWindowWidth(width: number | undefined) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width ?? JSDOM_WIDTH });
  if (width === undefined) {
    window.matchMedia = JSDOM_MATCH_MEDIA;
    return;
  }
  window.matchMedia = ((query: string) => {
    const bounds = [...query.matchAll(/\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)/g)];
    if (bounds.length === 0) return JSDOM_MATCH_MEDIA(query);
    const matches = bounds.every(([, side, value]) => (side === 'min' ? width >= Number(value) : width <= Number(value)));
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} };
  }) as typeof window.matchMedia;
}

/**
 * The folder's page writes, with the checks the app's writer makes before it writes: an unchanged
 * time and text when the caller names them, and no page over one already there. A save keeps the
 * file's line endings and byte order mark by Rust's own rule, and is noted in `ownSaves`.
 */
const pageWrites = (bridge: LibraryBridge, ownSaves: Map<string, number>) => ({
  saveDoc: async (slug: string, content: string, seen: { expectedText: string; expectedMtime?: number }) => {
    const relativePath = `${slug}.md`;
    const bytes = bridge.files.get(relativePath);
    if (bytes === undefined) throw new Error(`Local vault: no file handle for "${slug}"`);
    const before = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    if (seen.expectedMtime !== undefined && seen.expectedMtime !== bridge.mtimes.get(relativePath)) throw new Error(`"${slug}" changed on disk`);
    if (withoutByteOrderMark(before) !== seen.expectedText) throw new VaultConflictError(slug, Number.NaN, bridge.mtimes.get(relativePath) ?? 0);
    const written = await checkNoteTextIn({}, { rootPath: bridge.root, slug, text: content, before });
    await bridge.invoke('write_vault_text_file', { rootPath: bridge.root, relativePath, content: written, over: { text: before } });
    ownSaves.set(slug, bridge.mtimes.get(relativePath)!);
    return withoutByteOrderMark(written);
  },
  createDoc: async (slug: string, content: string) => {
    const created = await bridge.invoke('create_vault_text_file', { rootPath: bridge.root, relativePath: `${slug}.md`, content });
    if (!created) throw new Error(`Document already exists: "${slug}"`);
    ownSaves.set(slug, bridge.mtimes.get(`${slug}.md`)!);
    return content;
  },
});

export interface LibraryPage {
  bridge: LibraryBridge;
  /** Draws the whole app again at `address`, after `leave()`, as a relaunch that keeps storage does. */
  visit: (address?: string) => Promise<void>;
  leave: () => void;
  /** Moves the router to `address`; the app's shell and the kept conversations stay. */
  goTo: (address: string) => Promise<void>;
  /** A route to the map, which unmounts the Library. */
  away: () => Promise<void>;
  /** A route back to the Library. */
  back: () => Promise<void>;
}

export interface LibraryOptions extends LibraryBridgeOptions {
  /** Where the page opens; the Library with its guides off by default. */
  address?: string;
  /** Preferences the person left, written before the page draws. */
  storage?: Record<string, string>;
  /** The app's language, which `address` should name too. */
  locale?: 'en' | 'ko';
  /** The window's width in CSS pixels, which `min-width` and `max-width` queries answer by; jsdom's own otherwise. */
  width?: number;
  /** The reader's width in CSS pixels; below 420 the index column folds beside it. A desktop reader's by default. */
  readerWidth?: number;
  /** The search-by-meaning choice stored for this folder before the page draws. */
  vectorChoice?: { source: Record<string, unknown>; paused: boolean };
  /** A first visit on this machine: the guides raise themselves. Seen, as for a returning person, by default. */
  firstVisit?: boolean;
}

/** Opens the Library on a folder holding `files`; storage starts empty, as a fresh profile does. */
export async function openLibrary({ address = '/en/library/', storage = {}, firstVisit = false, vectorChoice, width, readerWidth = DESKTOP_READER_WIDTH_PX, locale = 'en', ...options }: LibraryOptions = {}): Promise<LibraryPage> {
  cleanup();
  // A conversation that ran on in the case before is of another folder and another agent.
  keptPanels.reset();
  // A notice outlives its page for ten seconds, and its Undo would be the first one the next case finds.
  toast.dismiss();
  setWindowWidth(width);
  readerWidthPx = readerWidth;
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('library.wikiWriteMode', 'ask');
  localStorage.setItem('atlas.agents.askBeforeEveryWrite', 'on');
  if (!firstVisit) applyFirstRunSeen();
  for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
  opened += 1;
  const bridge = createLibraryBridge({ root: `${LIBRARY_VAULT_ROOT} ${opened}`, ...options });
  current = bridge;
  // A fresh launch asks this computer's agents again; the app reuses a login check for a minute.
  await detectAgentRuntimes({ probeLogin: true, force: true });
  if (vectorChoice) localStorage.setItem(VECTOR_CHOICE_KEY, JSON.stringify({ [bridge.root]: vectorChoice }));
  const read = await openHeldFolder(bridge);
  const ownSaves = new Map<string, number>();
  const initial = { ...ACTIONS, ...pageWrites(bridge, ownSaves), selfEditTimestamps: new Map(), ...(await read()) } as FixedVault;
  const visit = async (to = address) => {
    window.history.replaceState(null, '', to);
    const view = await renderScreenInRouter(
      (search: LibrarySearch) => (
        <IntlProvider locale={locale} messages={locale === 'ko' ? koMessages : enMessages} timeZone="UTC">
          <ToastProvider notificationsLabel="Notifications">
            <TooltipProvider delayDuration={0}>
              <Folder initial={initial} bridge={bridge} read={read} ownSaves={ownSaves}>
                <AgentTalkPanelKeeper />
                <LibraryRoundsProvider>
                  <LibraryFolderMirror />
                  <Screen search={search} />
                  <WorkRunSeat />
                </LibraryRoundsProvider>
              </Folder>
            </TooltipProvider>
          </ToastProvider>
        </IntlProvider>
      ),
      { validateSearch: librarySearch as (raw: Record<string, unknown>) => LibrarySearch },
    );
    router = view.router;
    if (to.includes('/library/')) await screen.findByTestId('library-page');
  };
  let router: Awaited<ReturnType<typeof renderScreenInRouter>>['router'] | null = null;
  await visit();
  const goTo = async (to: string) => {
    await act(async () => { await router!.navigate({ href: to }); });
    if (to.includes('/library/')) await screen.findByTestId('library-page');
  };
  return {
    bridge,
    visit,
    leave: () => cleanup(),
    goTo,
    away: () => goTo('/en/topology/'),
    back: () => goTo('/en/library/'),
  };
}

/** The Library at its address and another screen elsewhere, so a route away unmounts it as the app does. */
function Screen({ search }: { search: LibrarySearch }) {
  const pathname = useMatch({ strict: false, select: (match) => match.pathname });
  if (pathname.includes('/library')) return <LibraryWorkspace search={search} />;
  return <main data-testid="away-screen" />;
}

/**
 * `waitFor`, asked every 5 ms and not every 50. What the bridge was sent changes no element, so only the poll
 * sees it. For a check that is cheap: a query by role over the whole page is not.
 */
export const waitFor = <T,>(check: () => T | Promise<T>): Promise<T> => pollFor(check, { interval: 5 });

/** A pointer press as a browser makes it: the pointer goes down, the control takes focus, then the click lands. */
export function press(element: HTMLElement) {
  if (element.matches(':disabled')) throw new Error(`${element.dataset.testid ?? element.textContent} takes no press yet: wait until it is enabled`);
  fireEvent.pointerDown(element);
  element.focus();
  fireEvent.pointerUp(element);
  fireEvent.click(element);
}

/** Lets the page take the answers already on their way, as a frame would. */
export async function settle() {
  await act(async () => {});
}

/**
 * Asks the question desk and has the agent summarise what it found. Summarize takes a press once the
 * answer it stands under is of the folder as it is now; the desk searches again by itself until then.
 */
export async function askForSummary(question: string) {
  fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: question } });
  press(screen.getByTestId('question-desk-search'));
  const summarize = await screen.findByTestId('question-desk-summarize');
  await waitFor(() => expect(summarize).toBeEnabled());
  press(summarize);
}

/** Waits until `command` was sent `count` times. */
export async function sentTimes(bridge: LibraryBridge, command: string, count: number) {
  await waitFor(() => expect(bridge.named(command)).toHaveLength(count));
}

/** The Library's agent conversation, opened from its door, ready for a question. */
export async function openConversation() {
  press(await screen.findByTestId('library-open-conversation'));
  const chat = await screen.findByTestId('agent-talk-panel');
  await waitFor(() => expect(chat).toHaveAttribute('data-talk-status', 'ready'));
  return chat;
}

/** Sends `question` in the open conversation and waits for the agent to take it. */
export async function ask(bridge: LibraryBridge, question: string) {
  const chat = screen.getByTestId('agent-talk-panel');
  const prompts = bridge.requests.length;
  fireEvent.change(within(chat).getByRole('textbox'), { target: { value: question } });
  press(screen.getByTestId('talk-send'));
  await waitFor(() => expect(bridge.requests).toHaveLength(prompts + 1));
  await waitFor(() => expect(chat).toHaveAttribute('data-talk-status', 'thinking'));
}

/** The files under `folder/` the folder holds now. */
export function pathsUnder(bridge: LibraryBridge, folder: string) {
  return [...bridge.files.keys()].filter((path) => path.startsWith(`${folder}/`));
}

/** Waits until the agent holds a request the page sent. */
export async function prompted(bridge: LibraryBridge, count = 1) {
  await waitFor(() => expect(bridge.requests.length).toBeGreaterThanOrEqual(count));
  await waitFor(() => expect(bridge.agent.prompting).toBe(true));
}

/** Selects the text of `element` and releases the pointer over it, as a drag across it does. */
export function selectText(element: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent.mouseUp(element);
}

/** Whether Tab can reach `element`: a focusable control outside every inert, hidden or aria-hidden part. */
export function tabbable(element: HTMLElement) {
  const focusable = element.matches('button:not([disabled]), a[href], input:not([disabled]), [tabindex]') && element.getAttribute('tabindex') !== '-1';
  return focusable && element.closest('[inert], [hidden], [aria-hidden="true"]') === null;
}
