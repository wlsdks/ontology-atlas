import { lazy } from 'react';

import type { SessionTalk } from '@/features/agent-talk';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { Button } from '@/shared/ui';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

import type { ChatT } from '../chat-panel-props';
import { useProgramOfPanel } from './program-context';

const PanelTerminal = lazy(() => import('./PanelTerminal'));

const LINE_KEY = {
  'trusts-the-folder': 'trusts', 'lets-hooks-run': 'letsHooksRun', another: 'another', unheard: 'unheard',
  asks: 'asks', unread: 'unread', untold: 'untold', 'no-more': 'noMore', typed: 'typed',
} as const;
/** Codex has "Yes" selected where Claude Code has "No", and runs no hook of Atlas's before the person trusts them. */
const CODEX_LINE_KEY = { ...LINE_KEY, 'trusts-the-folder': 'trustsCodex', untold: 'untoldCodex' } as const;

export const lineKeyOf = (needs: NonNullable<SessionTalk['needs']>, program: TalkProgramId) => (program === 'codex' ? CODEX_LINE_KEY : LINE_KEY)[needs];

/** Stands over the conversation while only the program's own terminal can go on, with one line that says why. */
export function TalkTerminal({ t, terminal, needs, isCommand, isTurnedTo, onBack }: { t: ChatT; terminal: string; needs: SessionTalk['needs']; isCommand: boolean; isTurnedTo: boolean; onBack: () => void }) {
  const { program, name } = useProgramOfPanel();
  const line = needs !== null ? lineKeyOf(needs, program) : isCommand ? 'command' : 'opened';
  return (
    <div data-testid="talk-terminal" data-needs={needs ?? undefined} className="absolute inset-0 z-20 flex flex-col gap-2 bg-[color:var(--color-panel)]">
      <div className="flex shrink-0 items-center gap-2">
        <p role="status" className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t(`talk.terminal.${line}`, { program: name })}</p>
        <Button size="xs" variant="outline" data-testid="talk-terminal-back" className="flex-none" onClick={onBack}>{t('talk.terminal.back')}</Button>
      </div>
      <div className="isolate flex min-h-0 flex-1 flex-col overflow-hidden rounded-card">
        <SilentSuspense>
          <PanelTerminal key={terminal} id={terminal} isTurnedTo={isTurnedTo} name={t('talk.terminal.label', { program: name })} onLeave={onBack} />
        </SilentSuspense>
      </div>
    </div>
  );
}
