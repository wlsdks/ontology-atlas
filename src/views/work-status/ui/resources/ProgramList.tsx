import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { AgentElsewhere, LoadGroup, LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';
import { PLACE_CARD_CLASS } from '../work/work-classes';
import { elsewhereRowsOf, outsideRowsOf, programKindsOf, sessionProgramsOf, type Held, type SessionPrograms } from './program-rows';
import { gigabytes, RESOURCE_FORM, STACKED_PROGRAMS, type ResourceForm, type ResourceSize } from './resource-form';
import { runningCommandOf } from './running-command';

const DENSE_OVER = 5;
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

/** The kinds of program an agent runs, the largest by name; `rest` counts the others. */
function useKindWords() {
  const t = useTranslations('workStatus');
  return (groups: readonly LoadGroup[], agentTool: MonitorSession['agent']['tool'], namedAtMost: number) => {
    const kinds = programKindsOf(groups, namedAtMost);
    const named = kinds.named.map(({ tool, count }) => {
      const what = tool === 'agent' ? t(`tool.${agentTool}`) : t(`load.tool.${tool}`);
      return count > 1 ? `${what} ${t('resources.count', { count })}` : what;
    });
    const rest = kinds.others === 0 || namedAtMost === 1 ? null : kinds.allSmall ? t('resources.small', { count: kinds.others }) : t('resources.rest', { count: kinds.others });
    return { named, rest };
  };
}

function SessionRow({ row: { session, load }, form, height, wide, areCoresPending, selected, onSelect }: { row: SessionPrograms; form: ResourceForm; height: number; wide: boolean; areCoresPending: boolean; selected: boolean; onSelect: () => void }) {
  const { named, rest: others } = useKindWords()(load?.groups ?? [], session.agent.tool, form.kinds);
  const command = wide ? runningCommandOf(session) : null;
  return (
    <li>
      <button type="button" data-testid="monitor-programs-row" data-session={session.key} data-marked={selected || undefined} aria-pressed={selected} onClick={onSelect}
        className={cn('-mx-2.5 flex w-[calc(100%+20px)] items-center rounded-card px-2.5 text-left outline-hidden transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', selected && 'bg-[color:var(--color-elevated)]')}
        style={{ height }}>
        <span className="flex flex-none items-center gap-2 pr-1.5" style={{ width: form.name }}>
          <SessionTile number={session.number} hue={session.hue} />
          <span className="min-w-0 truncate text-[color:var(--color-text-primary)]" title={session.name}>{session.name}</span>
        </span>
        <Figures held={load ? { cores: load.cpuCores, gb: gigabytes(load.memoryBytes) } : { cores: null, gb: null }} areCoresPending={areCoresPending} />
        <span className="ml-5.5 min-w-0 flex-1 text-[color:var(--color-text-secondary)]">
          {command ? <code className="block truncate font-mono [font-variant-ligatures:none] text-[color:var(--color-text-primary)]" title={command}>{command}</code> : null}
          <span className={cn('block truncate', command && 'text-label leading-label')} title={[...named, ...(others ? [others] : [])].join(', ')}>
            {named.join(', ')}
            {others ? <span className="text-[color:var(--color-text-tertiary)]">{named.length > 0 ? ', ' : ''}{others}</span> : null}
          </span>
        </span>
      </button>
    </li>
  );
}

/** An agent in another folder: its folder, what it holds and what it runs. No press: its session is not on this page. */
function ElsewhereRow({ agent: { tool, folder, load }, form, areCoresPending }: { agent: AgentElsewhere; form: ResourceForm; areCoresPending: boolean }) {
  const t = useTranslations('workStatus');
  const { named, rest } = useKindWords()(load.groups.filter(group => group.tool !== 'agent'), tool, form.kinds);
  const toolName = t(`tool.${tool}`);
  const name = folder.length > 0 ? folder.join('/') : t('resources.unnamedFolder');
  const programs = [toolName, ...named, ...(rest ? [rest] : [])].join(', ');
  return (
    <li data-testid="monitor-programs-elsewhere" className="flex items-center" style={{ height: form.outsideRow }}>
      <span className="flex-none truncate pl-6.5 pr-1.5 text-[color:var(--color-text-primary)]" style={{ width: form.name }} title={name}>{name}</span>
      <Figures held={{ cores: load.cpuCores, gb: gigabytes(load.memoryBytes) }} areCoresPending={areCoresPending} />
      <span className="ml-5.5 min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]" title={programs}>{programs}</span>
    </li>
  );
}

function PlainRow({ height, name, held, areCoresPending }: { height: number; name: ReactNode; held: Held; areCoresPending: boolean }) {
  return <li className="flex items-center" style={{ height }}>{name}<Figures held={held} areCoresPending={areCoresPending} /></li>;
}

/** Who holds what: a row a session, then the largest programs outside sessions and what is left of the computer, the larger of the two first. */
export function ProgramList({ sample, sessions, size, isStacked, selected, areCoresPending, namesGone, dim, onSelect }: {
  sample: LoadRead;
  sessions: readonly MonitorSession[];
  size: ResourceSize;
  /** The ports stand below and not beside. */
  isStacked: boolean;
  selected: MonitorSession | null;
  /** No sample has cores yet: they are a difference between two readings. */
  areCoresPending: boolean;
  /** The page was hidden too long to keep a program's name. */
  namesGone: boolean;
  dim: boolean;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('workStatus');
  const form = isStacked ? STACKED_PROGRAMS : RESOURCE_FORM[size];
  const { rows, small } = sessionProgramsOf(sample, sessions);
  const elsewhere = elsewhereRowsOf(sample, form.outsidePrograms);
  const outside = outsideRowsOf(sample, sessions, form.outsidePrograms);
  const height = sessions.length > DENSE_OVER ? form.denseSessionRow : form.sessionRow;
  const nameOf = (name: string, ink: string) => <span className={cn('flex-none truncate pl-6.5 pr-1.5', ink)} style={{ width: form.name }} title={name}>{name}</span>;
  const system = outside.system && !namesGone ? <PlainRow height={form.outsideRow} name={nameOf(t('resources.system'), outside.isSystemLargest ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')} held={outside.system} areCoresPending={areCoresPending} /> : null;
  return (
    <section data-testid="monitor-programs" aria-label={t('resources.programs')} className={cn(PLACE_CARD_CLASS, 'min-w-0 flex-1 px-4 pb-3 pt-3.5 text-body leading-body', dim && 'opacity-55')}>
      <div className="mb-3 flex h-5.5 items-baseline">
        <h2 className="flex-none text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" style={{ width: form.name }}>{t('resources.programs')}</h2>
        <span className={cn(FIGURE_CLASS, 'text-label leading-label text-[color:var(--color-text-tertiary)]')}>{t('resources.cores')}</span>
        <span className={cn(FIGURE_CLASS, 'ml-2 text-label leading-label text-[color:var(--color-text-tertiary)]')}>{t('resources.gb')}</span>
      </div>
      <ul>
        {rows.map(row => <SessionRow key={row.session.key} row={row} form={form} height={height} wide={size === 'w'} areCoresPending={areCoresPending} selected={row.session.key === selected?.key} onSelect={() => onSelect(row.session.key)} />)}
        {small.length > 0 ? (
          <li data-testid="monitor-programs-small" className="flex items-center" style={{ height }}>
            <span className="flex flex-none flex-wrap gap-1" style={{ width: form.name }}>{small.map(({ key, number, hue }) => <SessionTile key={key} number={number} hue={hue} />)}</span>
            <span className="w-30 flex-none text-right tabular-nums text-[color:var(--color-text-tertiary)]">{t('resources.under', { value: '0.1' })}</span>
            <span className="ml-5.5 min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{small.map(({ name }) => name).join(', ')}</span>
          </li>
        ) : null}
      </ul>
      {sessions.length > 0 ? <hr className={cn('border-0 border-t border-[color:var(--color-divider)]', size === 's' ? 'my-1' : 'my-1.75')} /> : null}
      {elsewhere.named.length > 0 && !namesGone ? (
        <>
          <h3 className={cn('flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]', size === 's' ? 'h-6' : 'h-7')}>
            <i aria-hidden className="size-4.5 flex-none rounded-chip bg-[color:var(--work-unheld)]" />
            {t('resources.elsewhere')}
          </h3>
          <ul aria-label={t('resources.elsewhere')}>
            {elsewhere.named.map((agent, index) => <ElsewhereRow key={index} agent={agent} form={form} areCoresPending={areCoresPending} />)}
            {elsewhere.more ? <PlainRow height={form.outsideRow} name={nameOf(t('resources.rest', { count: elsewhere.more.count }), 'text-[color:var(--color-text-secondary)]')} held={elsewhere.more} areCoresPending={areCoresPending} /> : null}
          </ul>
          <hr className={cn('border-0 border-t border-[color:var(--color-divider)]', size === 's' ? 'my-1' : 'my-1.75')} />
        </>
      ) : null}
      <div className={cn('flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]', size === 's' ? 'h-6' : 'h-7')}>
        <i aria-hidden className="size-4.5 flex-none rounded-chip bg-[color:var(--work-unheld)]" />
        {t('resources.outsidePrograms')}
        {outside.named === null || namesGone ? <span className="ml-2">{t(namesGone ? 'computer.verdict.first' : 'computer.verdict.unread')}</span> : null}
      </div>
      <ul>
        {outside.isSystemLargest ? system : null}
        {namesGone ? null : outside.named?.map(({ name, ...held }) => <PlainRow key={name} height={form.outsideRow} name={nameOf(name, 'text-[color:var(--color-text-secondary)]')} held={held} areCoresPending={areCoresPending} />)}
        {outside.more && !namesGone ? <PlainRow height={form.outsideRow} name={nameOf(t('resources.rest', { count: outside.more.count }), 'text-[color:var(--color-text-secondary)]')} held={outside.more} areCoresPending={areCoresPending} /> : null}
        {outside.isSystemLargest ? null : system}
      </ul>
    </section>
  );
}
