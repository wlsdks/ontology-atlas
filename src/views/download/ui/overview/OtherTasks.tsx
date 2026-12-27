import { useLocale, useTranslations } from 'use-intl';

import { pieceSrc } from '../../model/work-pieces';
import { Piece } from './Piece';

/** The store's map as the app draws it, in CSS pixels (`scripts/download/gateway-capture/store-screens.mjs`). */
const MAP_SIZE = { width: 698, height: 262 } as const;

/** Two tasks changed one part of the code: the app's line that says so, beside the map that names the part. */
export function SamePartTask() {
  const t = useTranslations('download.samePart');
  const locale = useLocale();
  return (
    <section id="search" data-testid="gateway-same-part" aria-labelledby="gateway-same-part-title" className="overview-task">
      <h2 id="gateway-same-part-title" className="overview-heading">{t('title')}</h2>
      <div className="overview-frame overview-same-part mt-5">
        <Piece name="work-same-part" alt={t('alt')} testId="gateway-same-part-piece" />
        <img
          src={pieceSrc('store-map', locale)}
          {...MAP_SIZE}
          alt={t('mapAlt')}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full text-body leading-body text-[color:var(--color-text-tertiary)]"
        />
      </div>
      <p className="overview-prose mt-5">{t('body')}</p>
    </section>
  );
}

/** The task that asks for nothing. */
export function QuietTask() {
  const t = useTranslations('download.quiet');
  return (
    <section id="stock" data-testid="gateway-quiet" aria-labelledby="gateway-quiet-title" className="overview-task">
      <h2 id="gateway-quiet-title" className="overview-heading">{t('title')}</h2>
      <div className="mt-4 lg:max-w-[57.25rem]">
        <Piece name="work-stock-asked" narrow="work-stock-asked-narrow" alt={t('alt')} />
        <Piece name="work-stock-runs" narrow="work-stock-runs-narrow" alt={t('runsAlt')} />
      </div>
      <p className="overview-prose mt-3">{t('body')}</p>
    </section>
  );
}

/** The same app for an organization's work: the question the agent asks when it is taught a job. */
export function TeachSection() {
  const t = useTranslations('download.teach');
  return (
    <section data-testid="gateway-teach" aria-labelledby="gateway-teach-title" className="overview-task overview-teach">
      <div>
        <h2 id="gateway-teach-title" className="overview-heading">{t('title')}</h2>
        <p className="overview-prose mt-3">{t('body')}</p>
      </div>
      <Piece
        name="teach-question"
        narrow="teach-question-narrow"
        wideFrom="tablet"
        alt={t('alt')}
        className="overview-frame overview-teach-piece"
      />
    </section>
  );
}
