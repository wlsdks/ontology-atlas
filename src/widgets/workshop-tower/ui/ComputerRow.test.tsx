import { useMemo, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_JUDGEMENT, nextJudgement, type ComputerJudgement } from '@/shared/lib/work-status/signals/computer-verdict';
import type { LoadRead, MacLoad } from '@/shared/lib/work-status/tauri-work-status';
import enMessages from '../../../../messages/en.json';
import { ComputerRow, type ComputerRowProps } from './ComputerRow';

afterEach(cleanup);

/** The verdict renders once each time the row does, so it counts the row's renders. */
const verdictRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('./ComputerVerdict', async importOriginal => {
  const real = await importOriginal<typeof import('./ComputerVerdict')>();
  return {
    ComputerVerdict: (props: Parameters<typeof real.ComputerVerdict>[0]) => {
      verdictRenders.count += 1;
      return real.ComputerVerdict(props);
    },
  };
});

const GB = 1024 ** 3;
/** Row 0's budget of DOM nodes, the row itself counted. */
const ROW_NODES = 40;

const mac = (patch: Partial<MacLoad> = {}): MacLoad => ({
  memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 5.9, coreCount: 12, gpuPercent: null, loadAverage1: 4, loadAverage5: 3, ...patch,
});
const worktree = (cpuCores: number) => ({ memoryBytes: GB, cpuCores, groups: [], agentsElsewhere: [] });
const session = (memoryGb: number, cpuCores: number) => ({ memoryBytes: memoryGb * GB, cpuCores, groups: [] });
const read = (patch: Partial<MacLoad> = {}, sessions: LoadRead['sessions'] = {}, worktrees: LoadRead['worktrees'] = {}): LoadRead => ({ status: 'read', worktrees, outside: [], sessions, mac: mac(patch) });
const judged = (sample: LoadRead, gpuHeld = false) => nextJudgement(FIRST_JUDGEMENT, sample, gpuHeld);

/** Twelve agents, the heaviest 18.4 GB, at load 34.3 on 12 cores with memory pressure critical. */
const OVER = read(
  { memoryUsedBytes: 62.1 * GB, pressure: 'critical', cpuCores: 11.6, loadAverage1: 34.3, loadAverage5: 34.3 },
  Object.fromEntries([18.4, 5.2, 4.1, 3.8, 3.3, 2.2, 1.9, 1.4, 0.9, 0.7, 0.6, 0.6].map((gb, index) => [String(100 + index), session(gb, 0.5)])),
  Object.fromEntries(Array.from({ length: 14 }, (_, index) => [`w${index}`, worktree(1)])),
);

const show = (props: Omit<ComputerRowProps, 'working'> & { working?: number }) => render(<IntlProvider locale="en" messages={enMessages}><ComputerRow working={0} {...props} /></IntlProvider>);

