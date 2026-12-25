import { useEffect, useId, useState, type ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button } from '@/shared/ui';
import { ConnectInAgents } from '@/shared/ui/agent-dock/connect-in-agents';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { sizeLabel, type RemovedSetup, type SetupError, type SetupPlan } from '../model/agent-setup';
import { useAgentSetup, type AgentSetupDeps, type SetupPhase, type SetupProgress } from '../model/use-agent-setup';
import { forgetSheetRequest, useSheetRequested } from '../model/sheet-request';
import { AgentRemoval } from './AgentRemoval';
import { AgentSetupSheet } from './AgentSetupSheet';

/**
 * Claude, set up from nothing: what is on this computer, the account it needs, and the one press
 * that moves it forward, written from the plan Rust built. With nothing missing it draws Open chat
 * where the screen gave it one to press, and nothing otherwise.
 * `removable` adds what Atlas holds and Remove under the card, where the detail of the agent stands.
 */
export function AgentSetupCard({
  runtimeId,
  onReady,
  onFound,
  onOpenChat,
  inPlaceOfOffer,
  removable = false,
  removeOnly = false,
  removed = null,
  onRemoved,
  onRemoveCutOff,
  onFacts,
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
  /** What stands here until a sign-in is pressed, for an agent that may be signed in already. `note` says how the last one ended. */
  inPlaceOfOffer?: (offer: { signIn: () => void; disabled: boolean; note: ReactNode }) => ReactNode;
  removable?: boolean;
  /** No setup, only what Atlas holds and Remove: the detail of an agent that needs no setup. */
  removeOnly?: boolean;
  /** What the last Remove did, held by the page: another card takes this one's place when it ends. */
  removed?: RemovedSetup | null;
  onRemoved?: (removed: RemovedSetup | null) => void;
  onRemoveCutOff?: () => void;
  /** The plan's facts, for what the page says beside this card. */
  onFacts?: (facts: SetupPlan['facts']) => void;
  /** A press on the map for this setup opens the sheet here. */
  opensOnRequest?: boolean;
  /** Beside a chat, where Claude will answer: the card ends in the way to Agents, where people sign in. */
  signsInOnAgents?: boolean;
  deps?: AgentSetupDeps;
  className?: string;
}) {
  const t = useTranslations('agentSetup');
  const setup = useAgentSetup(runtimeId, { onReady, onFound, onRemoved, onRemoveCutOff, deps });
  const titleId = useId();
  const [choosing, setChoosing] = useState(false);
  const { plan } = setup;
  /* An install that failed while nobody looked says so to whoever comes back, but not beside what a Remove just did or could not do. */
  const phase: SetupPhase =
    setup.phase.kind === 'offer' && plan?.lastFailure && !removed && !setup.removeError ? { kind: 'failed', error: plan.lastFailure } : setup.phase;
  useEffect(() => {
    if (plan) onFacts?.(plan.facts);
  }, [plan, onFacts]);
  const sheetRequested = useSheetRequested(runtimeId) && opensOnRequest;
  const { openSheet } = setup;
  useEffect(() => {
    if (!sheetRequested || phase.kind === 'checking') return;
    forgetSheetRequest();
    if (phase.kind === 'offer') openSheet();
  }, [sheetRequested, phase.kind, openSheet]);
  const removing = phase.kind === 'removing';
  /* Nothing to remove yet, or a sign-in under way that Remove would end. */
  const underWay = phase.kind === 'checking' || phase.kind === 'installing' || phase.kind === 'waiting';
  /* What Remove left behind may no longer count as installed, and its reason must stay readable. */
  const removal =
    (removable || removeOnly) && !underWay && (removed || plan?.facts.atlasInstalled || setup.removeError || removing) ? (
      <AgentRemoval plan={plan} removing={removing} waitsForKeychain={setup.waitsForKeychain} error={setup.removeError} removed={removed} onRemove={setup.remove} onSignOut={setup.signOut} signingOut={setup.signingOut} />
    ) : null;
  if (removeOnly) return removal;
  if (inPlaceOfOffer && phase.kind !== 'waiting' && phase.kind !== 'installing') {
    return (
      <>
        {inPlaceOfOffer({
          signIn: () => setChoosing(true),
          disabled: removing || choosing,
          note: phase.kind === 'notFinished' || choosing ? (
            <div className="grid min-w-0 gap-2">
              {phase.kind === 'notFinished' ? <StatusLine>{t(phase.oldKept ? 'signIn.oldKept' : 'signIn.notFinished')}</StatusLine> : null}
              {choosing ? (
                <SignInWays
                  disabled={removing}
                  onChoose={(way) => {
                    setChoosing(false);
                    setup.signIn(way);
                  }}
                />
              ) : null}
            </div>
          ) : null,
        })}
        {removal}
      </>
    );
  }
  if (phase.kind === 'ready' && !onOpenChat) return removal;
  const title = phase.kind === 'installing' ? 'titleInstalling' : phase.kind === 'waiting' ? 'titleWaiting' : phase.kind === 'ready' ? 'titleReady' : signsInOnAgents ? 'title' : 'titleOnAgents';
  return (
    <>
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
            {plan && !underWay ? <Facts plan={plan} pastChats={plan.facts.pastChats && !removed} /> : null}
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
      {removal}
    </>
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
          <Progress progress={phase.progress} plan={setup.plan} />
          {action(t('progress.stop'), setup.stop, 'outline')}
        </>
      );
    case 'failed':
      return phase.error.code === 'unsupported' ? (
        line(t('error.unsupported'), true)
      ) : (
        <>
          <div className="grid min-w-0 gap-1">
            {line(<ErrorLine error={phase.error} />, true)}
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

function ErrorLine({ error }: { error: SetupError }) {
  const t = useTranslations('agentSetup.error');
  const failureSentence = useFailureSentence();
  switch (error.code) {
    case 'noRoom':
      return t(error.disk === 'app' ? 'disk' : 'diskNpmCache', { size: sizeLabel(error.need), free: sizeLabel(error.free) });
    case 'offline':
    case 'notFound':
    case 'timedOut':
    case 'dropped':
    case 'certificate':
    case 'proxy':
    case 'hashMismatch':
      return t(error.code, { server: t(`servers.${error.server}`) });
    case 'refused':
      return t(refusalOf(error.status), { server: t(`servers.${error.server}`), status: String(error.status) });
    case 'doesNotStart':
      return t(error.program === 'node' ? 'nodeDoesNotStart' : 'programDoesNotStart');
    case 'diskFull':
    case 'noPermission':
      return t(error.code);
    case 'installFailed':
      return failureSentence(error.detail, t('installFailed'), 'other-program').sentence;
    case 'unsupported':
    case 'stopped':
    case 'planChanged':
      return t('unsupported');
  }
}

/** Who has to act on a refusal: the person, the server's own staff, or whoever set the rule. */
function refusalOf(status: number): 'refusedSignIn' | 'refusedBusy' | 'refusedNotAllowed' {
  if (status === 401) return 'refusedSignIn';
  return status === 429 || status >= 500 ? 'refusedBusy' : 'refusedNotAllowed';
}

/**
 * Each step as a length of the bar, in proportion to its download. Only Node.js reports its bytes as
 * they come; npm says nothing until it ends, so its length moves and claims no share.
 */
function Progress({ progress, plan }: { progress: SetupProgress | null; plan: SetupPlan | null }) {
  const t = useTranslations('agentSetup.progress');
  const steps = plan?.steps.filter((step) => step.kind !== 'sign-in') ?? [];
  const signsInNext = plan?.steps.some((step) => step.kind === 'sign-in') ?? false;
  const current = steps.find((step) => step.kind === progress?.stepKind);
  const name = progress?.stepKind ? t(`steps.${progress.stepKind}`) : '';
  const text = !progress
    ? t('starting')
    : current?.size
      ? t('stepSize', { n: progress.step, total: progress.steps, step: name, size: sizeLabel(current.size.download) })
      : t('stepOnly', { n: progress.step, total: progress.steps, step: name });
  const before = steps.slice(0, (progress?.step ?? 1) - 1).reduce((sum, step) => sum + (step.size?.download ?? 0), 0);
  const measured = current?.kind === 'node' && current.size && progress && progress.done !== null ? Math.min(1, Math.max(0, (progress.done - before) / current.size.download)) : null;
  const lengths = progress && steps.length !== progress.steps ? Array.from({ length: progress.steps }, () => 1) : steps.map((step) => step.size?.download ?? 1);
  return (
    <div data-testid="agent-setup-progress" className="grid gap-2">
      <p role="status" aria-live="polite" className="text-body leading-body tabular-nums text-[color:var(--color-text-primary)]">
        {text}
      </p>
      <div role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={100} aria-valuenow={measured === null ? undefined : Math.round(measured * 100)} className="flex min-w-0 gap-1">
        {lengths.map((length, index) => (
          <span key={index} style={{ flexGrow: length }} className="relative h-1.5 min-w-0 basis-0 overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]">
            <Fill state={!progress || index + 1 > progress.step ? 'todo' : index + 1 < progress.step ? 'done' : 'now'} measured={measured} />
          </span>
        ))}
      </div>
      {signsInNext ? <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('browserNext')}</p> : null}
    </div>
  );
}

function Fill({ state, measured }: { state: 'done' | 'now' | 'todo'; measured: number | null }) {
  if (state === 'todo') return null;
  if (state === 'now' && measured === null) return <span className="motion-work-sweep absolute inset-y-0 left-0 w-1/3 rounded-full bg-[color:var(--color-indigo-accent)]" />;
  return <span className="absolute inset-0 rounded-full bg-[color:var(--color-indigo-accent)]" style={{ translate: `${((state === 'done' ? 1 : (measured ?? 0)) - 1) * 100}% 0` }} />;
}
