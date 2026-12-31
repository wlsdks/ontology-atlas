import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { PartPlace } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useRelationWords, type RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { LiveAnnouncer } from '@/shared/ui/status/live-announcer';
import { MapListPanel } from '@/shared/ui/surfaces/map-list-panel';

import type { LensNote, LensStand } from '../model/lens-stand';
import { useSteadyReading } from '../model/use-steady-reading';
import { HowCounted } from './HowCounted';
import { LineRows } from './LineRows';
import { NoLines } from './NoLines';
import { SeeTickets } from './SeeTickets';
import { PRIMARY, SECONDARY, TERTIARY } from './tones';

const TITLE_ID = 'outside-lens-title';

export interface OutsideLensProps {
  stand: LensStand;
  /** The last reading failed, and what is shown is from before it. */
  isStale: boolean;
  /** Why the chosen line is not seen as it is said. */
  note: LensNote | null;
  pointedKey: string | null;
  /** A place as every screen names it. */
  placeName: (place: PartPlace) => string;
  /** The lens was opened for one line, whose row takes the focus. */
  isForOneLine: boolean;
  onChoose: (key: string) => void;
  onPoint: (key: string | null) => void;
  onAgain: () => void;
  onAllow: () => void;
  onClose: () => void;
}

/** The lines of the map as a list: which scopes tickets often went beyond, and the sentence of the one chosen. It renders and reports presses. */
export function OutsideLens({ stand: now, isStale, note, pointedKey, placeName, isForOneLine, onChoose, onPoint, onAgain, onAllow, onClose }: OutsideLensProps) {
  const t = useTranslations('tickets');
  const linesTitle = useTranslations('topology.outside')('title');
  const isKorean = useLocale() === 'ko';
  const { stand, isQuiet } = useSteadyReading(now);
  const told = 'told' in stand ? stand.told : null;
  const names = useRelationWords(placeName, told);
  const panel = useRef<HTMLElement>(null);
  useFocusOnOpen(panel, isForOneLine, stand.kind === 'lines');

  const isFew = told?.standing.kind === 'few';
  const title = isFew ? t('relations.titleFew') : linesTitle;
  const isCompared = stand.kind === 'lines' || (stand.kind === 'told' && stand.told.standing.kind === 'no-line');
  const basis = told && isCompared ? t('relations.basis', { n: told.basis.compared }) : null;
  const came = stand.kind === 'lines' ? names.workSaid(stand.chosen.line) : null;
  return (
    <>
      <LiveAnnouncer message={useSaid(stand, basis === null ? title : `${title}, ${basis}`, names)} />
      <MapListPanel
        ref={panel}
        tabIndex={-1}
        titleId={TITLE_ID}
        title={title}
        wrapTitle
        line={basis}
        headerEnd={isStale && told ? <p role="status" className="mt-0.5 text-label text-[color:var(--map-panel-text-secondary)]">{t('stale')}</p> : null}
        closeLabel={t('relations.close')}
        onClose={onClose}
        data-testid="outside-lens"
        data-stand={stand.kind}
        className={cn('outline-none', isKorean && 'break-keep')}
        footer={stand.kind === 'lines' ? (
          <>
            <div data-testid="outside-lens-chosen" className="flex flex-col gap-2 px-[var(--map-panel-pad)] py-3">
              <p data-testid="outside-lens-sentence" className={cn('text-pretty text-body [overflow-wrap:anywhere]', PRIMARY)}>{names.saidRich(stand.chosen.line, 'text-code')}</p>
              {came === null ? null : <p data-testid="outside-lens-work" className={cn('text-pretty text-label tabular-nums', SECONDARY)}>{came}</p>}
              <SeeTickets line={stand.chosen.line.key} />
              {note === null ? null : <p data-testid="outside-lens-note" className={cn('text-pretty text-label', TERTIARY)}><NoteText note={note} /></p>}
            </div>
            <div className="border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-2.5"><HowCounted told={stand.told} /></div>
          </>
        ) : null}
      >
        {stand.kind === 'lines' ? <LineRows rows={stand.rows} weaker={stand.weaker} chosenKey={stand.chosen.line.key} pointedKey={pointedKey} names={names} onChoose={onChoose} onPoint={onPoint} />
        : isQuiet ? null
        : <NoLines stand={stand} names={names} onAgain={onAgain} onAllow={onAllow} />}
      </MapListPanel>
    </>
  );
}

function NoteText({ note }: { note: LensNote }) {
  const t = useTranslations('topology.outside');
  switch (note.kind) {
    case 'why': return t('why');
    case 'sameDisc': return t('sameDisc', { p: note.disc });
    case 'folded': return t('folded', { a: note.end, p: note.disc });
  }
}

/** The panel takes the focus as it opens; opened for one line, its row does, unless the person went elsewhere meanwhile. */
function useFocusOnOpen(panel: { readonly current: HTMLElement | null }, isForOneLine: boolean, hasRows: boolean) {
  /** Where the focus was as the lens opened; `null` once it was led. */
  const before = useRef<{ element: Element | null } | null>(null);
  const isDone = useRef(false);
  useEffect(() => {
    before.current ??= { element: document.activeElement };
    if (isDone.current || (isForOneLine && !hasRows)) return;
    isDone.current = true;
    const { activeElement } = document;
    if (isForOneLine && activeElement !== document.body && activeElement !== before.current.element) return;
    const target = isForOneLine ? panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]') : panel.current;
    target?.focus({ preventScroll: true });
  }, [panel, isForOneLine, hasRows]);
}

/** What a voice is told: the answer as it comes, and then each line that is chosen. */
function useSaid(stand: LensStand, answer: string, names: RelationWords): string {
  const kind = stand.kind;
  const key = stand.kind === 'lines' ? stand.chosen.line.key : null;
  const [seen, setSeen] = useState({ kind, key, isChosen: false });
  if (seen.kind !== kind) setSeen({ kind, key, isChosen: false });
  else if (seen.key !== key) setSeen({ kind, key, isChosen: true });
  if (stand.kind === 'reading') return '';
  return stand.kind === 'lines' && seen.isChosen ? names.said(stand.chosen.line) : answer;
}
