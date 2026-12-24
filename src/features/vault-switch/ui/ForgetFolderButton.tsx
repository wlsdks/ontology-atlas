import { X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useArmedPress } from '@/shared/ui/controls/armed-chip';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Takes the row's folder off the list, asking as Settings does; the one button stays, so focus does too. */
export function ForgetFolderButton({
  name,
  path,
  busy,
  note,
  onForget,
  className,
}: {
  name: string;
  path: string | null | undefined;
  busy: boolean;
  /** What else the press does, said with the question. */
  note: string | null;
  onForget: () => void;
  className?: string;
}) {
  const t = useTranslations('vaultSwitch');
  const tFolder = useTranslations('settingsFolder');
  const { armed, press } = useArmedPress(onForget, note !== null);
  const question = tFolder('recentForgetArmed');
  return (
    <span className="relative flex items-center">
      {armed ? (
        <span
          aria-hidden
          data-testid="recent-vault-forget-question"
          className="absolute right-full top-1/2 z-10 mr-1 w-max max-w-[14rem] -translate-y-1/2 rounded-chip border border-[color:var(--color-danger-a32)] bg-[color:var(--color-elevated)] px-2 py-1 text-label leading-label text-[color:var(--color-danger-text)]"
        >
          {question}
          {note ? <span className="mt-1 block text-[color:var(--color-text-secondary)]">{note}</span> : null}
        </span>
      ) : null}
      <IconButton
        data-testid="recent-vault-forget"
        label={[armed ? question : null, armed ? note : null, t('forgetFolder', { name }), path].filter(Boolean).join(' · ')}
        size="sm"
        tone={armed ? 'danger' : 'muted'}
        onClick={press}
        disabled={busy}
        className={cn(className, armed ? 'opacity-100' : null)}
      >
        <X size={ICON_SIZE.sm} aria-hidden />
      </IconButton>
    </span>
  );
}
