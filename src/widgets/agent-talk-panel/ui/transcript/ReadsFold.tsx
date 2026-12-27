import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { RowDisclosure } from '@/shared/ui';
import { CHAT_TOOL_TARGET_CLASS, ChatToolFold } from '@/shared/ui/agent-dock/chat-tool-row';

import type { FileStep } from '../file-step';
import type { TranscriptToolRow } from '../group-events';
import type { ReadStretch } from '../read-stretches';

const FOLD_WORDS: Record<FileStep['object'], 'sources' | 'pages' | 'files'> = { source: 'sources', page: 'pages', file: 'files' };

type Segment = { id: string; folds: boolean; rows: TranscriptToolRow[] };

/** The rows in their order, parted where one that never folds stands between those that do. */
function segmentsOf({ rows, apart }: ReadStretch): Segment[] {
  const segments: Segment[] = [];
  for (const row of rows) {
    const folds = !apart.has(row);
    const last = segments.at(-1);
    if (last && last.folds === folds) last.rows.push(row);
    else segments.push({ id: row.id, folds, rows: [row] });
  }
  return segments;
}

/**
 * A stretch of reads. Its rows close into one line that says how many files and names the first; the
 * line opens them again. `keepPlace` moves the conversation by what changed above the reader, so a
 * stretch that already scrolled past folds at once and nothing on screen moves.
 */
export function ReadsFold({ stretch, renderRow, keepPlace }: {
  stretch: ReadStretch;
  renderRow: (row: TranscriptToolRow) => ReactNode;
  keepPlace: (changedPx: number) => void;
}) {
  const t = useTranslations('acpChat');
  const id = useId();
  const { folded, paths } = stretch;
  const [opened, setOpened] = useState(false);
  // Set when the fold happened out of sight: the boxes mount closed instead of travelling there.
  const [atOnce, setAtOnce] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const wasFolded = useRef(folded);
  const bottomBefore = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (wasFolded.current === folded) return;
    wasFolded.current = folded;
    const box = boxRef.current;
    const scroller = box?.closest('[data-chat-scroller]');
    if (!folded || !box || !scroller) return;
    const place = box.getBoundingClientRect();
    if (place.top >= scroller.getBoundingClientRect().top) return;
    bottomBefore.current = place.bottom;
    setAtOnce(true);
  }, [folded]);

  useLayoutEffect(() => {
    const before = bottomBefore.current;
    if (!atOnce || before === null || !boxRef.current) return;
    bottomBefore.current = null;
    keepPlace(boxRef.current.getBoundingClientRect().bottom - before);
  }, [atOnce, keepPlace]);

  const words = FOLD_WORDS[stretch.object];
  const rest = paths.length - 1;
  return (
    <div ref={boxRef} data-acp-entry="reads" data-reads-folded={folded} className="-my-px flex flex-col">
      <RowDisclosure key={atOnce ? 'line-at-once' : 'line'} open={folded} id={`${id}-line`}>
        <div className="py-px">
          <ChatToolFold
            data-testid="acp-chat-reads-fold"
            open={opened}
            onOpenChange={setOpened}
            label={t(`reads.${words}`, { count: paths.length })}
            target={
              <span className={CHAT_TOOL_TARGET_CLASS} title={paths.join('\n')}>
                {' · '}
                {rest > 0 ? t('reads.andMore', { path: paths[0] ?? '', count: rest }) : paths[0]}
              </span>
            }
            outcome={t('toolOutcome.done')}
          />
        </div>
      </RowDisclosure>
      {segmentsOf(stretch).map((segment) => {
        const rows = segment.rows.map((row) => <div key={row.id} className="py-px">{renderRow(row)}</div>);
        return segment.folds
          ? <RowDisclosure key={`${segment.id}${atOnce ? '-at-once' : ''}`} open={!folded || opened} id={`${id}-${segment.id}`}>{rows}</RowDisclosure>
          : <div key={segment.id}>{rows}</div>;
      })}
    </div>
  );
}
