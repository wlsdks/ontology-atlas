import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN } from '@/shared/lib/public-pages/gateway-frame';
import { createDoorSequence } from '../../model/door-motion';
import type { Door } from '../../model/gateway-screens';
import { DoorFigure } from './DoorFigure';

const DOORS: readonly Door[] = ['code', 'fde'];
const POINTS = { code: ['map', 'mcp', 'decide'], fde: ['today', 'map', 'deliver'] } as const satisfies Record<Door, readonly string[]>;

/**
 * The two kinds of folder as two stacked sections, Codebase first: the developer's moment leads and
 * the organization folder follows lower on the page. From `lg` each section is one row, words on the
 * left and the picture on the right at no less than 0.8 of its crop (`.gateway-door`); below it the
 * picture sits between the body and the points. Each picture plays its change once when it comes into
 * view (`DoorFigure`), and loads eagerly: the Codebase picture is part of the first screen.
 */
export function ModeDoors() {
  const t = useTranslations('download.doors');
  const locale = useLocale();
  const [sequence] = useState(createDoorSequence);

  return (
    <div id="modes" data-testid="gateway-doors" className={cn(PAGE_COLUMN, 'gateway-doors mt-[var(--gateway-block-gap)] min-w-0 scroll-mt-24')}>
      {DOORS.map((door) => (
        <section key={door} aria-labelledby={`gateway-door-${door}-title`} data-testid={`gateway-door-${door}`} className="gateway-door">
          <h2
            id={`gateway-door-${door}-title`}
            className="gateway-door-title break-keep [text-wrap:balance] text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
          >
            {t(`${door}.title`)}
          </h2>
          <p className="gateway-door-body mt-3 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            {t(`${door}.body`)}
          </p>
          <DoorFigure
            door={door}
            locale={locale}
            sequence={sequence}
            cue={t.rich(`${door}.cue`, {
              file: (chunks) => <code className="font-mono text-[color:var(--color-text-secondary)]">{chunks}</code>,
            })}
            alt={t(`${door}.alt`)}
            caption={t(`${door}.caption`)}
            replayLabel={t('replay')}
          />
          <ul className="gateway-door-points mt-4 grid max-w-[40rem] content-start gap-3">
            {POINTS[door].map((point) => (
              <li
                key={point}
                className="max-w-[var(--measure-prose)] border-t border-[color:var(--color-divider)] pt-3 break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]"
              >
                {t(`${door}.points.${point}`)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
