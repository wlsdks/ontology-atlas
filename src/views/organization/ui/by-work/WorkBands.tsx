import { useMemo, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass, Tooltip } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StepMark } from '@/widgets/organization-claim';

import type { HeldBands } from '../../model/held-bands';
import { bandOf, findingsByDocument, standsAlone, type Band, type QuestionRow } from '../../model/work-bands';
import type { BandJob } from '../../model/work-to-teach';
import { BandRows, PastDueDot, QuestionRows, type BandActs } from './BandRows';
import type { BandWords } from './use-band-words';

/** A line of a closed band, and a small open one, before either is measured. */
const LINE_PX = 45;
const BAND_PX = 260;

const BAND_GRID = '@min-[60rem]/bands:grid @min-[60rem]/bands:grid-cols-[14.5rem_minmax(0,1fr)]';
/** Beside its rows the name stays while they pass; in a narrow page it is a row over them that stays. */
const NAME_CELL = 'sticky top-0 z-10 flex min-h-12 min-w-0 items-center border-b border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] bg-linear-to-b from-[color:var(--color-overlay-2)] to-[color:var(--color-overlay-2)] px-6 py-2 @min-[60rem]/bands:static @min-[60rem]/bands:block @min-[60rem]/bands:border-r @min-[60rem]/bands:border-b-0 @min-[60rem]/bands:border-[color:var(--color-divider)] @min-[60rem]/bands:bg-none @min-[60rem]/bands:pt-0 @min-[60rem]/bands:pr-5 @min-[60rem]/bands:pb-3.5';
const NAME_STAYS = 'flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 @min-[60rem]/bands:sticky @min-[60rem]/bands:top-0 @min-[60rem]/bands:block @min-[60rem]/bands:pt-3.5';
const NAME = 'min-w-0 text-title leading-title font-[var(--font-weight-emphasis)] break-keep wrap-anywhere text-balance text-[color:var(--color-text-primary)]';
const WHO = 'min-w-0 text-body leading-body wrap-anywhere text-[color:var(--color-text-tertiary)] @min-[60rem]/bands:mt-0.5';
/** Beside its rows the icon stands on the name's left edge; the ground reaches past it. */
const TEACH = controlClass({ shape: 'row', size: 'sm', tone: 'strong', hoverSurface: 'lift', className: '-my-0.5 ml-auto w-auto flex-none gap-2 self-center whitespace-nowrap focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] @min-[60rem]/bands:mt-2.5 @min-[60rem]/bands:mb-0 @min-[60rem]/bands:-ml-2' });
const FOCUS = 'rounded-chip focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

const NO_JOBS: readonly BandJob[] = [];

type Item = { key: string; band: Band } | { key: 'unattached' } | { key: 'questions'; questions: QuestionRow[] };

/**
 * The folder by its work: a band for each work with what must be decided about it, then the
 * documents with a finding that no work claims. Only the bands near the view are in the DOM.
 */
