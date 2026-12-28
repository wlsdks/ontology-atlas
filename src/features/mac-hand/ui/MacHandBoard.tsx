import { Plus, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_LEDE } from '@/shared/ui/tokens/page-frame';

import type { AppRow, AppsFound, LastTurn, PickRow } from '../contract';
import { usedAppsOf } from '../model/hand-standing';
import { useHandPress } from '../model/use-hand-press';
import { useHandState } from '../model/use-hand-state';
import { useTimeOfDay } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';
import { MacHandEveryApp } from './MacHandEveryApp';
import { MacHandOnScreen } from './MacHandOnScreen';
import { MacHandSetUp } from './MacHandSetUp';
import { MacHandSwitch } from './MacHandSwitch';

const FIND_AFTER_MS = 150;
const HEADING = 'text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const NOTES = ['shut', 'real', 'words'] as const;

type Press = ReturnType<typeof useHandPress>;

/** The hand of the agents on this Mac: its one step in macOS first, then which apps they may use, all of them or those picked here. */
export function MacHandBoard() {
  const t = useTranslations('macHand');
  const state = useHandState();
  const hand = useHandPress();
  if (!state?.isOffered) return null;
  const { picks, trouble, everyApp } = state;
  // While every app is allowed the other picks change nothing, so they are only counted and nobody is asked for one.
  const counting = everyApp.isAllowed ? picks.filter(({ needsOwnYes }) => needsOwnYes) : picks;
  const idle = picks.length - counting.length;
  const used = everyApp.isAllowed ? usedAppsOf(state).filter(({ app }) => !counting.some(({ id }) => id === app.id)) : [];
  return (
    <div data-testid="mac-hand-board" className={cn(PAGE_FRAME, 'flex flex-col gap-8 pb-12 md:pt-10')}>
      <header>
        <h2 className="break-keep text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{t('title')}</h2>
        <p className={cn('mt-2', PAGE_LEDE)}>{t('lede')}</p>
        <p className={PAGE_LEDE}>{t('onlyClaude')}</p>
      </header>
      <MacHandSetUp state={state} />
      <div className="flex flex-col gap-2">
        <MacHandSwitch state={state} />
        <MacHandEveryApp everyApp={everyApp} />
        <MacHandOnScreen control={state.control} />
      </div>
      {trouble ? <p role="status" data-testid="mac-hand-trouble" className="break-keep text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{t(`trouble.${trouble}`)}</p> : null}
      <HandFailure sentence={hand.failure} />
      {counting.length > 0 ? (
        <AppGrid title={t('picked')} count={counting.length} testId="mac-hand-picked">
          {counting.map((pick) => <Picked key={pick.id} pick={pick} hand={hand} />)}
        </AppGrid>
      ) : null}
      {used.length > 0 ? (
        <AppGrid title={t('used')} count={used.length} testId="mac-hand-used">
          {used.map(({ app, last }) => <Used key={app.id} app={app} last={last} />)}
        </AppGrid>
      ) : null}
      {idle > 0 ? <p data-testid="mac-hand-kept-picks" className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{t('keptPicks', { count: idle })}</p> : null}
      {everyApp.isAllowed ? null : <AppsToPick picks={picks} hand={hand} />}
      <dl className="grid grid-cols-3 gap-6 border-t border-[color:var(--color-divider)] pt-6 @max-[40rem]/page:grid-cols-1">
        {NOTES.map((note) => (
          <div key={note} className="break-keep">
            <dt className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`notes.${note}.title`)}</dt>
            <dd className="mt-1 text-body leading-body text-[color:var(--color-text-tertiary)]">{t(`notes.${note}.detail`)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** One plate of apps, as many across as the page has room for; the cells' hairlines meet the plate's own edge. */
function AppGrid({ title, count, testId, children }: { title: string; count: number; testId: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-testid={testId}>
      <h3 className={cn('mb-3', HEADING)}>
        {title} <span className="ml-1 font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      </h3>
      <div className="overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">
        <ul className="-mr-px -mb-px grid grid-cols-4 @max-[64rem]/page:grid-cols-3 @max-[48rem]/page:grid-cols-2 @max-[30rem]/page:grid-cols-1">{children}</ul>
      </div>
    </section>
  );
}

function Cell({ app, detail, isRowStart = false, children }: { app: { id: string; name: string }; detail: string | null; isRowStart?: boolean; children?: ReactNode }) {
  const name = spelledOutInProse(app.name);
  return (
    <li data-testid={`mac-hand-app-${app.id}`} className={cn('relative flex min-h-16 items-center gap-3 border-r border-b border-[color:var(--color-border-soft)] py-3 pr-3 pl-5 has-[button:hover]:bg-[color:var(--color-overlay-1)]', isRowStart && 'col-start-1')}>
      <AppIcon app={app} size="row" />
      <div className="min-w-0 flex-1">
        <p title={name} className="truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{name}</p>
        {detail ? <p className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{detail}</p> : null}
      </div>
      {children}
    </li>
  );
}

const CELL_PRESS = controlClass({ shape: 'icon', size: 'lg', tone: 'muted', hoverInk: 'strong', className: 'shrink-0' });

function Picked({ pick, hand }: { pick: PickRow; hand: Press }) {
  const t = useTranslations('macHand');
  const lastTurn = useLastTurn();
  const key = `remove:${pick.id}`;
  const detail = (pick.permission === 'allowed' || pick.permission === 'unknown') && pick.last ? lastTurn(pick.last) : t(`permission.${pick.permission}`);
  return (
    <Cell app={pick} detail={detail}>
      <button type="button" className={CELL_PRESS} data-testid={`mac-hand-remove-${pick.id}`} aria-label={t('removeNamed', { app: spelledOutInProse(pick.name) })} disabled={hand.pressing === key} onClick={() => void hand.press(key, () => offerAndPress('hand_unpick', { id: pick.id }))}>
        <X aria-hidden size={ICON_SIZE.md} />
      </button>
    </Cell>
  );
}

function Used({ app, last }: { app: { id: string; name: string }; last: LastTurn }) {
  const lastTurn = useLastTurn();
  return <Cell app={app} detail={lastTurn(last)} />;
}

/** What it came to and when; from before yesterday the day alone. */
function useLastTurn() {
  const t = useTranslations('macHand');
  const format = useFormatter();
  const timeOfDay = useTimeOfDay();
  const dayOf = (day: Date) => format.dateTime(day, { year: 'numeric', month: 'numeric', day: 'numeric' });
  return ({ ending, endedAt }: LastTurn) => {
    const ended = new Date(endedAt);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const time = timeOfDay(endedAt);
    const when = dayOf(ended) === dayOf(new Date()) ? t('today', { time })
      : dayOf(ended) === dayOf(yesterday) ? t('yesterday', { time })
        : format.dateTime(ended, { month: 'long', day: 'numeric' });
    return `${t(`last.${ending}`)} · ${when}`;
  };
}

type Read = { find: string; found: AppsFound | 'unread' };

function AppsToPick({ picks, hand }: { picks: readonly PickRow[]; hand: Press }) {
  const t = useTranslations('macHand');
  const [typed, setTyped] = useState('');
  const find = useDebounced(typed.trim(), FIND_AFTER_MS);
  const [read, setRead] = useState<Read | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let isGone = false;
    void call('hand_apps', { find }).then((reply) => {
      if (!isGone) setRead({ find, found: reply.kind === 'ok' ? reply.value : 'unread' });
    });
    return () => {
      isGone = true;
    };
  }, [find, tries]);
  // The list of picks is the newer one: an app just removed stands here again at once.
  // Those that stay shut come last, in rows of their own, so the rows above keep one height.
  const free = (rows: readonly AppRow[]) => rows.filter(({ id }) => !picks.some((pick) => pick.id === id)).toSorted((one, other) => Number(one.shutFor !== null) - Number(other.shutFor !== null));
  const isUnread = read?.found === 'unread';
  const found = read === null || read.found === 'unread' ? null : read.found;
  const open = free(found?.open ?? []);
  const others = free(found?.others ?? []);
  const cell = (app: AppRow, index: number, rows: readonly AppRow[]) => (
    <ToPick key={app.id} app={app} hand={hand} isFirstShut={app.shutFor !== null && rows[index - 1]?.shutFor === null} />
  );
  return (
    <div className="flex flex-col gap-6">
      <Input type="search" size="md" autoComplete="off" spellCheck={false} aria-label={t('find')} placeholder={t('find')} value={typed} data-testid="mac-hand-find" onChange={(event) => setTyped(event.target.value)} className="w-80 max-w-full" />
      {isUnread ? (
        <div className="flex items-center gap-4 text-body leading-body text-[color:var(--color-text-secondary)]">
          <p role="alert">{t('unread')}</p>
          <Button variant="outline" size="sm" onClick={() => setTries((tried) => tried + 1)}>{t('again')}</Button>
        </div>
      ) : null}
      {open.length > 0 ? <AppGrid title={t('open')} count={open.length} testId="mac-hand-open">{open.map(cell)}</AppGrid> : null}
      {others.length > 0 ? <AppGrid title={t('others')} count={others.length + (found?.more ?? 0)} testId="mac-hand-others">{others.map(cell)}</AppGrid> : null}
      {found && found.more > 0 ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('more', { count: found.more })}</p> : null}
      {found && read?.find !== '' && found.open.length + found.others.length === 0 ? <p role="status" data-testid="mac-hand-none" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('none')}</p> : null}
    </div>
  );
}

function ToPick({ app, hand, isFirstShut }: { app: AppRow; hand: Press; isFirstShut: boolean }) {
  const t = useTranslations('macHand');
  if (app.shutFor !== null) return <Cell app={app} detail={t(`shut.${app.shutFor}`)} isRowStart={isFirstShut} />;
  const key = `add:${app.id}`;
  return (
    <Cell app={app} detail={app.runsCode ? t('runsCode') : null}>
      {/* The whole cell answers the press. */}
      <button type="button" className={cn(CELL_PRESS, 'after:absolute after:inset-0')} data-testid={`mac-hand-add-${app.id}`} aria-label={t('addNamed', { app: spelledOutInProse(app.name) })} disabled={hand.pressing === key} onClick={() => void hand.press(key, () => offerAndPress('hand_pick', { id: app.id }))}>
        <Plus aria-hidden size={ICON_SIZE.md} />
      </button>
    </Cell>
  );
}
