import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { FieldPointing } from './field/field-pointing';
import { SessionList } from './SessionList';

const pointing = { pointAt: vi.fn() } as unknown as FieldPointing;

it('stops the turn of the agent inside the app from its row, and lets the row go at once', () => {
  const hosted = sessionOf(1);
  const builtIn = sessionOf(2, { key: 'chat:built-in:c1', tool: 'atlas', pid: null, name: 'llama3.2', line: { kind: 'turn', sinceMs: FIXTURE_NOW_MS - 120_000 } }, { name: 'llama3.2' });
  const stop = vi.fn();
  const hold = vi.fn();
  const base = monitorOf();
  render(
    <IntlProvider locale="en" messages={en}>
      <SessionList size="m" pointing={pointing} monitor={monitorOf({
        sessions: [hosted, builtIn],
        board: { groups: [{ key: 'working', agents: [hosted.agent, builtIn.agent] }], counts: { agents: 2, subagents: 0, worktrees: 2 } },
        actions: { ...base.actions, hold, stops: new Map([[builtIn.agent.key, stop]]) },
      })} />
    </IntlProvider>,
  );
  const [first, second] = screen.getAllByTestId('monitor-row');
  expect(within(first!).queryByTestId('monitor-stop')).toBeNull();
  expect(second).toHaveTextContent('running 2 min');
  const button = within(second!).getByRole('button', { name: 'Stop' });
  fireEvent.pointerEnter(screen.getByTestId('monitor-session-list'));
  fireEvent.click(button);
  expect(stop).toHaveBeenCalledOnce();
  expect(hold).toHaveBeenLastCalledWith(false);
});
