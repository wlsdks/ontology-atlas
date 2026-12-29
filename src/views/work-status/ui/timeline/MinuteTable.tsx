import { useTranslations } from 'use-intl';

import type { MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';
import { StepLine } from '@/shared/ui/step-line/step-line';
import type { MinuteRow } from './timeline-minutes';
import { clockMinute, figure } from './timeline-words';

const HEAD_CLASS = 'pb-1.5 text-label font-normal text-[color:var(--color-text-tertiary)]';

/** The plot's own values as text, one row a minute, newest first. */
export function MinuteTable({ rows, single, usesRead, startedAtMs, commandRoom, label }: { rows: readonly MinuteRow[]; single: MonitorSession | null; usesRead: boolean; startedAtMs: number | null; commandRoom: number; label: string }) {
  const t = useTranslations('workStatus');
  return (
    <div className="scrollbar-subtle absolute inset-x-5 bottom-0 top-16 overflow-y-auto pb-3">
      <table aria-label={label} data-testid="timeline-table" className="w-full table-fixed border-collapse text-body leading-body tabular-nums">
        <colgroup><col className="w-16" /><col className="w-16" /><col className="w-18" /><col className="w-23" /><col /></colgroup>
        <thead>
          <tr>
            <th scope="col" className={`${HEAD_CLASS} text-left`}>{t('timeline.time')}</th>
            <th scope="col" className={`${HEAD_CLASS} text-right`}>{t('resources.cores')}</th>
            <th scope="col" className={`${HEAD_CLASS} text-right`}>{t('resources.gb')}</th>
            <th scope="col" className={`${HEAD_CLASS} text-right`}>{t('timeline.toolsColumn')}</th>
            <th scope="col" className={`${HEAD_CLASS} pl-7.5 text-left`}>{t('timeline.command')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ atMs, load, why, toolUses, command }) => (
            <tr key={atMs} className="h-8 border-t border-[color:var(--color-divider)] text-[color:var(--color-text-secondary)]">
              <td>{clockMinute(atMs)}</td>
              {load ? (
                <>
                  <td className="text-right font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{figure(load.cores)}</td>
                  <td className="text-right text-[color:var(--color-text-primary)]">{figure(load.gb)}</td>
                </>
              ) : (
                <td colSpan={2} className="whitespace-nowrap text-right text-label text-[color:var(--color-text-tertiary)]">
                  {why === 'before' && startedAtMs !== null ? t('timeline.recordedFrom', { time: clockMinute(startedAtMs) }) : why === 'closed' ? <span className="block truncate" title={t('computer.gap')}>{t('computer.gap')}</span> : '–'}
                </td>
              )}
              <td className="text-right">{usesRead ? t('timeline.uses', { count: toolUses }) : '–'}</td>
              <td className="pl-7.5">
                {command ? (
                  <span className="flex items-center gap-2">
                    {single ? null : <SessionTile number={command.session.number} hue={command.session.hue} size={16} />}
                    <span className="min-w-0 flex-1"><StepLine step={command.step} room={commandRoom} ink="secondary" /></span>
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
