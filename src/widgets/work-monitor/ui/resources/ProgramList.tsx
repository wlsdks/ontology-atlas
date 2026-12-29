import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { AgentElsewhere, LoadGroup, LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';
import { elsewhereRowsOf, outsideRowsOf, programKindsOf, sessionProgramsOf, type Held, type SessionPrograms } from './program-rows';
import { gigabytes } from './units';
import { useProgramName } from './use-program-name';

/** Programs named outside sessions, and agents named in other folders. */
const NAMED_AT_MOST = 5;
const NAME_CLASS = 'w-44 flex-none';
const ROW_CLASS = 'flex h-7 items-center';
const RULE_CLASS = 'my-1.5 border-0 border-t border-[color:var(--color-divider)]';
const FIGURE_CLASS = 'flex-none w-14 text-right tabular-nums';

function Figure({ value, unit, isFirstRead = false, className }: { value: number | null; unit: string; isFirstRead?: boolean; className?: string }) {
  const t = useTranslations('workStatus');
  if (value === null) return <span className={cn(FIGURE_CLASS, 'text-label leading-body text-[color:var(--color-text-tertiary)]', className)}>{t(isFirstRead ? 'computer.verdict.first' : 'computer.verdict.unread')}</span>;
  return (
    <span className={cn(FIGURE_CLASS, value < 0.05 ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]', value >= 1 && 'font-[var(--font-weight-emphasis)]', className)}>
      {value.toFixed(1)}
      <span className="sr-only"> {unit}</span>
    </span>
  );
}

function Figures({ held, areCoresPending }: { held: { cores: number | null; gb: number | null }; areCoresPending: boolean }) {
  const t = useTranslations('workStatus.resources');
  return (
    <>
      <Figure value={held.cores} unit={t('cores')} isFirstRead={areCoresPending} />
      <Figure value={held.gb} unit={t('gb')} className="ml-2" />
    </>
  );
}

/** The largest kind of program an agent runs, by name. */
function useKindWords() {
  const t = useTranslations('workStatus');
  return (groups: readonly LoadGroup[], agentTool: MonitorSession['agent']['tool']) => {
    const [largest] = programKindsOf(groups, 1);
    if (!largest) return '';
    const what = largest.tool === 'agent' ? t(`tool.${agentTool}`) : t(`load.tool.${largest.tool}`);
    return largest.count > 1 ? `${what} ${t('resources.count', { count: largest.count })}` : what;
  };
}

const Kinds = ({ words }: { words: string }) => <span className="ml-4 min-w-0 flex-1 truncate text-label leading-label text-[color:var(--color-text-tertiary)]" title={words}>{words}</span>;

function SessionRow({ row: { session, load }, areCoresPending, selected, onSelect }: { row: SessionPrograms; areCoresPending: boolean; selected: boolean; onSelect: () => void }) {
  const kind = useKindWords()(load?.groups ?? [], session.agent.tool);
  return (
    <li>
      <button type="button" data-testid="monitor-programs-row" data-session={session.key} data-marked={selected || undefined} aria-pressed={selected} onClick={onSelect}
        className={cn('-mx-2 flex h-8 w-[calc(100%+16px)] items-center rounded-card px-2 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', selected ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]')}>
        <span className={cn(NAME_CLASS, 'flex items-center gap-2 pr-1.5')}>
          <SessionTile number={session.number} hue={session.hue} />
          <span className="min-w-0 truncate text-[color:var(--color-text-primary)]" title={session.name}>{session.name}</span>
        </span>
        <Figures held={load ? { cores: load.cpuCores, gb: gigabytes(load.memoryBytes) } : { cores: null, gb: null }} areCoresPending={areCoresPending} />
        <Kinds words={kind} />
      </button>
    </li>
  );
}

/** An agent in another folder: its folder, what it holds and what it runs. No press: its session is not on this page. */
function ElsewhereRow({ agent: { tool, folder, load }, areCoresPending }: { agent: AgentElsewhere; areCoresPending: boolean }) {
  const t = useTranslations('workStatus');
  const kind = useKindWords()(load.groups.filter(group => group.tool !== 'agent'), tool);
  const name = folder.length > 0 ? folder.join('/') : t('resources.unnamedFolder');
  return (
    <li data-testid="monitor-programs-elsewhere" className={ROW_CLASS}>
      <Name words={name} ink="text-[color:var(--color-text-primary)]" />
      <Figures held={{ cores: load.cpuCores, gb: gigabytes(load.memoryBytes) }} areCoresPending={areCoresPending} />
      <Kinds words={[t(`tool.${tool}`), kind].filter(Boolean).join(', ')} />
    </li>
  );
}

const Name = ({ words, ink = 'text-[color:var(--color-text-secondary)]' }: { words: string; ink?: string }) => <span className={cn(NAME_CLASS, 'truncate pr-1.5', ink)} title={words}>{words}</span>;

function PlainRow({ name, held, areCoresPending }: { name: string; held: Held; areCoresPending: boolean }) {
  return <li className={ROW_CLASS}><Name words={name} /><Figures held={held} areCoresPending={areCoresPending} /></li>;
}

const GROUP_CLASS = 'flex h-7 items-center text-label leading-label text-[color:var(--color-text-tertiary)]';

/** Who holds what: a row a session, then the largest programs outside sessions and what is left of the computer, the larger of the two first. */
export function ProgramList({ sample, sessions, selected, areCoresPending, namesGone, dim, onSelect }: {
  sample: LoadRead;
  sessions: readonly MonitorSession[];
  selected: MonitorSession | null;
  /** No sample has cores yet: they are a difference between two readings. */
  areCoresPending: boolean;
  /** The page was hidden too long to keep a program's name. */
  namesGone: boolean;
  dim: boolean;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('workStatus');
  const nameOf = useProgramName();
  const { rows, small } = sessionProgramsOf(sample, sessions);
  const elsewhere = elsewhereRowsOf(sample, NAMED_AT_MOST);
  const outside = outsideRowsOf(sample, sessions, NAMED_AT_MOST);
  const system = outside.system && !namesGone ? <PlainRow name={t('resources.system')} held={outside.system} areCoresPending={areCoresPending} /> : null;
  return (
    <section data-testid="monitor-programs" aria-label={t('resources.programs')} className={cn('min-w-0 text-body leading-body', dim && 'opacity-55')}>
      <div className="mb-1 flex h-7 items-center">
        <h3 className={cn(NAME_CLASS, 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>{t('resources.programs')}</h3>
        <span className={cn(FIGURE_CLASS, 'text-label leading-label text-[color:var(--color-text-tertiary)]')}>{t('resources.cores')}</span>
        <span className={cn(FIGURE_CLASS, 'ml-2 text-label leading-label text-[color:var(--color-text-tertiary)]')}>{t('resources.gb')}</span>
      </div>
      <ul>
        {rows.map(row => <SessionRow key={row.session.key} row={row} areCoresPending={areCoresPending} selected={row.session.key === selected?.key} onSelect={() => onSelect(row.session.key)} />)}
        {small.length > 0 ? (
          <li data-testid="monitor-programs-small" className="flex min-h-8 items-center">
            <span className={cn(NAME_CLASS, 'flex flex-wrap gap-1')}>{small.map(({ key, number, hue }) => <SessionTile key={key} number={number} hue={hue} />)}</span>
            <span className="w-30 flex-none text-right tabular-nums text-[color:var(--color-text-tertiary)]">{t('resources.under', { value: '0.1' })}</span>
            <Kinds words={small.map(({ name }) => name).join(', ')} />
          </li>
        ) : null}
      </ul>
      {sessions.length > 0 ? <hr className={RULE_CLASS} /> : null}
      {elsewhere.named.length > 0 && !namesGone ? (
        <>
          <h4 className={GROUP_CLASS}>{t('resources.elsewhere')}</h4>
          <ul aria-label={t('resources.elsewhere')}>
            {elsewhere.named.map((agent, index) => <ElsewhereRow key={index} agent={agent} areCoresPending={areCoresPending} />)}
            {elsewhere.more ? <PlainRow name={t('resources.rest', { count: elsewhere.more.count })} held={elsewhere.more} areCoresPending={areCoresPending} /> : null}
          </ul>
          <hr className={RULE_CLASS} />
        </>
      ) : null}
      <h4 className={GROUP_CLASS}>
        {t('resources.outsidePrograms')}
        {outside.named === null || namesGone ? <span className="ml-2">{t(namesGone ? 'computer.verdict.first' : 'computer.verdict.unread')}</span> : null}
      </h4>
      <ul>
        {outside.isSystemLargest ? system : null}
        {namesGone ? null : outside.named?.map((program) => <PlainRow key={`${program.app}:${program.name}`} name={nameOf(program)} held={program} areCoresPending={areCoresPending} />)}
        {outside.more && !namesGone ? <PlainRow name={t('resources.rest', { count: outside.more.count })} held={outside.more} areCoresPending={areCoresPending} /> : null}
        {outside.isSystemLargest ? null : system}
      </ul>
    </section>
  );
}
