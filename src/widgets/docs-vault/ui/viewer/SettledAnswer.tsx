import type { ReactNode } from 'react';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';

/** A person's answer where it stands in the document (`remarkAnswers`), with the day it was given. */
export function SettledAnswer({ children, title }: { children?: ReactNode; title?: string }) {
  return <figure data-testid="settled-answer" className="-mx-4 my-6 rounded-card bg-[color:var(--color-panel)] px-4 py-3.5 text-[color:var(--color-text-primary)]">
    <p className="max-w-[var(--measure-prose)] text-reading [overflow-wrap:anywhere] [word-break:keep-all]">{children}</p>
    {title ? <SettledDay>{title}</SettledDay> : null}
  </figure>;
}

/** The line that says an answer is in its document. */
export function SettledDay({ children }: { children: ReactNode }) {
  return <figcaption className="mt-2 flex items-center gap-2 text-body text-[color:var(--color-text-tertiary)]">
    <span aria-hidden className="grid flex-none place-items-center text-[color:var(--color-status-success)]"><DrawnCheck size={14} drawn={false} /></span>
    {children}
  </figcaption>;
}
