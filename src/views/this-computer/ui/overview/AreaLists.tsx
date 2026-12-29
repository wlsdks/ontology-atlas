import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { LoadGroup } from '@/shared/lib/work-status/tauri-work-status';
import { DiskBlock, type DiskRun, gigabytes, type Monitor, type MonitorSession, PortList, SessionTile, StepLine, useOpenFor } from '@/widgets/work-monitor';

import type { Areas } from '../../model/areas';

const COMMAND_ROOM = 48;
const ROW = 'flex min-h-8 items-center gap-2.5';
const FIGURE = 'w-11 flex-none text-right tabular-nums';

function Block({ name, count, hasFigures = false, children }: { name: string; count?: number; hasFigures?: boolean; children: ReactNode }) {
  const t = useTranslations('workStatus.resources');
  return (
    <section aria-label={name} className="mb-4">
      <div className={ROW}>
        <h3 className="flex-1 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}{count === undefined ? null : <span className="ml-2 font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}</h3>
        {hasFigures ? <span className="flex flex-none gap-2.5 text-label text-[color:var(--color-text-tertiary)]"><span className={FIGURE}>{t('cores')}</span><span className={FIGURE}>{t('gb')}</span></span> : null}
      </div>
      <ul>{children}</ul>
    </section>
  );
}

function Row({ children, cores, gb }: { children: ReactNode; cores: number | null; gb: number | null }) {
  return (
    <li className={ROW}>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
      <span className={FIGURE}>{cores === null ? '–' : cores.toFixed(1)}</span>
      <span className={FIGURE}>{gb === null ? '–' : gb.toFixed(1)}</span>
    </li>
  );
}

/** What the page says under the bars, in rows: the first drawing, apart from what it says (`areasOf`). */
export function AreaLists({ areas, monitor, disk, areNamesGone, isStale, offersStand, dim }: { areas: Areas; monitor: Monitor; disk: DiskRun; areNamesGone: boolean; isStale: boolean; offersStand: boolean; dim: boolean }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const openFor = useOpenFor();
  const { sessions, commands, elsewhere, programs, ports } = areas;
  const kindName = (group: LoadGroup, tool: MonitorSession['agent']['tool']) => {
    const what = group.tool === 'agent' ? t(`tool.${tool}`) : t(`load.tool.${group.tool}`);
    return group.count > 1 ? `${what} ${t('resources.count', { count: group.count })}` : what;
  };
  return (
    <div data-testid="computer-areas" className="grid grid-cols-[minmax(0,34fr)_minmax(0,28fr)_minmax(0,38fr)] gap-x-16 border-t border-[color:var(--color-divider)] px-8 pt-2 text-body leading-body text-[color:var(--color-text-secondary)]">
      <div className={dim ? 'min-w-0 opacity-55' : 'min-w-0'}>
        {sessions.length === 0 ? null : (
          <Block name={own('sessions')} hasFigures>
            {sessions.map(({ session, load, kinds }) => (
              <Row key={session.key} cores={load?.cpuCores ?? null} gb={load && gigabytes(load.memoryBytes)}>
                <SessionTile number={session.number} hue={session.hue} />
                <span className="truncate text-[color:var(--color-text-primary)]" title={session.name}>{session.name}</span>
                <span className="truncate text-label text-[color:var(--color-text-tertiary)]">{kinds.map((kind) => kindName(kind, session.agent.tool)).join(', ')}</span>
              </Row>
            ))}
          </Block>
        )}
        {commands.length === 0 ? null : (
          <Block name={own('commands')} count={commands.length}>
            {commands.map(({ key, session, kind, step }) => (
              <li key={key} data-testid="computer-command" className={ROW}>
                <SessionTile number={session.number} hue={session.hue} />
                {kind ? <span className="flex-none text-[color:var(--color-text-primary)]">{own(`kind.${kind}`)}</span> : null}
                <span className="min-w-0 flex-1"><StepLine step={step} room={COMMAND_ROOM} ink="secondary" /></span>
                <span className="flex-none tabular-nums">{openFor(step.startedAtMs, monitor.nowMs)}</span>
              </li>
            ))}
          </Block>
        )}
        {areNamesGone || (elsewhere.busy.length === 0 && elsewhere.resting === 0) ? null : (
          <Block name={own('elsewhere')} hasFigures>
            {elsewhere.busy.map(({ tool, folder, load, kinds }, index) => (
              <Row key={index} cores={load.cpuCores} gb={gigabytes(load.memoryBytes)}>
                <span className="flex-none text-[color:var(--color-text-primary)]">{folder.length > 0 ? folder.join('/') : t('resources.unnamedFolder')}</span>
                <span className="truncate text-label text-[color:var(--color-text-tertiary)]">{kinds.length === 0 ? t(`tool.${tool}`) : kinds.map((kind) => kindName(kind, tool)).join(', ')}</span>
              </Row>
            ))}
            {elsewhere.resting === 0 ? null : <Row cores={0} gb={0}>{t('resources.rest', { count: elsewhere.resting })}</Row>}
          </Block>
        )}
      </div>
      <div className={dim ? 'min-w-0 opacity-55' : 'min-w-0'}>
        <Block name={t(sessions.length === 0 ? 'resources.programs' : 'resources.outsidePrograms')} hasFigures>
          {areNamesGone ? null : programs.named?.map(({ name, cores, gb }) => <Row key={name} cores={cores} gb={gb}><span className="truncate text-[color:var(--color-text-primary)]" title={name}>{name}</span></Row>)}
          {programs.more && !areNamesGone ? <Row cores={programs.more.cores} gb={programs.more.gb}>{t('resources.rest', { count: programs.more.count })}</Row> : null}
          {programs.system && !areNamesGone ? <Row cores={programs.system.cores} gb={programs.system.gb}>{t('resources.system')}</Row> : null}
        </Block>
      </div>
      <div className="min-w-0 pb-4">
        <PortList root={monitor.root} lines={areNamesGone ? null : ports} begunAfterMs={monitor.load.begunAfterMs} notRead={areNamesGone ? t('computer.verdict.first') : t('bar.unread', { what: t('resources.ports') })} selected={null} offersStand={offersStand && !isStale} dim={dim} nowMs={monitor.nowMs} />
        <div className="mt-4 border-t border-[color:var(--color-divider)] pt-3 empty:hidden">
          {areas.disk ? <p data-testid="computer-disk" className="tabular-nums"><b className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('resources.disk')}</b> {t('resources.left', { left: `${areas.disk.freeGb} ${t('resources.gb')}` })} / {areas.disk.totalGb} {t('resources.gb')}</p> : null}
          <DiskBlock monitor={monitor} run={disk} />
        </div>
      </div>
    </div>
  );
}
