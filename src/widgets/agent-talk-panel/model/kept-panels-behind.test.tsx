/** The rule for a talk whose seat stays drawn behind another screen: one agent at a time in a folder, and nothing said is lost. */
import { afterEach, expect, it, vi } from 'vitest';

import { leftCommandIn } from './answer-turn/folder-agents';
import { drawnProps, folderBusyFor, isAwaitedOnShow, keptPanels, leftAtRest } from './kept-panels';
import type { AgentTalkPanelProps } from '../ui/chat-panel/chat-panel-props';

const TALK = 'map:/a:claude';
const LIBRARY = 'library:/a';
const props = (extra: Partial<AgentTalkPanelProps> = {}): AgentTalkPanelProps => ({ runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/a', resumeLatest: true, ...extra });
const talk = () => keptPanels.read().find((panel) => panel.key === TALK)!;

afterEach(() => keptPanels.reset());

function leaveTalk(extra: Partial<AgentTalkPanelProps> = {}) {
  const node = keptPanels.seat(TALK, props({ onHoverSlug: vi.fn(), ...extra }));
  keptPanels.agentReporter(TALK)(true);
  return node;
}

it('keeps its place and its agent at rest while nobody else wants the folder', () => {
  const node = leaveTalk();
  keptPanels.standBehind(TALK);
  keptPanels.dropLeft();
  expect(leftAtRest(talk())).toBe(false);
  expect(drawnProps(talk())).toMatchObject({ putAway: true });
  expect(drawnProps(talk()).onHoverSlug).toBeUndefined();
  keptPanels.agentReporter(TALK)(false);
  expect(keptPanels.seat(TALK, props())).toBe(node);
});

it('gives its agent up at once to a conversation opened in the same folder, which waits for that, and stays', () => {
  leaveTalk();
  keptPanels.standBehind(TALK);
  keptPanels.seat(LIBRARY, props());
  expect(leftAtRest(talk())).toBe(true);
  expect(drawnProps(keptPanels.read().find(({ key }) => key === LIBRARY)!).sessionEnabled).toBe(false);
  keptPanels.agentReporter(TALK)(false);
  expect(folderBusyFor(LIBRARY, '/a')).toBeNull();
  expect(talk()).toMatchObject({ stands: true, agentUp: false });
});

it('keeps it for a conversation of another folder, or one only drawn', () => {
  leaveTalk();
  keptPanels.standBehind(TALK);
  keptPanels.seat('library:/b', props({ vaultRoot: '/b' }));
  keptPanels.seat(LIBRARY, props({ sessionEnabled: false }));
  expect(leftAtRest(talk())).toBe(false);
});

it('says who holds the folder while a command it started runs', () => {
  leaveTalk();
  keptPanels.standBehind(TALK);
  keptPanels.seat(LIBRARY, props());
  keptPanels.agentReporter(TALK)(true, { work: 'running', commands: ['pnpm dev'], end: vi.fn(), look: vi.fn() } as never);
  expect(folderBusyFor(LIBRARY, '/a')).toMatchObject({ work: 'running', commands: ['pnpm dev'] });
});

it('holds the folder for a request that still waits, and starts for it though its dock had not come in', () => {
  leaveTalk({ sessionEnabled: false, openingRequest: { text: 'Map the code', nonce: 71 } });
  keptPanels.agentReporter(TALK)(false);
  keptPanels.standBehind(TALK);
  keptPanels.seat(LIBRARY, props());
  expect(leftAtRest(talk())).toBe(false);
  expect(drawnProps(talk()).sessionEnabled).not.toBe(false);
  expect(folderBusyFor(LIBRARY, '/a')).toMatchObject({ work: 'working' });
  keptPanels.sentReporter(TALK)(71);
  expect(leftAtRest(talk())).toBe(true);
});

it('gives the folder up, and never sends that request, once the person stops it from the other screen', () => {
  leaveTalk({ openingRequest: { text: 'Map the code', nonce: 72 } });
  keptPanels.standBehind(TALK);
  keptPanels.seat(LIBRARY, props());
  folderBusyFor(LIBRARY, '/a')!.stop();
  expect(keptPanels.isSpent(72)).toBe(true);
  expect(leftAtRest(talk())).toBe(true);
  keptPanels.agentReporter(TALK)(false);
  expect(folderBusyFor(LIBRARY, '/a')).toBeNull();
});

it('tells the other screen that the folder is free once the person stops words typed for an agent that never came', () => {
  leaveTalk();
  keptPanels.agentReporter(TALK)(false);
  const takeBack = vi.fn();
  keptPanels.typedReporter(TALK)({ text: 'What does the map say?', runtimeId: 'claude' } as never, takeBack);
  keptPanels.standBehind(TALK);
  keptPanels.seat(LIBRARY, props());
  const { stop } = folderBusyFor(LIBRARY, '/a')!;
  const heard = vi.fn(() => folderBusyFor(LIBRARY, '/a'));
  const leave = keptPanels.subscribe(heard);
  stop();
  leave();
  expect(takeBack).toHaveBeenCalledOnce();
  expect(heard).toHaveLastReturnedWith(null);
});

it('keeps an answer that ends behind until the person opens another conversation', () => {
  leaveTalk();
  keptPanels.busyReporter(TALK)(true, false, false, vi.fn());
  keptPanels.standBehind(TALK);
  keptPanels.busyReporter(TALK)(false);
  expect(leftAtRest(talk())).toBe(false);
  keptPanels.seat(LIBRARY, props());
  expect(leftAtRest(talk())).toBe(true);
  expect(talk().stands).toBe(true);
});

it('gives its agent up to an answer the person writes on a screen without a panel, and takes the ten minutes again once that is gone', () => {
  leaveTalk();
  keptPanels.standBehind(TALK);
  const letGo = keptPanels.wantFolder('unknowns:/a', '/a');
  expect(leftAtRest(talk())).toBe(true);
  letGo();
  expect(leftAtRest(talk())).toBe(false);
});

it('keeps its agent on show while an answer is written beside it, and holds that answer for a command it left', () => {
  leaveTalk();
  expect(isAwaitedOnShow(talk())).toBe(false);
  const letGo = keptPanels.wantFolder('unknowns:/a', '/a');
  expect(isAwaitedOnShow(talk()), 'it looks at what it left running').toBe(true);
  expect(leftAtRest(talk())).toBe(false);
  expect(leftCommandIn('/a', 'unknowns:/a')).toBeNull();
  const end = vi.fn();
  keptPanels.agentReporter(TALK)(true, { work: 'running', commands: ['pnpm dev'], end, look: vi.fn() });
  const left = leftCommandIn('/a', 'unknowns:/a')!;
  expect(left).toMatchObject({ work: 'running', commands: ['pnpm dev'] });
  left.stop();
  expect(end).toHaveBeenCalledOnce();
  expect(leftCommandIn('/a', TALK), 'not against itself').toBeNull();
  letGo();
  expect(isAwaitedOnShow(talk())).toBe(false);
});
