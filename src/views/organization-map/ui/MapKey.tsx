import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { linkStroke, type OrganizationMapBasis } from '@/widgets/organization-map';

const SAMPLE_WIDTH = 28;
const OUTLINE = 'fill-[color:var(--organization-map-node-fill)] stroke-[color:var(--organization-map-glyph)]';

/** A basis drawn as the map draws its line, for the key and the panel. */
export function BasisStrokeSample({ basis }: { basis: OrganizationMapBasis }) {
  const stroke = linkStroke([basis]);
  return (
    <svg aria-hidden width={SAMPLE_WIDTH} height="8" viewBox={`0 0 ${SAMPLE_WIDTH} 8`} className="flex-none text-[color:var(--organization-map-link-lit)]">
      <line
        x1="1"
        y1="4"
        x2={SAMPLE_WIDTH - 1}
        y2="4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap={stroke === 'dotted' ? 'round' : 'butt'}
        strokeDasharray={stroke === 'dashed' ? '5 4' : stroke === 'dotted' ? '0.01 4.2' : undefined}
      />
    </svg>
  );
}

/** The three outlines the map gives a document's family, at the key's size. */
function FamilySample({ outline }: { outline: 'square' | 'disc' | 'diamond' }) {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" className="flex-none">
      {outline === 'square' ? <rect x="2" y="2" width="12" height="12" rx="3.2" className={OUTLINE} /> : null}
      {outline === 'disc' ? <circle cx="8" cy="8" r="6.5" className={OUTLINE} /> : null}
      {outline === 'diamond' ? <rect x="3.5" y="3.5" width="9" height="9" rx="1.8" transform="rotate(45 8 8)" className={OUTLINE} /> : null}
    </svg>
  );
}

/**
 * What the key covers at the stage's bottom (its row, the lit strokes' row over it and the inset),
 * which the camera and a card docked at the bottom keep clear.
 */
export const KEY_INSET_PX = 64;

/**
 * The map's quiet key in one row at the bottom centre of the free stage (between the list at
 * `leftPx` and what covers `rightPx`), on no ground of its own: the three outlines and what they
 * hold, a small mark and a large one for how many lines meet a document, where accounts differ, and
 * a not-known stub. While a line is lit (`lit`), the three strokes a lit line takes by its basis
 * ease in over its middle, above the row, so the row itself never moves and nothing reaches
 * under the panel.
 */
export function MapKey({ lit = false, leftPx, rightPx }: { lit?: boolean; leftPx: number; rightPx: number }) {
  const t = useTranslations('organization');
  return (
    <div
      data-testid="organization-map-key"
      data-lit={lit}
      className="pointer-events-none absolute bottom-3 z-10 flex justify-center text-label leading-label text-[color:var(--color-text-tertiary)]"
      style={{ left: leftPx, right: rightPx }}
    >
      <div className="relative">
        <ul aria-label={t('map.key')} className="flex items-center gap-4 whitespace-nowrap">
          <KeyRow sample={<FamilySample outline="square" />}>{t('map.keyWho')}</KeyRow>
          <KeyRow sample={<FamilySample outline="disc" />}>{t('map.keyWhat')}</KeyRow>
          <KeyRow sample={<FamilySample outline="diamond" />}>{t('map.keyIntent')}</KeyRow>
          <KeyRow
            sample={(
              <svg aria-hidden width={SAMPLE_WIDTH} height="16" viewBox={`0 0 ${SAMPLE_WIDTH} 16`} className="flex-none">
                <circle cx="5" cy="8" r="3.5" className={OUTLINE} />
                <circle cx="19" cy="8" r="7" className={OUTLINE} />
              </svg>
            )}
          >
            {t('map.keyMoreLines')}
          </KeyRow>
          <KeyRow
            sample={(
              <svg aria-hidden width={SAMPLE_WIDTH} height="14" viewBox={`0 0 ${SAMPLE_WIDTH} 14`} className="flex-none text-[color:var(--organization-map-differs)]">
                <line x1="1" y1="7" x2={SAMPLE_WIDTH - 1} y2="7" stroke="currentColor" strokeWidth="1.2" />
                <circle cx={SAMPLE_WIDTH / 2} cy="7" r="6" fill="var(--organization-map-ground)" stroke="currentColor" strokeWidth="1" />
                <path d={`M${SAMPLE_WIDTH / 2 - 2.5} 5.5h5M${SAMPLE_WIDTH / 2 - 2.5} 8.5h5M${SAMPLE_WIDTH / 2 - 1.5} 10.5l3 -7`} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
              </svg>
            )}
          >
            {t('map.differs')}
          </KeyRow>
          <KeyRow
            sample={(
              <svg aria-hidden width={SAMPLE_WIDTH} height="10" viewBox={`0 0 ${SAMPLE_WIDTH} 10`} className="flex-none text-[color:var(--organization-map-stub)]">
                <line x1="6" y1="5" x2="19" y2="5" stroke="currentColor" strokeWidth="1" />
                <circle cx="22" cy="5" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
              </svg>
            )}
          >
            {t('map.notKnownYet')}
          </KeyRow>
        </ul>
        <ul
          aria-hidden={!lit}
          data-testid="organization-map-key-bases"
          className={`absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-4 whitespace-nowrap transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none ${lit ? 'opacity-100' : 'opacity-0'}`}
        >
          <KeyRow sample={<BasisStrokeSample basis="seen" />}>{t('seen')}</KeyRow>
          <KeyRow sample={<BasisStrokeSample basis="written" />}>{t('map.onPaper')}</KeyRow>
          <KeyRow sample={<BasisStrokeSample basis="said" />}>{t('said')}</KeyRow>
        </ul>
      </div>
    </div>
  );
}

function KeyRow({ sample, children }: { sample: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="flex items-center justify-center">{sample}</span>
      <span>{children}</span>
    </li>
  );
}
