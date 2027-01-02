import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { Button, CloseButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { DiffersMark, PastDueMark } from '@/widgets/organization-map';

import { listHeights, type Account, type ListedRow, type SheetListsModel } from '../../model/sheet/sheet-lists';
import { HEADING_PX, ROW_PX } from '../../model/sheet/place-split';
import { AccountLine } from './AccountLine';

const ROWS_END_PX = 8;
/** An opened row whose foot is cut comes this far under the list's top. */
const OPENED_FROM_TOP_PX = 24;
const FADE = '1.75rem';
const TITLE = 'min-w-0 flex-1 truncate font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]';
const BETWEEN = 'px-0.5 font-[var(--font-weight-strong)] text-[color:var(--organization-map-differs)]';

/** What opens a list, and how the lists end: the rows that differ, the ones that are late, or what nobody has told yet. */
export function SheetLists({ model, height, moves, scale, isCollapsed, openKey, onOpen, onPoint, onDescribe, onPressUnit, onShow, onClose }: {
  model: SheetListsModel;
  height: number;
  /** How a change of height is drawn: with what stands over the lists. */
  moves: string;
  /** The reader's text size over the ordinary one. */
  scale: number;
  /** No room but for the headings; pressing one lets go of what covers the lists. */
  isCollapsed: boolean;
  openKey: string | null;
  onOpen: (key: string | null) => void;
  /** The pointer, or the focus, is on a row that names these documents. */
  onPoint: (slugs: readonly string[]) => void;
  onDescribe: (slug: string) => void;
  onPressUnit: (slug: string) => void;
  onShow: () => void;
  /** Absent where the lists always stand. */
  onClose?: () => void;
}) {
  const t = useTranslations('organization');
  const isCalm = model.differing.length === 0 && model.late.length === 0;
  /** Under lists that warn, what is not known yet is a heading until it is asked for. */
  const [isUnknownAsked, setIsUnknownAsked] = useState(false);
  const isUnknownShown = isCalm || isUnknownAsked;
  const sections: { key: string; sign: ReactNode; title: string; count: number; rows: ReactNode[] }[] = [];
  const row = (listed: ListedRow, aside: ReactNode, second: ReactNode, more: ReactNode) => (
    <ListRow
      key={listed.key}
      listed={listed}
      aside={aside}
      second={second}
      isOpen={listed.key === openKey}
      onToggle={() => onOpen(listed.key === openKey ? null : listed.key)}
      onPoint={onPoint}
    >
      {more}
      <Button type="button" variant="outline" size="sm" onClick={() => onDescribe(listed.slug)} data-testid="organization-sheet-describe">{t('map.sheet.showDescription')}</Button>
    </ListRow>
  );
  if (model.differing.length > 0) {
    sections.push({
      key: 'differing',
      sign: <DiffersMark size={14} />,
      title: t(model.areAllDecisions ? 'map.sheet.differingDecisions' : 'map.sheet.differing'),
      count: model.differing.length,
      rows: model.differing.map((listed) => row(listed, null, <Answers accounts={listed.accounts} />, listed.accounts.map((account, at) => <AccountLine key={at} account={account} />))),
    });
  }
  if (model.late.length > 0) {
    sections.push({
      key: 'late',
      sign: <PastDueMark size={14} />,
      title: t('pastDue'),
      count: model.late.length,
      rows: model.late.map((late) => row(
        late,
        t('daysLate', { count: late.daysLate }),
        <>{late.from ?? '–'} <span aria-hidden>→</span> {late.to ?? '–'}</>,
        <AccountLine account={late.accounts[0] ?? null} lead={t('due', { date: late.due })} />,
      )),
    });
  }
  if (model.unknown.count > 0) {
    sections.push({
      key: 'unknown',
      sign: <span aria-hidden className="w-3.5" />,
      title: t('map.sheet.unknownWork'),
      count: model.unknown.count,
      rows: model.unknown.rows.map((seat) => (
        <li key={seat.unit}>
          <button type="button" onClick={() => onPressUnit(seat.unit)} onPointerEnter={() => onPoint([seat.unit])} onPointerLeave={() => onPoint([])} className="flex h-7 w-full items-center gap-2 rounded-chip pl-7.5 pr-2 text-left outline-hidden hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--organization-map-focus-ring)]">
            <span className={TITLE}>{seat.title}</span>
            <span className="flex-none tabular-nums">{t('map.sheet.places', { count: seat.count })}</span>
          </button>
        </li>
      )),
    });
  }
  const isShown = (key: string) => key !== 'unknown' || isUnknownShown;
  const hintPx = model.unknown.count > 0 && isUnknownShown ? 46 * scale : 0;
  const calmPx = isCalm ? 45 * scale : 0;
  const free = height - 2 - sections.length * HEADING_PX * scale - hintPx - calmPx;
  const heights = listHeights(Math.max(0, free), sections.filter((section) => isShown(section.key)).map((section) => section.rows.length), ROW_PX * scale, ROWS_END_PX * scale);
  return (
    <section
      aria-label={t('map.sheet.placeLabel')}
      data-testid="organization-sheet-lists"
      data-collapsed={isCollapsed || undefined}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--frame-elevated)] text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      {sections.map((section, at) => (
        <ListSection
          key={section.key}
          testId={`organization-sheet-${section.key}`}
          sign={section.sign}
          title={section.title}
          count={section.count}
          isFirst={at === 0}
          moves={moves}
          rowsHeight={isCollapsed || !isShown(section.key) ? 0 : heights[at]}
          hint={section.key === 'unknown' ? <UnknownHint open={!isCollapsed && isUnknownShown}>{t('map.sheet.unknownWorkHint')}<br />{t('map.sheet.unknownWorkAsk')}</UnknownHint> : null}
          isAsked={section.key === 'unknown' && !isCalm && !isCollapsed ? isUnknownAsked : undefined}
          onShow={isCollapsed ? onShow : section.key === 'unknown' && !isCalm ? () => setIsUnknownAsked(!isUnknownAsked) : undefined}
          close={at === 0 && onClose ? <CloseButton label={t('map.close')} onClick={onClose} data-testid="organization-sheet-lists-close" /> : null}
          openKey={openKey}
        >
          {section.rows}
        </ListSection>
      ))}
      {isCalm ? <p data-testid="organization-sheet-calm" className={cn('flex-none px-4 py-3 text-[color:var(--color-text-tertiary)]', sections.length > 0 && 'border-t border-[color:var(--color-divider)]')}>{t('map.sheet.nothingWrong')}</p> : null}
    </section>
  );
}

