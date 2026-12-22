import { CornerDownLeft, PencilLine } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { noteIsSavable } from '@/shared/lib/organization/note-source';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * The one field at the top of Today: a sentence just heard, kept as a typed note when Enter is
 * pressed after any IME composition has ended. A composition's own Enter (choosing a Hangul or kana
 * candidate) keeps nothing. While the note is written the field holds still; once kept it empties.
 * Under it one line says what Enter does and when the note becomes records.
 */
export function TodayField({ folder, label, what, disabled, onKeep }: {
  /** The open folder's path: a half-written note waits there for the person's return. */
  folder: string | null;
  label: string;
  /** What Enter does with the text, and what takes the note in. */
  what: string;
  disabled: boolean;
  onKeep: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useArrivalMemory(folder && `${folder}:today-note`, '', (note) => note.trim() !== '');
  const [keeping, setKeeping] = useState(false);
  const keepOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || isImeComposing(event) || event.shiftKey) return;
    event.preventDefault();
    if (keeping || !noteIsSavable(text)) return;
    setKeeping(true);
    void onKeep(text).then((kept) => {
      setKeeping(false);
      if (kept) setText('');
    });
  };
  const whatId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex h-12 min-w-0 items-center gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-4 focus-within:border-[color:var(--color-border-strong)]">
        <PencilLine size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
        <Input
          frame="bare"
          aria-label={label}
          aria-describedby={whatId}
          placeholder={label}
          data-testid="today-field"
          value={text}
          disabled={disabled}
          readOnly={keeping}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={keepOnEnter}
          className="min-w-0 flex-1"
        />
      </div>
      <p id={whatId} data-testid="today-field-hint" className="flex min-w-0 items-start gap-1.5 px-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <CornerDownLeft size={ICON_SIZE.sm} aria-hidden className="mt-0.5 flex-none" />
        <span className="min-w-0 break-words">{what}</span>
      </p>
    </div>
  );
}
