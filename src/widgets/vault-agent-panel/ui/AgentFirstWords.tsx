import { useId } from 'react';
import { MessageSquareText } from 'lucide-react';

import type { FirstWordsChip } from '@/features/vault-agent';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What can be asked here, from this folder's real state (`buildFirstWords`). A press fills the box and sends nothing. */
export function AgentFirstWords({ chips, title, onPrefill }: {
  chips: readonly FirstWordsChip[];
  title: string;
  onPrefill: (text: string) => void;
}) {
  const headingId = useId();
  if (chips.length === 0) return null;
  return (
    <section aria-labelledby={headingId} data-testid="agent-first-words" className="flex flex-col gap-2">
      <p id={headingId} className="text-caption leading-caption text-[color:var(--color-text-quaternary)]">
        {title}
      </p>
      <div className="grid auto-rows-fr gap-2">
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            data-testid="agent-first-words-chip"
            data-first-words-slot={chip.slot}
            data-first-words-intent={chip.intent.kind}
            onPointerMove={followChoicePointer}
            onClick={() => onPrefill(chip.text)}
            className={CHAT_CHOICE_CLASS}
          >
            <ChatChoiceFace glyph={<MessageSquareText size={ICON_SIZE.md} aria-hidden />} label={chip.text} tone="neutral" wraps />
          </button>
        ))}
      </div>
    </section>
  );
}