function UnknownHint({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="flex-none">
      <RowDisclosure open={open} id={useId()}><p className="px-4 pb-1.5 pl-9.5 text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{children}</p></RowDisclosure>
    </div>
  );
}

function ListSection({ testId, sign, title, count, isFirst, moves, rowsHeight, hint, isAsked, onShow, close, openKey, children }: { testId: string; sign: ReactNode; title: string; count: number; isFirst: boolean; moves: string; rowsHeight: number; hint: ReactNode; /** Of a list that opens by its heading, whether it is open. */ isAsked?: boolean; onShow?: () => void; close: ReactNode; openKey: string | null; children: ReactNode }) {
  const headingId = useId();
  const listRef = useRef<HTMLUListElement | null>(null);
  const edges = useScrollEdges(listRef);
  useEffect(() => {
    const list = listRef.current;
    const opened = openKey === null ? null : list?.querySelector<HTMLElement>('[data-open]');
    if (!list || !opened) return undefined;
    // The row grows after this, so its foot is looked at once it has.
    const observer = new ResizeObserver(() => {
      const [top, foot] = [opened.offsetTop - list.offsetTop, opened.offsetTop - list.offsetTop + opened.offsetHeight];
      if (foot > list.scrollTop + list.clientHeight) list.scrollTop = Math.min(foot - list.clientHeight, top - OPENED_FROM_TOP_PX);
    });
    observer.observe(opened);
    return () => observer.disconnect();
  }, [openKey]);
  const heading = (
    <>
      <span className="flex w-3.5 flex-none justify-center">{sign}</span>
      <span className="min-w-0 flex-1 truncate text-left font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</span>
      <span className="flex-none tabular-nums">{count}</span>
      {isAsked === undefined ? null : <ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn('flex-none text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isAsked && 'rotate-180')} />}
    </>
  );
  return (
    <div role="group" aria-labelledby={headingId} data-testid={testId} className={cn('flex flex-none flex-col', !isFirst && 'border-t border-[color:var(--color-divider)]')}>
      <div className="flex h-10 flex-none items-center gap-2 pr-4">
        <h3 id={headingId} className="flex h-full min-w-0 flex-1">
          {onShow ? (
            <button type="button" aria-expanded={isAsked} onClick={onShow} className="flex w-full items-center gap-2 pl-4 outline-hidden hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--organization-map-focus-ring)]">{heading}</button>
          ) : <span className="flex w-full items-center gap-2 pl-4">{heading}</span>}
        </h3>
        {close}
      </div>
      {hint}
      <ul ref={listRef} style={{ height: rowsHeight, ...scrollEdgeMask(edges === 'both' || edges === 'bottom' ? 'bottom' : null, FADE) }} className={cn('atlas-scroll-quiet relative overflow-y-auto px-2', moves, rowsHeight === 0 && 'invisible')}>
        {children}
      </ul>
    </div>
  );
}

function ListRow({ listed, aside, second, isOpen, onToggle, onPoint, children }: { listed: ListedRow; aside: ReactNode; second: ReactNode; isOpen: boolean; onToggle: () => void; onPoint: (slugs: readonly string[]) => void; children: ReactNode }) {
  const detailId = useId();
  const point = () => onPoint([listed.slug, ...listed.accounts.flatMap((account) => account.slug ?? [])]);
  return (
    <li
      data-testid="organization-sheet-row"
      data-slug={listed.slug}
      data-open={isOpen || undefined}
      onPointerEnter={point}
      onPointerLeave={() => onPoint([])}
      className={cn('rounded-chip transition-colors duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen ? 'bg-[color:var(--color-raised)]' : 'hover:bg-[color:var(--color-overlay-1)]')}
    >
      <button type="button" aria-expanded={isOpen} aria-controls={detailId} onClick={onToggle} className="flex h-12 w-full flex-col justify-center rounded-chip pl-7.5 pr-2 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--organization-map-focus-ring)]">
        <span className="flex w-full gap-2">
          <span className={TITLE}>{listed.title}</span>
          {aside ? <span className="flex-none tabular-nums">{aside}</span> : null}
        </span>
        <span className="w-full truncate text-[color:var(--color-text-tertiary)]">{second}</span>
      </button>
      <RowDisclosure open={isOpen} id={detailId} className="flex flex-col items-start gap-2 pb-2.5 pl-7.5 pr-2 pt-1">{children}</RowDisclosure>
    </li>
  );
}

/** The first two answers, and how many more there are. */
export function Answers({ accounts }: { accounts: readonly Account[] }) {
  const t = useTranslations('organization');
  const more = accounts.length - 2;
  return (
    <>
      {accounts[0]?.answer}
      {accounts[1] ? <> <span className={BETWEEN}>≠</span> {accounts[1].answer}</> : null}
      {more > 0 ? <> {t('map.sheet.moreAnswers', { count: more })}</> : null}
    </>
  );
}
