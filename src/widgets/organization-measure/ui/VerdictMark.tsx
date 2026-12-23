import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleHelp, CircleMinus, CircleX } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { verdictKey } from '../model/measure-words';

/**
 * Each verdict's shape: a reader who cannot see colour still tells met (a tick) from not met (a
 * cross), and a verdict that cannot be judged (a question, a warning) from one not judged yet (a
 * dashed ring).
 */
const VERDICT_ICON = {
  met: CircleCheck,
  notMet: CircleX,
  notYet: CircleDashed,
  notReadSince: CircleAlert,
  cannotSay: CircleHelp,
  noTarget: CircleMinus,
  noReadings: Circle,
  unknown: Circle,
} as const;

/** Each verdict's ink: success and the organization's past-due and tension hues for the three that decide; neutral for the rest. */
const VERDICT_INK: Readonly<Record<keyof typeof VERDICT_ICON, string>> = {
  met: 'text-[color:var(--color-status-success)]',
  notMet: 'text-[color:var(--color-organization-past-due)]',
  notYet: 'text-[color:var(--color-text-tertiary)]',
  notReadSince: 'text-[color:var(--color-organization-tension)]',
  cannotSay: 'text-[color:var(--color-organization-tension)]',
  noTarget: 'text-[color:var(--color-text-tertiary)]',
  noReadings: 'text-[color:var(--color-text-quaternary)]',
  unknown: 'text-[color:var(--color-text-quaternary)]',
};

/** A verdict's mark, and with `word`, a key of `verdictWord.`, its one word; without it where a sentence beside it says the verdict. */
export function VerdictMark({ kind, size = 14, word }: { kind: string; size?: number; word?: string }) {
  const t = useTranslations('organization.measures');
  const key = verdictKey(kind) as keyof typeof VERDICT_ICON;
  const Icon = VERDICT_ICON[key];
  return (
    <span data-testid="measure-verdict-mark" data-verdict={kind} className={cn('inline-flex min-w-0 flex-none items-center gap-1.5', VERDICT_INK[key])}>
      <Icon size={size} strokeWidth={1.75} aria-hidden className="flex-none" />
      {word ? <span className="truncate">{t(`verdictWord.${word}`)}</span> : null}
    </span>
  );
}
