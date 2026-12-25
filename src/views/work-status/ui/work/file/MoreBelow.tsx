import { useLayoutEffect, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { countBelow } from '../../../model/work/file-lines';

/** The foot of an open file: how many changed lines stand below what is in sight. */
export function MoreBelow({ textRef, bodyRef }: { textRef: RefObject<HTMLElement | null>; bodyRef: RefObject<HTMLElement | null> }) {
  const t = useTranslations('workStatus.startWork.file');
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    const [text, body] = [textRef.current, bodyRef.current];
    if (!text || !body) return undefined;
    const measure = () => {
      const changed = body.querySelectorAll('[data-change=added], [data-change=removed]');
      setCount(countBelow(changed.length, (at) => changed[at]!.getBoundingClientRect().bottom, text.getBoundingClientRect().bottom + 1));
    };
    // The text's size changes with the place it has, the body's with its lines and its folds.
    const sizes = new ResizeObserver(measure);
    sizes.observe(text);
    sizes.observe(body);
    text.addEventListener('scroll', measure, { passive: true });
    return () => {
      sizes.disconnect();
      text.removeEventListener('scroll', measure);
    };
  }, [textRef, bodyRef]);
  return (
    <p data-testid="work-file-below" className="flex min-h-3.5 flex-auto items-center pl-16.75 text-label leading-3.5 text-[color:var(--color-text-tertiary)]">
      {count > 0 ? <span>{t('below', { count })}</span> : null}
    </p>
  );
}
