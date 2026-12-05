import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { CertaintyStep } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { STEP_PART_WIDTH, stepParts } from '../model/step-parts';

/**
 * How sure an answer is, as one mark: three parts, three, two or one filled, and for accounts that
 * differ two parts set off from each other in the organization's tension hue. Named for assistive
 * technology with the step's word; the colour only repeats what the shape already says. `reason`,
 * when given, is why the answer has this step, shown as the mark's title text.
 */
export function StepMark({ step, size = 12, reason, className }: { step: CertaintyStep; size?: number; reason?: string; className?: string }) {
  const t = useTranslations('organization.steps');
  const word = t(step);
  return (
    <span
      role="img"
      aria-label={word}
      title={reason ?? word}
      data-testid="step-mark"
      data-step={step}
      className={cn(
        'inline-flex flex-none',
        step === 'differ' ? 'text-[color:var(--color-organization-tension)]' : 'text-[color:var(--color-text-secondary)]',
        className,
      )}
    >
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden focusable="false">
        {stepParts(step).map((part) => (
          <rect
            key={part.x}
            x={part.x}
            y={part.y}
            width={STEP_PART_WIDTH}
            height={part.height}
            rx={0.5}
            fill="currentColor"
            fillOpacity={part.filled ? 1 : 0.28}
          />
        ))}
      </svg>
    </span>
  );
}