export function WorkBands({ overview, held, words, acts, placeKey, onSettled }: {
  overview: OrganizationOverview;
  held: HeldBands;
  words: BandWords;
  acts: BandActs;
  /** Names the bands for the app's run, so the kept place holds the same bands. */
  placeKey: string | null;
  /** A band that came with a reading has come in. */
  onSettled: (slug: string) => void;
}) {
  const items = useMemo((): Item[] => {
    const findings = findingsByDocument(overview);
    const documents = new Map(overview.documents.map((document) => [document.slug, document]));
    const holds = new Map(overview.workBands.map((band) => [band.work, band.holds]));
    const works = held.works.flatMap((slug): Item[] => {
      const inside = holds.get(slug);
      return inside ? [{ key: slug, band: bandOf({ slug, isWork: true, holds: inside }, findings, documents, held.findings) }] : [];
    });
    const inWork = new Set(overview.workBands.flatMap((band) => band.holds.map(({ slug }) => slug)));
    const alone = held.unattached.flatMap((slug): Band[] => {
      // One that was settled meanwhile left the folder's list, and keeps its place here.
      if (!documents.has(slug) || inWork.has(slug)) return [];
      const band = bandOf({ slug, isWork: false, holds: [{ slug, alsoIn: [] }] }, findings, documents, held.findings);
      return standsAlone(band) ? [band] : [];
    });
    const drawn = new Set(alone.map(({ slug }) => slug));
    const rest = overview.unattached.filter((slug) => !drawn.has(slug)).flatMap((slug) => findings.questions.get(slug) ?? []);
    const questions = [...rest.filter(({ kind }) => kind === 'question'), ...rest.filter(({ kind }) => kind === 'missing')];
    return [
      ...works,
      ...(alone.length + questions.length > 0 ? [{ key: 'unattached' as const }] : []),
      ...alone.map((band) => ({ key: band.slug, band })),
      ...(questions.length > 0 ? [{ key: 'questions' as const, questions }] : []),
    ];
  }, [held, overview]);
  const jobsOf = useMemo(() => new Map(overview.workBands.map(({ work, jobs }) => [work, jobs])), [overview]);
  const documents = useMemo(() => new Map(overview.documents.map((document) => [document.slug, document])), [overview]);
  const [range, listRef] = useWindowedRows<HTMLDivElement>({
    count: items.length,
    estimate: held.folds ? LINE_PX : BAND_PX,
    overscan: 6,
    initialRows: 40,
    heightsKey: placeKey,
  });
  return (
    <div ref={listRef} data-window={`${range.start}-${range.end}`} style={{ paddingTop: range.before, paddingBottom: range.after }}>
      {items.slice(range.start, range.end).map((item, offset) => {
        const index = range.start + offset;
        if ('band' in item) {
          return (
            <WorkBand
              key={item.key}
              index={index}
              band={item.band}
              type={documents.get(item.key)?.type}
              jobs={jobsOf.get(item.key) ?? NO_JOBS}
              who={words.who(documents.get(item.key)!)}
              words={words}
              acts={acts}
              isOpen={!held.folds || acts.isOpen(`band:${item.key}`)}
              folds={held.folds}
              isNew={held.fresh.has(item.key)}
              onSettled={() => onSettled(item.key)}
            />
          );
        }
        return 'questions' in item
          ? <LooseQuestions key={item.key} index={index} questions={item.questions} words={words} acts={acts} />
          : <UnattachedLine key={item.key} index={index} />;
      })}
    </div>
  );
}

function WorkBand({ index, band, type, jobs, who, words, acts, isOpen, folds, isNew, onSettled }: {
  index: number;
  band: Band;
  type: string | undefined;
  jobs: readonly BandJob[];
  who: string;
  words: BandWords;
  acts: BandActs;
  isOpen: boolean;
  folds: boolean;
  isNew: boolean;
  onSettled: () => void;
}) {
  const t = useTranslations('organization');
  const { slug, isWork } = band;
  const title = words.titleOf(slug);
  const Heading = isWork ? 'h2' : 'h3';
  const kind = isWork || !type ? null : t(`types.${type}`);
  const whose = isWork ? who || t('band.nobodyDoes') : words.list([kind, who].filter((part): part is string => Boolean(part)));
  const parts = [isOpen, ...['differ', 'pastDue', 'paper', 'secondhand', 'known'].map((part) => acts.isOpen(`more:${part}:${slug}`)), acts.isOpen(`questions:${slug}`), ...band.differs.map(({ key }) => acts.isOpen(`compare:${key}`))];
  const { hostRef, capture } = useSwapHeight(parts.join());
  const own: BandActs = {
    ...acts,
    toggle: (part) => {
      // An older quote opens inside the comparison, which moves its own height.
      if (!part.startsWith('earlier:')) capture();
      acts.toggle(part);
    },
  };
  const toggle = () => own.toggle(`band:${slug}`);
  const count = (rows: readonly { kind: string }[], of: string) => rows.filter((row) => row.kind === of).length;
  const differs = count(band.differs, 'differ');
  const pastDue = count(band.pastDue, 'pastDue');
  return (
    <section
      ref={hostRef}
      data-row-index={index}
      data-testid="organization-band"
      data-slug={slug}
      data-open={isOpen}
      onAnimationEnd={isNew ? onSettled : undefined}
      className={cn('overflow-clip border-b', isOpen ? 'border-[color:var(--color-border-strong)]' : 'border-[color:var(--color-divider)]', isNew && 'motion-row-in')}
    >
      {isOpen ? (
        <div className={BAND_GRID}>
          <div className={NAME_CELL}>
            <div className={NAME_STAYS}>
              <Heading className={NAME}>
                {folds ? (
                  <button type="button" data-band-toggle={slug} aria-expanded onClick={toggle} className={cn('group/name -mx-1.5 inline-flex min-w-0 items-center gap-2 px-1.5 text-left', FOCUS)}>
                    <span className="min-w-0">{title}</span>
                    <ChevronUp size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)] opacity-0 transition-opacity group-hover/name:opacity-100 group-focus-visible/name:opacity-100" />
                  </button>
                ) : title}
              </Heading>
              <p className={WHO}>{whose}</p>
              {isWork ? <TeachPress title={title} isTaught={jobs.length > 0} words={words} onPress={() => (jobs.length > 0 ? acts.onOpenTaught(jobs) : acts.onTeach(band))} /> : null}
            </div>
          </div>
          {/* A comparison that opens the first band stands in the area's corner, and its line follows it. */}
          <div className={cn('min-w-0', index === 0 && '@min-[60rem]/bands:[&>:first-child]:rounded-tr-panel')}><BandRows band={band} words={words} acts={own} /></div>
        </div>
      ) : (
        <Heading>
          <button
            type="button"
            data-band-toggle={slug}
            aria-expanded={false}
            onClick={toggle}
            className={cn('flex min-h-11 w-full min-w-0 items-center gap-5 px-6 py-1.5 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-1)]', FOCUS, 'rounded-none')}
          >
            <span title={title} className="w-50 flex-none truncate text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] @min-[60rem]/bands:w-53">{title}</span>
            <span title={whose} className="min-w-0 flex-1 truncate pl-1 text-[color:var(--color-text-tertiary)]">{whose}</span>
            <LineFinding count={differs} word={t('chips.differ')} mark={<StepMark step="differ" />} />
            <LineFinding count={pastDue} word={t('pastDue')} mark={<PastDueDot />} />
            <LineFinding count={band.questions.length} word={t('chips.toAsk')} isLast />
            <ChevronDown size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          </button>
        </Heading>
      )}
    </section>
  );
}

