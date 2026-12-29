import { cn } from '@/shared/lib/cn';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { AskMark } from '@/widgets/docs-vault';

import type { ForYouRow } from '../model/for-you-row';

const SETTLED_INK = 'text-[color:var(--color-text-tertiary)]';

/** The mark a row carries in the queue and in its item: a stopped agent, a document that asks, a change to check; grey once it is answered. */
export function RowGlyph({ kind, isAnswered = false }: { kind: ForYouRow['kind']; isAnswered?: boolean }) {
  if (kind === 'question' || kind === 'kept') return <AskMark className={isAnswered ? SETTLED_INK : undefined} />;
  const isStoppedAgent = kind === 'ask' || kind === 'session';
  return <AtlasIcon name={isStoppedAgent ? 'agents' : 'workshop'} className={cn('size-4 flex-none', isStoppedAgent ? 'text-[color:var(--color-status-warning)]' : SETTLED_INK)} />;
}
