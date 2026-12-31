import type { MouseEvent, PointerEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import { keyOf } from '@/shared/lib/tickets/relations/place-key';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { LineTag } from '@/shared/ui/marks/line-tag';
import { PlaceName } from '@/shared/ui/marks/place-name';

import { GUTTER, PICTURE, placePicture, type PlacedBox } from '../../model/relations/picture-places';
import { trackPieces } from '../../model/relations/track-pieces';
import { Wires, type WireLook } from './Wires';

const HEAD = 'absolute left-3 top-4 whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)]';
const BOX = 'absolute inset-x-0 cursor-pointer rounded-[var(--radius-card)] bg-[color:var(--color-raised)] transition-opacity';
const NAME = 'block text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]';
const DIM = 'opacity-50';

/** What stands out, by key; with neither all of it stands at rest. */
export type Chosen = { kind: 'line' | 'part'; key: string } | null;

interface PictureProps {
  numbered: readonly ListedLine[];
  weaker: readonly ListedLine[];
  chosen: Chosen;
  pointed: string | null;
  names: RelationWords;
  onLine: (key: string) => void;
  onPart: (key: string) => void;
  onPoint: (key: string | null) => void;
}

const lineAt = (event: MouseEvent | PointerEvent) => (event.target as Element).closest<HTMLElement>('[data-line]')?.dataset.line ?? null;

/**
 * The scopes at the left, what else was changed at the right, and between them a line for each. A second way to what
 * the list, the parts and the opened body give by the keyboard and by voice: it is hidden from both and takes no focus.
 */
export function Picture({ numbered, weaker, chosen, pointed, names, onLine, onPart, onPoint }: PictureProps) {
  const t = useTranslations('tickets.relations');
  const gutter = usePageFolds('wide') ? GUTTER.narrow : GUTTER.wide;
  const openedWeaker = chosen?.kind === 'line' ? (weaker.find(({ key }) => key === chosen.key) ?? null) : null;
  const placed = placePicture(numbered, { opened: openedWeaker, hasWeaker: weaker.length > 0 });

  const isDim = (line: ListedLine) => (chosen === null ? false : chosen.kind === 'line' ? line.key !== chosen.key : keyOf(line.from) !== chosen.key && keyOf(line.to) !== chosen.key);
  /** A box stays with any of its lines that does, or with the weaker one that is opened. */
  const isBoxDim = (box: PlacedBox, end: 'from' | 'to') => box.lines.every((at) => isDim(numbered[at]!)) && !(openedWeaker && keyOf(openedWeaker[end]) === keyOf(box.place));
  const wires = numbered.map((line, at): WireLook => ({
    key: line.key,
    place: placed.lines[at]!,
    isChosen: chosen?.kind === 'line' && chosen.key === line.key,
    isPointed: pointed === line.key,
    isDim: isDim(line),
  }));

  const press = (event: MouseEvent) => {
    const line = lineAt(event);
    if (line !== null) return onLine(line);
    const part = (event.target as Element).closest<HTMLElement>('[data-part]')?.dataset.part;
    if (part !== undefined) onPart(part);
  };
  const columns = `round(down, calc((100% - ${gutter}px) / 2), 1px)`;
  const seated = (box: PlacedBox) => <div key={keyOf(box.place)} data-part={keyOf(box.place)} data-picture-box className={cn(BOX, 'flex items-center px-3')} style={{ top: box.y, height: box.height }}><PlaceName name={names.shortOf(box.place)} className={NAME} pathClassName="text-code leading-body font-normal" /></div>;
  return (
    <div className="px-6 @wide/page:px-10">
      <div
        aria-hidden
        data-testid="tickets-relations-picture"
        // The picture takes no focus, so a press on it leaves the focus where it was.
        onMouseDown={(event) => event.preventDefault()}
        onClick={press}
        onPointerOver={(event) => onPoint(lineAt(event))}
        onPointerLeave={() => onPoint(null)}
        className="mx-auto grid w-full select-none @min-[1540px]/page:max-w-[960px]"
        style={{ height: placed.height, gridTemplateColumns: `${columns} ${gutter}px ${columns}` }}
      >
        <div className="relative min-w-0">
          <span className={HEAD}>{t('from')}</span>
          {placed.scopes.map((box) => {
            const isWholeDim = isBoxDim(box, 'from');
            return (
              <div key={keyOf(box.place)} data-picture-box className={cn(BOX, 'px-3 py-1', isWholeDim && DIM)} style={{ top: box.y, height: box.height }}>
                <div data-part={keyOf(box.place)} className="flex"><PlaceName name={names.shortOf(box.place)} className={NAME} pathClassName="text-code leading-body font-normal" /></div>
                {box.lines.map((at) => {
                  const line = numbered[at]!;
                  return <div key={line.key} data-line={line.key} className={cn('flex h-5 items-center justify-end transition-opacity', !isWholeDim && isDim(line) && DIM)}><Track changed={line.changed} of={line.of} /></div>;
                })}
              </div>
            );
          })}
          {placed.weaker?.scope ? seated(placed.weaker.scope) : null}
        </div>
        <div className="relative">
          <Wires lines={wires} weaker={placed.weaker} gutter={gutter} height={placed.height} />
          {numbered.map((line, at) => (
            <span key={line.key} data-line={line.key} className={cn('absolute flex cursor-pointer transition-opacity', isDim(line) && DIM)} style={{ left: PICTURE.tagLeft, top: placed.lines[at]!.y1 - PICTURE.tag / 2 }}>
              <LineTag number={line.number!} isFilled={wires[at]!.isChosen} className={wires[at]!.isChosen ? undefined : 'bg-[color:var(--color-elevated)]'} />
            </span>
          ))}
        </div>
        <div className="relative min-w-0">
          <span className={HEAD}>{t('to')}</span>
          {placed.changed.map((box) => (
            <div key={keyOf(box.place)} data-part={keyOf(box.place)} data-picture-box className={cn(BOX, 'flex items-center px-3', isBoxDim(box, 'to') && DIM)} style={{ top: box.y, height: box.height }}>
              <PlaceName name={names.shortOf(box.place)} className={NAME} pathClassName="text-code leading-body font-normal" />
            </div>
          ))}
          {placed.weaker?.changed ? seated(placed.weaker.changed) : null}
        </div>
      </div>
    </div>
  );
}

const REST_INK = 'bg-[color-mix(in_srgb,var(--color-text-tertiary)_43%,var(--color-raised))]';
const CHANGED_INK = 'bg-[color:var(--color-status-warning)]';
const PIECE = 'h-full';

/** A piece may be 3 px wide, where the smallest radius of the ramp would make it a pill. */
const ROUNDED = { borderRadius: 1 };

/** The tickets of a scope, those that also changed the other place in amber and next to the line. Every track is equally long: what is compared is the share. */
function Track({ changed, of }: { changed: number; of: number }) {
  const pieces = trackPieces(changed, of);
  return (
    <span className="flex h-2" style={{ width: PICTURE.trackWidth, gap: pieces.gap }}>
      {pieces.kind === 'each'
        ? Array.from({ length: of }, (_, at) => <i key={at} style={ROUNDED} data-changed={at >= pieces.rest || undefined} className={cn(PIECE, 'min-w-0 flex-1', at >= pieces.rest ? CHANGED_INK : REST_INK)} />)
        : (
          <span style={ROUNDED} className="flex w-full overflow-hidden">
            <i className={cn(PIECE, 'min-w-0 flex-1', REST_INK)} />
            <i data-changed className={cn(PIECE, 'flex-none', CHANGED_INK)} style={{ width: pieces.changedWidth }} />
          </span>
        )}
    </span>
  );
}
