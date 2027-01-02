import { Route, Spline, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { FileLook } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import type { Basis, OverviewDocument, RuleOutAsk } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, CloseButton, controlClass, IconButton } from '@/shared/ui';
import { InlineEditable } from '@/shared/ui/fields/inline-editable';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Link } from '@/shared/ui/routing/link';
import { ownSummary } from '@/widgets/organization-claim';
import { BasisStrokeSample, DiffersMark, TypeGlyphSvg, type OrganizationMapDocument } from '@/widgets/organization-map';

import type { AnswerRef } from '../model/use-hand-writes';
import { isAsked, NotSoButton, NotSoQuestion, type NotSo } from './NotSoQuestion';
import { RemoveConfirm } from './RemoveConfirm';
import { PLACE_CARD, PLACE_CLOSE, PlaceBody } from './sheet/PlaceCard';
import { DOCUMENT_PANEL_INSET_REM, DOCUMENT_PANEL_WIDTH_REM } from '../model/use-map-room';
import { withoutOwnPlace } from '../model/sheet/sheet-eyebrow';
import { claimIdsOf, documentPanelModel, readableQuote, type Connection, type PanelAnswer, type PanelRow } from '../model/document-panel';

/** A row that selects the document at a line's other end; its inset sits in the margin, so its text lines up with the text around it. */
const NEIGHBOUR_ROW = cn(controlClass({ shape: 'row', size: 'sm', hoverSurface: 'lift' }), 'min-w-0 gap-3 text-[color:var(--color-text-primary)]');
/** Every answer line has the height of one control row; a lone literal answer may take a second line. */
const ANSWER_LINE = 'flex min-h-7 min-w-0 items-center gap-3';
const HEADING = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The pressed document at the map's right inset, short and core first: its type and title, the
 * summary, then one table of what it says (each relation's name and its standing answers, a
 * linking answer being the button that walks to the document at its other end), the lines that
 * arrive here, and the source sentences behind the table, each printed once. Answers set aside are
 * counted, never listed: Organization holds the history, one press away in the footer, beside
 * Draw relation. A document the overview has not read yet shows its title and lines only.
 */
