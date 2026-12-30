import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Check, TriangleAlert } from 'lucide-react';

import { LIMIT_WINDOWS } from '@/entities/agent-usage';
import type { ShownUsage, UsageWords } from '@/features/agent-accounts';
import { badgeClass } from '@/shared/ui/badge-class';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Input } from '@/shared/ui/fields/input';
import { RadioDot } from '@/shared/ui/fields/radio-row';

import { CommandLine } from './CommandLine';
import { Gauge } from './Gauge';

/**
 * Who the account is, its two limits, and the dots at the edge; with a choice, the ring before them. On a page under 1100px the
 * limits stand under who it is, and beside a talk, under 44rem, one under the other.
 */
const COLUMNS = {
  choice: 'grid-cols-[1.25rem_minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1fr)_1.75rem] @max-[68.75rem]/page:grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)_1.75rem]',
  alone: 'grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1fr)_1.75rem] @max-[68.75rem]/page:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.75rem]',
};
const LIMITS = 'col-span-2 grid min-w-0 grid-cols-subgrid items-center @max-[68.75rem]/page:row-start-2 @max-[44rem]/page:gap-y-3 @max-[44rem]/page:*:col-span-2';

/** What stands in the place of the figures, and what answers it. */
export interface RowSays {
  /** The state, where the row waits for the person; what to do then stands under it. */
  needs?: string;
  text: ReactNode;
  press?: ReactNode;
  /** What to run in a terminal, in the second limit's place. */
  command?: string;
}

function Says({ needs, text, press, command }: RowSays) {
  return (
    <>
      <div className={cn('flex min-w-0 items-center justify-between gap-6', command === undefined && 'col-span-2')}>
        <div className="min-w-0 text-body leading-body break-keep wrap-anywhere text-[color:var(--color-text-secondary)]">
          {needs === undefined ? null : (
            <p className="flex items-center gap-2 font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
              <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-[color:var(--color-status-warning)]" />
              {needs}
            </p>
          )}
          <div className={cn(needs !== undefined && 'mt-0.5')}>{text}</div>
        </div>
        {press ? <div className="shrink-0">{press}</div> : null}
      </div>
      {command === undefined ? null : <CommandLine command={command} />}
    </>
  );
}

/** Tells the terminal's own account from the others once the person named it. */
function TerminalMark({ children }: { children: string }) {
  return <span data-testid="agents-account-terminal" className={badgeClass({ className: 'shrink-0 border border-[color:var(--color-divider)] text-[color:var(--color-text-tertiary)]' })}>{children}</span>;
}

/** Whether somebody is signed in, beside the name. While a pressed check runs its word stands in that place, and nothing moves. */
function SignInState({ signedIn, checking }: { signedIn: string | null; checking: string | null }) {
  return (
    <span className="relative flex min-h-5 min-w-18 shrink-0 items-center text-body leading-body whitespace-nowrap">
      {signedIn === null ? null : (
        <span data-testid="agents-account-signed-in" className={cn('flex items-center gap-1.5 text-[color:var(--color-text-secondary)]', checking !== null && 'invisible')}>
          <Check aria-hidden size={14} strokeWidth={3} className="text-[color:var(--color-status-success)]" />
          {signedIn}
        </span>
      )}
      {checking === null ? null : <span aria-hidden data-testid="agents-account-checking" className="absolute top-0 left-0 text-[color:var(--color-text-tertiary)]">{checking}</span>}
    </span>
  );
}

