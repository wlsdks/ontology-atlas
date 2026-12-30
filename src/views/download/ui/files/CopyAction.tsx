import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { CompactCopyButton } from '@/shared/ui/controls/compact-copy-button';

/** Copy → Copied for one line of text; a refused clipboard leaves the text selectable and says so. */
export function CopyAction({ text, subject, testId }: { text: string; subject: string; testId?: string }) {
  const t = useTranslations('download.files');
  const { state, copy } = useCopyFeedback();
  /** Stays after the button resets, so the person still learns why nothing was copied. */
  const [refused, setRefused] = useState(false);
  return (
    <span className="inline-flex shrink-0 flex-col items-end gap-1">
      <CompactCopyButton
        copied={state === 'copied'}
        state={state}
        label={state === 'copied' ? t('copied') : t('copy')}
        ariaLabel={`${state === 'copied' ? t('copied') : t('copy')}: ${subject}`}
        onClick={() => void copy(text).then((ok) => setRefused(!ok))}
        className="max-md:min-h-11 max-md:px-3 max-md:text-[color:var(--color-text-secondary)]"
        data-testid={testId}
      />
      {refused ? (
        <span role="alert" className="max-w-[16rem] text-right text-label leading-label text-[color:var(--color-text-secondary)]">
          {t('copyFailed')}
        </span>
      ) : null}
    </span>
  );
}
