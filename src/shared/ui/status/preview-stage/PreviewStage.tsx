import { useEffect, useState, type CSSProperties } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { ConnectWords, type ConnectWordsProps } from '../connect-stage';
import { PREVIEW_SPRING, ms, runEnd, type PreviewRun } from './preview-clock';
import { PreviewCopyContext, type PreviewCopy } from './preview-copy';
import { SPECIMENS, type SpecimenName } from './specimens/registry';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** The house springs, written once on the plate for every part that rides one. */
const SPRING_STYLE = {
  '--preview-spring-control': PREVIEW_SPRING.control.easing,
  '--preview-spring-control-ms': ms(PREVIEW_SPRING.control.durationMs),
  '--preview-spring-surface': PREVIEW_SPRING.surface.easing,
  '--preview-spring-surface-ms': ms(PREVIEW_SPRING.surface.durationMs),
} as CSSProperties;

/**
 * A screen with nothing to read yet: a plate drawing what the screen shows once connected, on
 * sample data and labelled as a sample, then the words and the one way in. Only the plate's contents
 * move, once per mount (arrive, assemble, rest), so nothing moves at the moment of deciding.
 * The parent wears `PAGE_STAGE_FILL`.
 */
export function PreviewStage({ specimen, copy, folder, reserveFolderLine, title, body, action, link, note, ...rest }: ConnectWordsProps & {
  specimen: SpecimenName;
  /** The host's `useTranslations('previewStage')`: the badge, the plate's label and every word drawn on it. */
  copy: PreviewCopy;
  [data: `data-${string}`]: string | boolean | undefined;
}) {
  const t = copy;
  const reduced = usePrefersReducedMotion();
  const { Specimen, timeline } = SPECIMENS[specimen];
  const [rested, setRested] = useState(false);
  const resting = reduced || rested;
  // At rest the plate draws its still form: the same pixels, without the arrival's hidden in-flight parts.
  const shown: PreviewRun = { kind: resting ? 'still' : 'arrive' };

  useEffect(() => {
    if (reduced) return;
    const timer = holdFor(() => setRested(true), runEnd(timeline, 'arrive'));
    return () => timer();
  }, [reduced, timeline]);

  return <section {...rest} data-testid="preview-stage" data-specimen={specimen} data-reduced-motion={reduced} data-resting={resting}
    className="mx-auto my-auto flex w-full max-w-[var(--measure-stage-column)] flex-col items-center py-6 text-center [@media(max-height:767px)]:pt-3 [@media(max-height:767px)]:pb-1">
    <figure role="img" aria-label={t('plateLabel')} data-preview-run={shown.kind} style={SPRING_STYLE}
      className="motion-preview-stage relative m-0 w-full rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-[var(--card-pad)] pt-12 pb-[var(--card-pad)] text-left">
      <span className="absolute top-3 left-[var(--card-pad)] inline-flex h-5 items-center gap-1.5 rounded-micro border border-[color:var(--color-border-strong)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
        <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-indigo-accent)]" />
        {t('sample')}
      </span>
      <PreviewCopyContext value={copy}>
        {/* Under Reduce Motion the still plate stands from its first frame: nothing on the stage animates. */}
        <div key={String(reduced)} className="relative">
          <Specimen run={shown} />
        </div>
      </PreviewCopyContext>
    </figure>
    <ConnectWords folder={folder} reserveFolderLine={reserveFolderLine} title={title} body={body} action={action} link={link} note={note} />
  </section>;
}
