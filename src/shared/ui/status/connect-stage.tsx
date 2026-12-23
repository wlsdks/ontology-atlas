import type { ReactNode } from 'react';
import { FolderGit2 } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The quiet second way in beside the stage's primary action. */
export const CONNECT_STAGE_LINK_CLASS = controlClass({
  shape: 'link',
  tone: 'secondary',
  hoverInk: 'strong',
  className: 'text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4',
});

export interface ConnectWordsProps {
  /** The code folder the screen will read, when one is named but cannot be read yet. */
  folder?: { name: string; path: string; testId?: string };
  /** Keep the folder line's height while no folder is named, for a screen whose folder can arrive after the first frame; it then fades in place. */
  reserveFolderLine?: boolean;
  title: ReactNode;
  body?: ReactNode;
  action: ReactNode;
  link?: ReactNode;
  note?: ReactNode;
}

/** The folder a stage would read, what the screen does with it, and the one way in. */
export function ConnectWords({ folder, reserveFolderLine = false, title, body, action, link, note }: ConnectWordsProps) {
  const reduced = usePrefersReducedMotion();
  return <>
    {folder ? <p data-preview-folder className={cn('mt-7 flex h-6 max-w-full min-w-0 items-center justify-center gap-2', reserveFolderLine && !reduced && 'preview-stage-rest-in')}>
      <FolderGit2 size={ICON_SIZE.lg} aria-hidden className="shrink-0 text-[color:var(--color-text-secondary)]" />
      <span className="shrink-0 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{folder.name}</span>
      <span data-testid={folder.testId} title={folder.path} className="min-w-0 truncate font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{folder.path}</span>
    </p> : reserveFolderLine && <p aria-hidden data-preview-folder="reserved" className="invisible mt-7 flex h-6 items-center justify-center gap-2">
      <FolderGit2 size={ICON_SIZE.lg} className="shrink-0" />
      <span className="text-body leading-body">&nbsp;</span>
    </p>}
    <h2 className={cn('text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]', folder || reserveFolderLine ? 'mt-3' : 'mt-[var(--stage-title-gap)]')}>{title}</h2>
    {body ? <p className="mt-3 max-w-[32.5rem] text-balance text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p> : null}
    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
      <div data-feature-stage-action>{action}</div>
      {link}
    </div>
    {note ? <div className="mt-3 flex max-w-md items-center justify-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">{note}</div> : null}
  </>;
}

/**
 * A screen with nothing to read until the person gives it a folder: the words and the one way in,
 * with no example before the press. The parent wears `PAGE_STAGE_FILL`.
 */
export function ConnectStage(props: ConnectWordsProps) {
  return <section data-testid="connect-stage" className="mx-auto my-auto flex w-full max-w-[var(--measure-stage-column)] flex-col items-center py-6 text-center [&>*:first-child]:mt-0">
    <ConnectWords {...props} />
  </section>;
}
