import { useRef, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { FETCH_THE_REST_IN_COPY } from '@/features/vault-ontology';
import type { Fetched } from '@/shared/contract/git';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { IconButton } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { localDate } from '../model/briefing-model';
import type { SincePeriod } from '../model/use-merged-period';

const MINUTE_MS = 60_000;
const LINE = 'text-body [word-break:keep-all]';
const CLOCK = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

/** Between the look before and the latest one; the label is the moment the list starts at. */
export function SinceSteps({ since, today, onTurn }: { since: SincePeriod; today: string; onTurn: (which: SincePeriod['which']) => void }) {
  const t = useTranslations('changeBriefing');
  const format = useFormatter();
  const intent = useFocusIntent();
  const earlierRef = useRef<HTMLButtonElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const at = new Date(since.start.at);
  const year = localDate(at).slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  const day = { year, weekday: 'short', month: 'short', day: 'numeric' } as const;
  const when = since.start.kind !== 'kept' ? format.dateTime(at, day)
    : localDate(at) === today ? t('lastWork.today', { time: format.dateTime(at, CLOCK) }) : format.dateTime(at, { ...day, ...CLOCK });
  /* Each press leaves its own button with nowhere to go, so the focus passes to the other. */
  const turn = (which: SincePeriod['which']) => {
    onTurn(which);
    intent.focus(which === 'before' ? laterRef : earlierRef);
  };
  return <div className="flex min-h-8 min-w-0 items-center gap-1">
    <IconButton ref={earlierRef} label={t('since.earlier')} disabled={since.which === 'before' || !since.look.hasBefore} onClick={() => turn('before')}><ChevronLeft size={16} /></IconButton>
    <p data-testid="briefing-range" className="min-w-0 px-1 text-title font-[var(--font-weight-strong)] tabular-nums [word-break:keep-all]">{t('since.label', { when })}</p>
    <IconButton ref={laterRef} label={t('since.later')} disabled={since.which === 'latest'} onClick={() => turn('latest')}><ChevronRight size={16} /></IconButton>
  </div>;
}

/** What the list can and cannot hold: nothing new, a commit that left the branch, and how old the last fetch is. */
export function SinceLines({ since, isEmpty, opensGit }: { since: SincePeriod; isEmpty: boolean; opensGit: boolean }) {
  const t = useTranslations('changeBriefing.since');
  const format = useFormatter();
  const { start, look } = since;
  const branch = look.branch ?? look.tip.slice(0, 8);
  const day = format.dateTime(new Date(start.at), { weekday: 'short', month: 'short', day: 'numeric' });
  return <div className="space-y-1.5">
    {start.kind !== 'kept' && <p data-testid="since-lost" className={`max-w-[72ch] text-[color:var(--color-text-secondary)] ${LINE}`}>
      {start.kind === 'gone' ? t('gone', { branch, day }) : t.rich('cut', { day, ...FETCH_THE_REST_IN_COPY })}
    </p>}
    {isEmpty && <p role="status" data-testid="since-none" className="pt-1 text-body-lg text-[color:var(--color-text-primary)] [word-break:keep-all]">{t('none', { branch })}</p>}
    <FetchLine fetched={look.fetched} branch={branch} link={opensGit ? <Link to="/$locale/git/" data-testid="since-fetch-in-git" className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', underline: 'rest', hoverInk: 'strong' })}>{t('fetchInGit')}</Link> : null} />
  </div>;
}

function FetchLine({ fetched, branch, link }: { fetched: Fetched; branch: string; link: ReactNode }) {
  const t = useTranslations('changeBriefing.since');
  if (fetched.kind === 'no-remote') return null;
  return <p data-testid="since-fetch" className={`flex flex-wrap items-baseline gap-x-3 text-[color:var(--color-text-tertiary)] ${LINE}`}>
    <span>{fetched.kind === 'never-recorded' ? t('neverFetched', { branch }) : <FetchedAt atMs={Date.parse(fetched.at)} />}</span>
    {link}
  </p>;
}

function FetchedAt({ atMs }: { atMs: number }) {
  const t = useTranslations('changeBriefing.since');
  const format = useFormatter();
  const nowMs = useVisibleClock(MINUTE_MS / 6);
  return nowMs - atMs < MINUTE_MS ? t('fetchedNow') : t('fetched', { when: format.relativeTime(new Date(atMs), nowMs) });
}
