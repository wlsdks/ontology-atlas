import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Basis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { BasisStrokeSample, DiffersMark } from '@/widgets/organization-map';

/** What the key names: only what this process has. */
export interface FlowKeyContents {
  bases: Basis[];
  hollow: boolean;
  differs: boolean;
  notKnown: boolean;
}

const ROW = 'flex h-6 items-center gap-2 px-1.5';
const SAMPLE = 'flex w-7 flex-none items-center justify-center';

/**
 * The key at the drawing's bottom left, naming only what this process has: its accounts, the
 * hollow step only the written account has, where accounts differ, and what is not known. An
 * account's row shows that account alone while the pointer or the focus is on it; pressed, it
 * holds until pressed again or Escape.
 */
export function FlowKey({ contents, held, onHover, onHold, left }: {
  contents: FlowKeyContents;
  /** Where the drawing starts, right of the row names; the key stands there in one line. */
  left: number;
  held: Basis | null;
  onHover: (basis: Basis | null) => void;
  onHold: (basis: Basis | null) => void;
}) {
  const t = useTranslations('organization');
  const word = (basis: Basis) => (basis === 'written' ? t('map.onPaper') : t(basis));
  return (
    <div
      data-testid="flow-key"
      style={{ left }}
      className="absolute bottom-3 z-10 flex items-center gap-1 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-1 text-label leading-label text-[color:var(--color-text-tertiary)]"
    >
      {contents.bases.length > 0 ? (
        <ul aria-label={t('map.key')} className="flex items-center gap-0.5">
          {contents.bases.map((basis) => (
            <li key={basis}>
              <button
                type="button"
                data-testid="flow-key-basis"
                data-basis={basis}
                aria-pressed={held === basis}
                onPointerEnter={() => onHover(basis)}
                onPointerLeave={() => onHover(null)}
                onFocus={() => onHover(basis)}
                onBlur={() => onHover(null)}
                onClick={() => onHold(held === basis ? null : basis)}
                className={cn(
                  controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong' }),
                  'h-6 gap-2 px-1.5 text-label leading-label text-[color:var(--color-text-secondary)] aria-pressed:bg-[color:var(--color-overlay-2)] aria-pressed:text-[color:var(--color-text-primary)]',
                )}
              >
                <span className={SAMPLE}><BasisStrokeSample basis={basis} /></span>
                {word(basis)}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {contents.hollow || contents.differs || contents.notKnown ? (
        <ul className={cn('flex items-center gap-1', contents.bases.length > 0 && 'ml-0.5 border-l border-[color:var(--color-border-soft)] pl-1.5')}>
          {contents.hollow ? (
            <KeyRow sample={(
              <svg aria-hidden width="16" height="16" viewBox="0 0 16 16">
                <circle cx="8" cy="8" r="6.5" fill="none" stroke="var(--color-text-tertiary)" strokeWidth="1.1" strokeDasharray="2.6 2.2" />
              </svg>
            )}
            >
              {t('flow.onlyWritten')}
            </KeyRow>
          ) : null}
          {contents.differs ? <KeyRow sample={<DiffersMark />}>{t('map.differs')}</KeyRow> : null}
          {contents.notKnown ? (
            <KeyRow sample={(
              <NotKnownMark />
            )}
            >
              {t('map.notKnownYet')}
            </KeyRow>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function KeyRow({ sample, children }: { sample: ReactNode; children: ReactNode }) {
  return (
    <li className={ROW}>
      <span className={SAMPLE}>{sample}</span>
      <span>{children}</span>
    </li>
  );
}

/** The mark of a doer not known: the map's stub, a short line to an open ring. */
export function NotKnownMark() {
  return (
    <svg aria-hidden width="28" height="10" viewBox="0 0 28 10" className="flex-none text-[color:var(--organization-map-stub)]">
      <line x1="6" y1="5" x2="19" y2="5" stroke="currentColor" strokeWidth="1" />
      <circle cx="22" cy="5" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
