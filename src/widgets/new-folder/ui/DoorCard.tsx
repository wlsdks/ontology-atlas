import { forwardRef } from 'react';

import { cn } from '@/shared/lib/cn';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * One door: an icon chip, a short title and a one-line description. Cards that share a row sit
 * in a grid with `auto-rows-fr`, so their heights never follow their copy (Don'ts). `lead` is the
 * one door the screen points at: the brand border and the accent glyph.
 */
export const DoorCard = forwardRef<
  HTMLButtonElement,
  {
    icon: AtlasIconName;
    title: string;
    /** What a title that is an abbreviation stands for, in parentheses after it. */
    meaning?: string;
    body: string;
    /** A path, set in the mono face. */
    bodyMono?: boolean;
    lead?: boolean;
    testId: string;
    disabled?: boolean;
    onClick: () => void;
  }
>(function DoorCard({ icon, title, meaning, body, bodyMono = false, lead = false, testId, disabled, onClick }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      data-lead={lead || undefined}
      className={controlClass({
        shape: 'row',
        className: cn(
          'grid h-full grid-cols-[32px_1fr] items-center gap-3 border bg-[color:var(--color-panel)] px-4 py-3.5 text-left',
          lead
            ? 'border-[color:var(--color-indigo-brand)] hover:bg-[color:var(--color-indigo-a08)]'
            : 'border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)]',
        ),
      })}
    >
      <span
        className={cn(
          'flex h-8 w-8 items-center justify-center rounded-chip border border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]',
          lead ? 'text-[color:var(--color-indigo-accent)]' : 'text-[color:var(--color-text-tertiary)]',
        )}
      >
        <AtlasIcon name={icon} size={ICON_SIZE.md} />
      </span>
      <span className="min-w-0">
        <span className="block text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {title}
          {meaning ? <>{' '}<span className="inline-block break-keep text-label font-normal text-[color:var(--color-text-tertiary)]">{meaning}</span></> : null}
        </span>
        <span
          className={cn(
            'mt-0.5 block break-keep text-[color:var(--color-text-tertiary)]',
            bodyMono ? 'font-mono text-label leading-label' : 'text-body leading-body',
          )}
        >
          {body}
        </span>
      </span>
    </button>
  );
});
