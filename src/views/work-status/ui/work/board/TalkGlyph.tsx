import { MessagesSquare } from 'lucide-react';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** This one's agent and the opened one's wrote with each other. */
export const TalkGlyph = ({ label }: { label: string }) => (
  <span role="img" aria-label={label} title={label} data-testid="board-talks-mark" className="flex-none text-[color:var(--color-text-secondary)]"><MessagesSquare size={ICON_SIZE.md} aria-hidden /></span>
);