/** Starts a job from this work, or opens the one a person taught for it. */
function TeachPress({ title, isTaught, words, onPress }: { title: string; isTaught: boolean; words: BandWords; onPress: () => void }) {
  const t = useTranslations('organization.band');
  const label = t(isTaught ? 'taught' : 'teach');
  return (
    <Tooltip content={t('teachScope')} side="bottom" align="start">
      <button type="button" data-testid="organization-band-teach" data-taught={isTaught} aria-label={words.list([title, label])} onClick={onPress} className={TEACH}>
        <AtlasIcon name="teach" size={ICON_SIZE.md} className="flex-none text-[color:var(--color-text-tertiary)]" />
        {label}
      </button>
    </Tooltip>
  );
}

/** One finding of a closed band; every line keeps the column, also where it has none. */
function LineFinding({ count, word, mark, isLast }: { count: number; word: string; mark?: ReactNode; isLast?: boolean }) {
  return (
    <span className={cn('flex flex-none items-center gap-2 whitespace-nowrap tabular-nums', isLast ? 'w-21' : 'w-32')}>
      {count > 0 ? <>{mark}{word} {count}</> : null}
    </span>
  );
}

/** Where the works end: what follows is tied to none of them, and why. */
function UnattachedLine({ index }: { index: number }) {
  const t = useTranslations('organization');
  return (
    <div data-row-index={index} data-testid="organization-unattached" className="flex min-h-10 flex-wrap items-center gap-x-3 border-b border-[color:var(--color-border-strong)] px-6 py-2 text-body leading-body">
      <h2 className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('band.unattached')}</h2>
      <p className="text-[color:var(--color-text-tertiary)]">{t('band.unattachedWhy')}</p>
    </div>
  );
}

/** The questions and blanks of documents that have nothing else to settle, gathered in one line. */
function LooseQuestions({ index, questions, words, acts }: { index: number; questions: readonly QuestionRow[]; words: BandWords; acts: BandActs }) {
  const t = useTranslations('organization');
  const { hostRef, capture } = useSwapHeight(String(acts.isOpen('questions:')));
  const own: BandActs = {
    ...acts,
    toggle: (part) => {
      capture();
      acts.toggle(part);
    },
  };
  return (
    <section ref={hostRef} data-row-index={index} data-testid="organization-loose-questions" className="overflow-clip border-b border-[color:var(--color-border-strong)]">
      <div className={BAND_GRID}>
        <div className={cn(NAME_CELL, '@min-[60rem]/bands:border-r-0 @min-[60rem]/bands:pb-2')}>
          <div className={cn(NAME_STAYS, '@min-[60rem]/bands:pt-2.5')}><h3 className={cn(NAME, 'font-[var(--font-weight-signature)]')}>{t('chips.toAsk')}</h3></div>
        </div>
        <div className="px-6 py-1 @min-[60rem]/bands:pr-10">
          <QuestionRows part="questions:" own={null} questions={questions} words={words} acts={own} isBare />
        </div>
      </div>
    </section>
  );
}
