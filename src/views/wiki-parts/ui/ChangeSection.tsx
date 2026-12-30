import type { ReactNode, Ref } from 'react';
import { useTranslations } from 'use-intl';

import type { WikiChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';

import { Words } from './Words';
import { shortPath, wrapOf } from './use-wiki-words';

const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';

/** One change as it is read: when or where, what it is called, all it said, and the lines of it that stand. */
export function ChangeSection({ change, over, action, saysNoReason, headingRef }: {
  change: WikiChange;
  /** Beside `action`, over the title. */
  over: ReactNode;
  action: ReactNode;
  /** Says that the commit gives no reason; the page may have said so of all. */
  saysNoReason: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const t = useTranslations('wikiParts.part');
  return (
    <article data-testid="wiki-change" data-commit={change.commit}>
      <div className={cn('flex min-h-8 items-center justify-between gap-4', QUIET)}>
        <span className="min-w-0">{over}</span>
        {action}
      </div>
      <h2 ref={headingRef} tabIndex={-1} className={cn('mt-1.75 text-balance text-question leading-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] outline-none', wrapOf(change.title))}><Words text={change.title} /></h2>
      {change.paragraphs.length > 0 ? <Said paragraphs={change.paragraphs} /> : saysNoReason ? <p className={cn('mt-3', QUIET)}>{t('titlesNote')}</p> : null}
      <p className={cn('mt-5 flex flex-wrap gap-x-5 gap-y-1', QUIET)}>
        <span data-testid="wiki-change-lines" className="tabular-nums">{t('standing', { count: change.lines })}</span>
        {change.files.map(({ path, lines }) => (
          <span key={path} title={path} className="min-w-0 [overflow-wrap:anywhere]">
            <span className="font-mono text-code text-[color:var(--color-text-secondary)]">{shortPath(path)}</span>
            {change.files.length + change.moreFiles > 1 ? <span className="ml-1.5 whitespace-nowrap tabular-nums">{t('lines', { count: lines })}</span> : null}
          </span>
        ))}
        {change.moreFiles > 0 ? <span>{t('files', { count: change.moreFiles })}</span> : null}
      </p>
    </article>
  );
}

const BULLET = /^[-*•]\s+/;

/** The words of a commit as they were written: its lists stay lists, and `code` stands in mono. */
function Said({ paragraphs }: { paragraphs: readonly string[] }) {
  return (
    <div data-testid="wiki-change-said" className="mt-3 space-y-3 text-pretty text-reading leading-prose text-[color:var(--color-text-secondary)]">
      {paragraphs.map((text, at) =>
        BULLET.test(text) ? (
          <p key={at} className={cn("relative pl-4 before:absolute before:left-1 before:content-['•']", wrapOf(text))}><Words text={text.replace(BULLET, '')} /></p>
        ) : (
          <p key={at} className={wrapOf(text)}><Words text={text} /></p>
        ),
      )}
    </div>
  );
}