/** One account: who it is, how much of each limit is used, and what can be done with it. */
export function AccountRow({ id, chosen = false, radio, name, signedIn = null, address = null, mark = null, checking = null, note = null, figures = null, says = null, menu, refused = null }: {
  id: string;
  chosen?: boolean;
  /** Opens new tasks on it; `off` where it cannot be chosen now, `still` while its name is typed, `gone` once it left the list, none where there is nothing to choose. */
  radio?: ComponentProps<'button'> | 'off' | 'still' | 'gone';
  /** Or the field in which it is typed. */
  name: ReactNode;
  /** The word for it, where the program said that somebody is signed in. */
  signedIn?: string | null;
  /** Or a word in its place, where nobody knows one. */
  address?: string | null;
  /** Beside the address: that this is the terminal's own account. */
  mark?: string | null;
  /** Said while a pressed check of its sign-in runs. */
  checking?: string | null;
  note?: string | null;
  figures?: { shown: Extract<ShownUsage, { is: 'figures' }>; words: UsageWords } | null;
  /** Where there are no figures. */
  says?: RowSays | null;
  menu?: ReactNode;
  /** Why the last press on this row changed nothing. */
  refused?: string | null;
}) {
  const isTyped = typeof name !== 'string';
  const shownAddress = address === name ? null : address;
  const who = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        {isTyped
          ? <span className="min-w-0 flex-1">{name}</span>
          : <span title={name} className="relative truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>}
        {isTyped ? null : <SignInState signedIn={signedIn} checking={checking} />}
      </span>
      {shownAddress === null && mark === null && note === null ? null : (
        <span className="flex min-w-0 items-center gap-x-3 text-body leading-body">
          {shownAddress === null ? null : <span title={shownAddress} data-testid="agents-account-address" className="relative truncate text-[color:var(--color-text-secondary)]">{shownAddress}</span>}
          {mark === null ? null : <TerminalMark>{mark}</TerminalMark>}
          {note === null ? null : <span title={note} className="relative min-w-0 shrink-[4] truncate text-[color:var(--color-text-tertiary)]">{note}</span>}
        </span>
      )}
    </>
  );
  const isPressable = radio !== undefined && typeof radio !== 'string';
  const place = cn('grid min-w-0', '@max-[68.75rem]/page:col-span-2');
  return (
    <div data-testid="agents-account" data-account={id} className={cn('group/account relative grid min-h-19 items-center gap-x-7 border-t border-[color:var(--color-border-soft)] py-2.5 @max-[68.75rem]/page:gap-y-3.5 @max-[68.75rem]/page:py-4', COLUMNS[radio === undefined ? 'alone' : 'choice'])}>
      {/* Apart from the name, which a radio reads as one label. */}
      <span role="status" className="sr-only">{checking}</span>
      {radio === undefined ? null : <span className={cn('pointer-events-none relative z-1', radio === 'off' && 'opacity-55')}>{radio === 'gone' ? null : <RadioDot checked={chosen} />}</span>}
      {isPressable ? (
        // Its ground is the whole row's, so that a press anywhere on it chooses.
        <button
          type="button"
          {...radio}
          data-testid="agents-account-choose"
          className={cn(place, 'text-left before:absolute before:-inset-x-3 before:inset-y-1 before:rounded-chip before:transition-colors group-hover/account:before:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:before:ring-2 focus-visible:before:ring-[color:var(--color-indigo-focus-ring)]')}
        >
          {who}
        </button>
      ) : <div className={place}>{who}</div>}
      <div className={cn(LIMITS, radio !== undefined && '@max-[68.75rem]/page:col-start-2', !figures && 'relative z-1')}>
        {figures
          ? LIMIT_WINDOWS.map((window) => {
              const at = figures.shown.limits.findIndex((limit) => limit.window === window);
              return at < 0 ? <span key={window} /> : <Gauge key={window} limit={figures.shown.limits[at]!} words={figures.words.limits[at]!} asOf={figures.words.asOf} />;
            })
          : says ? <Says {...says} /> : null}
      </div>
      <div className="relative z-1 -mx-0.5 has-[[role=menu]]:z-2 @max-[68.75rem]/page:-col-end-1 @max-[68.75rem]/page:row-start-1">{menu}</div>
      {refused === null ? null : (
        <p role="alert" data-testid="agents-account-refused" className={cn('-col-end-1 text-body leading-body break-keep text-[color:var(--color-status-warning)]', radio === undefined ? 'col-start-1' : 'col-start-2')}>{refused}</p>
      )}
    </div>
  );
}

/** The name typed over on its own line, whose height the field does not change: Enter or leaving keeps it, Escape puts the old one back. */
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
