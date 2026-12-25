import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { StateMark } from '@/shared/ui/marks/state-mark';

import type { ForYouRow } from '../model/for-you-row';

const ICON = { ask: 'agents', session: 'agents', question: 'unknowns', harness: 'harness', cutOff: 'workshop' } as const;

/** The mark a row carries in the queue and on the stage; what a person decides wears the diamond Unverified gives the same meaning. */
export function RowGlyph({ kind }: { kind: ForYouRow['kind'] }) {
  if (kind === 'kept') return <StateMark shape="diamond" size={12} className="text-[color:var(--color-text-secondary)]" />;
  return <AtlasIcon name={ICON[kind]} className="size-5 flex-none text-[color:var(--color-text-tertiary)]" />;
}
