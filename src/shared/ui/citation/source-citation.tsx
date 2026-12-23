import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { citationPlace } from '@/shared/lib/library/citation-words';
import type { SourceCitationResolution } from '@/shared/lib/library/source-citation';

import { useCitationCopy } from './use-citation-copy';

/**
 * The gaps around a citation leave its sentence's line height alone: the first stands 8px after the
 * text, one after another only the width of a space.
 */
const CITATION_CLASS =
  'inline whitespace-normal rounded-micro px-[3px] py-1 text-left align-baseline text-label font-normal not-italic tracking-normal tabular-nums text-[color:var(--color-text-quaternary)] underline decoration-[color:var(--color-border-strong)] decoration-1 underline-offset-[3px] data-[citation-state=missing]:text-[color:var(--color-status-warning)] data-[citation-state=missing]:decoration-dashed data-[citation-state=missing]:decoration-[color:var(--color-amber-source-a50)] print:after:break-all print:after:content-[attr(data-citation-address)] data-[citation-labelled]:print:after:content-["_("attr(data-citation-address)")"]';
const PRESS_CLASS =
  'transition-colors hover:text-[color:var(--color-text-primary)] focus-visible:text-[color:var(--color-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[color:var(--color-indigo-focus-ring)] aria-expanded:bg-[color:var(--color-overlay-3)] aria-expanded:text-[color:var(--color-text-primary)]';

/**
 * The evidence after a sentence, on every surface that draws one: a page, a report, a saved answer and
 * a chat. `children` are the words the tree step wrote (`sourceCitations`). The full address is in its
 * name, its tooltip, and what is printed or copied.
 */
export function SourceCitation({ citation, isNext, isLabelled, onPress, opensBeside = true, reason, children }: {
  citation: SourceCitationResolution;
  /** Another citation stands directly before it. */
  isNext: boolean;
  /** The words are the page's author's own, so print and a copy keep them before the address. */
  isLabelled: boolean;
  /** Absent where the source cannot be opened: the citation is then plain text. */
  onPress?: (button: HTMLButtonElement) => void;
  /** Whether a press opens the passage beside the citation, rather than leaving for the source. */
  opensBeside?: boolean;
  /** Why it opens nothing, where its address itself is at fault. */
  reason?: string;
  children: ReactNode;
}) {
  const t = useTranslations('library');
  useCitationCopy();
  const path = citation.path ?? citation.rawPath;
  const place = citationPlace({ path, anchor: citation.anchor }, t);
  const isMissing = citation.status === 'missing';
  const where = place === null ? path : `${path} · ${place}`;
  const said = {
    'data-source-anchor': citation.anchor,
    'data-citation-address': citation.anchor ? `${path}#${citation.anchor}` : path,
    'data-citation-labelled': isLabelled ? '' : undefined,
    'data-citation-state': isMissing ? 'missing' : 'known',
    title: reason ?? (isMissing ? t('citation.missing', { path }) : citation.status === 'unavailable' ? t('citation.unavailable', { path }) : where),
  };
  const className = cn(CITATION_CLASS, isNext ? '-ml-[3px]' : 'ml-[5px]', onPress && PRESS_CLASS);
  const words = <span className={isLabelled ? undefined : 'print:hidden'}>{children}</span>;
  if (!onPress) return <span {...said} className={className}>{words}</span>;
  return (
    <button
      type="button"
      {...said}
      data-source-path={citation.path ?? undefined}
      aria-label={place === null ? t('citation.open', { path }) : t('citation.openAt', { path, place })}
      aria-expanded={opensBeside ? false : undefined}
      onClick={(event) => onPress(event.currentTarget)}
      className={className}
    >
      {words}
    </button>
  );
}
