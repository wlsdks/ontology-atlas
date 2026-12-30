import { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { FileRead, Line, Row } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { Chip, CloseButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useCommitAge } from '@/widgets/work-monitor';

import type { SharedFile } from '../../../model/board/shared-files';
import { canBeAlike, changesAloneOf, placesOf, verdictOf, type Place } from '../../../model/board/two-changes';
import { fileAnswerOf } from '../../../model/work/file-answer';
import { FileLines } from '../file/FileLines';
import { FileSentence } from '../file/FileSentence';
import { Lines } from '../Lines';
import { FOCUS_CLASS } from '../work-classes';
import { MeetsGlyph } from './MeetsGlyph';
import { useComparedFile } from './use-compared-file';
import { basename } from './use-now-words';

export interface ComparedSide {
  name: string;
  folder: string;
}

export interface Comparison {
  here: ComparedSide;
  there: ComparedSide;
  /** The files both had changed as the comparison was opened. */
  files: readonly SharedFile[];
}

const CODE_CLASS = 'min-w-0 overflow-hidden py-2.5 font-terminal text-terminal leading-terminal [font-variant-ligatures:none] [tab-size:2]';
const TWO_CLASS = 'grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-3 @min-[44rem]/panel:grid-cols-2';
const CARD_CLASS = 'rounded-panel bg-[color:var(--color-frame)]';
const HEADING_CLASS = 'mb-3 flex items-baseline gap-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

const rowsIn = (read: FileRead): readonly Row[] | null => (read.kind === 'read' && read.file.shows.kind === 'rows' ? read.file.shows.rows : null);

function placesIn(here: FileRead, there: FileRead): Place[] | null {
  const [hereRows, thereRows] = [rowsIn(here), rowsIn(there)];
  if (here.kind !== 'read' || there.kind !== 'read' || !hereRows || !thereRows) return null;
  return placesOf(hereRows, thereRows, canBeAlike(here.file, there.file));
}

function Code({ lines }: { lines: readonly Line[] }) {
  const blocks = useMemo(() => lines.map((line) => ({ is: 'line' as const, line })), [lines]);
  return <div className={CODE_CLASS}><FileLines blocks={blocks} isWhole={false} onOpenFold={() => undefined} /></div>;
}

function SideHead({ name, read }: { name: string; read: FileRead }) {
  const ago = useTranslations('workStatus.age');
  const age = useCommitAge();
  const file = read.kind === 'read' ? read.file : null;
  const [openedAtMs] = useState(() => Date.now());
  const shows = file?.shows.kind === 'rows' ? file.shows : null;
  return (
    <div className="flex min-w-0 items-baseline gap-2.5">
      <h4 title={name} className="min-w-0 truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</h4>
      {shows ? <Lines sum={{ added: shows.added, removed: shows.removed }} /> : null}
      {file?.changedAt ? <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{ago('ago', { age: age(Math.max(0, openedAtMs - Date.parse(file.changedAt))) })}</span> : null}
    </div>
  );
}

function Alone({ sides, lines }: { sides: readonly ComparedSide[]; lines: readonly (readonly Line[][])[] }) {
  const t = useTranslations('workStatus.board.compare');
  const shown = sides.flatMap((side, index) => (lines[index]!.length > 0 ? [{ side, own: lines[index]! }] : []));
  if (shown.length === 0) return null;
  return (
    <section data-testid="compare-alone" className={shown.length === 2 ? TWO_CLASS : undefined}>
      {shown.map(({ side, own }) => (
        <div key={side.folder} className="min-w-0">
          <h3 className={HEADING_CLASS}><span className="min-w-0 truncate">{t('onlyIn', { name: side.name })}</span><span className="flex-none font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{own.length}</span></h3>
          <div className="grid gap-3">{own.map((each) => <div key={`${each[0]!.before} ${each[0]!.after}`} className={CARD_CLASS}><Code lines={each} /></div>)}</div>
        </div>
      ))}
    </section>
  );
}

/** The two sides of one file, the lines both changed first. */
function TwoChanges({ here, there, comparison, hadOneText, onAgain }: { here: FileRead; there: FileRead; comparison: Comparison; hadOneText: boolean; onAgain: () => void }) {
  const t = useTranslations('workStatus.board.compare');
  const [hereRows, thereRows] = [rowsIn(here), rowsIn(there)];
  const places = useMemo(() => (hadOneText ? placesIn(here, there) : null), [hadOneText, here, there]);
  const sides = [comparison.here, comparison.there];
  if (places === null) {
    const isBothRows = hereRows !== null && thereRows !== null;
    return (
      <>
        {isBothRows ? <p data-testid="compare-says" data-says="unknown" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('unknown')}</p> : null}
        <div className={TWO_CLASS}>
          {[{ side: sides[0]!, read: here, rows: hereRows }, { side: sides[1]!, read: there, rows: thereRows }].map(({ side, read, rows }) => (
            <div key={side.folder} className="grid min-w-0 content-start gap-3">
              <SideHead name={side.name} read={read} />
              {rows ? changesAloneOf(rows).map((lines) => <div key={`${lines[0]!.before} ${lines[0]!.after}`} className={CARD_CLASS}><Code lines={lines} /></div>) : <div className={cn(CARD_CLASS, 'py-3')}><FileSentence answer={fileAnswerOf(read)} onAgain={onAgain} /></div>}
            </div>
          ))}
        </div>
      </>
    );
  }
  const of = (is: Place['is']) => places.filter((place) => place.is === is);
  const [both, alike] = [of('both'), of('alike')];
  const says = verdictOf(places);
  return (
    <>
      <p data-testid="compare-says" data-says={says} className="flex items-center gap-2.5 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {says === 'same' ? <MeetsGlyph /> : <Check size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-status-success)]" />}
        <span className="min-w-0 break-keep">{t(`says.${says}`, { count: both.length })}</span>
      </p>
      {both.length > 0 ? (
        <section data-testid="compare-both" className="grid gap-3">
          {both.map((place, index) => (
            <div key={`${place.here[0]?.before} ${place.here[0]?.after}`} className={TWO_CLASS}>
              {[{ side: comparison.here, read: here, lines: place.here }, { side: comparison.there, read: there, lines: place.there }].map(({ side, read, lines }) => (
                <div key={side.folder} className="flex min-w-0 flex-col gap-3">
                  {/* Beside each other the first pair names both columns; one above the other, each card says whose it is. */}
                  <div className={index === 0 ? undefined : '@min-[44rem]/panel:hidden'}><SideHead name={side.name} read={read} /></div>
                  <div className={cn(CARD_CLASS, 'flex-1')}><Code lines={lines} /></div>
                </div>
              ))}
            </div>
          ))}
        </section>
      ) : null}
      <Alone sides={sides} lines={[of('here').map(({ here: lines }) => lines), of('there').map(({ there: lines }) => lines)]} />
      {alike.length > 0 && says !== 'alike' ? <h3 className={cn(HEADING_CLASS, '-mb-5')}>{t('alike')}</h3> : null}
      {alike.map((place) => <div key={`${place.here[0]?.before} ${place.here[0]?.after}`} data-testid="compare-alike" className={CARD_CLASS}><Code lines={place.here} /></div>)}
    </>
  );
}

