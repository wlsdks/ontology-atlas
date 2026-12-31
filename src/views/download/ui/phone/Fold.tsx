import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { HEADING_CLASS } from '../files/text-class';
import styles from './fold.module.css';

/** Whether a fold is open: an address that points into it, or at what holds it, opens it. */
export function useFold(fold: RefObject<HTMLElement | null>) {
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    const openForAddress = () => {
      const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
      if (target && (fold.current!.contains(target) || target.contains(fold.current!))) setOpen(true);
    };
    openForAddress();
    window.addEventListener('hashchange', openForAddress);
    return () => window.removeEventListener('hashchange', openForAddress);
  }, [fold]);
  return { isOpen, toggle: () => setOpen(!isOpen) };
}

interface FoldTitleProps {
  id: string;
  name: string;
  /** How the heading looks where nothing is folded. */
  heading: string;
  isOpen: boolean;
  /** The id of what it opens. */
  opens: string;
  onPress: () => void;
  /** The name as a wide page sets it, where that is more than its words. */
  children?: ReactNode;
}
/** A heading that is a button on a phone. */
export function FoldTitle({ id, name, heading, isOpen, opens, onPress, children = name }: FoldTitleProps) {
  return (
    <h2 id={id} className={cn(heading, styles.title)}>
      <span>{children}</span>
      <button type="button" aria-expanded={isOpen} aria-controls={opens} onClick={onPress}>
        {name}
        <ChevronDown size={ICON_SIZE.lg} aria-hidden />
      </button>
    </h2>
  );
}

/**
 * A section whose heading opens it on a phone and which simply stands open on a wider page. An address
 * that points into it opens it, and without the page's code it is never closed.
 */
export function Fold({ titleId, title, heading = HEADING_CLASS, children }: { titleId: string; title: string; heading?: string; children: ReactNode }) {
  const fold = useRef<HTMLDivElement>(null);
  const { isOpen, toggle } = useFold(fold);
  const bodyId = `${titleId}-body`;

  return (
    <div ref={fold} data-open={isOpen || undefined} className={styles.fold}>
      <FoldTitle id={titleId} name={title} heading={heading} isOpen={isOpen} opens={bodyId} onPress={toggle} />
      <div id={bodyId} className={styles.body}>
        {children}
      </div>
    </div>
  );
}
