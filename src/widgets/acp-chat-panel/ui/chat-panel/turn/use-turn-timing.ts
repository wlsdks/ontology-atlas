import { useEffect, useState } from 'react';

import { turnLiveness } from '@/features/acp-session';
import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';

import type { ChatT, SessionState } from '../chat-panel-props';

/**
 * The running turn's elapsed time, and `took`: the last figure it showed for a turn that finished
 * here, kept until the next turn. `finished` is false for a turn an error or a dead session ended.
 */
export function useTurnClock({ clockPhase, turnStartedAt, turnId, finished, t }: {
  clockPhase: 'awaiting' | 'thinking' | null;
  /** Where the session knows it; otherwise the turn begins as the phase does. */
  turnStartedAt: number | null;
  turnId: string | null;
  finished: boolean;
  t: ChatT;
}) {
  const [took, setTook] = useState<{ turnId: string; elapsedMs: number } | null>(null);
  const [turnClock, setTurnClock] = useState<{ startedAt: number; nowMs: number } | null>(null);
  // A turn that ends drops its clock in the render that ends it, so the next one starts from zero.
  if (!clockPhase && turnClock) {
    setTurnClock(null);
    setTook(finished && turnId !== null ? { turnId, elapsedMs: turnClock.nowMs - turnClock.startedAt } : null);
  }
  useEffect(() => {
    if (!clockPhase) return;
    const startedAt = turnStartedAt ?? Date.now();
    const tick = () => setTurnClock((current) => ({ startedAt: current?.startedAt ?? startedAt, nowMs: Date.now() }));
    // The wall clock is the outside system here: its first reading is taken as the phase begins.
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [clockPhase, turnStartedAt]);
  const elapsedLabel = (elapsedMs: number) => {
    const { hours, minutes, seconds } = elapsedParts(elapsedMs);
    if (hours > 0) return t('elapsedHours', { hours, minutes });
    if (minutes > 0) return t('elapsedMinutes', { minutes, seconds });
    return t('elapsedSeconds', { seconds });
  };
  const turnElapsedLabel = clockPhase && turnClock ? elapsedLabel(turnClock.nowMs - turnClock.startedAt) : null;
  const turnTookLabel = took !== null && took.turnId === turnId ? elapsedLabel(took.elapsedMs) : null;
  return { turnElapsedLabel, turnTookLabel, turnNowMs: clockPhase && turnClock ? turnClock.nowMs : null };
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
