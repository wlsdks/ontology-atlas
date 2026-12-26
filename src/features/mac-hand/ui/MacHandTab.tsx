import { useEffect, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { Button } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { PAGE_FRAME_FORM, PAGE_LEDE } from '@/shared/ui/tokens/page-frame';

import type { AppRow, AppsFound, LastTurn, PickRow } from '../contract';
import { useHandPress } from '../model/use-hand-press';
import { useHandState } from '../model/use-hand-state';
import { useAppInSentence, useTimeOfDay } from '../model/use-hand-words';
import { AppIcon } from './AppIcon';
import { HandFailure } from './HandFailure';

const FIND_AFTER_MS = 150;
const HEADING = 'text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const NOTES = ['shut', 'real', 'words'] as const;

type Press = ReturnType<typeof useHandPress>;

/** The apps of this Mac the agents may use: which are picked, what macOS lets the hand do in them, and every other one to pick from. */
export function MacHandTab() {
  const t = useTranslations('macHand');
  const state = useHandState();
  const hand = useHandPress();
  if (!state?.isOffered) return null;
  const { picks, trouble = null } = state;
  return (
    <div data-testid="mac-hand-tab" className={cn(PAGE_FRAME_FORM, 'flex flex-col gap-8 pb-12 md:pt-10')}>
      <header>
        <h2 className="break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h2>
        <p className={cn('mt-1', PAGE_LEDE)}>{t('lede')}</p>
        <p className={PAGE_LEDE}>{t('onlyClaude')}</p>
      </header>
      {trouble ? <p role="status" data-testid="mac-hand-trouble" className="break-keep text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{t(`trouble.${trouble}`)}</p> : null}
      <PermissionNotice picks={picks} hand={hand} />
      <HandFailure sentence={hand.failure} />
      {picks.length > 0 ? (
        <AppList title={t('picked')} count={picks.length} testId="mac-hand-picked">
          {picks.map((pick) => <Picked key={pick.id} pick={pick} hand={hand} />)}
        </AppList>
      ) : null}
      <AppsToPick picks={picks} hand={hand} />
      <dl className="grid grid-cols-3 gap-6 @max-[40rem]/page:grid-cols-1">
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

/** Only an app the person picked needs macOS, so nothing asks before the first one. */
function PermissionNotice({ picks, hand }: { picks: readonly PickRow[]; hand: Press }) {
  const t = useTranslations('macHand.permission');
  const inSentence = useAppInSentence();
  const missing = picks.find(({ permission }) => permission === 'this-app-not');
  const isOff = picks.some(({ permission }) => permission === 'off');
  if (!isOff && !missing) return null;
  // An app has a last turn only where the hand was on before.
  const words = isOff ? (picks.some(({ last }) => last !== null) ? 'gone' : 'setUp') : 'missing';
  const app = inSentence(missing ?? { name: '' });
  return (
    <section
      data-testid="mac-hand-permission"
      data-permission={words}
      className="flex items-center justify-between gap-6 rounded-panel border border-[color:var(--color-amber-source-a25)] bg-[color:var(--color-amber-source-a08)] p-5 @max-[40rem]/page:flex-col @max-[40rem]/page:items-start @max-[40rem]/page:gap-4"
    >
      <div className="min-w-0 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
        <h3 className={HEADING}>{words === 'missing' ? t('missing.title', { app: app.app, josa: app.subject }) : t(`${words}.title`)}</h3>
        <p className="mt-1">{words === 'missing' ? t('missing.detail', { app: app.app, josa: app.object }) : t(`${words}.detail`)}</p>
        <p className="mt-1">{t('keepOff')}</p>
      </div>
      <Button className="shrink-0" data-testid="mac-hand-permission-ask" busy={hand.pressing === 'permission'} onClick={() => void hand.press('permission', () => offerAndPress('hand_permission_ask', {}))}>{t('ask')}</Button>
    </section>
  );
}

function AppList({ title, count, testId, children }: { title: string; count: number; testId: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-testid={testId}>
      <h3 className={cn('mb-1', HEADING)}>
        {title} <span className="ml-1 font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function Row({ app, detail, aside, children }: { app: { id: string; name: string }; detail: string | null; aside?: string | null; children?: ReactNode }) {
  return (
    <li data-testid={`mac-hand-app-${app.id}`} className="flex min-h-14 items-center gap-3 border-b border-[color:var(--color-divider)] py-2 last:border-b-0">
      <AppIcon app={app} size="row" />
      <div className="flex min-w-0 flex-1 items-center justify-between gap-x-3 @max-[40rem]/page:flex-col @max-[40rem]/page:items-start">
        <div className="min-w-0 max-w-full">
          <p className="truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{app.name}</p>
          {detail ? <p className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{detail}</p> : null}
        </div>
        {aside ? <p className="shrink-0 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{aside}</p> : null}
      </div>
      {children}
    </li>
  );
}

function Picked({ pick, hand }: { pick: PickRow; hand: Press }) {
  const t = useTranslations('macHand');
  const lastTurn = useLastTurn();
  const key = `remove:${pick.id}`;
  return (
    <Row app={pick} detail={t(`permission.${pick.permission}`)} aside={pick.last ? lastTurn(pick.last) : null}>
      <Button variant="outline" size="sm" data-testid={`mac-hand-remove-${pick.id}`} aria-label={t('removeNamed', { app: pick.name })} busy={hand.pressing === key} onClick={() => void hand.press(key, () => offerAndPress('hand_unpick', { id: pick.id }))}>
        {t('remove')}
      </Button>
    </Row>
  );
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
  const free = (rows: readonly AppRow[]) => rows.filter(({ id }) => !picks.some((pick) => pick.id === id));
  const isUnread = read?.found === 'unread';
  const found = read === null || read.found === 'unread' ? null : read.found;
  const open = free(found?.open ?? []);
  const others = free(found?.others ?? []);
  const row = (app: AppRow) => <ToPick key={app.id} app={app} hand={hand} />;
  return (
    <div className="flex flex-col gap-6">
      <Input type="search" size="md" autoComplete="off" spellCheck={false} aria-label={t('find')} placeholder={t('find')} value={typed} data-testid="mac-hand-find" onChange={(event) => setTyped(event.target.value)} />
      {isUnread ? (
        <div className="flex items-center gap-4 text-body leading-body text-[color:var(--color-text-secondary)]">
          <p role="alert">{t('unread')}</p>
          <Button variant="outline" size="sm" onClick={() => setTries((tried) => tried + 1)}>{t('again')}</Button>
        </div>
      ) : null}
      {open.length > 0 ? <AppList title={t('open')} count={open.length} testId="mac-hand-open">{open.map(row)}</AppList> : null}
      {others.length > 0 ? <AppList title={t('others')} count={others.length + (found?.more ?? 0)} testId="mac-hand-others">{others.map(row)}</AppList> : null}
      {found && found.more > 0 ? <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t('more', { count: found.more })}</p> : null}
      {found && read?.find !== '' && found.open.length + found.others.length === 0 ? <p role="status" data-testid="mac-hand-none" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('none')}</p> : null}
    </div>
  );
}

function ToPick({ app, hand }: { app: AppRow; hand: Press }) {
  const t = useTranslations('macHand');
  if (app.shutFor !== null) return <Row app={app} detail={t(`shut.${app.shutFor}`)} />;
  const key = `add:${app.id}`;
  return (
    <Row app={app} detail={null}>
      <Button variant="outline" size="sm" data-testid={`mac-hand-add-${app.id}`} aria-label={t('addNamed', { app: app.name })} busy={hand.pressing === key} onClick={() => void hand.press(key, () => offerAndPress('hand_pick', { id: app.id }))}>
        {t('add')}
      </Button>
    </Row>
  );
}
