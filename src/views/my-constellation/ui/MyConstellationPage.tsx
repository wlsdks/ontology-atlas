import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { useCodeRepository } from '@/features/harness-report';
import type { DaysSoFar, NamedAgent, WorkYear } from '@/shared/contract/agent-harness';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { GIT_NAME_ADDRESS } from '@/shared/lib/navigation/git-address';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { Button, buttonVariants, controlClass, PageHeaderBar } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { abilitiesOf } from '../model/abilities';
import { dayGridOf, type DayGrid as Grid } from '../model/day-grid';
import { localToday } from '../model/local-today';
import { missingLinesOf } from '../model/missing-sources';
import { useWorkYear } from '../model/use-work-year';
import type { YearShown } from '../model/work-year-reads';
import { Abilities } from './Abilities';
import { AgentNames } from './AgentNames';
import { DayGrid } from './DayGrid';
import { useYearArrival } from './use-year-arrival';

/** As wide as the 53 weeks at their full size: 53 cells of 18 and the 52 gaps of 5 between them. */
const COLUMN = 'mx-auto w-full max-w-[calc(1214px+2.5rem)] px-5 pt-9 pb-16 md:max-w-[calc(1214px+5rem)] md:px-10';
const HEADLINE = 'outline-none text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]';
const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';

const IMPROVE = withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' });
const EXPLAINED_FAILURES = ['starting', 'vault-missing', 'vault-root-not-granted', 'vault-unreadable', 'deadline-passed'] as const;

/** One person's own days and abilities with agents, in the repository of the open folder. */
export function MyConstellationPage() {
  const t = useTranslations('myConstellation');
  const mode = useDataSourceMode();
  const { handle } = useLocalVaultState('handle');
  const vaultPath = handle ? getTauriVaultRootPath(handle) : undefined;
  return (
    <main id="main" tabIndex={-1} data-testid="my-constellation-page" className="flex flex-1 flex-col">
      <PageHeaderBar title={t('title')} />
      <div className={COLUMN}>
        {vaultPath ? <Year key={vaultPath} vaultPath={vaultPath} /> : mode === 'no-folder' ? <Said title={t('states.noFolder')} door={<OpenVaultCta testId="my-constellation-open-vault" />} /> : <YearByDays vaultPath="" told={null} soFar={null} tryAgain={null} isOld={false} />}
      </div>
    </main>
  );
}

/** The heading of whatever the page shows now. A press that takes its own button away leaves the keyboard on it. */
function Headline({ children, ...rest }: { children: ReactNode; id?: string }) {
  return <h2 {...rest} data-year-headline tabIndex={-1} className={cn(HEADLINE, 'tabular-nums')}>{children}</h2>;
}

function Year({ vaultPath }: { vaultPath: string }) {
  const t = useTranslations('myConstellation');
  const { year, failure, isReading, soFar, readAgain } = useWorkYear(vaultPath);
  const readOn = useReadOn();
  const grid = useMemo(() => year && dayGridOf(year), [year]);
  const box = useRef<HTMLDivElement | null>(null);
  const followsPress = useRef(false);
  // Only what a press began is told; a read the page starts by itself stays quiet.
  const [said, setSaid] = useState('');
  const pressAgain = async () => {
    followsPress.current = true;
    setSaid(t('states.reading'));
    const { year: told, failure: refused } = await readAgain();
    setSaid(!told ? t('states.failed') : refused ? t('states.notRefreshed', { date: readOn(told) }) : headlineOf(t, told, dayGridOf(told)));
  };
  const tryAgain = <TryAgain isReading={isReading} onPress={() => void pressAgain()} />;
  useLayoutEffect(() => {
    if (!followsPress.current) return;
    if (document.activeElement === document.body) box.current?.querySelector<HTMLElement>('[data-year-headline]')?.focus();
    if (!isReading) followsPress.current = false;
  });

  return (
    <div ref={box}>
      <p role="status" data-testid="my-constellation-status" className="sr-only">{said}</p>
      {year && grid!.recorded === 0 ? (
        <NoDay year={year} title={headlineOf(t, year, grid!)} missing={<Missing year={year} tryAgain={tryAgain} isOld={failure !== null} />} />
      ) : year || !failure || isReading ? (
        <YearByDays vaultPath={vaultPath} told={year && { year, grid: grid! }} soFar={soFar} tryAgain={tryAgain} isOld={failure !== null} />
      ) : (
        <Said title={t('states.failed')} body={<p className={cn(QUIET, 'mt-2')}>{t(`states.failure.${reasonOf(failure)}`)}</p>} door={tryAgain} />
      )}
    </div>
  );
}

