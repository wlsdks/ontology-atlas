import { lazy } from 'react';

import type { SessionTalk } from '@/features/acp-session';
import { Button } from '@/shared/ui';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

import type { ChatT } from '../chat-panel-props';

const PanelTerminal = lazy(() => import('./PanelTerminal'));

export const LINE_KEY = { first: 'first', asks: 'asks', unread: 'unread', untold: 'untold', 'no-more': 'noMore', typed: 'typed' } as const;

/** Stands over the conversation while only Claude Code's own terminal can go on, with one line that says why. */
export function TalkTerminal({ t, terminal, needs, isTurnedTo, onBack }: { t: ChatT; terminal: string; needs: SessionTalk['needs']; isTurnedTo: boolean; onBack: () => void }) {
  return (
    <div data-testid="acp-chat-terminal" data-needs={needs ?? undefined} className="absolute inset-0 z-20 flex flex-col gap-2 bg-[color:var(--color-panel)]">
      <div className="flex shrink-0 items-center gap-2">
        <p role="status" className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t(`talk.terminal.${needs === null ? 'opened' : LINE_KEY[needs]}`)}</p>
        <Button size="xs" variant="outline" data-testid="acp-chat-terminal-back" className="flex-none" onClick={onBack}>{t('talk.terminal.back')}</Button>
      </div>
      <div className="isolate flex min-h-0 flex-1 flex-col overflow-hidden rounded-card">
        <SilentSuspense>
          <PanelTerminal key={terminal} id={terminal} isTurnedTo={isTurnedTo} name={t('talk.terminal.label')} onLeave={onBack} />
        </SilentSuspense>
      </div>
    </div>
  );
}
