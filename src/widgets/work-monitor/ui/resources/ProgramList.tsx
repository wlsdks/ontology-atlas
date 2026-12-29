import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { SessionTile } from '../SessionTile';
import { NOTHING, readsOneOrMore, shareOf, sumOf, type Facts, type SessionFacts, type Uses } from './computer-use';
import { useProgramName } from './use-program-name';

/** Programs named outside sessions, and agents named in other folders. */
const NAMED_AT_MOST = 5;
/** Under this a session holds next to nothing; two or more of them are one row of tiles. */
const SMALL = 0.1;

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_9.75rem_9.75rem] items-center gap-x-3';
const UNHELD = 'var(--work-unheld-body)';

const isSmall = ({ uses }: SessionFacts) => uses !== null && uses.cores !== null && uses.cores < SMALL && uses.gb < SMALL;

/** Nothing stands for what was not read, and no bar for what reads 0.0. */
function Amount({ value, share, unit, longest, ink }: { value: number | null; share: number | null; unit: string; longest: number; ink: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {value === null ? null : (
        <span className={cn('w-10 flex-none text-right tabular-nums', readsOneOrMore(value) ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
          {value.toFixed(1)}<span className="sr-only"> {unit}</span>
        </span>
      )}
      {value === null || share === null || value < NOTHING ? null : (
        <span aria-hidden className="flex min-w-0 flex-1"><i className="block h-3 min-w-0.5 rounded-micro" style={{ width: `${Math.min(1, share / longest) * 100}%`, background: ink }} /></span>
      )}
    </span>
  );
}

function Amounts({ uses, longest, ink = UNHELD }: { uses: Uses; longest: number; ink?: string }) {
  const t = useTranslations('workStatus.resources');
  return (
    <>
      <Amount value={uses.cores} share={uses.coresShare} unit={t('cores')} longest={longest} ink={ink} />
      <Amount value={uses.gb} share={uses.gbShare} unit={t('gb')} longest={longest} ink={ink} />
    </>
  );
}

function PlainRow({ name, kind, uses, longest, testId = 'monitor-programs-plain' }: { name: string; /** Beside the name, small. */ kind?: string; uses: Uses; longest: number; testId?: string }) {
  return (
    <li data-testid={testId} className={cn(COLUMNS, 'h-7.5 text-[color:var(--color-text-secondary)]')}>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate" title={name}>{name}</span>
        {kind ? <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{kind}</span> : null}
      </span>
      <Amounts uses={uses} longest={longest} />
    </li>
  );
}

const Group = ({ name, children }: { name: string; children: ReactNode }) => <ul aria-label={name} className="mt-2">{children}</ul>;

/** Who holds the cores and the memory: sessions, agents of other folders, the programs that hold most, and what is left with macOS. Together they are what the bars above say. */
export function ProgramList({ facts, selected, onSelect }: { facts: Facts; selected: MonitorSession | null; onSelect: (key: string) => void }) {
  const t = useTranslations('workStatus');
  const nameOf = useProgramName();
  const { sessions, agents, programs, rest, system, isWhole } = facts;
  const tiny = sessions.filter(isSmall);
  const small = tiny.length > 1 ? tiny : [];
  const byShare = (programs ?? []).toSorted((a, b) => shareOf(b.uses) - shareOf(a.uses));
  const named = byShare.slice(0, NAMED_AT_MOST);
  const others = byShare.slice(NAMED_AT_MOST);
  const othersCount = others.length + (rest?.programs ?? 0);
  const together = (rows: readonly { uses: Uses | null }[]) => sumOf(rows.map(({ uses }) => uses), facts);
  const othersUse = together(rest ? [...others, rest] : others);
  const agentsMore = agents.slice(NAMED_AT_MOST);
  const drawn = [...sessions, ...agents, ...named].map(({ uses }) => uses).concat(othersUse, together(agentsMore), together(small), system);
  const longest = Math.max(Number.EPSILON, ...drawn.map((uses) => (uses ? shareOf(uses) : 0)));
  return (
    <section data-testid="monitor-programs" aria-label={t('resources.who')} className="text-body leading-body">
      <div className={cn(COLUMNS, 'h-7.5 whitespace-nowrap text-[color:var(--color-text-tertiary)]')}>
        <span>{t('resources.usedBy')}</span>
        <span className="pl-13">{t(isWhole ? 'resources.cpuCores' : 'resources.measuringCpu')}</span>
        <span className="pl-13">{t('resources.memoryGb')}</span>
      </div>
      {sessions.length === 0 ? null : (
        <ul>
          {sessions.filter((each) => !small.includes(each)).map(({ session, uses }) => {
            const isSelected = session.key === selected?.key;
            return (
              <li key={session.key}>
                <button type="button" data-testid="monitor-programs-row" data-session={session.key} data-marked={isSelected || undefined} aria-pressed={isSelected} onClick={() => onSelect(session.key)}
                  className={cn(COLUMNS, '-mx-2 h-7.5 w-[calc(100%+16px)] rounded-card px-2 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', isSelected ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]')}>
                  <span className="flex min-w-0 items-center gap-2">
                    <SessionTile number={session.number} hue={session.hue} />
                    <span className="min-w-0 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={session.name}>{session.name}</span>
                  </span>
                  {uses === null ? <span className="pl-13 text-[color:var(--color-text-tertiary)]">{t('computer.verdict.unread')}</span> : <Amounts uses={uses} longest={longest} ink={sessionColour(session.hue)} />}
                </button>
              </li>
            );
          })}
          {small.length === 0 ? null : (
            <li data-testid="monitor-programs-small" className={cn(COLUMNS, 'min-h-7.5')}>
              <span className="flex flex-wrap gap-1 py-1">{small.map(({ session: { key, number, hue, name } }) => <span key={key} title={name} className="flex"><SessionTile number={number} hue={hue} /><span className="sr-only">{name}</span></span>)}</span>
              <Amounts uses={together(small)} longest={longest} />
            </li>
          )}
        </ul>
      )}
      {agents.length === 0 ? null : (
        <Group name={t('resources.elsewhere')}>
          {agents.slice(0, NAMED_AT_MOST).map(({ key, agent, uses }) => <PlainRow key={key} testId="monitor-programs-elsewhere" name={agent.folder.join('/') || t('resources.unnamedFolder')} kind={t(`tool.${agent.tool}`)} uses={uses} longest={longest} />)}
          {agentsMore.length === 0 ? null : <PlainRow name={t('resources.rest', { count: agentsMore.length })} uses={together(agentsMore)} longest={longest} />}
        </Group>
      )}
      {programs === null ? null : (
        <Group name={t('resources.programs')}>
          {named.map(({ key, program, uses }) => <PlainRow key={key} name={nameOf(program)} uses={uses} longest={longest} />)}
          {othersCount === 0 ? null : <PlainRow name={t('resources.otherPrograms', { count: othersCount })} uses={othersUse} longest={longest} />}
        </Group>
      )}
      <Group name={t('resources.system')}>
        <PlainRow testId="monitor-programs-system" name={t(programs === null ? 'resources.system' : 'resources.macos')} uses={system} longest={longest} />
      </Group>
    </section>
  );
}
