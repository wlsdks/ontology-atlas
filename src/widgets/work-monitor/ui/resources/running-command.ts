import type { MonitorSession } from '../../model/monitor-view';

/** The command `session` is running now, as Rust reduced it; `null` when none runs or steps are not read. */
export function runningCommandOf({ agent }: MonitorSession): string | null {
  const step = agent.recent.at(-1);
  return step?.tool === 'Bash' && step.endedAtMs === null ? step.line.words.join(' ') : null;
}
