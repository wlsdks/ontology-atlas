import { useEffect, useState } from 'react';

import { turnLiveness } from '@/features/acp-session';
import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';

import type { ChatT, SessionState } from '../chat-panel-props';

export function useTurnClock({ clockPhase, t }: { clockPhase: 'awaiting' | 'thinking' | null; t: ChatT }) {
  const [turnClock, setTurnClock] = useState<{ startedAt: number; nowMs: number } | null>(null);
  // A turn that ends drops its clock in the render that ends it, so the next one starts from zero.
  if (!clockPhase && turnClock) setTurnClock(null);
  useEffect(() => {
    if (!clockPhase) return;
    const startedAt = Date.now();
    const tick = () => setTurnClock((current) => ({ startedAt: current?.startedAt ?? startedAt, nowMs: Date.now() }));
    // The wall clock is the outside system here: its first reading is taken as the phase begins.
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [clockPhase]);
  const turnElapsedLabel = (() => {
    if (!clockPhase || !turnClock) return null;
    const { hours, minutes, seconds } = elapsedParts(turnClock.nowMs - turnClock.startedAt);
    if (hours > 0) return t('elapsedHours', { hours, minutes });
    if (minutes > 0) return t('elapsedMinutes', { minutes, seconds });
    return t('elapsedSeconds', { seconds });
  })();
  return { turnElapsedLabel, turnNowMs: clockPhase && turnClock ? turnClock.nowMs : null };
}

export function useTurnSilence({
  busy,
  lastTurnUpdateAt,
  pending,
  status,
  limitMs,
}: {
  busy: boolean;
  lastTurnUpdateAt: SessionState['lastTurnUpdateAt'];
  pending: SessionState['pending'];
  status: SessionState['status'];
  /** Unset keeps `turnLiveness`'s own limit. */
  limitMs?: number;
}) {
  const [silence, setSilence] = useState<{ basis: number; minutes: number } | null>(null);
  useEffect(() => {
    if (!busy || lastTurnUpdateAt === null) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setSilence(
        turnLiveness(status, lastTurnUpdateAt, now, pending !== null, limitMs) === 'silent'
          ? {
              basis: lastTurnUpdateAt,
              minutes: Math.max(1, Math.floor((now - lastTurnUpdateAt) / 60_000)),
            }
          : null,
      );
    }, 5_000);
    return () => window.clearInterval(id);
  }, [busy, lastTurnUpdateAt, limitMs, pending, status]);
  const turnSilent = busy && silence !== null && silence.basis === lastTurnUpdateAt;
  const silentMinutes = silence?.minutes ?? 0;
  return { turnSilent, silentMinutes };
}
