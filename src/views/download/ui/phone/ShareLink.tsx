import { Share } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { KEEPS_PRESS, takeEarlyPress } from '../../lib/phone/early-press';
import look from '../look.module.css';
import styles from './phone-dock.module.css';

const SAYS_SO_MS = 4000;

/**
 * What a phone can do with a desktop app: hand this page's address on, to the person's own computer or to
 * somebody else, through the phone's share sheet. The browser inside many apps has no sheet: there it is
 * copied, and shown where that is refused too. Atlas sees neither the address's way nor its end.
 */
export function ShareLink({ testId, label, isInBar = false }: { testId: string; /** What the button says, where that is not *Share link*. */ label?: string; /** Small, beside the site's menu. */ isInBar?: boolean }) {
  const t = useTranslations('download');
  const { state, copy } = useCopyFeedback(SAYS_SO_MS);
  /** Shown where nothing could be shared or copied, so it can still be read off. */
  const [address, setAddress] = useState<string | null>(null);

  const button = useRef<HTMLButtonElement>(null);

  const send = async () => {
    // Without what followed the visitor here: a query or an anchor is theirs.
    const url = `${location.origin}${location.pathname}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: document.title, url });
        return;
      } catch (refused) {
        // The person closed the sheet: that is an answer.
        if (refused instanceof DOMException && refused.name === 'AbortError') return;
      }
    }
    setAddress((await copy(url)) ? null : url);
  };

  const sendIfPressedEarly = useEffectEvent(() => {
    if (takeEarlyPress(button.current!)) void send();
  });
  useEffect(() => sendIfPressedEarly(), []);

  return (
    <>
      <button ref={button} {...KEEPS_PRESS} type="button" data-testid={testId} className={isInBar ? styles.inBar : cn(look.getButton, styles.send)} onClick={() => void send()}>
        {isInBar ? null : <Share size={ICON_SIZE.lg} aria-hidden className="shrink-0" />}
        <span role="status">{state === 'copied' ? t('phone.sent') : (label ?? t('phone.send'))}</span>
      </button>
      {address ? (
        <p role="alert" className={cn(styles.address, isInBar && styles.underBar)}>
          {t('phone.notSent', { address })}
        </p>
      ) : null}
    </>
  );
}
