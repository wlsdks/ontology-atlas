import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { tellToolsLeftOut } from '@/shared/lib/connectors/tools-left-out';

import type { ChatT } from '../chat-panel-props';
import { ProgramOfPanel } from './program-context';
import { ToolsLeftOutNotice } from './TalkNotice';

afterEach(cleanup);

const t = ((key: string, values?: { tools: string }) => `${key}: ${values?.tools}`) as unknown as ChatT;

it.each([['claude-code', true], ['codex', false]] as const)('names to %s the tools that a new conversation starts without, until they are allowed again', (program, isNamed) => {
  tellToolsLeftOut('/map', []);
  render(<ProgramOfPanel.Provider value={program}><ToolsLeftOutNotice t={t} folder="/map" /></ProgramOfPanel.Provider>);
  expect(screen.queryByTestId('acp-chat-tools-left-out')).toBeNull();
  act(() => { tellToolsLeftOut('/map', ['notion', 'mail']); });
  expect(screen.queryByTestId('acp-chat-tools-left-out')?.textContent ?? null).toBe(isNamed ? 'talk.toolsLeftOut: notion, mail' : null);
  act(() => { tellToolsLeftOut('/map', []); });
  expect(screen.queryByTestId('acp-chat-tools-left-out')).toBeNull();
});
