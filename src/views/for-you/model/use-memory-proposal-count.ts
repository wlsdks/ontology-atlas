import { useHarnessImprove } from '@/entities/harness-improve';
import { useHarnessRepository } from '@/features/harness-report';

/** How many memory proposals wait in Harness for the connected repository; 0 with none, before the first read and on a failed one. */
export function useMemoryProposalCount(): number {
  const { load } = useHarnessImprove(useHarnessRepository());
  return load.status === 'ready' ? load.state.badgeCount : 0;
}
