import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import type { AgentTalkPanelProps } from '@/widgets/agent-talk-panel';

import { firstMapRuns } from './first-map-run';
import { useFirstMapRun } from './use-first-map-run';

type Work = Parameters<NonNullable<AgentTalkPanelProps['onTurnWorkChange']>>[0];

const MAP = '/work/shop/atlas';
afterEach(() => firstMapRuns.forget(MAP));

it('leaves nothing of a run that went on after its first concept, so an emptied map starts afresh', () => {
  const building: Work = { kind: 'writing', label: null, target: null, asking: false, buildStep: 3 };
  const { result, rerender } = renderHook(({ conceptCount }) => useFirstMapRun({ folder: MAP, project: '/work/shop', conceptCount }), { initialProps: { conceptCount: 0 } });
  act(() => result.current.reports!.onTurnWorkChange(building));
  expect(result.current.run?.turn).not.toBeNull();

  rerender({ conceptCount: 1 });
  act(() => result.current.reports!.onTurnWorkChange(building));
  act(() => result.current.reports!.onTurnEnded({ ended: 'done' } as never));
  rerender({ conceptCount: 0 });
  expect(result.current.run).toBeNull();
});
