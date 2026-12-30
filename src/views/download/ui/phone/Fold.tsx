import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { HEADING_CLASS } from '../files/text-class';
import styles from './fold.module.css';

/**
 * A section whose heading opens it on a phone and which simply stands open on a wider page. An address
 * that points into it opens it, and without the page's code it is never closed.
 */
export function Fold({ titleId, title, children }: { titleId: string; title: string; children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const fold = useRef<HTMLDivElement>(null);
  const bodyId = `${titleId}-body`;

  useEffect(() => {
    const openForAddress = () => {
      const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
      if (target && (fold.current!.contains(target) || target.contains(fold.current!))) setOpen(true);
    };
    openForAddress();
    window.addEventListener('hashchange', openForAddress);
    return () => window.removeEventListener('hashchange', openForAddress);
  }, []);

  return (
    <div ref={fold} data-open={isOpen || undefined} className={styles.fold}>
      <h2 id={titleId} className={cn(HEADING_CLASS, styles.title)}>
        <span>{title}</span>
        <button type="button" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setOpen(!isOpen)}>
          {title}
          <ChevronDown size={ICON_SIZE.lg} aria-hidden />
        </button>
      </h2>
      <div id={bodyId} className={styles.body}>
        {children}
      </div>
    </div>
  );
}
