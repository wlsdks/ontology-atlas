import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';

import { sizeLabel, type SetupError, type SetupPlan } from '../model/agent-setup';
import type { SetupProgress } from '../model/use-agent-setup';

/** An install's failure in words, each saying what to do about it; `unknown` stands for one nobody can name. */
export function SetupErrorLine({ error, unknown }: { error: SetupError; unknown?: string }) {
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
      return failureSentence(error.detail, unknown ?? t('installFailed'), 'other-program').sentence;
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
 * they come; npm says nothing until it ends, so its length moves and claims no share. `saysNext` adds that
 * a sign-in follows, for a card that is not where the person signs in; `quiet` is for a page where blue means a press.
 */
export function InstallProgress({ progress, plan, saysNext = false, quiet = false }: { progress: SetupProgress | null; plan: SetupPlan | null; saysNext?: boolean; quiet?: boolean }) {
  const t = useTranslations('agentSetup.progress');
  const steps = plan?.steps.filter((step) => step.kind !== 'sign-in') ?? [];
  const signsInNext = plan?.steps.some((step) => step.kind === 'sign-in') ?? false;
  const current = steps.find((step) => step.kind === progress?.stepKind);
  const name = progress?.stepKind ? t(`steps.${progress.stepKind}`) : '';
  const text = !progress
    ? t('starting')
    : progress.steps === 1
      ? [name, current?.size ? sizeLabel(current.size.download) : ''].filter(Boolean).join(' · ')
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
          <span key={index} style={{ flexGrow: length }} className={cn('relative min-w-0 basis-0 overflow-hidden rounded-full bg-[color:var(--color-overlay-3)]', quiet ? 'h-1' : 'h-1.5')}>
            <Fill state={!progress || index + 1 > progress.step ? 'todo' : index + 1 < progress.step ? 'done' : 'now'} measured={measured} ink={quiet ? 'bg-[color:var(--color-text-secondary)]' : 'bg-[color:var(--color-indigo-accent)]'} />
          </span>
        ))}
      </div>
      {saysNext && signsInNext ? <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('browserNext')}</p> : null}
    </div>
  );
}

function Fill({ state, measured, ink }: { state: 'done' | 'now' | 'todo'; measured: number | null; ink: string }) {
  if (state === 'todo') return null;
  if (state === 'now' && measured === null) return <span className={cn('motion-work-sweep absolute inset-y-0 left-0 w-1/3 rounded-full', ink)} />;
  return <span className={cn('absolute inset-0 rounded-full', ink)} style={{ translate: `${((state === 'done' ? 1 : (measured ?? 0)) - 1) * 100}% 0` }} />;
}