export function DocumentPanel({
  mapDocument,
  document,
  connections,
  holderUnread = false,
  relationLabel,
  arrivingLabel = relationLabel,
  panelRef,
  takeFocus,
  onSelect,
  onClose,
  onDrawRelation,
  drawing,
  onFindWay,
  findingWay,
  onDescribe,
  isGone = false,
  onHoldsWords,
  writeBlocked = null,
  removal,
  ruling,
  handUndo,
  place = null,
}: {
  mapDocument: OrganizationMapDocument;
  document: OverviewDocument | null;
  connections: readonly Connection[];
  /** The file of who holds it could not be read, so no holder in the table is not an answer. */
  holderUnread?: boolean;
  relationLabel: (says: string) => string;
  /** A relation read from the end it arrives at. */
  arrivingLabel?: (says: string) => string;
  panelRef?: Ref<HTMLElement>;
  /** Chosen by keyboard (the map's button list or a line in the panel): the title takes the focus, so Tab walks the panel next. */
  takeFocus: boolean;
  onSelect: (slug: string) => void;
  onClose: () => void;
  /** Starts the pick-a-target state from this document; absent outside the app. */
  onDrawRelation?: () => void;
  /** The pick-a-target state runs from this document. */
  drawing?: boolean;
  /** Starts picking the other end of a way from this document; absent outside the app. */
  onFindWay?: () => void;
  /** Picking the other end of a way from this document. */
  findingWay?: boolean;
  /** Writes the document's description; absent outside the app. A failed write rejects, so the words stay. */
  onDescribe?: (text: string, shown: string) => Promise<void>;
  /** The document left the folder while its description is being written. */
  isGone?: boolean;
  onHoldsWords?: (holds: boolean) => void;
  /** Why the description cannot be written, nor the document removed, now, or `null`. */
  writeBlocked?: string | null;
  /**
   * Takes the document away once confirmed, and the documents that name it; absent outside the app.
   * `look` reads the file when the question opens; `onRemove` removes only what that read held.
   */
  removal?: { namedBy: readonly { slug: string; title: string }[]; look: () => Promise<FileLook>; onRemove: (seen: Promise<FileLook>) => Promise<void> };
  /**
   * Says one answer is not so; absent outside the app. `ask` answers what that would do to the claims
   * shown, `null` after saying why not; `onRuleOut` does what was asked, `true` once it is written.
   * `detailOf` finds the documents whose lines arrive here.
   */
  ruling?: {
    detailOf: (slug: string) => OverviewDocument | null;
    ask: (answer: AnswerRef, shown: readonly string[]) => Promise<RuleOutAsk | null>;
    onRuleOut: (answer: AnswerRef, asked: RuleOutAsk) => Promise<boolean>;
  };
  /** The last hand write of this session touched this document: its Undo. */
  handUndo?: (() => void) | null;
  /** It stands in the sheet's place and fills it, instead of floating over the map. */
  place?: { eyebrow: string; holdings: ReactNode } | null;
}) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const intent = useFocusIntent();
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const removeRef = useRef<HTMLButtonElement | null>(null);
  const [removing, setRemoving] = useState<Promise<FileLook> | null>(null);
  const [asked, setAsked] = useState<NotSo['asked']>(null);
  const askedFrom = useRef<HTMLButtonElement | null>(null);
  // The latest press: an answer to an earlier one opens nothing.
  const askTurn = useRef(0);
  const notSo: NotSo | null = ruling ? {
    asked: writeBlocked === null ? asked : null,
    blocked: writeBlocked,
    onAsk: async (answer, shown, from) => {
      askedFrom.current = from;
      const turn = ++askTurn.current;
      const ask = await ruling.ask(answer, shown);
      if (turn === askTurn.current) setAsked(ask && { answer, ask });
    },
    onCancel: () => {
      askTurn.current += 1;
      setAsked(null);
      intent.focus(askedFrom, { preventScroll: true });
    },
    onRuleOut: async (answer, ask) => {
      // Refused, the question is spent too: it was about what stood before, and the panel read again.
      const written = await ruling.onRuleOut(answer, ask);
      setAsked(null);
      intent.focus(!written && askedFrom.current?.isConnected ? askedFrom : titleRef, { preventScroll: true });
    },
  } : null;
  const arrivingId = useId();
  const sourcesId = useId();
  useEffect(() => {
    if (takeFocus) titleRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  const model = documentPanelModel(place && document && mapDocument.type === 'unit' ? withoutOwnPlace(document) : document, connections);
  const basisWord = (basis: Basis) => (basis === 'written' ? t('map.onPaper') : t(basis));
  const summary = document ? ownSummary(document) : null;
  const inOrganization = { to: '/$locale/organization/', search: { view: 'list', document: mapDocument.slug } } as const;

  const openInOrganization = (
    <Link {...inOrganization} data-testid="organization-map-open-in-organization" className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}>
      {t('map.openInOrganization')}
    </Link>
  );
  const removeButton = removal ? (
    <IconButton
      ref={removeRef}
      label={t('map.hand.remove.action')}
      title={writeBlocked ?? t('map.hand.remove.action')}
      size="sm"
      hoverInk="strong"
      hoverSurface="lift"
      disabled={writeBlocked !== null || removing !== null}
      onClick={() => setRemoving(removal.look())}
      data-testid="organization-map-remove"
    >
      <Trash2 size={ICON_SIZE.sm} aria-hidden />
    </IconButton>
  ) : null;

  return (
    <aside
      ref={panelRef}
      data-testid="organization-map-panel"
      aria-label={mapDocument.title}
      style={place ? undefined : { right: `${DOCUMENT_PANEL_INSET_REM}rem`, width: `min(${DOCUMENT_PANEL_WIDTH_REM}rem, calc(100% - ${2 * DOCUMENT_PANEL_INSET_REM}rem))` }}
      className={place ? PLACE_CARD : 'absolute bottom-4 top-4 flex flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-dock-side)]'}
    >
      <header className="flex items-start gap-3 px-4 pb-2 pt-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn('flex items-center gap-1.5', place ? 'text-body leading-body text-[color:var(--color-text-tertiary)]' : HEADING)}>
            {place && mapDocument.type === 'unit' ? null : <TypeGlyphSvg type={mapDocument.type} size={12} className="flex-none" />}
            <span className="min-w-0 truncate">{place?.eyebrow ?? t(`types.${mapDocument.type}`)}</span>
          </span>
          <h2 ref={titleRef} tabIndex={-1} data-testid="organization-map-panel-title" className={cn(place ? 'text-title leading-title' : 'text-body-lg leading-body-lg', 'outline-hidden font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]')}>
            {mapDocument.title}
          </h2>
        </div>
        <div className="flex flex-none items-center gap-1">
          {place ? null : removeButton}
          <CloseButton label={t('map.close')} onClick={onClose} data-testid="organization-map-panel-close" className={place ? PLACE_CLOSE : undefined} />
        </div>
      </header>
      {removal && removing && !writeBlocked ? (
        <RemoveConfirm
          title={mapDocument.title}
          path={`${mapDocument.slug}.md`}
          namedBy={removal.namedBy}
          onRemove={async () => {
            try {
              await removal.onRemove(removing);
            } catch (error) {
              // Confirming again is about what stands now.
              setRemoving(removal.look());
              throw error;
            }
          }}
          onCancel={() => {
            setRemoving(null);
            intent.focus(removeRef, { preventScroll: true });
          }}
        />
      ) : null}
      <PlaceBody hasFade={Boolean(place)} className="flex flex-col gap-5 px-4 pb-4">
        {onDescribe && document && !writeBlocked ? (
          <InlineEditable
            as="div"
            multiline
            editable
            allowEmpty
            value={summary ?? ''}
            view={summary ? <span title={summary} className="line-clamp-3">{summary}</span> : undefined}
            onSave={onDescribe}
            isGone={isGone}
            onHoldsWords={onHoldsWords}
            ariaLabel={t('map.hand.description.label')}
            placeholder={t('map.hand.description.placeholder')}
            dataTestId="organization-map-panel-description"
            className="text-body leading-body text-[color:var(--color-text-secondary)]"
          />
        ) : summary ? (
          <p title={writeBlocked ?? summary} className="line-clamp-3 text-body leading-body text-[color:var(--color-text-secondary)]">
            {summary}
          </p>
        ) : null}
        {holderUnread ? <p data-testid="organization-map-holder-unread" className={HEADING}>{t('unread.holder')}</p> : null}
        {place?.holdings}
        {model.rows.length > 0 || model.openQuestions > 0 ? (
          <div className="flex flex-col">
            {model.rows.length > 0 ? (
              <dl data-testid="organization-map-panel-table" className="flex flex-col gap-1">
                {model.rows.map((row) => (
                  <RelationRow key={row.says} slug={mapDocument.slug} title={mapDocument.title} notSo={notSo} row={row} isStacked={Boolean(place)} label={relationLabel(row.says)} basisWord={basisWord} onSelect={onSelect} />
                ))}
              </dl>
            ) : null}
            {model.openQuestions > 0 ? (
              <Link
                {...inOrganization}
                data-testid="organization-map-open-questions"
                className={controlClass({ shape: 'row', size: 'sm', tone: 'default', hoverSurface: 'lift', hoverInk: 'secondary', className: '-mx-2 mt-1 w-[calc(100%+1rem)] text-label leading-label' })}
              >
                {t('map.openQuestions', { count: model.openQuestions })}
              </Link>
            ) : null}
          </div>
        ) : null}
        {model.arriving.length > 0 ? (
          <section aria-labelledby={arrivingId} data-testid="organization-map-arriving" className="flex flex-col gap-1">
            <h3 id={arrivingId} className={HEADING}>{t('map.arrivesHere')}</h3>
            <ul className="flex flex-col">
              {model.arriving.map((connection, index) => (
                <ArrivingRow
                  key={`${connection.link.from}-${connection.link.says}-${index}`}
                  connection={connection}
                  relation={arrivingLabel(connection.link.says)}
                  isStacked={Boolean(place)}
                  // A run of one relation says its name on its first row only.
                  repeated={index > 0 && model.arriving[index - 1].link.says === connection.link.says}
                  onSelect={onSelect}
                  notSo={notSo}
                  shown={claimIdsOf(ruling?.detailOf(connection.link.from), connection.link.says, connection.link.to)}
                />
              ))}
            </ul>
          </section>
        ) : null}
        {model.sources.length > 0 ? (
          <section aria-labelledby={sourcesId} data-testid="organization-map-sources" className="flex flex-col gap-2">
            <h3 id={sourcesId} className={HEADING}>{t('map.sources')}</h3>
            <ul className="flex flex-col gap-3">
              {model.sources.map((source) => (
                <li key={`${source.source}\u0000${source.quote}`} data-testid="organization-map-source" data-basis={source.basis} className="flex min-w-0 flex-col gap-1">
                  <q title={readableQuote(source.quote)} className="line-clamp-3 break-words text-label leading-label text-[color:var(--color-text-secondary)]">{readableQuote(source.quote)}</q>
                  <p className="flex min-w-0 items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
                    <BasisStrokeSample basis={source.basis} />
                    <span className="sr-only">{basisWord(source.basis)}</span>
                    <span className="flex-none tabular-nums">{source.when}</span>
                    <span aria-hidden className="flex-none">·</span>
                    <span className="min-w-0 truncate">{format.list(source.backs.map(relationLabel), { type: 'conjunction', style: 'narrow' })}</span>
                  </p>
                </li>
              ))}
            </ul>
            {model.moreSources > 0 ? <p className={HEADING}>{t('map.moreSources', { count: model.moreSources })}</p> : null}
          </section>
        ) : null}
        {place ? <div>{openInOrganization}</div> : null}
      </PlaceBody>
      <footer className="flex flex-col gap-2 border-t border-[color:var(--color-divider)] px-4 py-3">
        {handUndo ? (
          <p data-testid="organization-map-hand-line" className="flex flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <span>{t('map.hand.handLine')}</span>
            <span aria-hidden>·</span>
            <button type="button" data-testid="organization-map-hand-undo" onClick={handUndo} className={controlClass({ shape: 'link', size: 'sm', tone: 'accent' })}>
              {t('undo')}
            </button>
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {onDrawRelation ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={drawing ?? false}
                data-testid="organization-map-draw-relation"
                onClick={onDrawRelation}
                className="gap-2"
              >
                <Spline size={ICON_SIZE.sm} aria-hidden />
                {t('map.hand.drawRelation')}
              </Button>
            ) : null}
            {onFindWay ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={findingWay ?? false}
                data-testid="organization-map-find-way"
                onClick={onFindWay}
                className="gap-2"
              >
                <Route size={ICON_SIZE.sm} aria-hidden />
                {t('map.way.findWay')}
              </Button>
            ) : null}
          </div>
          {place ? removeButton : openInOrganization}
        </div>
      </footer>
    </aside>
  );
}

