import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { invokeOf } from '@/tests/helpers/fake-operations';
import type { ConversationItem, ConversationShown, Phase } from '@/shared/contract/conversations';

import { HeldChatPanelBody } from './AcpChatPanelBody';

/** The words of a person whose agent the app ends as they are sent. */

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke, isTauri: () => false,
  Channel: class {
    onmessage: (step: unknown) => void;
    constructor(onmessage: (step: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));

const WORDS = 'Stage the notes.';
const running: ConversationShown = {
  view: {
    session: 'S1', phase: { kind: 'ready' }, lastTurn: null, cards: [], plan: null, commands: [],
    rows: [
      { id: 1, body: { kind: 'person', request: { text: 'First.', shown: null, author: 'person' } } },
      { id: 2, body: { kind: 'agent', text: 'Done.' } },
    ],
    offers: { models: [], modes: [], uncheckedModes: [], unnamedModes: 0 }, model: null, mode: null,
    usage: { context: null, cost: null, limits: { fiveHours: null, week: null } }, waitsFor: { count: 0, commands: [] }, past: { kind: 'not-asked' },
  },
  program: { session: 'acp-1-42', pid: 42 }, notStarted: null, notWritten: null, notice: null, beside: [], remembered: [], keptModel: null,
};

let tell: (item: ConversationItem) => void = () => {};
const phase = (next: Phase) => tell({ kind: 'changed', change: { kind: 'phase', phase: next } });
let starts = 0;
let prompts: string[] = [];
/** The agent keeps an allow that lets a write go unasked: the next request ends it. */
let keepsAnAllow = false;
/** The file that says so cannot be read, so the next agent may go by it too. */
let isUnreadable = false;

beforeEach(() => {
  starts = 0;
  prompts = [];
  keepsAnAllow = true;
  isUnreadable = false;
  let text = '';
  native.invoke.mockReset().mockImplementation(invokeOf({
    agents_asking: () => null,
    agent_conversations: () => [],
    agent_start: {
      offer: () => ({ shown: { conversation: 'talk-1' } }),
      press: () => {
        starts += 1;
        if (starts > 1) {
          keepsAnAllow = isUnreadable;
          tell({ kind: 'program', program: { session: 'acp-1-43', pid: 43 } });
          phase({ kind: 'starting' });
          setTimeout(() => act(() => phase(isUnreadable ? { kind: 'broken', trouble: { kind: 'allows-unknown' } } : { kind: 'ready' })), 0);
        }
        return [{ kind: 'done', did: null }];
      },
    },
    agent_end: { offer: () => ({ shown: null }), press: () => [{ kind: 'done', did: null }] },
    agent_prompt: {
      offer: (input) => ((text = input.text), { shown: null }),
      press: () => {
        if (keepsAnAllow) {
          phase({ kind: 'at-rest' });
          return [{ kind: 'not-done', failure: { code: 'prompt-not-open', class: 'not-now', retry: { kind: 'never' } } }];
        }
        prompts.push(text);
        tell({ kind: 'changed', change: { kind: 'row', change: { kind: 'added', row: { id: 3, body: { kind: 'person', request: { text, shown: null, author: 'person' } } } } } });
        phase({ kind: 'working', turn: 1, stage: 'answering' });
        return [{ kind: 'done', did: { turn: 1 } }];
      },
    },
    agent_conversation: { open: (_, { snapshot, item }) => (snapshot(structuredClone(running)), void (tell = item)) },
  }));
});
afterEach(resetPanelHarness);

const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const userRows = () => [...document.querySelectorAll('[data-acp-entry="user"]')].map((row) => row.textContent);

it('sends a message once, by the next agent, where the app ended this one for the allow it kept', async () => {
  render(<HeldChatPanelBody runtimeId="claude-acp" runtimeLabel="An agent" vaultRoot="/vault" resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  fireEvent.change(box(), { target: { value: WORDS } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(prompts, 'the words went nowhere').toEqual([WORDS]));
  expect(starts).toBe(2);
  expect(userRows()).toEqual(['First.', WORDS]);
  expect(box().value).toBe('');
  expect(screen.queryByTestId('acp-starting-held')).toBeNull();
});

it('gives a message back after one new agent where nobody can tell what that one may do either', async () => {
  isUnreadable = true;
  render(<HeldChatPanelBody runtimeId="claude-acp" runtimeLabel="An agent" vaultRoot="/vault" resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  fireEvent.change(box(), { target: { value: WORDS } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(screen.getByTestId('acp-chat-error')).toHaveTextContent('trouble.keptAllows.title'));
  await waitFor(() => expect(box().value).toBe(WORDS));
  expect(prompts, 'an agent that may write unasked was sent a request').toEqual([]);
  expect(starts, 'it began again and again').toBe(2);
});
