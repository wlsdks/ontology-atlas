/**
 * The whole app in jsdom: its own router, shell and vault session, on the native bridge of the Library
 * tests (`library-bridge.ts`) with the app's Rust code answering every question about a folder. Import
 * it first, so the runtime is installed before a module asks whether it runs in the app. jsdom has no
 * IndexedDB, so a test that uses it puts `kept` behind `idb-kv`.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { RouterProvider } from '@tanstack/react-router';

import { createAtlasRouter } from '@/app-providers/router/create-atlas-router';
import { applyFirstRunSeen } from '@/shared/lib/preferences/first-run-seen';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';
import { createLibraryBridge, type LibraryBridge } from './library-bridge';

type Args = Record<string, unknown>;

/** The folders this computer has, by root, and the one the app opened last. */
const folders = new Map<string, LibraryBridge>();
let open: LibraryBridge | null = null;
const any = () => open ?? [...folders.values()][0]!;

/** What the concept documents record as unknown, which the app reads from the disk. */
async function recordedUnknowns(folder: LibraryBridge) {
  const notes = [...folder.files.keys()].filter((path) => path.endsWith('.md') && !path.startsWith('sources/')).map((path) => [path.replace(/\.md$/, ''), folder.text(path)]);
  const answered = await askServeProgram({ command: 'recorded_unknowns_in_texts', notes });
  if ('error' in answered) throw answered.error;
  return answered.ok;
}

const host = window as unknown as Record<string, unknown>;
host.isTauri = true;
host.__TAURI_INTERNALS__ = {
  transformCallback: (callback: (payload: unknown) => void) => any().register(callback),
  unregisterCallback: (id: number) => any().unregister(id),
  convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  invoke: async (command: string, args: Args = {}) => {
    const named = folders.get(String(args.rootPath));
    if (command === 'open_vault_start' && named) open = named;
    const folder = named ?? any();
    if (command === 'recorded_unknowns') return recordedUnknowns(folder);
    return folder.invoke(command, args);
  },
};
host.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_event: string, id: number) => any().unregister(id) };
Element.prototype.scrollIntoView = function scrollIntoView() {};
window.scrollTo = () => undefined;
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

/** Puts a folder on this computer. */
export function folderAt(root: string, files: Record<string, string>): LibraryBridge {
  const folder = createLibraryBridge({ root, files, listsConversations: true });
  folders.set(root, folder);
  return folder;
}

const recordOf = (root: string, lastAccessedAt: number) => {
  const name = root.split('/').pop()!;
  return { id: 'current', name, desktopRootPath: root, handle: { name }, lastAccessedAt };
};

/** Starts the app with `root` open and every other folder on its list. */
export async function startApp(kept: Map<string, unknown>, root: string, address: string) {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  applyFirstRunSeen();
  localStorage.setItem('ontology-atlas:launch-folder:v1', 'last');
  open = folders.get(root)!;
  const current = recordOf(root, 1_760_000_000_000);
  kept.set('docs-vault:fs-handle:current', current);
  kept.set('docs-vault:fs-handle:recent', [current, ...[...folders.keys()].filter((other) => other !== root).map((other) => recordOf(other, 1_750_000_000_000))]);
  window.history.replaceState(null, '', address);
  const router = createAtlasRouter();
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  return {
    goTo: (href: string) => act(async () => router.navigate({ href })),
    back: () => act(async () => router.history.back()),
  };
}

const firstWords = (node: Node): string => (node.nodeType === Node.TEXT_NODE ? node.textContent!.trim() : [...node.childNodes].map(firstWords).find(Boolean) ?? '');

/** What a person can read on the page: its words, what its fields hold, and which choices are on. */
export function shown(root: Element = document.body): string[] {
  const lines = [`{${document.title}}`];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent!.replace(/\s+/g, ' ').trim();
      if (text) lines.push(text);
      return;
    }
    if (!(node instanceof Element) || node.matches('[hidden], [inert], script, style, [aria-hidden="true"], [data-testid="route-announcer"]')) return;
    const label = node.getAttribute('aria-label');
    if (label) lines.push(`(${label})`);
    for (const state of ['aria-selected', 'aria-pressed', 'aria-current', 'aria-checked']) {
      const value = node.getAttribute(state);
      if (value && value !== 'false') lines.push(`[${state}] ${node.getAttribute('aria-label') ?? firstWords(node)}`);
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) lines.push(`<${node.value}>`);
    node.childNodes.forEach(walk);
  };
  walk(root);
  return lines;
}

const tick = () => act(() => new Promise<void>((resolve) => void setTimeout(resolve, 10)));

/** What the page shows once it has said the same for a moment. */
export async function settled(read: () => string[] = shown, quietMs = 120): Promise<string[]> {
  let last = read();
  let since = performance.now();
  const limit = since + 5000;
  while (performance.now() < limit) {
    await tick();
    const now = read();
    if (now.join('\n') !== last.join('\n')) [last, since] = [now, performance.now()];
    else if (performance.now() - since >= quietMs) break;
  }
  return last;
}

/** Waits until `done`, or until a person would have stopped waiting; the caller then reads the page. */
export async function until(done: () => boolean, limitMs = 1500): Promise<void> {
  const limit = performance.now() + limitMs;
  while (performance.now() < limit && !done()) await tick();
}

/** The control named `name` once the page draws it, as a person waits for it. */
export async function arrived(name: RegExp): Promise<HTMLElement> {
  await until(() => {
    try {
      return Boolean(control(name));
    } catch {
      return false;
    }
  }, 8000);
  return control(name);
}

/** Writes `text` in the message box of the open conversation. */
export function write(text: string) {
  const box = document.querySelector<HTMLTextAreaElement>('[data-testid="acp-chat-composer"] textarea:not([aria-hidden="true"])')!;
  fireEvent.change(box, { target: { value: text } });
}

/** The last control drawn whose name matches: a panel opened over the page comes after it. */
export function control(name: RegExp): HTMLElement {
  const named = (element: Element) => element.getAttribute('aria-label') ?? element.textContent!.trim();
  const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], [role="tab"], [role="radio"]')].filter((element) => element.closest('[hidden], [inert], [aria-hidden="true"]') === null);
  const found = controls.filter((element) => name.test(named(element))).at(-1);
  if (!found) throw new Error(`no control is named ${name}; the page has: ${controls.map(named).join(' | ')}`);
  return found;
}

/** A pointer press as a browser makes it: the pointer goes down, the control takes focus, then the click lands. */
export function press(element: HTMLElement) {
  fireEvent.pointerDown(element);
  element.focus();
  fireEvent.pointerUp(element);
  fireEvent.click(element);
}
