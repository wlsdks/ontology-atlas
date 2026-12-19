import { useHarnessImprove } from '@/entities/harness-improve';
import { useHarnessRepository } from '@/features/harness-report';

/**
 * Improve's count for the rail: the proposals waiting in the connected repository, 0 with none,
 * before the first read, and on a failed read. Read again on every `harness-improve-changed`.
 */
export function useHarnessImproveCount(): number {
  const { load } = useHarnessImprove(useHarnessRepository());
  return load.status === 'ready' ? load.state.badgeCount : 0;
}
