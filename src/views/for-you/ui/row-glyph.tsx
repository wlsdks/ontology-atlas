import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { AskMark } from '@/widgets/docs-vault';

import type { ForYouRow } from '../model/for-you-row';

/** An agent stands still until the person answers. */
const StoppedMark = () => (
  <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" className="flex-none">
    <circle cx="8" cy="8" r="7" fill="var(--workshop-watch)" />
    <path d="M6.3 6.4a1.75 1.75 0 1 1 2.6 1.55c-.6.35-.9.65-.9 1.25M8 11.2v.05" fill="none" stroke="var(--color-canvas)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The mark a row carries in the queue and on the stage: an agent that stands still, a document that asks, a proposal, a change to check. */
export function RowGlyph({ kind }: { kind: ForYouRow['kind'] }) {
  if (kind === 'ask' || kind === 'session') return <StoppedMark />;
  if (kind === 'question' || kind === 'kept') return <AskMark />;
  return <AtlasIcon name={kind === 'harness' ? 'harness' : 'workshop'} className="size-4 flex-none text-[color:var(--color-text-tertiary)]" />;
}
