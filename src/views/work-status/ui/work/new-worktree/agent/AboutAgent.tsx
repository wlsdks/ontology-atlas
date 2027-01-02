import { useEffect, useRef, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { AgentOfATask } from '@/shared/contract/new-tasks';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';
import { FOCUS_CLASS } from '../../work-classes';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import type { AgentInstall } from '../../../../model/work/agent-installs';
import { whyNotStarted } from '../../../../model/work/agents-not-started';
import { AgentsLink } from '../../AgentsLink';
import { BackButton } from './FindAgent';

/** One agent over what stands between it and a task. */
function About({ mark, name, state, onBack, children }: { mark: ReactNode; name: string; state: string; onBack: () => void; children: ReactNode }) {
  const t = useTranslations('workStatus.otherAgents');
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => head.current?.querySelector('button')?.focus({ preventScroll: true }), []);
  return (
    <div data-testid="new-worktree-about-agent">
      <div ref={head} className="-mt-1 flex h-10 items-center gap-2.5 pr-2.5">
        <BackButton label={t('back')} onBack={onBack} />
        <span className="-ml-1.5 flex flex-none">{mark}</span>
        <span className="min-w-0 flex-1 truncate text-body font-[var(--font-weight-emphasis)] leading-body text-[color:var(--color-text-primary)]">{name}</span>
        <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{state}</span>
      </div>
      <div className="grid gap-3 break-keep pb-3 pl-9 pr-2.5 pt-1 text-body leading-body text-[color:var(--color-text-secondary)]">{children}</div>
    </div>
  );
}

function OutsideLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="rounded-chip text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]">
      <span aria-hidden data-external-link-marker>↗ </span>
      {children}
    </a>
  );
}

/** One that can take a task and is not on this computer. */
export function NotHereYet({ agent, mark, install, canInstall, onInstall, onBack }: { agent: AgentOfATask; mark: ReactNode; install: AgentInstall | null; /** The terminal it is installed in stands under the form. */ canInstall: boolean; onInstall: () => void; onBack: () => void }) {
  const t = useTranslations('workStatus.otherAgents');
  const copying = useCopyFeedback();
  const isRunning = install?.is === 'runs' || install?.is === 'opens';
  const copyWords = t(copying.state === 'copied' ? 'copied' : copying.state === 'failed' ? 'notCopied' : 'copyCommand');
  return (
    <About mark={mark} name={agent.name} state={t('notHere')} onBack={onBack}>
      {isRunning ? <p>{t('installRunsHere')}</p> : install?.is === 'cameToNothing' ? <p role="alert">{t('installCameToNothing', { agent: agent.name })}</p> : (
        <>
          <p className="text-[color:var(--color-text-primary)]">{t(agent.tellsByItself ? 'tells' : 'looks')}</p>
          <p>{t(canInstall ? 'installHere' : 'installElsewhere')}</p>
        </>
      )}
      <div className="flex items-center gap-2 rounded-card bg-[color:var(--color-overlay-recessed)] py-1.5 pl-3 pr-1.5">
        <code data-testid="new-worktree-install-line" className="min-w-0 flex-1 select-text font-mono text-label leading-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{agent.install}</code>
        <button type="button" aria-label={copyWords} title={copyWords} onClick={() => void copying.copy(agent.install)} className={cn('grid size-7 flex-none place-items-center rounded-chip text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
          {copying.state === 'copied' ? <Check aria-hidden size={ICON_SIZE.md} /> : <Copy aria-hidden size={ICON_SIZE.md} />}
        </button>
        <span role="status" className="sr-only">{copying.state === 'idle' ? '' : copyWords}</span>
      </div>
      <div className="flex items-center gap-4 pt-1">
        {isRunning ? (
          <span role="status" className="flex h-8 items-center gap-2 text-[color:var(--color-text-primary)]"><StateGlyph glyph="works" />{t('installing')}</span>
        ) : canInstall ? <Button size="sm" variant="primary" data-testid="new-worktree-install" onClick={onInstall}>{t(install === null ? 'install' : 'installAgain')}</Button> : null}
        {isRunning ? null : <OutsideLink href={agent.installPage}>{t('guide')}</OutsideLink>}
      </div>
    </About>
  );
}

/** One that can take a task, is not on this computer and is set up on Agents. */
export function SetUpOnAgents({ name, runtime, mark, onBack }: { name: string; runtime: string; mark: ReactNode; onBack: () => void }) {
  const t = useTranslations('workStatus.otherAgents');
  const ofStart = useTranslations('workStatus.startWork');
  return (
    <About mark={mark} name={name} state={t('notHere')} onBack={onBack}>
      <p className="text-[color:var(--color-text-primary)]">{t('tells')}</p>
      <p>{ofStart('agentMissing', { program: name })}</p>
      <div className="flex items-center pt-1"><AgentsLink door="setUp" runtime={runtime} /></div>
    </About>
  );
}

/** One that Atlas starts for nobody, why, and the way to it that is left. */
export function InTerminalAlone({ id, name, mark, onTerminal, onBack }: { id: string; name: string; mark: ReactNode; onTerminal: () => void; onBack: () => void }) {
  const t = useTranslations('workStatus.otherAgents');
  const { why, terms } = whyNotStarted(id);
  return (
    <About mark={mark} name={name} state={t('terminalAlone')} onBack={onBack}>
      <p>{t(`why.${why}`)} {t('byHand')}</p>
      <div className="flex items-center gap-4 pt-1">
        <Button size="sm" variant="primary" data-testid="new-worktree-terminal-instead" onClick={onTerminal}>{t('openTerminal')}</Button>
        {terms === null ? null : <OutsideLink href={terms}>{t('terms')}</OutsideLink>}
      </div>
    </About>
  );
}
