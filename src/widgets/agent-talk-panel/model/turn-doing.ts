import type { AcpTurnActivity } from '@/features/acp-session';
import type { TurnRun } from '@/features/work-run';

/** What a running turn is doing, as the button of its shut dock says it. */
export function turnDoing({ phase, line }: Pick<TurnRun, 'phase' | 'line'>): AcpTurnActivity['state'] {
  if (phase === 'asking') return 'blocked';
  return line.kind === 'writingFile' ? 'editing' : 'planning';
}
