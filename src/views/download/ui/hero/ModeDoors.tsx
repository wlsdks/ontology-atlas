import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN } from '@/shared/lib/public-pages/gateway-frame';
import { type Door, DOOR_PICTURE_PIXELS, doorPictureSrc } from '../../model/gateway-screens';

const DOORS: readonly Door[] = ['code', 'fde'];
const POINTS = { code: ['map', 'mcp', 'decide'], fde: ['today', 'map', 'deliver'] } as const satisfies Record<Door, readonly string[]>;

/**
 * The two kinds of folder as two equal doors, Codebase first. Each door is one column of a shared
 * subgrid (`.gateway-door`), so titles, lines, pictures and captions sit on the same rows and the
 * doors keep one height. Type alone ranks them: no icon, pill or box, and nothing moves. The
 * pictures load eagerly: they are the first screen's subject.
 */
export function ModeDoors() {
  const t = useTranslations('download.doors');
  const locale = useLocale();

  return (
    <div id="modes" className={cn(PAGE_COLUMN, 'mt-[var(--gateway-block-gap)] min-w-0 scroll-mt-24')}>
      <ul aria-label={t('label')} data-testid="gateway-doors" className="gateway-doors">
        {DOORS.map((door) => (
          <li key={door} data-testid={`gateway-door-${door}`} className="gateway-door">
            <h2 className="break-keep text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
              {t(`${door}.title`)}
            </h2>
            <p className="mt-2 max-w-[34rem] break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]">
              {t(`${door}.for`)}
            </p>
            <figure className="gateway-door-figure">
              <div className="gateway-door-picture overflow-hidden rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-canvas)]">
                <img
                  src={doorPictureSrc(door, locale)}
                  width={DOOR_PICTURE_PIXELS.width / 2}
                  height={DOOR_PICTURE_PIXELS.height / 2}
                  alt={t(`${door}.alt`)}
                  decoding="async"
                  fetchPriority="high"
                />
              </div>
              <figcaption className="mt-3 break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-tertiary)]">
                {t(`${door}.caption`)}
              </figcaption>
            </figure>
            <div className="mt-6 min-w-0">
              <p className="max-w-[40rem] break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                {t(`${door}.body`)}
              </p>
              <ul className="mt-4 grid max-w-[40rem] gap-3">
                {POINTS[door].map((point) => (
                  <li
                    key={point}
                    className="border-t border-[color:var(--color-divider)] pt-3 break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]"
                  >
                    {t(`${door}.points.${point}`)}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
