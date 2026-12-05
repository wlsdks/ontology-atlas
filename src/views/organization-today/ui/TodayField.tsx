import { CornerDownLeft, PencilLine } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { noteIsSavable } from '@/shared/lib/organization/note-source';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * The one field at the top of Today: a sentence just heard, kept as a typed note when Enter is
 * pressed after any IME composition has ended. A composition's own Enter (choosing a Hangul or kana
 * candidate) keeps nothing. While the note is written the field holds still; once kept it empties.
 */
export function TodayField({ label, enterHint, disabled, onKeep }: {
  label: string;
  enterHint: string;
  disabled: boolean;
  onKeep: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState('');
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
  return (
    <div className="flex h-12 min-w-0 items-center gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-4 focus-within:border-[color:var(--color-border-strong)]">
      <PencilLine size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      <Input
        frame="bare"
        aria-label={label}
        placeholder={label}
        data-testid="today-field"
        value={text}
        disabled={disabled}
        readOnly={keeping}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={keepOnEnter}
        className="min-w-0 flex-1"
      />
      {noteIsSavable(text) ? (
        <span data-testid="today-field-hint" className="flex flex-none items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <CornerDownLeft size={ICON_SIZE.sm} aria-hidden />
          {enterHint}
        </span>
      ) : null}
    </div>
  );
}
