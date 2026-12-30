import { Share } from 'lucide-react';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import look from '../look.module.css';
import styles from './phone-dock.module.css';

const SAYS_SO_MS = 4000;

/**
 * What a phone can do with a desktop app: hand the download page's address to the person's own computer
 * through the phone's share sheet. A browser without one (many apps' built-in ones) copies it instead.
 * Atlas sees neither the address's way nor its end.
 */
export function SendToComputer({ testId }: { testId: string }) {
  const t = useTranslations('download');
  const locale = useLocale();
  const { state, copy } = useCopyFeedback(SAYS_SO_MS);
  /** Shown where nothing could be shared or copied, so it can still be read off. */
  const [address, setAddress] = useState<string | null>(null);

  const send = async () => {
    const url = `${location.origin}/${locale}/download/`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t('files.title'), url });
        return;
      } catch (refused) {
        // The person closed the sheet: that is an answer.
        if (refused instanceof DOMException && refused.name === 'AbortError') return;
      }
    }
    setAddress((await copy(url)) ? null : url);
  };

  return (
    <>
      <button type="button" data-testid={testId} className={cn(look.getButton, styles.send)} onClick={() => void send()}>
        <Share size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
        <span role="status">{state === 'copied' ? t('phone.sent') : t('phone.send')}</span>
      </button>
      {address ? (
        <p role="alert" className={styles.address}>
          {t('phone.notSent', { address })}
        </p>
      ) : null}
    </>
  );
}
