import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

import { listedFiles } from '../../lib/store-example/store-example';
import { STORE_PICTURES, storeExample, storePictureSrc } from '../../model/gateway-screens';

const { map: MAP } = STORE_PICTURES;

/**
 * One commit seen twice: the files it changed on the left, the features the app marked for it on
 * the right, their names over the app's own map. The map's marks fade in once, after the files have
 * been read; pointing at a name, or pressing it, lights the files that are its code. Both sides are
 * text, so the claim survives a picture that fails.
 */
export function StoreCommit() {
  const t = useTranslations('download.store');
  const locale = useLocale();
  const example = storeExample(locale);
  const { listed, more } = listedFiles(example);
  const [pressed, setPressed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const lit = pointed ?? pressed;

  return (
    <figure data-testid="gateway-store" className="overview-store min-w-0">
      <div className="overview-store-frame overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">
        <div className="min-w-0 px-5 py-4 max-lg:border-b lg:border-r border-[color:var(--color-border-soft)]">
          <p className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {t('files', { count: example.files.length })}
          </p>
          <p className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{t('commit', { subject: example.commit })}</p>
          <ul data-testid="gateway-store-files" className="mt-3 flex flex-col">
            {listed.map((file) => {
              const on = lit === null ? file.concept !== null : file.concept === lit;
              return (
                <li
                  key={file.path}
                  data-lit={on}
                  className={cn(
                    'flex items-baseline justify-between gap-4 font-mono text-body leading-[26px] transition-colors duration-[var(--motion-fast)]',
                    on ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
                  )}
                >
                  <span className="min-w-0 truncate" title={file.path}>{file.path}</span>
                  <span className="shrink-0 font-sans text-label tabular-nums">{t('lines', { lines: file.lines })}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('moreFiles', { count: more })}</p>
        </div>

        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 border-b border-[color:var(--color-border-soft)] px-5 py-2.5">
            <p className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {t('features', { count: example.concepts.length })}
            </p>
            <ul data-testid="gateway-store-features" className="flex min-w-0 flex-wrap items-center gap-x-4">
              {example.concepts.map(({ slug, title }) => (
                <li key={slug}>
                  <button
                    type="button"
                    aria-pressed={pressed === slug}
                    onClick={() => setPressed((now) => (now === slug ? null : slug))}
                    onPointerEnter={(event) => event.pointerType === 'mouse' && setPointed(slug)}
                    onPointerLeave={() => setPointed(null)}
                    className={cn(
                      'focus-ring inline-flex min-h-9 items-center gap-2 rounded-[var(--radius-control)] text-body-lg leading-body-lg font-[var(--font-weight-strong)] transition-colors duration-[var(--motion-fast)]',
                      lit === null || lit === slug ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
                    )}
                  >
                    <span aria-hidden className="size-3 rounded-full border-2 border-[color:var(--color-status-warning)]" />
                    {title}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="overview-store-map relative overflow-hidden bg-[color:var(--color-map-ground)]">
            <img src={storePictureSrc('mapBefore', locale)} width={MAP.width} height={MAP.height} alt="" aria-hidden decoding="async" />
            <img
              data-testid="gateway-store-map"
              src={storePictureSrc('map', locale)}
              width={MAP.width}
              height={MAP.height}
              alt={t('mapAlt')}
              decoding="async"
              className="overview-store-marks break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
            />
          </div>
        </div>
      </div>
      <figcaption className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-body leading-body text-[color:var(--color-text-tertiary)]">
        <span className="break-keep">{t('caption')}</span>
        <Link
          to="/$locale/sample/"
          data-testid="gateway-hero-web-cta"
          className={controlClass({ shape: 'link', tone: 'accent', className: 'touch-hit-expand text-body leading-body' })}
        >
          {t('openSample')}
        </Link>
      </figcaption>
    </figure>
  );
}
