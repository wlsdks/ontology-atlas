import { useId, type ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button } from '@/shared/ui';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { sizeLabel, type RemoveError, type SetupError, type SetupPlan } from '../model/agent-setup';
import { useAgentSetup, type AgentSetupDeps, type SetupPhase, type SetupProgress } from '../model/use-agent-setup';
import { AgentSetupSheet } from './AgentSetupSheet';

const MB = 1024 * 1024;

/**
 * Claude, set up from nothing: what is on this computer, the account it needs, and the one press
 * that moves it forward, written from the plan Rust built. With nothing missing it draws nothing.
 * `removable` adds whose sign-in the chats use and Remove, where the detail of the agent stands.
 */
export function AgentSetupCard({
  runtimeId,
  onReady,
  removable = false,
  removeOnly = false,
  deps,
  className,
}: {
  runtimeId: string;
  onReady?: () => void;
  removable?: boolean;
  /** No setup, only whose sign-in the chats use and Remove: the detail of an agent that needs neither. */
  removeOnly?: boolean;
  deps?: AgentSetupDeps;
  className?: string;
}) {
  const t = useTranslations('agentSetup');
  const setup = useAgentSetup(runtimeId, { onReady, deps });
  const titleId = useId();
  const { plan } = setup;
  /* An install that failed while nobody looked says so to whoever comes back. */
  const phase: SetupPhase =
    setup.phase.kind === 'offer' && plan?.lastFailure ? { kind: 'failed', error: plan.lastFailure } : setup.phase;
  /* What Remove left behind may no longer count as installed, and its reason must stay readable. */
  const removeBlock =
    (removable || removeOnly) && (plan?.facts.atlasInstalled || setup.removeError || phase.kind === 'removing') && phase.kind !== 'installing' ? (
      <RemoveBlock onRemove={setup.remove} removing={phase.kind === 'removing'} error={setup.removeError} />
    ) : null;
  const copied =
    (removable || removeOnly) && plan?.facts.signIn === 'terminal' ? (
      <p data-testid="agent-setup-copied-sign-in" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
        {t('signIn.copied')}
      </p>
    ) : null;
  if (removeOnly || phase.kind === 'ready') {
    return removeBlock || copied ? (
      <section data-testid="agent-setup-remove-only" className={cn('grid min-w-0 gap-2 rounded-card border border-[color:var(--color-border-soft)] p-4', className)}>
        {copied}
        {removeBlock}
      </section>
    ) : null;
  }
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
        <h3 id={titleId} className="min-w-0 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {t('card.title')}
        </h3>
      </header>
      {phase.kind === 'checking' ? (
        <p role="status" className="text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t('checking')}
        </p>
      ) : (
        <>
          {plan ? <Facts plan={plan} /> : null}
          {copied}
          <p data-testid="agent-setup-account" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
            {t('card.account')}
          </p>
          <Next phase={phase} setup={setup} />
          {removeBlock ? <div className="grid gap-2 border-t border-[color:var(--color-border-soft)] pt-3">{removeBlock}</div> : null}
        </>
      )}
      <AgentSetupSheet plan={plan} open={setup.sheetOpen} onInstall={setup.install} onCancel={setup.closeSheet} />
    </section>
  );
}

function RemoveBlock({ onRemove, removing, error }: { onRemove: () => void; removing: boolean; error: RemoveError | null }) {
  const t = useTranslations('agentSetup.remove');
  const tFailure = useTranslations('acpChat.trouble');
  const failureSentence = useFailureSentence();
  return (
    <>
      <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('body')}</p>
      {error ? (
        <div className="grid min-w-0 gap-1">
          <p role="alert" data-testid="agent-setup-remove-error" className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
            {error.code === 'busy' ? t('busy', { folder: error.folder }) : failureSentence(error.raw, t('failed'), 'other-program').sentence}
          </p>
          <FailureDetails label={tFailure('details')} raw={error.code === 'failed' ? error.raw : null} />
        </div>
      ) : null}
      <div>
        <Button variant="ghost" size="sm" data-testid="agent-setup-remove" disabled={removing} onClick={onRemove}>
          {removing ? t('removing') : t('action')}
        </Button>
      </div>
    </>
  );
}

