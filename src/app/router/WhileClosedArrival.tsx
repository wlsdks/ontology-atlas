import { useNavigate } from '@tanstack/react-router';
import { useEffect, useEffectEvent } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { pressedSession } from '@/shared/lib/navigation/session-arrival';
import { hasUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { askWhileClosed, leadsTo } from '@/shared/lib/started-work/while-closed';
import { isTauri } from '@tauri-apps/api/core';

/** As Atlas opens again, brings the person to what their agents did without it, where there is something to tell. */
export function WhileClosedArrival() {
  const { restoreAttempted } = useLocalVault('restoreAttempted');
  const navigate = useNavigate({ from: '/$locale' });
  const arrive = useEffectEvent(async () => {
    const whileClosed = await askWhileClosed();
    if (whileClosed === null) return;
    // What runs is known to the question at a quit only once Work was loaded.
    const { lookAtTasks } = await import('@/views/work-status');
    void lookAtTasks();
    if (pressedSession.read() !== null || hasUnsavedText()) return;
    const shown = leadsTo();
    if (shown) await navigate({ to: '/$locale/work-status/', search: shown.is === 'page' ? { view: 'while-closed' } : { task: shown.task } });
  });
  useEffect(() => {
    if (restoreAttempted && isTauri()) void arrive();
  }, [restoreAttempted]);
  return null;
}
