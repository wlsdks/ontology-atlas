import { useRef, useState, type ComponentProps, type ReactNode } from 'react';

import { LIMIT_WINDOWS, type LimitLevel } from '@/entities/agent-usage';
import type { LimitWords, ShownUsage, UsageWords, UsedLimit } from '@/features/agent-accounts';
import { badgeClass } from '@/shared/ui/badge-class';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot } from '@/shared/ui/fields/radio-row';

import { COLUMNS } from './agent-parts';

/** Only the last part of a limit is told apart: under that the number says it. */
const INK: Record<LimitLevel, { figure: string; bar: string }> = {
  calm: { figure: 'text-[color:var(--color-text-primary)]', bar: 'bg-[color:var(--color-text-tertiary)]' },
  notice: { figure: 'text-[color:var(--color-text-primary)]', bar: 'bg-[color:var(--color-text-tertiary)]' },
  warning: { figure: 'text-[color:var(--color-status-warning)]', bar: 'bg-[color:var(--color-status-warning)]' },
};
const OLD_INK = { figure: 'text-[color:var(--color-text-tertiary)]', bar: 'bg-[color:var(--color-text-quaternary)]' };

/** How much of one limit is used, and how long until it starts anew; drawn back with the time it was read once that is long ago (`asOf`). */
function Gauge({ limit, words, asOf }: { limit: UsedLimit; words: LimitWords; asOf: string | null }) {
  const ink = asOf ? OLD_INK : INK[limit.level];
  return (
    <div
      data-testid="agents-account-limit"
      data-limit-window={limit.window}
      data-level={limit.level}
      className="relative grid min-h-11 min-w-0 grid-cols-[3.25rem_4.25rem_minmax(0,1fr)_10rem] items-center text-body leading-body whitespace-nowrap @wide/page:min-h-0 @wide/page:grid-cols-[5.5rem_minmax(0,1fr)_10rem]"
    >
      {/* The heads name the limits of a wide page. */}
      <span className="text-[color:var(--color-text-tertiary)] @wide/page:sr-only">{words.name} </span>
      <span className={cn('text-display leading-display font-[var(--font-weight-signature)] tabular-nums @wide/page:text-hero @wide/page:leading-hero', ink.figure)}>
        {limit.percent}
        <span className="ml-px text-body-lg leading-display @wide/page:leading-hero">%</span>
      </span>
      <span aria-hidden className="h-5 overflow-hidden rounded-micro bg-[color:var(--color-overlay-3)]">
        <span
          className={cn('block h-full origin-left transition-transform duration-[var(--motion-slow)] ease-[var(--motion-ease)]', ink.bar)}
          style={{ transform: `scaleX(${Math.min(1, limit.percent / 100)})` }}
        />
      </span>
      <span title={words.resets} className={cn('truncate pl-3 tabular-nums', asOf ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}>{asOf ?? words.resetsIn}</span>
    </div>
  );
}

/** What stands in the place of the figures, and what answers it, on the weekly limit's edge. */
export interface RowSays {
  /** The state, where the row waits for the person; what to do then stands under it. */
  needs?: string;
  text: ReactNode;
  /** Beside the sentence at every width, so that the row is no higher with it than after it. */
  press?: ReactNode;
  /** What to do with a command, under it where there is no room beside. */
  hint?: ReactNode;
}

/** The sentence alone; its press stands where the row has a place for it. */
export function SaysText({ needs, text, className }: Pick<RowSays, 'needs' | 'text'> & { className?: string }) {
  return (
      <div className={cn('min-w-0 text-body leading-body break-keep wrap-anywhere', className, needs === undefined ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}>
        {needs === undefined ? null : (
          <p className="flex items-center gap-2 font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            <span aria-hidden className="h-3.5 w-1.5 shrink-0 bg-[color:var(--color-status-warning)]" />
            {needs}
          </p>
        )}
        <div className={cn(needs !== undefined && 'mt-0.5')}>{text}</div>
      </div>
  );
}

function Says({ press, hint, ...said }: RowSays) {
  return (
    <>
      <SaysText {...said} className={press ? undefined : hint ? '@max-wide/page:col-span-2' : 'col-span-2'} />
      {press ? <div className="justify-self-start">{press}</div> : null}
      {hint ? <div className="@max-wide/page:col-span-2">{hint}</div> : null}
    </>
  );
}

/**
 * Said for as long as a pressed check runs, without a place of its own, so that nothing moves: under the address, or level
 * with the name (`beside`) where something stands right below. Its box must be `relative`.
 */
const BESIDE = {
  always: 'top-1 right-0 bg-[color:var(--color-elevated)] pl-2',
  narrow: 'top-full left-0 @max-[54rem]/page:top-1 @max-[54rem]/page:right-0 @max-[54rem]/page:left-auto @max-[54rem]/page:bg-[color:var(--color-elevated)] @max-[54rem]/page:pl-2',
  never: 'top-full left-0',
};
export function CheckingWord({ beside = 'never', children }: { beside?: keyof typeof BESIDE; children: string | null }) {
  return children === null ? null : (
    <span aria-hidden data-testid="agents-account-checking" className={cn('absolute text-label leading-label whitespace-nowrap text-[color:var(--color-text-tertiary)]', BESIDE[beside])}>{children}</span>
  );
}

/**
 * The last row ends with what it says, on the block's own foot: a height of its own would leave each state another foot.
 * Two gauges below each other keep 12 px of air under the lower bar, which that foot takes in, and a single address
 * leaves room for the word that hangs under it.
 */
const ROW = 'group/account relative items-center not-first:mt-2 last:min-h-0 @max-[54rem]/page:gap-y-1 @max-[54rem]/page:not-first:mt-4 @wide/page:not-first:mt-0';

/** Tells the terminal's own account from the others once the person named it. */
export function TerminalMark({ children }: { children: string }) {
  return <span data-testid="agents-account-terminal" className={badgeClass({ className: 'border border-[color:var(--color-divider)] text-[color:var(--color-text-tertiary)]' })}>{children}</span>;
}

/** One account: who it is, how much of each limit is used, and what can be done with it. */
export function AccountRow({ id, chosen = false, radio, isDense, name, address = null, mark = null, checking = null, note = null, figures = null, says = null, menu, refused }: {
  id: string;
  chosen?: boolean;
  /** Opens new tasks on it; `off` where it cannot be chosen now, `still` while its name is typed, `gone` once it left the list, none where there is nothing to choose. */
  radio?: ComponentProps<'button'> | 'off' | 'still' | 'gone';
  isDense: boolean;
  /** Null while it is the only one: the address alone then says which it is. */
  name: ReactNode;
  /** Or a word in its place, where nobody knows one. */
  address?: string | null;
  /** Beside the address: that this is the terminal's own account. */
  mark?: string | null;
  /** Said while a pressed check of its sign-in runs, in the note's place where one stands. */
  checking?: string | null;
  note?: string | null;
  figures?: { shown: Extract<ShownUsage, { is: 'figures' }>; words: UsageWords } | null;
  /** Where there are no figures. */
  says?: RowSays | null;
  menu?: ReactNode;
  /** Why the last press on this row changed nothing. */
  refused: string | null;
}) {
  const leading = cn('truncate text-body-lg leading-body-lg font-[var(--font-weight-signature)]', chosen || radio === undefined ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]');
  const shownAddress = address === name ? null : address;
  const who = (
    <>
      {name === null ? null : typeof name !== 'string' ? name : <span title={name} className={leading}>{name}</span>}
      {/* An account is named by its address until someone renames it. */}
      {shownAddress === null && mark === null ? null : (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          {shownAddress === null ? null : <span title={shownAddress} data-testid="agents-account-address" className={name === null ? leading : 'max-w-full truncate text-body leading-body text-[color:var(--color-text-tertiary)]'}>{shownAddress}</span>}
          {mark === null ? null : <TerminalMark>{mark}</TerminalMark>}
        </span>
      )}
      {note ? <span title={note} className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{checking ?? note}</span> : <CheckingWord beside={name === null ? 'narrow' : 'always'}>{checking}</CheckingWord>}
    </>
  );
  const ring = radio === 'gone' ? null : (
    <span className={cn('absolute top-0.75 left-0', radio === 'off' && 'opacity-55')}>
      <RadioDot checked={chosen} />
    </span>
  );
  const withRing = 'relative grid min-w-0 pl-8';
  return (
    <div data-testid="agents-account" data-account={id} className={cn(COLUMNS, ROW, isDense ? 'min-h-16' : 'min-h-19', figures ? [isDense ? '@max-wide/page:min-h-22' : '@max-wide/page:min-h-24', '@wide/page:last:pt-3', refused === null && '@max-wide/page:last:-mb-3', name === null && '@wide/page:last:pb-1.5'] : [isDense ? 'py-2' : 'py-3', 'last:pb-0 @max-[54rem]/page:min-h-0 @max-[54rem]/page:py-0'])}>
      {/* Apart from the name, which a radio reads as one label. */}
      <span role="status" className="sr-only">{checking}</span>
      {radio === undefined ? (
        <div className="relative grid min-w-0">{who}</div>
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
      <div className={cn('grid min-w-0 @max-[54rem]/page:col-span-2 @max-[54rem]/page:row-start-2 @wide/page:contents', figures ? 'auto-rows-fr self-stretch' : 'grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1', !figures && radio !== undefined && '@max-[54rem]/page:pl-8')}>
        {figures
          ? LIMIT_WINDOWS.map((window) => {
              const at = figures.shown.limits.findIndex((limit) => limit.window === window);
              return at < 0 ? <span key={window} className="min-h-11 @wide/page:min-h-0" /> : <Gauge key={window} limit={figures.shown.limits[at]!} words={figures.words.limits[at]!} asOf={figures.words.asOf} />;
            })
          : says ? <Says {...says} /> : null}
      </div>
      <div className="col-start-3 @max-[54rem]/page:col-start-2 @wide/page:col-start-4">{menu}</div>
      {refused === null ? null : (
        <p role="alert" data-testid="agents-account-refused" className={cn('col-start-2 pb-4 group-last/account:pb-0 text-body leading-body break-keep text-[color:var(--color-status-warning)] @max-[54rem]/page:col-span-2 @max-[54rem]/page:col-start-1 @wide/page:col-end-4', figures && '@wide/page:pb-0 @wide/page:group-not-last/account:absolute @wide/page:group-not-last/account:bottom-0')}>{refused}</p>
      )}
    </div>
  );
}

/** The name typed over on its own line, whose height the field does not change, a little above it to clear the address: Enter or leaving keeps it, Escape puts the old one back. */
export function RenameField({ label, name, onDone }: { label: string; name: string; /** Null where nothing is to change. */ onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  const over = useRef(false);
  const done = (next: string | null) => {
    if (over.current) return;
    over.current = true;
    onDone(next === null || next.trim() === name ? null : next);
  };
  return (
    <div className="relative h-[var(--leading-body-lg)]">
      <Input
        aria-label={label}
        size="sm"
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
        className="absolute -top-1 right-0 bottom-0 -left-2.25 justify-center"
      />
    </div>
  );
}
