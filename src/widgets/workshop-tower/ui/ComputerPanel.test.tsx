import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import { FIRST_JUDGEMENT } from '@/shared/lib/work-status/signals/computer-verdict';
import { EMPTY_CPU_HISTORY } from '@/shared/lib/work-status/signals/cpu-history';
import { ComputerPanel, type ComputerLoadStatus } from './ComputerPanel';

const NO_SOURCE_LINE = "Atlas reads this computer's load only on macOS, so it does not judge it here. Worktrees and sessions still show.";

function show(status: ComputerLoadStatus) {
  render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ComputerPanel
        status={status}
        sample={null}
        judgement={FIRST_JUDGEMENT}
        cpu={EMPTY_CPU_HISTORY}
        rows={[]}
        nowMs={0}
        figureWidth={400}
        worktrees={{ rows: [], count: 0, free: 0, merged: 0 }}
        worktreesOpen={false}
        onToggleWorktrees={vi.fn()}
        agentNames={new Map()}
        actions={null}
      />
    </IntlProvider>,
  );
}

describe('ComputerPanel', () => {
  it('says once that load is read only on macOS when the answer was no source', () => {
    show('unsupported');
    expect(screen.getAllByText(NO_SOURCE_LINE)).toHaveLength(1);
  });

  it.each<ComputerLoadStatus>(['read', 'failed', 'off', 'pending'])('says nothing about a missing load source when load is %s', status => {
    show(status);
    expect(screen.queryByText(NO_SOURCE_LINE)).toBeNull();
  });
});
