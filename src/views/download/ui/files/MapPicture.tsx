import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { HERO_PICTURES, heroPictureSrc } from '../../model/gateway-screens';

/** The part of the Overview's window capture shown here, in its CSS pixels: no name is cut in either language. */
const CROP = { x: 262, y: 142, width: 578 };
/** The frame's inside, in CSS pixels. */
const FRAME = { width: 502, height: 311 };
const SCALE = FRAME.width / CROP.width;

/**
 * What the file opens: the map of this repository, cut to the ringed concept the lead's words describe.
 * The frame's size is fixed, so a picture that fails keeps it and shows the alt. Below `lg` the page is
 * one column and the Overview shows the app, so the picture is neither drawn nor fetched there.
 */
export function MapPicture() {
  const t = useTranslations('download');
  const locale = useLocale();
  /** A picture that failed is laid out as text, or the crop would push its alt out of the frame. */
  const [failed, setFailed] = useState(false);
  return (
    <figure
      data-testid="download-picture"
      className="w-[31.5rem] overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] max-lg:hidden"
    >
      <figcaption className="border-b border-[color:var(--color-border-soft)] px-4 py-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('hero.window.caption')}</figcaption>
      <div className="overflow-hidden" style={{ height: FRAME.height }}>
        <img
          // A failure before hydration fired no handler, so the element is asked once it mounts.
          ref={(image) => {
            if (image?.complete && image.naturalWidth === 0 && image.currentSrc) setFailed(true);
          }}
          onError={() => setFailed(true)}
          src={heroPictureSrc('window', locale)}
          width={HERO_PICTURES.window.width}
          height={HERO_PICTURES.window.height}
          alt={t('files.pictureAlt')}
          loading="lazy"
          decoding="async"
          className={cn('block break-keep text-body leading-body text-[color:var(--color-text-tertiary)]', failed ? 'h-full w-full p-4' : 'max-w-none')}
          style={failed ? undefined : {
            width: HERO_PICTURES.window.width * SCALE,
            height: HERO_PICTURES.window.height * SCALE,
            transform: `translate(${-CROP.x * SCALE}px, ${-CROP.y * SCALE}px)`,
          }}
        />
      </div>
    </figure>
  );
}
