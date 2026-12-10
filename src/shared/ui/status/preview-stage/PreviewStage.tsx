import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { FolderGit2 } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PREVIEW_SPRING, ms, runEnd, type PreviewRun } from './preview-clock';
import { PreviewCopyContext, type PreviewCopy } from './preview-copy';
import { SPECIMENS, type SpecimenName } from './specimens/registry';

/** The quiet second way in beside the stage's primary action. */
export const PREVIEW_STAGE_LINK_CLASS = controlClass({
  shape: 'link',
  tone: 'secondary',
  hoverInk: 'strong',
  className: 'atlas-touch-floor text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4',
});

/** The house springs, written once on the plate for every part that rides one. */
const SPRING_STYLE = {
  '--preview-spring-control': PREVIEW_SPRING.control.easing,
  '--preview-spring-control-ms': ms(PREVIEW_SPRING.control.durationMs),
  '--preview-spring-surface': PREVIEW_SPRING.surface.easing,
  '--preview-spring-surface-ms': ms(PREVIEW_SPRING.surface.durationMs),
  '--preview-lean-ms': ms(PREVIEW_SPRING.surface.halfMs * 2),
} as CSSProperties;

/**
 * A screen with nothing to read yet: a plate drawing what the screen shows once connected, on
 * sample data and labelled as a sample, then the words and the one way in. Only the plate's contents
 * move, once (arrive, assemble, rest); hovering or focusing the action replays the assemble beat.
 * The parent wears `PAGE_STAGE_FILL`.
 */
export function PreviewStage({ specimen, copy, folder, reserveFolderLine = false, title, body, action, link, note, ...rest }: {
  specimen: SpecimenName;
  /** The host's `useTranslations('previewStage')`: the badge, the plate's label and every word drawn on it. */
  copy: PreviewCopy;
  /** The code folder the screen will read, when one is named but cannot be read yet. */
  folder?: { name: string; path: string; testId?: string };
  /** Keep the folder line's height while no folder is named, for a screen whose folder can arrive after the first frame; it then fades in place. */
  reserveFolderLine?: boolean;
  title: ReactNode;
  body?: ReactNode;
  action: ReactNode;
  link?: ReactNode;
  note?: ReactNode;
  [data: `data-${string}`]: string | boolean | undefined;
}) {
  const t = copy;
  const reduced = usePrefersReducedMotion();
  const { Specimen, timeline } = SPECIMENS[specimen];
  const [run, setRun] = useState<PreviewRun>({ kind: 'arrive', id: 0 });
  const [rested, setRested] = useState(false);
  const resting = reduced || rested;
  const shown: PreviewRun = reduced ? { kind: 'still', id: run.id } : run;

  useEffect(() => {
    if (reduced) return;
    const timer = window.setTimeout(() => setRested(true), runEnd(timeline, run.kind));
    return () => window.clearTimeout(timer);
  }, [reduced, run, timeline]);

  const replay = () => {
    if (!resting || reduced) return;
    // In the same render as the run, so the leaving layer is there on the replay's first frame.
    setRested(false);
    setRun(previous => ({ kind: 'replay', id: previous.id + 1 }));
  };

  return <section {...rest} data-testid="preview-stage" data-specimen={specimen} data-reduced-motion={reduced} data-resting={resting}
    className="mx-auto my-auto flex w-full max-w-[var(--measure-stage-column)] flex-col items-center py-6 text-center">
    <figure role="img" aria-label={t('plateLabel')} data-preview-run={shown.kind} style={SPRING_STYLE}
      className="motion-preview-stage relative m-0 w-full rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-[var(--card-pad)] pt-12 pb-[var(--card-pad)] text-left">
      <span className="absolute top-3 left-[var(--card-pad)] inline-flex h-5 items-center gap-1.5 rounded-micro border border-[color:var(--color-border-strong)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
        <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-indigo-accent)]" />
        {t('sample')}
      </span>
      <PreviewCopyContext value={copy}>
        <div key={`${reduced}-${shown.id}`} className={cn('relative', reduced && 'preview-stage-rest-in')}>
          <Specimen run={shown} />
          {shown.kind === 'replay' && !resting && <div aria-hidden className="preview-stage-layer-out absolute inset-0">
            <Specimen run={{ kind: 'still', id: shown.id }} layer="assemble" />
          </div>}
        </div>
      </PreviewCopyContext>
    </figure>
    {folder ? <p data-preview-folder className={cn('mt-7 flex max-w-full min-w-0 items-center justify-center gap-2', reserveFolderLine && 'preview-stage-rest-in')}>
      <FolderGit2 size={ICON_SIZE.lg} aria-hidden className="shrink-0 text-[color:var(--color-text-secondary)]" />
      <span className="shrink-0 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{folder.name}</span>
      <span data-testid={folder.testId} title={folder.path} className="min-w-0 truncate font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{folder.path}</span>
    </p> : reserveFolderLine && <p aria-hidden data-preview-folder="reserved" className="invisible mt-7 flex items-center justify-center gap-2">
      <FolderGit2 size={ICON_SIZE.lg} className="shrink-0" />
      <span className="text-body leading-body">&nbsp;</span>
    </p>}
    <h2 className={cn('text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]', folder || reserveFolderLine ? 'mt-3' : 'mt-[var(--stage-title-gap)]')}>{title}</h2>
    {body ? <p className="mt-3 max-w-[32.5rem] text-balance text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p> : null}
    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
      <div data-feature-stage-action onPointerEnter={replay} onFocus={replay}>{action}</div>
      {link}
    </div>
    {note ? <div className="mt-3 flex max-w-md items-center justify-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">{note}</div> : null}
  </section>;
}
