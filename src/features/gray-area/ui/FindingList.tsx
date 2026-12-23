import { ChevronRight } from 'lucide-react';
import type { ReactNode, RefCallback } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { RowButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { findingKey, joinedTo, type GrayAreaCandidate } from '../model/candidates';
import { DIVIDER, DocumentText, firstSentence, NOTE, PANEL_ROW, TEXT_ACT, useDays } from './panel-parts';

/** A name beside another one is cut here rather than by the box, which would take the words around it. */
const NAME_SHOWN = 18;
function shortName(name: string): string {
  const letters = [...name];
  return letters.length > NAME_SHOWN ? `${letters.slice(0, NAME_SHOWN - 1).join('').trimEnd()}…` : name;
}

interface Props {
  snapshot: GrayAreaSnapshot;
  rows: readonly GrayAreaCandidate[];
  nameOf: (slug: string) => string;
  onOpen: (row: GrayAreaCandidate) => void;
  /** The row the person came back from, to stand on again. */
  returnTo: { key: string; ref: RefCallback<HTMLElement> } | null;
  hidden: number;
  onRestore: () => void;
}

export function FindingList({ snapshot, rows, nameOf, onOpen, returnTo, hidden, onRestore }: Props) {
  const t = useTranslations('grayArea');
  const locale = useLocale();
  const { day } = useDays();
  const last: Record<GrayAreaCandidate['kind'], (row: GrayAreaCandidate) => ReactNode> = {
    'changed-source': (row) => {
      const drift = snapshot.drift.find((item) => item.slug === row.slug);
      if (!drift) return null;
      return <>
        <span className="shrink-0 tabular-nums">{day(drift.sourceChangedAt)}</span>
        {drift.subject ? <span className="min-w-0 truncate" title={drift.subject}>{drift.subject}</span> : null}
      </>;
    },
    'missing-link': () => t('rowLink'),
    'recorded-gap': () => t('rowGap'),
  };
  return (
    <ul className="divide-y divide-[color:var(--map-panel-divider)]">
      {rows.map((row) => {
        const key = findingKey(row);
        const node = snapshot.nodes.find((item) => item.slug === row.slug);
        const via = joinedTo(row);
        const sentence = row.kind === 'recorded-gap' ? row.statement : node?.definition;
        return (
          <li key={key}>
            <RowButton
              ref={key === returnTo?.key ? returnTo.ref : undefined}
              data-testid={`gray-area-${row.kind}`}
              className={cn(PANEL_ROW, 'flex-col items-stretch gap-0 px-4 py-3.5')} onClick={() => onOpen(row)}
            >
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 break-words text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{nameOf(row.slug)}</span>
                {via ? <span className={cn(NOTE, 'shrink-0')} title={nameOf(via)}>{t('rowVia', { name: `${shortName(nameOf(via))}${locale === 'ko' ? josa(nameOf(via), 'with') : ''}` })}</span> : null}
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--map-panel-text-tertiary)]" />
              </span>
              {sentence ? <DocumentText text={firstSentence(sentence, locale)} className="mt-1 line-clamp-2 text-body leading-body text-[color:var(--map-panel-text-primary)]" /> : null}
              <span className={cn(NOTE, 'mt-1.5 flex gap-2')}>{last[row.kind](row)}</span>
            </RowButton>
          </li>
        );
      })}
      {hidden > 0 ? (
        <li className={cn('px-4 py-3.5', DIVIDER)}>
          <button type="button" className={TEXT_ACT} onClick={onRestore}>{t('restore', { count: hidden })}</button>
        </li>
      ) : null}
    </ul>
  );
}
