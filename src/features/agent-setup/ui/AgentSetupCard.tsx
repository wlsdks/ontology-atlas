import { useEffect, useId, type ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { SetupPlan } from '../model/agent-setup';
import { useAgentSetup, type AgentSetupDeps, type SetupPhase } from '../model/use-agent-setup';
import { forgetSheetRequest, useSheetRequested } from '../model/sheet-request';
import { AgentSetupSheet } from './AgentSetupSheet';
import { InstallProgress, SetupErrorLine } from './setup-lines';

/**
 * Claude, set up from nothing: what is on this computer, the account it needs, and the one press
 * that moves it forward, written from the plan Rust built. With nothing missing it draws Open chat
 * where the screen gave it one to press, and nothing otherwise.
 */
export function AgentSetupCard({
  runtimeId,
  onReady,
  onFound,
  onOpenChat,
  opensOnRequest = false,
  signsInOnAgents = false,
  deps,
  className,
}: {
  runtimeId: string;
  onReady?: () => void;
  /** The card found the agent ready without a press that asked for a chat; the screen's own list may not know yet. */
  onFound?: () => void;
  onOpenChat?: () => void;
  /** A press on the map for this setup opens the sheet here. */
  opensOnRequest?: boolean;
  /** Beside a chat, where Claude will answer: the card ends in the way to Agents, where people sign in. */
  signsInOnAgents?: boolean;
  deps?: AgentSetupDeps;
  className?: string;
}) {
  const t = useTranslations('agentSetup');
  const setup = useAgentSetup(runtimeId, { onReady, onFound, deps });
  const titleId = useId();
  const { plan } = setup;
  /* An install that failed while nobody looked says so to whoever comes back. */
  const phase: SetupPhase = setup.phase.kind === 'offer' && plan?.lastFailure ? { kind: 'failed', error: plan.lastFailure } : setup.phase;
  const sheetRequested = useSheetRequested(runtimeId) && opensOnRequest;
  const { openSheet } = setup;
  useEffect(() => {
    if (!sheetRequested || phase.kind === 'checking') return;
    forgetSheetRequest();
    if (phase.kind === 'offer') openSheet();
  }, [sheetRequested, phase.kind, openSheet]);
  const underWay = phase.kind === 'checking' || phase.kind === 'installing' || phase.kind === 'waiting';
  if (phase.kind === 'ready' && !onOpenChat) return null;
  const title = phase.kind === 'installing' ? 'titleInstalling' : phase.kind === 'waiting' ? 'titleWaiting' : phase.kind === 'ready' ? 'titleReady' : signsInOnAgents ? 'title' : 'titleOnAgents';
  return (
    <section
      aria-labelledby={titleId}
      data-testid="agent-setup-card"
      data-setup-phase={phase.kind}
      className={cn(
        'grid min-w-0 content-start gap-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-4 shadow-[inset_0_1px_0_var(--color-overlay-3)]',
        className,
      )}
    >
      <header className="flex min-w-0 items-center gap-3">
        <VendorMark src="/acp-icons/claude-acp.svg" ink={null} />
        <h3 id={titleId} className="min-w-0 break-keep text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {t(`card.${title}`)}
        </h3>
      </header>
      {phase.kind === 'checking' ? (
        <p role="status" className="text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t('checking')}
        </p>
      ) : phase.kind === 'ready' ? (
        <div>
          <Button size="md" data-testid="agent-setup-open-chat" data-primary-action onClick={onOpenChat}>
            {t('card.openChat')}
          </Button>
        </div>
      ) : (
        <>
          {plan && !underWay ? <Facts plan={plan} pastChats={plan.facts.pastChats} /> : null}
          {phase.kind === 'waiting' ? <StatusLine>{t('signIn.waiting')}</StatusLine> : null}
          {phase.kind === 'installing' || phase.kind === 'waiting' ? null : (
            <p data-testid="agent-setup-account" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              {t('card.account')}
            </p>
          )}
          {signsInOnAgents && (phase.kind === 'signIn' || phase.kind === 'notFinished' || phase.kind === 'waiting') ? (
            <>
              {phase.kind === 'waiting' ? null : <StatusLine>{t('inAgents.why')}</StatusLine>}
              <div className="pt-1"><ConnectInAgents runtimeId={runtimeId} /></div>
            </>
          ) : <Next phase={phase} setup={setup} />}
        </>
      )}
      <AgentSetupSheet plan={plan} open={setup.sheetOpen} onInstall={setup.install} onCancel={setup.closeSheet} />
    </section>
  );
}

function Facts({ plan, pastChats }: { plan: SetupPlan; pastChats: boolean }) {
  const t = useTranslations('agentSetup.card');
  const rows = [
    { key: 'program', found: plan.facts.program },
    { key: 'runtime', found: plan.facts.runtime === 'found' },
    { key: 'signIn', found: plan.facts.signIn !== 'signed-out' },
    ...(pastChats ? [{ key: 'pastChats' as const, found: true }] : []),
  ] as const;
  /* A Node.js of theirs is here, so "not yet" would be false; the sheet names the one Atlas installs. */
  const shown = rows.filter((row) => row.key !== 'runtime' || plan.facts.runtime !== 'unusable');
  return (
    <ul data-testid="agent-setup-facts" className="grid gap-1.5">
      {shown.map((row) => (
        <li key={row.key} data-fact={row.key} data-found={row.found} className="flex min-w-0 items-start gap-2 text-body leading-body">
          <span aria-hidden className="mt-0.5 shrink-0">
            {row.found ? (
              <Check size={ICON_SIZE.sm} className="text-[color:var(--color-text-secondary)]" />
            ) : (
              <Circle size={ICON_SIZE.sm} className="text-[color:var(--color-text-quaternary)]" />
            )}
          </span>
          <span className={cn('min-w-0 break-keep', row.found ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>
            {row.key === 'runtime' && plan.facts.runtime === 'update'
              ? t('factUpdate', { thing: t('things.runtime') })
              : t(row.found ? 'factFound' : 'factMissing', { thing: t(`things.${row.key}`) })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StatusLine({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <p role={alert ? 'alert' : 'status'} data-testid="agent-setup-line" className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
      {children}
    </p>
  );
}

function Next({ phase, setup }: { phase: SetupPhase; setup: ReturnType<typeof useAgentSetup> }) {
  const t = useTranslations('agentSetup');
  const tFailure = useTranslations('acpChat.trouble');
  const action = (label: string, onClick: () => void, variant: 'primary' | 'outline' = 'primary', disabled = false, second: ReactNode = null) => (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button size="md" variant={variant} data-testid="agent-setup-action" disabled={disabled} onClick={onClick}>
        {label}
      </Button>
      {second}
    </div>
  );
  const line = (text: ReactNode, alert = false) => <StatusLine alert={alert}>{text}</StatusLine>;
  switch (phase.kind) {
    case 'offer':
      return action(t('card.setUp'), setup.openSheet);
    case 'signIn':
    case 'notFinished':
      return (
        <>
          {line(t(phase.kind !== 'notFinished' ? 'ownSignIn.why' : phase.oldKept ? 'signIn.oldKept' : 'signIn.notFinished'))}
          <SignInWays onChoose={setup.signIn} />
        </>
      );
    case 'waiting':
      return action(
        t('signIn.again'),
        setup.signInAgain,
        'outline',
        setup.endingSignIn,
        <Button size="md" variant="ghost" data-testid="agent-setup-cancel-sign-in" disabled={setup.endingSignIn} onClick={setup.cancelSignIn}>
          {t(setup.endingSignIn ? 'signIn.stopping' : 'signIn.stop')}
        </Button>,
      );
    case 'installing':
      return (
        <>
          <InstallProgress saysNext progress={phase.progress} plan={setup.plan} />
          {action(t('progress.stop'), setup.stop, 'outline')}
        </>
      );
    case 'failed':
      return phase.error.code === 'unsupported' ? (
        line(t('error.unsupported'), true)
      ) : (
        <>
          <div className="grid min-w-0 gap-1">
            {line(<SetupErrorLine error={phase.error} />, true)}
            <FailureDetails label={tFailure('details')} raw={phase.error.detail} />
          </div>
          {action(t('error.tryAgain'), setup.tryAgain)}
        </>
      );
    case 'unsupported':
      return line(t('error.unsupported'));
    case 'removing':
      return action(t(setup.plan?.steps.some((step) => step.kind !== 'sign-in') ? 'card.setUp' : 'signIn.action'), () => undefined, 'primary', true);
    case 'checking':
    case 'ready':
      return null;
  }
}
