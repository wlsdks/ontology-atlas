import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { Button, Dialog, DialogBody, DialogFooter, Disclosure } from '@/shared/ui';

import { sizeLabel, type SetupPlan, type SetupStep } from '../model/agent-setup';

/**
 * The one consent before anything is fetched: the missing steps in order, where they land, what
 * leaves the computer, and the exact commands one press away. Install starts them all; Cancel
 * changes nothing.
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
  return (
    <Dialog open={open && plan !== null} onClose={onCancel} size="md" labelledBy={titleId} testId="agent-setup-sheet">
      <div className="flex min-h-0 flex-col gap-4">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {t('title')}
        </h2>
        <DialogBody className="grid content-start gap-4">
          <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{t('lede')}</p>
          <ol data-testid="agent-setup-steps" className="grid gap-2.5">
            {steps.map((step, index) => (
              <li key={step.kind} data-step={step.kind} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3">
                <span aria-hidden className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                  {index + 1}
                </span>
                <span className="break-keep text-body leading-prose text-[color:var(--color-text-primary)]">
                  <StepLine step={step} />
                </span>
              </li>
            ))}
          </ol>
          <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('leaves')}</p>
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

function StepLine({ step }: { step: SetupStep }) {
  const t = useTranslations('agentSetup.sheet');
  const size = step.size ? sizeLabel(step.size.download) : '—';
  const version = step.version ?? '';
  switch (step.kind) {
    case 'node':
      return t('stepNode', { version, size });
    case 'cli':
      return t('stepCli', { version });
    case 'connector':
      return t('stepConnector', { size });
    case 'sign-in':
      return t('stepSignIn');
  }
}