const secondOf = (ms: number) => Math.floor(ms / 1000);
/** Whether the file was written again on this side since its text was read. */
const isWrittenSince = (read: FileRead, atMs: number) => read.kind === 'read' && read.file.changedAt !== null && secondOf(atMs) > secondOf(Date.parse(read.file.changedAt));

interface ComparePanelProps {
  root: string;
  comparison: Comparison;
  /** The files both change as Atlas last looked. */
  filesNow: readonly SharedFile[];
  onClose: () => void;
}

/** What two agents each made of one file, and first of all whether they changed the same lines. */
export function ComparePanel({ root, comparison, filesNow, onClose }: ComparePanelProps) {
  const t = useTranslations('workStatus.board.compare');
  const file = useTranslations('workStatus.startWork.file');
  const { here, there, files } = comparison;
  const [path, setPath] = useState(files[0]!.path);
  const { read, isSlow, readAgain } = useComparedFile(root, here.folder, there.folder, path);
  const box = useRef<HTMLElement>(null);
  useScreenEscape(true, onClose);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const answer = read?.reply.kind === 'ok' && read.reply.value.kind === 'asked' ? read.reply.value : null;
  const now = filesNow.find((each) => each.path === path);
  const hasMoved = answer !== null && now !== undefined && (isWrittenSince(answer.here, now.mineAtMs) || isWrittenSince(answer.there, now.theirsAtMs));
  const name = basename(path);
  const folder = path.slice(0, -name.length - 1);
  return (
    <section ref={box} tabIndex={-1} aria-label={t('name', { file: name })} data-testid="board-compare" className="@container/panel min-h-0 flex-1 overflow-y-auto overscroll-contain outline-hidden">
      <div className="motion-swap-in grid grid-cols-[minmax(0,1fr)] gap-7 px-7.5 pb-8 pt-6 motion-reduce:[animation:none]">
        <header className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 title={path} className="truncate text-question leading-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</h2>
            {folder ? <p className="mt-1 truncate font-terminal text-code leading-code text-[color:var(--color-text-tertiary)]">{folder}</p> : null}
          </div>
          {hasMoved ? <Chip size="sm" tone="strong" hoverSurface="lift" data-testid="compare-again" className={cn('mt-0.5 flex-none', FOCUS_CLASS)} onClick={readAgain}>{t('moved')}</Chip> : null}
          <CloseButton label={t('close')} data-testid="compare-close" onClick={onClose} className={FOCUS_CLASS} />
        </header>
        {files.length > 1 ? (
          <div role="group" aria-label={t('files')} className="-mt-2 flex flex-wrap gap-1.5">
            {files.map((each) => <Chip key={each.path} size="sm" active={each.path === path} aria-pressed={each.path === path} hoverSurface="lift" title={each.path} data-testid="compare-file" onClick={() => setPath(each.path)} className={cn('max-w-64', FOCUS_CLASS)}><span className="truncate">{basename(each.path)}</span></Chip>)}
          </div>
        ) : null}
        {answer ? <TwoChanges key={path} here={answer.here} there={answer.there} comparison={comparison} hadOneText={answer.hadOneText} onAgain={readAgain} /> : read ? (
          <div className="-mx-4.5"><FileSentence answer={{ is: 'failed' }} onAgain={readAgain} /></div>
        ) : <p role="status" className="text-body leading-body text-[color:var(--color-text-secondary)]">{isSlow ? file('reading') : null}</p>}
      </div>
    </section>
  );
}
