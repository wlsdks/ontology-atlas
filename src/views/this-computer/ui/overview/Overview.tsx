import { useEffect, useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { Button } from '@/shared/ui';
import { CleanupSeat, diskNow, forgetPorts, leaveQuestion, useDiskRun, useLastSamples, type Monitor } from '@/widgets/work-monitor';

import { areasOf } from '../../model/areas';
import { AreaLists } from './AreaLists';
import { LoadBar } from './LoadBar';

/** What this computer does now, on one page: who uses the CPU and the memory, and under them the programs, the ports and the disk. */
export function Overview({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const { load, root } = monitor;
  const { latest, withCores, isStale, offersStand } = useLastSamples(monitor);
  const disk = useDiskRun(root, monitor.visible);
  useEffect(() => () => {
    leaveQuestion();
    forgetPorts();
  }, []);
  const sessions = useMemo(() => monitor.sessions.filter((session) => session.endedAtMs === null), [monitor.sessions]);
  const offered = diskNow(disk);
  const areas = useMemo(() => latest && areasOf(latest, sessions, offered), [latest, sessions, offered]);

  if (load.status === 'off') {
    return (
      <div data-testid="computer-off" className="px-8 pt-5 text-body leading-body">
        <p className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('load.off')}</p>
        <p className="mt-1.5 text-[color:var(--color-text-secondary)]">{t('reads.load.caption')}</p>
        <Button size="md" variant="primary" className="mt-4" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    );
  }
  if (!latest?.mac || !areas) return <p data-testid="computer-unread" className="px-8 pt-5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t(load.status === 'pending' ? 'computer.verdict.first' : 'tower.failed')}</p>;
  const hasFailed = load.status === 'failed' || isStale;
  const dim = hasFailed || load.namesGone;
  return (
    <div data-testid="computer-overview" className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto">
      <div className="relative px-8 pt-5">
        {hasFailed ? <p className="absolute right-8 top-5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('tower.failed')}</p> : null}
        <LoadBar measure="cores" sample={latest.mac.cpuCores === null ? (withCores ?? latest) : latest} sessions={sessions} dim={dim} />
        <LoadBar measure="gb" sample={latest} sessions={sessions} dim={dim} />
      </div>
      <AreaLists areas={areas} monitor={monitor} disk={disk} areNamesGone={load.namesGone} isStale={isStale} offersStand={offersStand} dim={dim} />
      <CleanupSeat />
    </div>
  );
}
