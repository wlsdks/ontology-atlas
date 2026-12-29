import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { useAgeWords } from '@/widgets/work-monitor';

/** How long ago something was, by the clock of the list it stands in: it moves with the next read, and no row keeps a timer. */
export function useAgeAt(): (sinceMs: number, nowMs: number) => string {
  const words = useAgeWords();
  return (sinceMs, nowMs) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
}