/** A line arriving here: the relation, the document that says it, and its mark to say it is not so. */
function ArrivingRow({ connection: { link, neighbour }, relation, isStacked, repeated, onSelect, notSo, shown }: { connection: Connection; relation: string; /** In a narrow place the relation stands over the name, which takes the width. */ isStacked: boolean; repeated: boolean; onSelect: (slug: string) => void; notSo: NotSo | null; shown: readonly string[] | null }) {
  const t = useTranslations('organization');
  const answer = { slug: link.from, says: link.says, answer: link.to };
  const askLabel = t('map.hand.notSo.label', { relation, answer: neighbour.title });
  return (
    <li>
      {isStacked && !repeated ? <p aria-hidden className={cn('pt-1 text-label leading-label', link.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]')}>{relation}</p> : null}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          className={cn(NEIGHBOUR_ROW, '-mx-2 flex-1')}
          data-testid="organization-map-connection"
          data-direction="in"
          data-neighbour={neighbour.slug}
          aria-label={t('map.linkIn', { relation, title: neighbour.title })}
          onClick={() => onSelect(neighbour.slug)}
        >
          {isStacked ? null : (
            <span aria-hidden={repeated || undefined} className={cn('w-28 flex-none truncate text-label leading-label', link.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]')}>
              {repeated ? null : relation}
            </span>
          )}
          <Neighbour document={neighbour} isWhole={isStacked} />
          <BasisStrokeSample basis={link.bases[0] ?? 'seen'} />
        </button>
        {notSo && shown ? <NotSoButton notSo={notSo} answer={answer} shown={shown} label={askLabel} /> : null}
      </div>
      {notSo && isAsked(notSo, answer) ? <NotSoQuestion notSo={notSo} answer={answer} title={neighbour.title} label={askLabel} /> : null}
    </li>
  );
}

/**
 * One relation: its name in a fixed quiet column, under it whether the accounts differ and how many
 * earlier answers Organization keeps, and its standing answers beside it, one line each.
 */
function RelationRow({ slug, title, row, isStacked, label, basisWord, onSelect, notSo }: { slug: string; title: string; notSo: NotSo | null; row: PanelRow; isStacked: boolean; label: string; basisWord: (basis: Basis) => string; onSelect: (slug: string) => void }) {
  const t = useTranslations('organization');
  const earlier = row.ruledOut ? t('ruledOut', { date: row.ruledOut }) : row.earlier > 0 ? t('map.earlier', { count: row.earlier }) : null;
  const several = row.answers.length > 1;
  const answerColumn = isStacked ? 'col-start-1' : 'col-start-2';
  const refs = row.answers.map((answer) => ({ slug, says: row.says, answer: answer.answer }));
  const askedAt = refs.findIndex((ref) => isAsked(notSo, ref));
  return (
    <div data-testid="organization-map-panel-row" data-says={row.says} data-differs={row.differs || undefined} className={cn('grid content-start gap-x-3', isStacked ? 'grid-cols-1' : 'grid-cols-[7rem_minmax(0,1fr)]')}>
      <dt title={label} style={isStacked ? undefined : { gridRow: `1 / span ${Math.max(1, row.answers.length + (askedAt < 0 ? 0 : 1))}` }} className={cn('col-start-1 flex min-w-0', isStacked ? 'flex-wrap items-baseline gap-x-2 pt-1' : 'flex-col py-1.5')}>
        <span className={cn('truncate text-label leading-label', row.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]')}>{label}</span>
        {row.differs ? (
          <span className="flex items-center gap-1 text-caption leading-caption text-[color:var(--organization-map-differs)]">
            <DiffersMark />
            {t('map.differs')}
          </span>
        ) : null}
        {earlier && row.answers.length > 0 ? <span className="text-caption leading-caption text-[color:var(--color-text-tertiary)]">{earlier}</span> : null}
      </dt>
      {row.answers.length === 0 ? (
        <dd className={cn(answerColumn, ANSWER_LINE, 'text-label leading-label text-[color:var(--color-text-tertiary)]')}>{earlier}</dd>
      ) : (
        row.answers.map((answer, index) => {
          const askLabel = t('map.hand.notSo.label', { relation: label, answer: answerWords(t, row.says, answer.text) });
          return (
          <Fragment key={`${answer.neighbour?.slug ?? answer.text}\u0000${index}`}>
          <dd data-testid="organization-map-panel-answer" className={cn(answerColumn, ANSWER_LINE)}>
            {answer.neighbour ? (
              <button
                type="button"
                className={cn(NEIGHBOUR_ROW, '-mx-2 flex-1')}
                data-testid="organization-map-connection"
                data-direction="out"
                data-neighbour={answer.neighbour.slug}
                aria-label={t('map.linkOut', { relation: label, title: answer.neighbour.title })}
                onClick={() => onSelect(answer.neighbour!.slug)}
              >
                <Neighbour document={answer.neighbour} title={answer.text} isWhole={isStacked} />
                <BasisStrokeSample basis={answer.basis} />
              </button>
            ) : (
              <>
                <AnswerText answer={answer} says={row.says} oneLine={several} />
                <BasisStrokeSample basis={answer.basis} />
                <span className="sr-only">{basisWord(answer.basis)}</span>
              </>
            )}
            {notSo && answer.claimIds ? <NotSoButton notSo={notSo} answer={refs[index]} shown={answer.claimIds} label={askLabel} /> : null}
          </dd>
          {notSo && index === askedAt ? <dd className={cn(answerColumn, 'min-w-0')}><NotSoQuestion notSo={notSo} answer={refs[index]} title={title} label={askLabel} /></dd> : null}
          </Fragment>
          );
        })
      )}
    </div>
  );
}

/** A literal answer: a state in the locale's words, a day in even figures, at most two lines (one beside another answer). */
/** A promise's state in words; any other answer as it is written. */
const answerWords = (t: ReturnType<typeof useTranslations<'organization'>>, says: string, text: string) => (says === 'state' && t.has(`states.${text}`) ? t(`states.${text}`) : text);

function AnswerText({ answer, says, oneLine }: { answer: PanelAnswer; says: string; oneLine: boolean }) {
  const t = useTranslations('organization');
  const text = answerWords(t, says, answer.text);
  return (
    <span
      title={text}
      className={cn(
        'min-w-0 flex-1 break-words text-body leading-body text-[color:var(--color-text-primary)]',
        oneLine ? 'truncate' : 'line-clamp-2',
        ISO_DAY.test(text) && 'tabular-nums',
      )}
    >
      {text}
    </span>
  );
}

/** The document at a line's other end: its type mark and title, cut to the line, or to two where it `isWhole`. */
function Neighbour({ document, title, isWhole }: { document: OrganizationMapDocument; title?: string; isWhole: boolean }) {
  const shown = title || document.title;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <TypeGlyphSvg type={document.type} size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
      <span title={shown} className={cn('min-w-0 text-body leading-body', isWhole ? 'line-clamp-2 whitespace-normal text-left' : 'truncate')}>{shown}</span>
    </span>
  );
}