const reasonOf = (failure: YearShown['failure']) => EXPLAINED_FAILURES.find((code) => code === failure) ?? 'other';

function useReadOn() {
  const format = useFormatter();
  return ({ lastDate }: WorkYear) => format.dateTime(new Date(`${lastDate}T00:00:00Z`), { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Neither commits nor conversations were told, so nobody can say that there was no day. */
const isUncounted = ({ weeks }: WorkYear) => weeks.every(({ commits, sessions }) => commits === null && sessions === null);

const headlineOf = (t: ReturnType<typeof useTranslations<'myConstellation'>>, year: WorkYear, { recorded }: Grid) =>
  recorded > 0 ? t.markup('days', { count: recorded, n: (figure) => figure }) : t(isUncounted(year) ? 'states.noneCounted' : 'states.noRecord');

function TryAgain({ isReading, onPress }: { isReading: boolean; onPress: () => void }) {
  const t = useTranslations('myConstellation.states');
  return <Button variant="outline" size="sm" busy={isReading} data-testid="my-constellation-try-again" onClick={onPress}>{t('tryAgain')}</Button>;
}

/** A state of the whole page: one sentence, what it rests on, and the one press that helps. */
function Said({ title, body, door, children }: { title: string; body?: ReactNode; door: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid="my-constellation-said">
      <Headline>{title}</Headline>
      {body}
      <div className="mt-5">{door}</div>
      {children}
    </div>
  );
}

/** Shorter than this the shapes alone wait; past it they say what for. */
const SAYS_SO_AFTER_MS = 1_000;

/** A year without a day to draw. */
function NoDay({ year, title, missing }: { year: WorkYear; title: string; missing: ReactNode }) {
  const t = useTranslations('myConstellation.states');
  const work = (variant: 'primary' | 'outline') => <Link {...DESTINATION_ADDRESS.workStatus} className={cn(buttonVariants({ variant, size: 'sm' }))}>{t('openWork')}</Link>;
  return isUncounted(year) ? (
    <Said title={title} body={<div className="mt-3">{missing}</div>} door={work('outline')}>
      <Counted year={year} className="mt-12" />
    </Said>
  ) : (
    <Said title={title} body={<Counted year={year} className="mt-2" />} door={work('primary')}>
      <div className="mt-12">{missing}</div>
    </Said>
  );
}

/** The days stand in one grid from the first moment, so that each lights up where it stays; what needs the whole year comes under them. */
function YearByDays({ vaultPath, told, soFar, tryAgain, isOld }: { vaultPath: string; told: { year: WorkYear; grid: Grid } | null; soFar: DaysSoFar | null; tryAgain: ReactNode; isOld: boolean }) {
  const t = useTranslations('myConstellation');
  const isLong = useDelayedVisible(told === null, SAYS_SO_AFTER_MS);
  const gridSoFar = useMemo(() => dayGridOf(soFar ?? { lastDate: localToday(), days: [] }), [soFar]);
  const grid = told?.grid ?? gridSoFar;
  const areDaysKnown = told !== null || (soFar?.areAllKnown ?? false);
  const abilities = useMemo(() => told && abilitiesOf(told.year), [told]);
  const [picked, setPicked] = useState<NamedAgent | null>(null);
  const isArriving = useYearArrival(vaultPath, told !== null);
  const part = isArriving ? 'motion-year-part' : undefined;
  const chosen = grid.agents.length > 1 && grid.agents.some(({ agent }) => agent === picked) ? picked : null;
  return (
    <div data-testid={told ? undefined : 'my-constellation-reading'} aria-busy={told === null}>
      <section aria-labelledby="days-with-agents">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Headline id="days-with-agents">
            {areDaysKnown && grid.recorded > 0 ? t.rich('days', { count: grid.recorded, n: (figure) => <span className={part}>{figure}</span> }) : t('states.heading')}
            {isLong && !areDaysKnown ? <span className={cn(QUIET, 'motion-year-part ml-3 font-normal tracking-normal')}>{t('states.reading')}</span> : null}
          </Headline>
          {areDaysKnown && grid.agents.length > 1 ? <div className={part}><AgentNames agents={grid.agents} chosen={chosen} onChoose={setPicked} /></div> : null}
        </div>
        <div className="mt-2.5"><DayGrid grid={grid} isRead={told !== null} areDaysKnown={areDaysKnown} chosen={chosen} isArriving={isArriving} /></div>
      </section>
      <div className="mt-9"><Abilities abilities={abilities} isArriving={isArriving} /></div>
      {told ? (
        <div className={cn('mt-12 flex flex-col gap-1', part)}>
          <Missing year={told.year} tryAgain={tryAgain} isOld={isOld} />
          <Counted year={told.year} />
        </div>
      ) : null}
    </div>
  );
}

/** What is not counted and why, a quiet line each, with the press that may count it. */
function Missing({ year, tryAgain, isOld }: { year: WorkYear; tryAgain: ReactNode; isOld: boolean }) {
  const t = useTranslations('myConstellation');
  const readOn = useReadOn();
  const lines = missingLinesOf(year, useCodeRepository().isShownInGit);
  if (lines.length === 0 && !isOld) return null;
  // One read asks every source, so one press stands for them all.
  const retryAt = isOld ? -1 : lines.findIndex(({ door }) => door === 'retry');
  return (
    <ul data-testid="my-constellation-missing" className={cn(QUIET, 'flex flex-col gap-1')}>
      {lines.map(({ words, door }, index) => (
        <li key={words} className="flex min-h-6 flex-wrap items-center gap-x-3">
          {t(`missing.${words}`)}
          {door === 'improve' ? <Link {...IMPROVE} className={controlClass({ shape: 'link', underline: 'rest' })}>{t('states.openImprove')}</Link> : null}
          {door === 'git' ? <Link {...GIT_NAME_ADDRESS} data-testid="my-constellation-set-name" className={controlClass({ shape: 'link', underline: 'rest' })}>{t('states.setName')}</Link> : null}
          {index === retryAt ? tryAgain : null}
        </li>
      ))}
      {isOld ? <li className="flex flex-wrap items-center gap-x-3">{t('states.notRefreshed', { date: readOn(year) })}{tryAgain}</li> : null}
    </ul>
  );
}

/** The foot of the page: whose work counts, and between which days conversations are known. */
function Counted({ year: { weeks, sessionsFromDate, sessionsCheckedAt, lastDate }, className }: { year: WorkYear; className?: string }) {
  const t = useTranslations('myConstellation.counted');
  const format = useFormatter();
  const hasCommits = weeks.some(({ commits }) => commits !== null);
  const hasSessions = weeks.some(({ sessions }) => sessions !== null);
  // A source that was not read has its own line above; this one does not say that it counts.
  const what = hasCommits === hasSessions ? 'what' : hasCommits ? 'commitsAlone' : 'conversationsAlone';
  const isOlder = sessionsFromDate?.slice(0, 4) !== lastDate.slice(0, 4);
  return (
    <p data-testid="my-constellation-counted" className={cn(QUIET, className)}>
      {t(what)}
      {sessionsFromDate && sessionsCheckedAt
        ? ` ${t('conversations', {
            from: format.dateTime(new Date(`${sessionsFromDate}T00:00:00Z`), { year: isOlder ? 'numeric' : undefined, month: 'long', day: 'numeric', timeZone: 'UTC' }),
            checked: format.dateTime(new Date(sessionsCheckedAt), { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
          })}`
        : null}
    </p>
  );
}