function Facts({ plan }: { plan: SetupPlan }) {
  const t = useTranslations('agentSetup.card');
  const tError = useTranslations('agentSetup.error');
  const rows = [
    { key: 'program', found: plan.facts.program },
    { key: 'runtime', found: plan.facts.runtime === 'found' },
    { key: 'signIn', found: plan.facts.signIn !== 'signed-out' },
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
              ? tError('runtimeUpdate')
              : t(row.found ? 'factFound' : 'factMissing', { thing: t(`things.${row.key}`) })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Next({ phase, setup }: { phase: SetupPhase; setup: ReturnType<typeof useAgentSetup> }) {
  const t = useTranslations('agentSetup');
  const tFailure = useTranslations('acpChat.trouble');
  const action = (label: string, onClick: () => void, variant: 'primary' | 'outline' = 'primary') => (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button size="md" variant={variant} data-testid="agent-setup-action" onClick={onClick}>
        {label}
      </Button>
    </div>
  );
  const line = (text: ReactNode, alert = false) => (
    <p role={alert ? 'alert' : 'status'} data-testid="agent-setup-line" className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
      {text}
    </p>
  );
  switch (phase.kind) {
    case 'offer':
      return action(t('card.setUp'), setup.openSheet);
    case 'signIn':
      return action(t('signIn.action'), setup.signIn);
    case 'notFinished':
      return (
        <>
          {line(t('signIn.notFinished'))}
          {action(t('signIn.action'), setup.signIn)}
        </>
      );
    case 'waiting':
      return (
        <>
          {line(t('signIn.waiting'))}
          {action(t('signIn.again'), setup.signInAgain, 'outline')}
        </>
      );
    case 'installing':
      return (
        <>
          <Progress progress={phase.progress} />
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

/** Step n of m and the megabytes of the whole run, from what Rust measured; a bar only when both are known. */
function Progress({ progress }: { progress: SetupProgress | null }) {
  const t = useTranslations('agentSetup.progress');
  if (!progress) {
    return (
      <p role="status" data-testid="agent-setup-progress" className="text-body leading-body text-[color:var(--color-text-secondary)]">
        {t('starting')}
      </p>
    );
  }
  const step = progress.stepKind ? t(`steps.${progress.stepKind}`) : '';
  const known = progress.done !== null && progress.total !== null && progress.total > 0;
  const ratio = known ? Math.min(1, Math.max(0, (progress.done as number) / (progress.total as number))) : 0;
  const text = known
    ? t('step', {
        n: progress.step,
        total: progress.steps,
        step,
        done: Math.round((progress.done as number) / MB),
        all: Math.round((progress.total as number) / MB),
      })
    : t('stepOnly', { n: progress.step, total: progress.steps, step });
  return (
    <div data-testid="agent-setup-progress" className="grid gap-2">
      <p role="status" aria-live="polite" className="text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
        {text}
      </p>
      <div
        role="progressbar"
        aria-label={text}
        aria-valuemin={known ? 0 : undefined}
        aria-valuemax={known ? 100 : undefined}
        aria-valuenow={known ? Math.round(ratio * 100) : undefined}
        className="relative h-1.5 min-w-0 overflow-hidden rounded-full bg-[color:var(--color-overlay-2)]"
      >
        {known ? (
          <span className="absolute inset-0 rounded-full bg-[color:var(--color-indigo-accent)]" style={{ translate: `${(ratio - 1) * 100}% 0` }} />
        ) : (
          <span className="motion-work-sweep absolute inset-y-0 left-0 w-1/3 rounded-full bg-[color:var(--color-indigo-accent)]" />
        )}
      </div>
    </div>
  );
}
