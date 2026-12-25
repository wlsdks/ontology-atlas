import { act, fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { waitFor } from '@/tests/helpers/wait-for';

import en from '../../../../../messages/en.json';
import { chatAgentListOf } from '../../model/chat-agents';
import { OwnSignInPlate } from './OwnSignInPlate';

/** What the connection check says beside a Remove and a sign-in made on the same page. */

const native = vi.hoisted(() => ({ invoke: null as null | ((command: string, args?: Record<string, unknown>) => Promise<unknown>) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>()),
  nativeInvoke: () => native.invoke,
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => undefined }));

afterEach(() => { native.invoke = null; });

const held = { program: true, node: true, signIn: 'app' };
const plan = {
  runtimeId: 'claude-acp',
  facts: { program: true, runtime: 'found', signIn: 'app', atlasInstalled: true, removes: held, pastChats: true },
  steps: [], downloadBytes: 0, diskBytes: 0, running: false, signingIn: false, progress: null, lastFailure: null,
};
const allWell = [{ id: 'login', state: 'ok', detail: 'app', fixable: false, blocked: false }];

async function show(state: AcpRuntimeStatus['state'], answers: Record<string, () => unknown>) {
  native.invoke = async (command) => {
    if (command in answers) return answers[command]!();
    if (command === 'acp_setup_plan') return plan;
    if (command === 'acp_diagnose') return allWell;
    return null;
  };
  const runtime = {
    id: 'claude-acp', label: 'Claude Agent', description: '', website: null, license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state, cliPath: '/usr/local/bin/claude', adapterPath: null, adapterPackage: null, isolated: true, installable: false,
  } as unknown as AcpRuntimeStatus;
  const entry = chatAgentListOf([runtime], [], true).chats[0]!;
  await renderInAppRouter(
    <IntlProvider locale="en" messages={en}>
      <OwnSignInPlate entry={entry} under={null} height="short" below={false} rows={null} onOpenChat={vi.fn()} onChecked={vi.fn()} onRuntimesChanged={vi.fn()} />
    </IntlProvider>,
  );
}

const fromMenu = (row: string) => {
  fireEvent.click(screen.getByTestId('agents-chat-menu'));
  fireEvent.click(screen.getByTestId(row));
};
/** The check runs as its sheet opens. */
const check = () => fromMenu('agents-chat-check');
const closeCheck = async () => {
  fireEvent.click(screen.getByTestId('agents-check-close'));
  await waitFor(() => expect(screen.queryByTestId('agents-check')).toBeNull());
};

const pressRemove = async () => {
  await closeCheck();
  fromMenu('agents-chat-details');
  fireEvent.click(await screen.findByTestId('agent-setup-remove'));
  fireEvent.click(await screen.findByTestId('agent-setup-remove-confirmed'));
};

/** Opened again, the sheet checks anew; until that answers it must show nothing from before. */
const checkAgainUnanswered = async (answers: Record<string, () => unknown>) => {
  answers.acp_diagnose = () => new Promise(() => undefined);
  check();
  await screen.findByTestId('agents-check');
  expect(screen.queryByTestId('agent-doctor-all-clear')).toBeNull();
  expect(screen.queryByTestId('agent-doctor-reset')).toBeNull();
};

it('takes the check back once Remove took what it found, with the Reconnect that would bring the sign-in back', async () => {
  const answers: Record<string, () => unknown> = { acp_setup_remove: () => ({ nodeKept: null, chatsEnded: false }) };
  await show('ready', answers);
  check();
  await screen.findByTestId('agent-doctor-all-clear');
  await screen.findByTestId('agent-doctor-reset');
  await pressRemove();
  await screen.findByTestId('agent-setup-removed');
  await checkAgainUnanswered(answers);
});

it('draws no answer of a check that ran while Remove did', async () => {
  let answer!: (checks: unknown) => void;
  const answers: Record<string, () => unknown> = {
    acp_setup_remove: () => ({ nodeKept: null, chatsEnded: false }),
    acp_diagnose: () => new Promise((resolve) => { answer = resolve; }),
  };
  await show('ready', answers);
  check();
  await pressRemove();
  await screen.findByTestId('agent-setup-removed');
  await act(async () => answer(allWell));
  await checkAgainUnanswered(answers);
});

it.each([
  { code: 'leftBehind', detail: 'x', chatsEnded: true },
  { code: 'signInKept', by: 'keychain', detail: 'x', chatsEnded: true },
  { code: 'failed', detail: 'x', chatsEnded: true },
])('takes the check back when Remove stopped partway: $code', async (error) => {
  const answers: Record<string, () => unknown> = { acp_setup_remove: () => { throw error; } };
  await show('ready', answers);
  check();
  await screen.findByTestId('agent-doctor-reset');
  await pressRemove();
  await screen.findByTestId('agent-setup-remove-error');
  await checkAgainUnanswered(answers);
});

it.each<[AcpRuntimeStatus['state'], number]>([
  ['login-needed', 0],
  ['ready', 1],
])('with the list at %s, a check that finds no sign-in offers %i presses of its own, so that the page has one', async (state, presses) => {
  await show(state, { acp_diagnose: () => [{ ...allWell[0], state: 'problem', fixable: true, detail: null }] });
  check();
  await screen.findByTestId('agent-doctor-check-login');
  expect(screen.queryAllByTestId('agent-doctor-fix-login')).toHaveLength(presses);
  expect(screen.queryAllByTestId('agent-doctor-next-login-sign-in')).toHaveLength(presses);
});

it('takes back a check that found nobody signed in once the page signed in', async () => {
  const answers: Record<string, () => unknown> = {
    acp_setup_plan: () => ({ ...plan, facts: { ...plan.facts, signIn: 'signed-out' }, steps: [{ kind: 'sign-in', version: null, size: null, commands: [] }] }),
    acp_diagnose: () => [{ ...allWell[0], state: 'problem', fixable: true, detail: null }],
    acp_repair: () => allWell,
  };
  await show('login-unknown', answers);
  check();
  await screen.findByTestId('agent-doctor-check-login');
  await closeCheck();
  fireEvent.click(screen.getByTestId('agents-chat-sign-in'));
  fireEvent.click(await screen.findByTestId('sign-in-way-plan'));
  await waitFor(() => expect(screen.queryByTestId('sign-in-ways')).toBeNull());
  answers.acp_diagnose = () => new Promise(() => undefined);
  check();
  await screen.findByTestId('agents-check');
  expect(screen.queryByTestId('agent-doctor-check-login')).toBeNull();
});

it.each<[AcpRuntimeStatus['state'], 'ok' | 'problem' | 'unknown', number]>([
  ['ready', 'problem', 1],
  ['login-needed', 'ok', 1],
  ['ready', 'ok', 0],
  ['ready', 'unknown', 0],
])('with the list at %s and the check at %s, asks the list again %i times', async (state, login, times) => {
  const changed = vi.fn();
  const stop = onAcpRuntimesChanged(changed);
  await show(state, { acp_diagnose: () => [{ ...allWell[0], state: login }] });
  changed.mockClear();
  check();
  await screen.findByTestId('agent-doctor');
  expect(changed).toHaveBeenCalledTimes(times);
  stop();
});
