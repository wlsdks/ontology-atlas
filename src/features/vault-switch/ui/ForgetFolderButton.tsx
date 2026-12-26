import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { cn } from '@/shared/lib/cn';
import type { ArmedPress } from '@/shared/ui/controls/armed-chip';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

function useQuestion({ armed, asking }: ArmedPress): string | null {
  const t = useTranslations('settingsFolder');
  if (!armed) return null;
  return asking ? t('recentForgetChecking') : t(IS_CLAUDE_IN_TERMINAL ? 'recentForgetArmedWithChats' : 'recentForgetArmed');
}

/** Takes the row's folder off the list, asking as Settings does (`ForgetFolderQuestion`); the one button stays, so focus does too. */
export function ForgetFolderButton({
  name,
  path,
  busy,
  forget,
  className,
}: {
  name: string;
  path: string | null | undefined;
  busy: boolean;
  forget: ArmedPress;
  className?: string;
}) {
  const t = useTranslations('vaultSwitch');
  const question = useQuestion(forget);
  return (
    <IconButton
      data-testid="recent-vault-forget"
      label={[question, forget.note, t('forgetFolder', { name }), path].filter(Boolean).join(' · ')}
      size="sm"
      tone={forget.armed ? 'danger' : 'muted'}
      onClick={forget.press}
      disabled={busy}
      className={cn(className, forget.armed ? 'opacity-100' : null)}
    >
      <X size={ICON_SIZE.sm} aria-hidden />
    </IconButton>
  );
}

/** The question under the row it is about, in the list's own flow, so it covers no folder's name; a list that scrolls brings it into view. */
export function ForgetFolderQuestion({ forget, className }: { forget: ArmedPress; className?: string }) {
  const question = useQuestion(forget);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (question !== null) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [question, forget.note]);
  if (question === null) return null;
  return (
    <p
      ref={ref}
      aria-hidden
      data-testid="recent-vault-forget-question"
      className={cn('grid gap-0.5 pb-2.5 text-label leading-body text-[color:var(--color-danger-text)]', className)}
    >
      <span>{question}</span>
      {forget.note ? <span className="text-[color:var(--color-text-secondary)]">{forget.note}</span> : null}
    </p>
  );
}
