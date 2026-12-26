import { expect, type Page } from '@playwright/test';

import { fakeOperations } from '../fake-operations';
import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

/** What the page stubs beside the harness: which concept holds a file, and what a turn wrote. */
interface TurnWindow extends Window {
  __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
  __turnWrites?: string[];
  __turnUndone?: boolean;
  __atlasLibraryWorkHarness?: { writeFiles(files: Record<string, string>): void };
}

export const mcp = (tool: string) => `mcp__atlas-vault__${tool}`;

/** Which concept holds a file: the one whose note it is, or whose `path:` names it. */
function conceptByPath(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).flatMap(([file, text]) => {
    const concept = file.replace(/\.md$/, '');
    const path = /^path: (.+)$/m.exec(text)?.[1]?.trim();
    return path ? [[file, concept], [path, concept]] : [[file, concept]];
  }));
}

export interface AgentTurnMap {
  harness: LibraryWorkHarness;
  send(text: string): Promise<void>;
  /** Reports a call as it starts, or how one it reported ended. */
  call(id: string, title: string, input: Record<string, unknown>, status?: 'in_progress' | 'completed' | 'failed', kind?: string): Promise<void>;
  /** Writes notes as a turn does: the folder changes, and the turn's undo list names them. */
  write(files: Record<string, string | null>): Promise<void>;
}

/** The map with its chat open beside it and a conversation ready, over `files`. */
export async function openAgentTurnMap(page: Page, { files, locale, width, height, ask, undoRefused = false, reducedMotion = false, isChatOpened = true }: {
  files: Record<string, string>; locale: 'ko' | 'en'; width: number; height: number;
  /** The turn gets no snapshot, as while another agent's turn holds the folder. */
  undoRefused?: boolean;
  /** The suite runs with reduced motion; these turns are about the motion unless a spec says so. */
  reducedMotion?: boolean;
  /** False for a talk that stands as the app opened it. */
  isChatOpened?: boolean;
  /** The note whose change the turn asks the person about. */
  ask?: { slug: string; body: string };
}): Promise<AgentTurnMap> {
  await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await page.setViewportSize({ width, height });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {
    files, listsConversations: true, writesNow: true, runtimeId: 'claude-acp', askBeforeEveryWrite: Boolean(ask),
    ...(ask ? { permissionKind: 'ontology-patch' as const, permissionInput: { slug: ask.slug, body: ask.body } } : {}),
  });
  await page.addInitScript(({ byPath, refused, original }) => {
    const host = window as unknown as TurnWindow;
    const { invoke } = host.__TAURI_INTERNALS__;
    host.__turnWrites = [];
    host.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
      if (refused && command === 'agent_undo_begin_turn') return Promise.reject('turn-open-elsewhere');
      const written = [...new Set(host.__turnWrites)];
      const changes = () => ({
        conversationId: args.conversationId, unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [],
        groups: written.length ? [{ id: 'turn', turn: 1, undone: Boolean(host.__turnUndone), undoUnfinished: false, mayHoldOthers: false, files: written.map((path) => ({ path, change: 'modified', heldBack: null })) }] : [],
      });
      if (command === 'agent_undo_changes') return Promise.resolve(changes());
      if (command === 'agent_undo_undo') {
        host.__turnUndone = true;
        host.__atlasLibraryWorkHarness!.writeFiles(Object.fromEntries(written.map((path) => [path, original[path]!])));
        return Promise.resolve({ restored: written, refused: [], changes: changes() });
      }
      // The undo store keeps the folder's own notes, never the code beside it.
      if (command === 'agent_undo_tracks') return Promise.resolve((args.paths as string[]).map((path) => path.endsWith('.md')));
      const question = (args.question ?? args) as { ask?: string; paths?: string[] };
      if (question.ask === 'concepts-of') {
        const answers = question.paths!.map((path) => {
          const known = Object.keys(byPath).find((own) => path === own || path.endsWith(`/${own}`));
          return known ? { kind: 'touches', marks: [{ concept: byPath[known], note: known.replace(/\.md$/, ''), reason: { kind: 'path' } }] } : { kind: 'no-concept' };
        });
        return Promise.resolve({ answer: 'concepts-of', files: answers });
      }
      return invoke(command, args);
    };
  }, { byPath: conceptByPath(files), refused: undoRefused, original: files });
  await fakeOperations(page, {
    work_status_command_line: ({ command }) => ({ line: { words: [command], full: command, description: null, scriptLines: null, kind: null }, push: null, whole: true }),
  });
  await openFolderFromFirstRun(page, locale);
  await page.goto(`/${locale}/?guides=off&e2e=1`);
  const panel = page.getByTestId('acp-chat-panel');
  if (isChatOpened) {
    await page.getByTestId('moru').click();
    await expect(panel).toHaveAttribute('data-acp-status', 'ready');
  }
  await expect.poll(() => page.evaluate(() => {
    const dial = window.__atlasMap?.dial?.();
    return Boolean(dial?.owns && window.__atlasMap?.dialMotionSettled?.());
  }), { timeout: 30_000 }).toBe(true);
  return {
    harness,
    send: async (text) => {
      await panel.getByRole('textbox').fill(text);
      await page.getByTestId('acp-chat-send').click();
      await expect(panel).toHaveAttribute('data-acp-status', 'thinking');
    },
    call: (id, title, input, status = 'in_progress', kind = 'other') => harness.tool(page, { toolCallId: id, title, kind, status, rawInput: input }),
    write: async (written) => {
      await page.evaluate((paths) => { (window as unknown as TurnWindow).__turnWrites!.push(...paths); }, Object.keys(written));
      await harness.writeFiles(page, written);
    },
  };
}

/** A folder of these domains with this many capabilities each, every one holding two files of code. */
export function agentTurnFolder(domains: readonly string[] = ['orders', 'billing', 'shipping'], each = 12): Record<string, string> {
  const files: Record<string, string> = {};
  const note = (slug: string, title: string, fields: string) => {
    files[`${slug}.md`] = `---\nslug: ${slug}\nkind: ${slug.startsWith('domains/') ? 'domain' : slug.startsWith('elements/') ? 'element' : 'capability'}\ntitle: ${title}\n${fields}---\n\n${title}.\n`;
  };
  for (const domain of domains) {
    const capabilities = Array.from({ length: each }, (_, i) => `capabilities/${domain}-${i + 1}`);
    note(`domains/${domain}`, `${domain[0]!.toUpperCase()}${domain.slice(1)}`, `capabilities: [${capabilities.join(', ')}]\n`);
    capabilities.forEach((slug, i) => {
      const elements = ['a', 'b'].map((part) => `elements/${domain}-${i + 1}-${part}`);
      note(slug, `${domain} step ${i + 1}`, `domain: domains/${domain}\nelements: [${elements.join(', ')}]\npath: src/${domain}/step-${i + 1}.ts\n`);
      for (const element of elements) note(element, element.slice('elements/'.length), `path: src/${domain}/${element.slice('elements/'.length)}.ts\n`);
    });
  }
  return files;
}
