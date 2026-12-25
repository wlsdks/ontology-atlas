import { useId, useMemo, useRef, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import type { digestPartialCount } from '../../model/briefing-status';
import { NOTICE_ROOM } from '../notice-room';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { FeatureStage } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import type { BriefingRange } from '../../model/briefing-model';
import { changeTitle, titleWithoutHead, type ChangeDigest as Digest, type NotableChange, type NotableReason } from '../../model/change-digest';
import { hasTimesToCompare, type TimelineUnit } from '../../model/digest-timeline';
import { ConceptLinks, DigestGroups, KindsLine, kindWord, PAGE_SIZE, type DigestSelection } from './DigestGroups';
import { DigestSummarySeat } from './DigestSummarySeat';
import { DigestTimeline } from './DigestTimeline';
import { MapReach } from './MapReach';

export type { DigestSelection } from './DigestGroups';

const CARD_COLUMNS = ['', 'grid-cols-2', 'grid-cols-3'] as const;
/** Even space above and below the stage; on wide screens the frame's bottom breath and main's padding (72px) are the lower half. */
const STAGE_BELOW_BAND = 'flex flex-1 flex-col py-10 pt-18 pb-0';

interface ChangeDigestProps {
  digest: Digest;
  range: BriefingRange;
  unit: TimelineUnit;
  selection: DigestSelection;
  onSelection: (next: DigestSelection) => void;
  partialCount: ReturnType<typeof digestPartialCount>;
  /** What this page is for, in a line above the story. */
  saysPurpose?: boolean;
  conceptTitle: (id: string) => string;
  conceptDomain: (id: string) => string | null;
  /** No ontology folder is read beside the repository, so no change can be matched to a concept. */
  mapless: boolean;
  formatTime: (committedAt: string) => string;
  pullUrl: (number: number) => string | null;
  onOpen: (commit: BriefingCommit) => void;
  /** Drawn under the headline in place of the concept cards. */
  afterHeadline?: ReactNode;
}

function HeadlineBand({ count, children, story }: { count: number; children?: ReactNode; story: ReactNode }) {
  return <section data-testid="change-digest-headline" className="grid items-start gap-x-10 gap-y-6 grid-cols-3">
    <div className="min-w-0 space-y-2">
      <h2 className={cn('font-mono text-hero-lg leading-display-tight font-[var(--font-weight-strong)] tabular-nums', count ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{count.toLocaleString()}</h2>
      {children}
    </div>
    <div className="min-w-0 space-y-3 col-span-2 pt-2">{story}</div>
  </section>;
}

export function ChangeDigest({ digest, range, unit, selection, onSelection, partialCount, conceptTitle, conceptDomain, mapless, formatTime, pullUrl, onOpen, afterHeadline, saysPurpose = true }: ChangeDigestProps) {
  const t = useTranslations('changeDigest');
  const rootRef = useRef<HTMLDivElement>(null);
  const intent = useFocusIntent();
  const changes = useMemo(() => digest.groups.flatMap(group => group.changes), [digest]);
  const drawsTimeline = useMemo(() => hasTimesToCompare(changes, range, unit), [changes, range, unit]);
  const notable = useMemo(() => new Set(digest.notable.map(entry => entry.change.commit.hash)), [digest]);
  function reveal(hash: string) {
    const group = digest.groups.find(entry => entry.changes.some(change => change.commit.hash === hash));
    if (!group) return;
    const index = group.changes.findIndex(change => change.commit.hash === hash);
    const shown = Math.max(selection.shown[group.key] ?? PAGE_SIZE, Math.ceil((index + 1) / PAGE_SIZE) * PAGE_SIZE);
    onSelection({ group: group.key, change: hash, shown: { ...selection.shown, [group.key]: shown } });
    intent.step(() => {
      const panel = rootRef.current?.querySelector<HTMLElement>(`[data-digest-list="${CSS.escape(group.key)}"]`);
      const row = panel?.querySelector<HTMLElement>(`[data-change-hash="${CSS.escape(hash)}"]`);
      panel?.scrollIntoView({ block: 'start' });
      row?.focus({ preventScroll: true });
      return true;
    });
  }
  function seeAll() {
    const groups = rootRef.current?.querySelector<HTMLElement>('[data-testid="change-digest-groups"]');
    groups?.scrollIntoView({ block: 'start' });
    groups?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.focus({ preventScroll: true });
  }
  return <div ref={rootRef} data-testid="change-digest" className={cn('space-y-12', NOTICE_ROOM)}>
    {partialCount !== null && <p role="status" data-testid="change-digest-partial" className="text-body text-[color:var(--color-status-warning)]">{partialCount === 'limited' ? t('partialOther') : partialCount === 'history-cut' ? t('partialHistoryCut') : t('partial', { count: partialCount })}</p>}
    <HeadlineBand count={digest.changes} story={<DigestStory digest={digest} conceptTitle={conceptTitle} mapless={mapless} saysPurpose={saysPurpose} />}>
      <p className="text-body-lg text-[color:var(--color-text-secondary)]">{t('headline', { count: digest.changes, files: digest.files })}</p>
      {digest.kinds && <KindsLine kinds={digest.kinds} counts={[...digest.kinds.kinds.map(kind => kind.count), digest.kinds.other]} label={t('kinds')} className="pt-2 text-body" />}
    </HeadlineBand>
    {afterHeadline}
    {digest.notable.length > 0 && <NotableCards notable={digest.notable} conceptTitle={conceptTitle} formatTime={formatTime} onReveal={reveal} />}
    {afterHeadline === undefined && !mapless && <MapReach reach={digest.reach} conceptTitle={conceptTitle} conceptDomain={conceptDomain} formatTime={formatTime} onReveal={reveal} onSeeAll={seeAll} />}
    <DigestSummarySeat />
    <DigestGroups digest={digest} selection={selection} onSelection={onSelection} conceptTitle={conceptTitle} formatTime={formatTime} pullUrl={pullUrl} onOpen={onOpen}
      timeline={drawsTimeline && <DigestTimeline unit={unit} range={range} changes={changes} notable={notable} onSelect={reveal} />} />
  </div>;
}

const STORY_NAMES = 3;

/** The period in sentences: where on the map the changes landed, what to check, and how many deserve a look. */
function DigestStory({ digest, conceptTitle, mapless, saysPurpose }: { digest: Digest; conceptTitle: (id: string) => string; mapless: boolean; saysPurpose: boolean }) {
  const t = useTranslations('changeDigest');
  const locale = useLocale();
  const { concepts, documents, notLookedAt, offMap } = digest.reach;
  const onMap = digest.changes - offMap.length - notLookedAt.length - documents.length;
  const edited = documents.length > 0 ? t('story.documents', { count: documents.length }) : null;
  const [first, second, third] = concepts.map(concept => conceptTitle(concept.id));
  // Up to three concepts are all named; past that the sentence names three and says how many there are.
  const names = concepts.length > STORY_NAMES
    ? t('reach.named', { first, second, third, count: concepts.length })
    : new Intl.ListFormat(locale, { type: 'conjunction' }).format(concepts.map(concept => conceptTitle(concept.id)));
  const lead = mapless ? null : onMap > 0 ? t('story.onMap', { count: onMap, names }) : edited ?? (notLookedAt.length > 0 ? null : t('story.mapUnchanged'));
  const rest = [
    mapless && t('story.mapless'),
    // The check is about the concepts the headline names, so it follows them and not the off-map count.
    !mapless && onMap > 0 && t('story.check', { count: concepts.length }),
    !mapless && onMap > 0 && edited,
    !mapless && (onMap > 0 || edited) && offMap.length > 0 && t('story.offMap', { count: offMap.length }),
    !mapless && notLookedAt.length > 0 && t('story.notLookedAt', { count: notLookedAt.length }),
    digest.notable.length > 0 && t('story.notable', { count: digest.notable.length }),
  ].filter(Boolean);
  return <>
    {saysPurpose && <p className="text-body text-[color:var(--color-text-tertiary)]">{t('purpose')}</p>}
    <div data-testid="change-digest-story" className="space-y-1.5">
      {lead && <p className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{lead}</p>}
      {rest.length > 0 && <p className="text-body-lg text-[color:var(--color-text-secondary)]">{rest.join(' ')}</p>}
    </div>
  </>;
}

export function EmptyDigest({ title, action }: { title: ReactNode; action?: ReactNode }) {
  const purpose = useTranslations('changeDigest')('purpose');
  return <div data-testid="change-digest-empty" className="flex flex-1 flex-col">
    <HeadlineBand count={0} story={<p className="text-body text-[color:var(--color-text-tertiary)]">{purpose}</p>} />
    <div className={STAGE_BELOW_BAND}>
      <FeatureStage art={() => <div className="flex justify-center"><BrandPortrait expression="curious" /></div>} title={title} action={action} />
    </div>
  </div>;
}

function NotableCards({ notable, conceptTitle, formatTime, onReveal }: { notable: NotableChange[]; onReveal: (hash: string) => void } & Pick<ChangeDigestProps, 'conceptTitle' | 'formatTime'>) {
  const t = useTranslations('changeDigest');
  const headingId = useId();
  const reason = (value: NotableReason) => value.kind === 'revert' ? t('reasonRevert') : value.kind === 'breaking' ? t('reasonBreaking') : value.kind === 'reach' ? t('reasonReach', { count: value.count }) : t('reasonSize', { count: value.count });
  return <section aria-labelledby={headingId} data-testid="change-digest-notable">
    <h3 id={headingId} className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('notable')}</h3>
    <ul data-digest-list="notable" className={cn('mt-3 grid gap-4', CARD_COLUMNS[notable.length - 1])}>
      {notable.map(({ change, reason: why }) => {
        const { commit } = change;
        const title = changeTitle(commit.subject, commit.message);
        const plain = change.type ? t('kindTitle', { kind: kindWord(t, change.type, 1), title: titleWithoutHead(commit.subject, commit.message) }) : title;
        return <li key={commit.hash} data-notable-card className="relative flex min-w-0 flex-col rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)] transition-colors has-[[data-change-hash]:hover]:border-[color:var(--color-border-strong)] has-[[data-change-hash]:hover]:bg-[color:var(--color-overlay-1)]">
          <span className={badgeClass({ shape: 'tag', className: 'self-start border border-[color:var(--color-indigo-accent-a32)] bg-[color:var(--color-indigo-accent-a12)] py-0.5 text-[color:var(--color-indigo-text-soft)]' })}>{reason(why)}</span>
          <button type="button" data-change-hash={commit.hash} title={title} onClick={() => onReveal(commit.hash)}
            className="mt-3 line-clamp-2 break-words text-left text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] after:absolute after:inset-0 after:rounded-panel focus-visible:text-[color:var(--color-indigo-text-soft)] focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]">{plain}</button>
          <p className="mt-2 font-mono text-label tabular-nums text-[color:var(--color-text-tertiary)]">{[change.number !== null ? `#${change.number}` : null, formatTime(commit.committedAt)].filter(Boolean).join(' · ')}</p>
          {change.concepts.length > 0 && <div className="relative mt-auto flex flex-wrap gap-2 pt-4">
            <ConceptLinks ids={change.concepts} conceptTitle={conceptTitle} />
          </div>}
        </li>;
      })}
    </ul>
  </section>;
}
