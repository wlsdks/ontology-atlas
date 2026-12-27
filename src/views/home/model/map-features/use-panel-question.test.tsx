import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import agentTalk from '../../../../../messages/en/agentTalk.json';

import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';

import type { QuestionBasis } from './panel-questions';
import { usePanelQuestion } from './use-panel-question';

let folders = 0;
/** A folder of its own for each test: a question outlives the hook that asked it. */
function world() {
  const vaultPath = `/fixture/${folders += 1}`;
  const basis: QuestionBasis = { nonce: folders, vaultPath, text: 'Does it still hold?', sourceRoot: '/fixture/code', label: 'Refund', title: 'Check · Refund', refused: 'It did not start.', record: null };
  const onReturn = vi.fn();
  const mount = () => renderHook(() => usePanelQuestion(vaultPath, onReturn), {
    wrapper: ({ children }) => <IntlProvider locale="en" timeZone="UTC" messages={{ agentTalk }}>{children}</IntlProvider>,
  });
  return { basis, onReturn, mount };
}
const answered = { ended: 'answered', agentText: '' } as const;

it('keeps the question while its turn runs and the map is away, and hands its conversation back', () => {
  const { basis, onReturn, mount } = world();
  const map = mount();
  act(() => map.result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  const { reports } = map.result.current;
  const stop = vi.fn();
  act(() => reports!.onTurnStopChange(stop));
  map.unmount();
  expect(onReturn).not.toHaveBeenCalled();

  const back = mount();
  expect(back.result.current.run).toMatchObject({ about: 'finding', state: 'running', onStop: stop });
  expect(onReturn).toHaveBeenCalledExactlyOnceWith(basis);
  act(() => reports!.onTurnEnded(answered));
  expect(back.result.current.run?.state).toBe('answered');
});

it('finds an answer that came while the map was away, without seating its conversation', () => {
  const { basis, onReturn, mount } = world();
  const map = mount();
  act(() => map.result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  const { reports } = map.result.current;
  reports!.onTurnStopChange(() => {});
  map.unmount();
  reports!.onTurnEnded(answered);
  expect(mount().result.current.run?.state).toBe('answered');
  expect(onReturn).not.toHaveBeenCalled();
});

it('says a question ended whose conversation went with the map', () => {
  const { basis, onReturn, mount } = world();
  const map = mount();
  act(() => map.result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  map.unmount();
  expect(mount().result.current.run?.state).toBe('broken');
  expect(onReturn).not.toHaveBeenCalled();
});

it('takes a later turn of the same conversation for no answer of the question', () => {
  const { basis, mount } = world();
  const { result } = mount();
  act(() => result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  expect(result.current.reports!.turnOutlivesScreen({ text: basis.text } as never)).toBe(true);
  expect(result.current.reports!.turnOutlivesScreen({ text: 'And the tests?' } as never)).toBe(false);
  act(() => result.current.reports!.onTurnEnded(answered));
  act(() => { result.current.reports!.onTurnStopChange(() => {}); result.current.reports!.onTurnEnded({ ended: 'failed', agentText: '' }); });
  expect(result.current.run).toMatchObject({ state: 'answered', onStop: null });
});

it('closing the check puts an ended question away and leaves a running one', () => {
  const { basis, mount } = world();
  const { result } = mount();
  act(() => result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  act(() => result.current.forget());
  expect(result.current.run?.state).toBe('running');
  act(() => result.current.refuse(basis.nonce));
  expect(result.current.run?.state).toBe('refused');
  act(() => result.current.forget());
  expect(result.current.run).toBeNull();
  expect(result.current.nonce).toBe(basis.nonce);
});

const failed = { ended: 'failed', agentText: '' } as const;

it('goes on while the chat starts a failed agent again, and ends once the agent had the question', () => {
  const { basis, mount } = world();
  const { result } = mount();
  act(() => result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  act(() => result.current.reports!.onTurnEnded(failed));
  expect(result.current.run?.state).toBe('running');
  const stop = vi.fn();
  act(() => { result.current.reports!.onTurnStopChange(stop); result.current.reports!.onTurnStarted({ text: basis.text } as never); });
  expect(result.current.run).toMatchObject({ state: 'running', onStop: stop });
  act(() => { result.current.reports!.onTurnStopChange(null); result.current.reports!.onTurnEnded(failed); });
  expect(result.current.run?.state).toBe('broken');
});

it('says a question was stopped only when it was', () => {
  const { basis, mount } = world();
  const { result } = mount();
  act(() => result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  act(() => result.current.reports!.onTurnStarted({ text: basis.text } as never));
  act(() => result.current.reports!.onTurnEnded({ ended: 'stopped', agentText: 'It' }));
  expect(result.current.run?.state).toBe('stopped');
});

it('says a question did not start when the chat gives it up', () => {
  const { basis, mount } = world();
  const { result } = mount();
  act(() => result.current.begin(basis, { feature: 'lamp', about: 'first' }));
  act(() => result.current.reports!.onTurnEnded(failed));
  act(() => result.current.reports!.onTurnEnded(failed));
  expect(result.current.run?.state).toBe('refused');
  // The conversation broke, so the chat restarts it for the next question at once and has no second try.
  act(() => result.current.begin({ ...basis, nonce: basis.nonce + 0.5 }, { feature: 'lamp', about: 'second' }));
  act(() => result.current.reports!.onTurnEnded(failed));
  expect(result.current.run).toMatchObject({ about: 'second', state: 'refused' });
  act(() => result.current.begin({ ...basis, nonce: basis.nonce + 0.7 }, { feature: 'lamp', about: 'third' }));
  act(() => result.current.reports!.onOpeningRequestUnsent(basis.nonce + 0.7));
  expect(result.current.run).toMatchObject({ about: 'third', state: 'refused' });
});

it('says that its question waits while another conversation of the folder holds the agent', () => {
  const { basis, mount } = world();
  const map = mount();
  act(() => map.result.current.begin(basis, { feature: 'lamp', about: 'finding' }));
  const dock = { runtimeId: 'claude', runtimeLabel: 'Claude Code', vaultRoot: basis.vaultPath, resumeLatest: false };
  const library = `library:${basis.vaultPath}:claude`;
  act(() => {
    keptPanels.seat(library, dock);
    keptPanels.agentReporter(library)(true, { work: 'running', commands: [], end: () => {}, look: () => {} });
    keptPanels.leave(library);
    keptPanels.seat(`map-question:${basis.vaultPath}:/fixture/code:claude`, dock);
  });
  expect(map.result.current.run).toMatchObject({ state: 'running', held: true });
  act(() => keptPanels.agentReporter(library)(false));
  expect(map.result.current.run?.held).toBeFalsy();
  act(() => keptPanels.reset());
});
