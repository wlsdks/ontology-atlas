import { useRouter } from '@tanstack/react-router';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui/control-class';

import { WordsOnShow } from './words-on-show';

/** Whether a person asked for the original. Leaving the screen or putting its panel away masks it again, where the panel stays mounted too. */
function useOriginalAsked(): [boolean, () => void] {
  const [isAsked, setIsAsked] = useState(false);
  const isOnShow = useContext(WordsOnShow);
  if (isAsked && !isOnShow) setIsAsked(false);
  const router = useRouter({ warn: false });
  useEffect(() => {
    if (!isAsked || !router) return;
    const maskOnLeaving = ({ pathChanged }: { pathChanged: boolean }) => { if (pathChanged) setIsAsked(false); };
    const stopLeaving = router.subscribe('onBeforeNavigate', maskOnLeaving);
    // A press can still come while the next screen loads.
    const stopArriving = router.subscribe('onResolved', maskOnLeaving);
    return () => { stopLeaving(); stopArriving(); };
  }, [isAsked, router]);
  return [isAsked, () => setIsAsked(true)];
}

/**
 * Words of an agent as they stand masked, and behind one press as they were written. `children` draws the text, and
 * places the press, which is there only where something is masked. `shown` is empty until it is known.
 */
export function MaskedWords({ shown, original = shown, about, children }: {
  shown: string;
  original?: string;
  /** Tells this press from the others of a list, to a screen reader. */
  about?: string;
  children: (text: string, showOriginal: ReactNode) => ReactNode;
}) {
  const t = useTranslations('talkBox');
  const [isAsked, ask] = useOriginalAsked();
  const place = useRef<HTMLSpanElement | null>(null);
  if (shown === '' || shown === original) return children(shown, null);
  const show = () => {
    ask();
    // The button that was pressed goes.
    place.current?.focus({ preventScroll: true });
  };
  return children(isAsked ? original : shown, (
    <>
      <span ref={place} tabIndex={-1} role="status" className="sr-only">{isAsked ? t('originalShown') : null}</span>
      {isAsked ? null : (
        <button
          type="button"
          data-testid="show-original"
          aria-label={about === undefined ? undefined : `${t('showOriginal')}: ${about}`}
          onClick={show}
          className={controlClass({ shape: 'link', tone: 'accent', className: 'shrink-0 text-label' })}
        >
          {t('showOriginal')}
        </button>
      )}
    </>
  ));
}
