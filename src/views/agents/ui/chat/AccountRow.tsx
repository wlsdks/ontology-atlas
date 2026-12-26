import { useRef, useState, type ComponentProps, type ReactNode } from 'react';

import { LIMIT_WINDOWS, type LimitLevel } from '@/entities/agent-usage';
import type { LimitWords, ShownUsage, SignInWords, UsageWords, UsedLimit } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot } from '@/shared/ui/fields/radio-row';

import { PlateRow, RowSays, type PlateHeight } from './plate';

const FIGURE_INK: Record<LimitLevel, string> = {
  calm: 'text-[color:var(--color-text-primary)]',
  notice: 'text-[color:var(--color-text-primary)]',
  warning: 'text-[color:var(--color-status-warning)]',
};
const BAR_FILL: Record<LimitLevel, string> = {
  calm: 'bg-[color:var(--color-text-secondary)]',
  notice: 'bg-[color:var(--color-text-primary)]',
  warning: 'bg-[color:var(--color-status-warning)]',
};

/** How much of one limit is used, and when it starts anew; drawn back with the time it was read once that is long ago (`asOf`). */
function Gauge({ limit, words, asOf }: { limit: UsedLimit; words: LimitWords; asOf: string | null }) {
  return (
    <div data-testid="agents-account-limit" data-limit-window={limit.window} data-level={limit.level} className="grid min-w-0 gap-2">
      <div className="flex min-w-0 items-baseline justify-between gap-3 @max-fold/page:flex-wrap">
        <span className={cn('text-hero leading-hero font-[var(--font-weight-signature)]', asOf ? 'text-[color:var(--color-text-tertiary)]' : FIGURE_INK[limit.level])}>
          <span className="sr-only">{words.name} </span>
          {limit.percent}
          <span className="ml-px text-body-lg leading-body-lg">%</span>
        </span>
        <span title={asOf ? words.resets : undefined} className="truncate text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)] @max-fold/page:whitespace-normal">{asOf ?? words.resets}</span>
      </div>
      <span aria-hidden className="block h-2 overflow-hidden rounded-micro bg-[color:var(--color-overlay-3)]">
        <span
          className={cn('block h-full origin-left transition-transform duration-[var(--motion-slow)] ease-[var(--motion-ease)]', asOf ? 'bg-[color:var(--color-text-quaternary)]' : BAR_FILL[limit.level])}
          style={{ transform: `scaleX(${Math.min(1, limit.percent / 100)})` }}
        />
      </span>
    </div>
  );
}

const TONE: Record<SignInWords['tone'], string> = {
  sure: 'text-[color:var(--color-text-secondary)]',
  known: 'text-[color:var(--color-text-tertiary)]',
  state: 'text-[color:var(--color-text-secondary)]',
  changed: 'text-[color:var(--color-status-warning)]',
};

/** One account: who it is, how much of each limit is used, and what can be done with it. */
export function AccountRow({ id, chosen = false, radio, height, name, text = null, tone = 'state', note = null, figures = null, says, press, menu, first, refused }: {
  id: string;
  chosen?: boolean;
  /** Opens new tasks on it; `off` where it cannot be chosen now, `still` while its name is typed, none where there is nothing to choose. */
  radio?: ComponentProps<'button'> | 'off' | 'still';
  height: PlateHeight;
  /** Null while it is the only one: the address alone then says which it is. */
  name: ReactNode;
  /** The address, or the state in its place. */
  text?: string | null;
  tone?: SignInWords['tone'];
  note?: string | null;
  figures?: { shown: Extract<ShownUsage, { is: 'figures' }>; words: UsageWords } | null;
  /** In the place of the figures, with its press. */
  says: ReactNode;
  press?: ReactNode;
  menu?: ReactNode;
  first: boolean;
  /** Why the last press on this row changed nothing. */
  refused: string | null;
}) {
  const who = (
    <>
      {name === null ? null : typeof name !== 'string' ? name : (
        <span
          title={name}
          className={cn(
            'truncate text-body-lg leading-body-lg',
            chosen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
          )}
        >
          {name}
        </span>
      )}
      {/* An account is named by its address until someone renames it. */}
      {text === null || text === name ? null : (
        <span
          title={text}
          data-testid="agents-account-address"
          className={cn('truncate text-body leading-body', name === null && 'font-[var(--font-weight-signature)]', name === null && (tone === 'sure' || tone === 'state') ? 'text-[color:var(--color-text-primary)]' : TONE[tone])}
        >
          {text}
        </span>
      )}
      {note ? <span title={note} className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
    </>
  );
  const ring = (
    <span className={cn('absolute left-0', name === null ? 'top-0.5' : 'top-0.75', radio === 'off' && 'opacity-55')}>
      <RadioDot checked={chosen} />
    </span>
  );
  // The ring hangs before the text, so every row's words keep the column's edge.
  const withRing = 'relative -ml-7 grid min-w-0 gap-0.5 pl-7';
  return (
    <PlateRow first={first} height={height} more={refused !== null} data-testid="agents-account" data-account={id}>
      {radio === undefined ? (
        <div className="grid min-w-0 gap-0.5">{who}</div>
      ) : typeof radio === 'string' ? (
        <div className={withRing}>{ring}{who}</div>
      ) : (
        <button
          type="button"
          {...radio}
          data-testid="agents-account-choose"
          className={cn(withRing, 'rounded-chip text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]')}
        >
          {ring}
          {who}
        </button>
      )}
      {figures ? (
        LIMIT_WINDOWS.map((window) => {
          const at = figures.shown.limits.findIndex((limit) => limit.window === window);
          return at < 0 ? <span key={window} /> : <Gauge key={window} limit={figures.shown.limits[at]!} words={figures.words.limits[at]!} asOf={figures.words.asOf} />;
        })
      ) : (
        <RowSays press={press}>{says}</RowSays>
      )}
      <div className="justify-self-end">{menu}</div>
      {refused === null ? null : (
        <p role="alert" data-testid="agents-account-refused" className="col-span-3 -mt-2 break-keep pb-4 text-body leading-body text-[color:var(--color-status-warning)]">{refused}</p>
      )}
    </PlateRow>
  );
}

/** The name in its own place, typed over: Enter or leaving keeps it, Escape puts the old one back. */
export function RenameField({ label, name, onDone }: { label: string; name: string; /** Null where nothing is to change. */ onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  const over = useRef(false);
  const done = (next: string | null) => {
    if (over.current) return;
    over.current = true;
    onDone(next === null || next.trim() === name ? null : next);
  };
  return (
    <Input
      aria-label={label}
      size="md"
      autoFocus
      autoComplete="off"
      spellCheck={false}
      value={text}
      data-testid="agents-account-name"
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => done(text)}
      onKeyDown={(event) => {
        if (isImeComposing(event)) return;
        if (event.key === 'Enter') done(text);
        else if (event.key === 'Escape') done(null);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
      className="-ml-2 w-[calc(100%+0.5rem)]"
    />
  );
}
