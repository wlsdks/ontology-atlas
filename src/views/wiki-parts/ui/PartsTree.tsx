import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronRight, Folder } from 'lucide-react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import { Link } from '@/shared/ui/routing/link';
import { areaRowClass } from '@/shared/ui/surfaces/area';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TreeRow } from '../model/parts';
import { MARK_PLACE, WIKI_ROW } from './wiki-row';

const INSET_PX = 4;
const INDENT_PX = 12;
const FOLD_PLACE = 'grid size-5 flex-none place-items-center text-[color:var(--color-text-tertiary)]';

/** One row of the list of parts: what holds parts folds at a press, a part opens its page, and a folder with code and folders does both. */
export function PartsTreeRow({ row: { node, depth, isUnfolded }, isOpen, holdsOpen, onTurn }: {
  row: TreeRow;
  isOpen: boolean;
  /** Folded over the part that is open. */
  holdsOpen: boolean;
  onTurn: () => void;
}) {
  const t = useTranslations('wikiParts.list');
  const format = useFormatter();
  const { part, children, name, mark } = node;
  const folds = children.length > 0;
  const isLit = isOpen || holdsOpen;
  const chevron = <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isUnfolded && 'rotate-90')} />;
  const words = (
    <>
      <NodeMark mark={mark} isShown={mark !== 'part' || depth === 0 || isOpen} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {folds ? <span className="flex-none text-label leading-label font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{format.number(node.count)}</span> : null}
    </>
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (!folds || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') || (event.key === 'ArrowRight') === isUnfolded) return;
    event.preventDefault();
    onTurn();
  };
  const place = { paddingLeft: INSET_PX + depth * INDENT_PX };
  const look = cn(WIKI_ROW, areaRowClass(isLit), folds && 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]');
  if (part === null) {
    return (
      <button type="button" data-row data-testid="wiki-row-group" data-key={node.key} aria-expanded={isUnfolded} aria-current={holdsOpen || undefined} title={name} onClick={onTurn} onKeyDown={onKeyDown} className={look} style={place}>
        <span className={FOLD_PLACE}>{chevron}</span>
        {words}
      </button>
    );
  }
  return (
    <div className="relative">
      <Link to="/$locale/library/" search={{ part: node.key }} data-row data-testid="wiki-row-part" data-key={node.key} aria-current={isLit || undefined} title={part.name} onKeyDown={onKeyDown} className={look} style={place}>
        <span aria-hidden className={FOLD_PLACE} />
        {words}
      </Link>
      {folds ? (
        <button type="button" tabIndex={-1} data-testid="wiki-row-fold" aria-expanded={isUnfolded} aria-label={t(isUnfolded ? 'fold' : 'unfold', { name })} onClick={onTurn} className={cn(FOLD_PLACE, 'absolute top-2 rounded-micro outline-none hover:bg-[color:var(--color-overlay-2)] focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]')} style={{ left: place.paddingLeft }}>{chevron}</button>
      ) : null}
    </div>
  );
}

function NodeMark({ mark, isShown }: { mark: TreeRow['node']['mark']; isShown: boolean }): ReactNode {
  if (!isShown) return <span aria-hidden className={MARK_PLACE} />;
  return (
    <span aria-hidden className={MARK_PLACE}>
      {mark === 'folder' ? <Folder size={ICON_SIZE.sm} className="text-[color:var(--color-text-tertiary)]" /> : <OntologyMapKindGlyph kind={mark === 'domain' ? 'domain' : 'capability'} size={mark === 'domain' ? 15 : 12} className="shrink-0" />}
    </span>
  );
}
