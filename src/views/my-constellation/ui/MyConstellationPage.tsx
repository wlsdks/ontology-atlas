import { useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import type { WorkYear } from '@/shared/contract/agent-harness';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Button, buttonVariants, controlClass, PageHeaderBar } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { abilitiesOf } from '../model/abilities';
import { dayGridOf } from '../model/day-grid';
import { missingLinesOf } from '../model/missing-sources';
import { useWorkYear } from '../model/use-work-year';
import type { YearFailure } from '../model/work-year-reads';
import { Abilities, StillAbilities } from './Abilities';
import { DayGrid } from './DayGrid';

/** As wide as the 53 weeks at their full size: 53 cells of 18 and the 52 gaps of 5 between them. */
const COLUMN = 'mx-auto w-full max-w-[calc(1214px+2.5rem)] px-5 pt-14 pb-16 md:max-w-[calc(1214px+5rem)] md:px-10';
const HEADLINE = 'text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]';
const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';

const IMPROVE = withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' });
const EXPLAINED_FAILURES = ['starting', 'vault-missing', 'vault-root-not-granted', 'vault-unreadable'] as const;

/** One person's own days and abilities with agents, in the repository of the open folder. */
export function MyConstellationPage() {
  const t = useTranslations('myConstellation');
  const mode = useDataSourceMode();
  const { handle } = useLocalVaultState('handle');
  const vaultPath = handle ? getTauriVaultRootPath(handle) : undefined;
  return (
    <main id="main" tabIndex={-1} data-testid="my-constellation-page" className="flex flex-1 flex-col">
      <PageHeaderBar frame="page" title={t('title')} />
      <div className={COLUMN}>
        {vaultPath ? <Year key={vaultPath} vaultPath={vaultPath} /> : mode === 'no-folder' ? <Said title={t('states.noFolder')} door={<OpenVaultCta testId="my-constellation-open-vault" />} /> : <StillYear />}
      </div>
    </main>
  );
}

function Year({ vaultPath }: { vaultPath: string }) {
  const t = useTranslations('myConstellation');
  const { year, failure, isReading, readAgain } = useWorkYear(vaultPath);
  if (year) return <ToldYear year={year} notRefreshed={failure && !isReading ? <TryAgain onPress={readAgain} /> : null} />;
  if (!failure || isReading) return <StillYear />;
  return <Said title={t('states.failed')} body={t(`states.failure.${reasonOf(failure)}`)} door={<TryAgain onPress={readAgain} />} />;
}

const reasonOf = (failure: YearFailure) => EXPLAINED_FAILURES.find((code) => code === failure) ?? 'other';

function TryAgain({ onPress }: { onPress: () => void }) {
  const t = useTranslations('myConstellation.states');
  return <Button variant="outline" size="sm" data-testid="my-constellation-try-again" onClick={onPress}>{t('tryAgain')}</Button>;
}

/** A state of the whole page: one sentence, what it rests on, and the one press that helps. */
function Said({ title, body, door, children }: { title: string; body?: string; door: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid="my-constellation-said">
      <h2 className={HEADLINE}>{title}</h2>
      {body ? <p className={cn(QUIET, 'mt-2')}>{body}</p> : null}
      <div className="mt-5">{door}</div>
      {children}
    </div>
  );
}

/** The page's shapes stand still where the year will. */
function StillYear() {
  const t = useTranslations('myConstellation.states');
  const grid = useMemo(() => dayGridOf({ lastDate: localToday(), days: [] }), []);
  return (
    <div data-testid="my-constellation-reading" aria-busy>
      <h2 role="status" className={HEADLINE}>
        {t('reading')}
        <span className={cn(QUIET, 'ml-3 font-normal tracking-normal')}>{t('readingBody')}</span>
      </h2>
      <div className="mt-9"><DayGrid grid={grid} isStill /></div>
      <div className="mt-20"><StillAbilities /></div>
    </div>
  );
}

function localToday(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
}

function ToldYear({ year, notRefreshed }: { year: WorkYear; notRefreshed: ReactNode }) {
  const t = useTranslations('myConstellation');
  const grid = useMemo(() => dayGridOf(year), [year]);
  const abilities = useMemo(() => abilitiesOf(year), [year]);
  if (grid.recorded === 0) {
    return (
      <Said title={t('states.noRecord')} body={t('states.noRecordBody')} door={<Link {...DESTINATION_ADDRESS.workStatus} className={buttonVariants({ variant: 'primary', size: 'sm' })}>{t('states.openWork')}</Link>}>
        <Missing year={year} notRefreshed={notRefreshed} />
      </Said>
    );
  }
  return (
    <>
      <section aria-labelledby="days-with-agents">
        <h2 id="days-with-agents" className={cn(HEADLINE, 'tabular-nums')}>{t('days', { count: grid.recorded })}</h2>
        <div className="mt-9"><DayGrid grid={grid} /></div>
      </section>
      <div className="mt-20"><Abilities abilities={abilities} /></div>
      <Missing year={year} notRefreshed={notRefreshed} />
    </>
  );
}

/** What is not counted and why, a quiet line each, with the door to the switch that would count it. */
function Missing({ year, notRefreshed }: { year: WorkYear; notRefreshed: ReactNode }) {
  const t = useTranslations('myConstellation');
  const lines = missingLinesOf(year);
  if (lines.length === 0 && !notRefreshed) return null;
  return (
    <ul data-testid="my-constellation-missing" className={cn(QUIET, 'mt-12 flex flex-col gap-1')}>
      {lines.map(({ words, opensImprove }) => (
        <li key={words} className="flex min-h-6 flex-wrap items-center gap-x-2">
          {t(`missing.${words}`)}
          {opensImprove ? <Link {...IMPROVE} className={controlClass({ shape: 'link', underline: 'rest' })}>{t('states.openImprove')}</Link> : null}
        </li>
      ))}
      {notRefreshed ? <li className="flex flex-wrap items-center gap-x-3">{t('states.notRefreshed')}{notRefreshed}</li> : null}
    </ul>
  );
}
