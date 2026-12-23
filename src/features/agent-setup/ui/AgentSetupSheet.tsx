import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { hostPlatform } from '@/shared/lib/desktop-shell/shared-keyring';
import { Button, Dialog, DialogBody, DialogFooter, Disclosure } from '@/shared/ui';

import { sizeLabel, type SetupPlan, type SetupStep } from '../model/agent-setup';

/**
 * The one consent before anything is fetched: how much, then the missing steps in order with their sizes,
 * where they come from and land, what stays when the app goes, and the exact commands one press away.
 * Install starts them all; Cancel changes nothing.
 */
export function AgentSetupSheet({
  plan,
  open,
  onInstall,
  onCancel,
}: {
  plan: SetupPlan | null;
  open: boolean;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('agentSetup.sheet');
  const titleId = useId();
  const steps = plan?.steps ?? [];
  const has = (...kinds: SetupStep['kind'][]) => steps.some((step) => kinds.includes(step.kind));
  const fromNpm = has('cli', 'connector');
  /* Each sentence stands only for a step this plan has, so the sheet names no install that will not happen. */
  const lead = [plan?.downloadBytes ? t('total', { size: sizeLabel(plan.downloadBytes) }) : null, has('sign-in') ? t('thenSignIn') : null, t('terminal')];
  const small = [
    has('node') ? t(fromNpm ? 'fromBoth' : 'fromNode') : fromNpm ? t('fromNpm') : null,
    has('node', 'cli') ? t('placePrograms') : null,
    has('connector') ? t('placeConnector') : null,
    has('sign-in') ? t('signInGoes') : null,
    t('leaves'),
  ];
  return (
    <Dialog open={open && plan !== null} onClose={onCancel} size="md" labelledBy={titleId} testId="agent-setup-sheet">
      {/* The commands can outgrow the smallest window; the body scrolls so Cancel and Install stay in reach. */}
      <div className="flex max-h-[calc(100dvh-var(--chrome-inset)*2-2rem)] min-h-0 flex-col gap-4">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {t('title')}
        </h2>
        <DialogBody className="grid content-start gap-4">
          <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{lead.filter(Boolean).join(' ')}</p>
          <ol data-testid="agent-setup-steps" className="grid gap-1.5">
            {steps.map((step, index) => (
              <li key={step.kind} data-step={step.kind} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3">
                <span aria-hidden className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                  {index + 1}
                </span>
                <StepLine step={step} />
              </li>
            ))}
          </ol>
          <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{small.filter(Boolean).join(' ')}</p>
          <div className="grid gap-2">
            <Disclosure summary={t('deleteApp')} summaryTestId="agent-setup-delete-app-toggle">
              <p className="mt-2 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
                {t('deleteAppHow')}
                {/^win/i.test(hostPlatform()) ? ` ${t('deleteAppHowWindows')}` : null}
              </p>
            </Disclosure>
            <Disclosure summary={t('commands')} summaryTestId="agent-setup-commands-toggle">
              <div data-testid="agent-setup-commands" className="mt-2 grid gap-1.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] p-3">
                {steps.flatMap((step) =>
                  step.commands.map((command) => (
                    // A path holds spaces and no break point, so the whole line wraps; a scroll would hide what runs.
                    <code key={command} className="block min-w-0 break-all whitespace-pre-wrap font-mono text-label leading-label text-[color:var(--color-text-secondary)]">
                      {command}
                    </code>
                  )),
                )}
              </div>
            </Disclosure>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" size="md" onClick={onCancel} data-testid="agent-setup-cancel">
            {t('cancel')}
          </Button>
          <Button size="md" onClick={onInstall} data-testid="agent-setup-install">
            {t('install')}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}

const STEP_NAME = { node: 'stepNode', cli: 'stepCli', connector: 'stepConnector', 'sign-in': 'stepSignIn' } as const;

/** What the step brings and how large its download is. */
function StepLine({ step }: { step: SetupStep }) {
  const t = useTranslations('agentSetup.sheet');
  return (
    <>
      <span className="break-keep text-body leading-prose text-[color:var(--color-text-primary)]">{t(STEP_NAME[step.kind], { version: step.version ?? '' })}</span>
      <span className="text-body leading-prose tabular-nums text-[color:var(--color-text-secondary)]">{step.size ? sizeLabel(step.size.download) : null}</span>
    </>
  );
}