describe('ComputerRow', () => {
  it('says Overloaded with its cause, cores over 12 cells and memory over 64 with the heaviest agent red', () => {
    const { container } = show({ status: 'read', sample: OVER, judgement: judged(OVER), working: 12 });
    expect(screen.getByTestId('workshop-computer-verdict')).toHaveTextContent('Overloaded');
    expect(screen.getByTestId('workshop-computer-cause')).toHaveTextContent('Memory pressure is critical');
    const cores = screen.getByTestId('workshop-computer-cores');
    expect(cores).toHaveTextContent('Cores11.6 / 12Queue ×2.9');
    expect(cores.querySelector('svg path')?.getAttribute('d')?.match(/M/g)).toHaveLength(12);
    const memory = screen.getByTestId('workshop-computer-memory');
    expect(memory).toHaveTextContent('GB62.1 / 64Pressure critical');
    expect(memory.querySelector('[data-level-tone="act"]')?.getAttribute('d')?.match(/M/g)).toHaveLength(1);
    expect(screen.getByTestId('workshop-computer-fit')).toHaveTextContent(/^Worktrees using CPU\+214 of 12fits about 12 at once$/);
    expect(container.querySelectorAll('*').length).toBeLessThanOrEqual(ROW_NODES);
  });

  it('stands every figure against its capacity, calm with the room to spare', () => {
    const sample = read({}, { 101: session(8.3, 3.4) }, { a: worktree(3.4), b: worktree(0.9), c: worktree(0.1) });
    show({ status: 'read', sample, judgement: judged(sample), working: 3 });
    expect(screen.getByTestId('workshop-computer-verdict')).toHaveTextContent('Room to spare');
    expect(screen.queryByTestId('workshop-computer-cause')).toBeNull();
    expect(screen.getByTestId('workshop-computer-cores')).toHaveTextContent('5.9 / 12');
    expect(screen.getByTestId('workshop-computer-memory')).toHaveTextContent('41.0 / 64');
    expect(screen.getByTestId('workshop-computer-fit')).toHaveTextContent('Worktrees using CPU3 of 3fits about 30 at once');
  });

  it('counts the worktrees using CPU out of the working ones, and estimates no fit while none uses CPU', () => {
    const sample = read({}, {}, { a: worktree(0.02), b: worktree(0), c: worktree(0.05) });
    show({ status: 'read', sample, judgement: judged(sample), working: 3 });
    expect(screen.getByTestId('workshop-computer-fit')).toHaveTextContent(/^Worktrees using CPU0 of 3$/);
    expect(screen.getByTestId('workshop-computer-fit')).not.toHaveTextContent('fits about');
    expect(screen.getByTestId('workshop-computer-fit').querySelector('[data-pips]')).toHaveAttribute('data-pips', '0+0/3');
  });

  it('says about how many fit at once from a window average of 2 at a 5-minute load of 1 per core', () => {
    const sample = read({ loadAverage5: 12 }, {}, { a: worktree(1), b: worktree(1) });
    show({ status: 'read', sample, judgement: judged(sample), working: 2 });
    expect(screen.getByTestId('workshop-computer-fit')).toHaveTextContent(/2 of 2fits about 5 at once$/);
  });

  it('says Reading before the first sample and Not read after a failed one, drawing no figure and no zero', () => {
    const { container, rerender } = show({ status: 'pending', sample: null, judgement: FIRST_JUDGEMENT });
    expect(screen.getByTestId('workshop-computer-verdict')).toHaveTextContent('Reading');
    expect(container.querySelector('svg')).toBeNull();
    const failed: ComputerJudgement = judged({ status: 'failed', worktrees: {}, outside: [], sessions: {}, mac: null });
    rerender(<IntlProvider locale="en" messages={enMessages}><ComputerRow status="failed" sample={null} judgement={failed} working={0} /></IntlProvider>);
    expect(screen.getByTestId('workshop-computer-verdict')).toHaveTextContent('Not read');
    expect(container.textContent).not.toMatch(/\d/);
  });

  it('renders once a sample, however often the page around it renders', () => {
    let nextSample: (sample: LoadRead) => void = () => undefined;
    let renderPage: () => void = () => undefined;
    function Page() {
      const [sample, setSample] = useState(() => read());
      const [, setTick] = useState(0);
      const judgement = useMemo(() => judged(sample), [sample]);
      nextSample = next => setSample(next);
      renderPage = () => setTick(tick => tick + 1);
      return (
        <IntlProvider locale="en" messages={enMessages}>
          <ComputerRow status="read" sample={sample} judgement={judgement} working={2} />
        </IntlProvider>
      );
    }
    verdictRenders.count = 0;
    render(<Page />);
    expect(verdictRenders.count).toBe(1);
    for (let i = 0; i < 10; i += 1) act(() => renderPage());
    expect(verdictRenders.count).toBe(1);
    act(() => nextSample(read({ cpuCores: 6.1 })));
    expect(verdictRenders.count).toBe(2);
  });
});
