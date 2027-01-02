import { useId, useMemo, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { HistoryCutNote, type MapEvidenceAvailability } from '@/features/vault-ontology';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { SchedulesRunnerValue } from '@/features/library-rounds';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { FOLDED_AWAY, type FoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Area } from '@/shared/ui/surfaces/area';
import { Link } from '@/shared/ui/routing/link';
import { MAP_CHECK_REASONS, type RecheckGroup } from '../../model/recheck';
import { staleParts } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { isWholeReading, type RecheckReading } from '../../model/use-recheck';
import type { AgentReading } from '../../model/use-agent-readings';
import { useReadBeside } from '../../model/use-read-beside';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AsideLine } from './agent/AsideLine';
import { ConfirmedList } from './agent/ConfirmedList';
import { ConfirmedPane } from './agent/ConfirmedPane';
import { HandOverCard } from './agent/HandOverCard';
import { fillsPage, isListUnread, waitsForAgent } from './asks-now';
import { CheckGroupList } from './CheckGroupList';
import { LeftOut, MapCheckFindings } from './MapCheckFindings';
import { PressReceipts } from './PressReceipts';
import { QuestionPane } from './QuestionPane';
import { ReviewFoot } from './ReviewFoot';
import { ReviewList } from './ReviewList';
import { useNextQuestionFade } from './use-next-question-fade';

/** Why no comparison was made, for the states that have a next step; `app-only` has no Git. */
const UNMEASURED: Partial<Record<MapEvidenceAvailability, 'unmeasured' | 'unmeasuredNoGit'>> = { 'no-paths': 'unmeasured', unreadable: 'unmeasuredNoGit' };
const OPEN_MAP = controlClass({ shape: 'chip', size: 'md', hoverSurface: 'lift', hoverInk: 'strong', className: 'flex-none border-[color:var(--color-border-soft)]' });
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

type CheckGroup = RecheckGroup & { reason: 'names-gone' | 'area-behind' };
const isCheckGroup = (group: RecheckGroup): group is CheckGroup => MAP_CHECK_REASONS.has(group.reason);

/** Review's first tab: what waits, beside the document or the code the chosen one is asked about. */
export function RecheckSection({ reading, board, queue, agent, runner, addressedRead, list, listId, onOpenFolder, onSeeMerged }: {
  reading: RecheckReading;
  board: RecheckBoard;
  queue: ReviewQueue;
  agent: AgentReading;
  runner: SchedulesRunnerValue | null;
  /** The document the address reads in place of the asked one. */
  addressedRead?: string;
  /** Which of the list and the question a narrow page shows; its button stands in the page's header. */
  list: FoldedList;
  listId: string;
  /** Null for the example, which has no folder to change. */
  onOpenFolder: (() => void) | null;
  onSeeMerged: () => void;
}) {
  const t = useTranslations('changeBriefing.recheck');
  const review = useTranslations('changeBriefing.review');
  const codeFolder = useTranslations('codeFolder');
  const locale = useLocale();
  const headingId = useId();
  const folder = useVaultSessionIdentityScope();
  const listScroll = useKeptScroll(`${folder}:review-list`);
  const pane = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const arrangement = [...queue.heaps.map(({ name, questions }) => `${name}: ${questions.map(({ key }) => key).join(' ')}`), agent.confirmed.length > 0].join('\n');
  useRowGlide(rows, arrangement, { fades: true });
  useNextQuestionFade(pane, queue.question?.key ?? null, arrangement);
  const intent = useFocusIntent();
  const { recheck, availability, mapCheck, searched, unreached, untold } = reading;
  const { triage, settled } = board;
  const beside = useReadBeside(queue.question, addressedRead);
  const askedKey = queue.question?.key;
  const [seen, setSeen] = useArrivalMemory<string | null>(`${folder}:review-confirmed`, null);
  const [isConfirmedOpen, setConfirmedOpen] = useArrivalMemory(`${folder}:review-confirmed-open`, false);
  const { confirmed } = agent;
  const shown = confirmed.find(({ concept }) => concept.slug === seen) ?? null;
  /** The row of the question on screen returns to its own document. */
  const listed = useMemo(() => ({ ...queue, choose: (key: string) => {
    setSeen(null);
    if (key === askedKey && beside.doc) beside.leave();
    else queue.choose(key);
  } }), [askedKey, beside, queue, setSeen]);
  /** Beside one the agent confirmed, no question is on screen. */
  const drawn = shown ? { ...listed, question: null } : listed;
  const busy = reading.reading || board.readingCauses;
  const unmeasured = unreached.length > 0 ? undefined : UNMEASURED[availability];
  const remaining = triage.total;
  const allSettled = !busy && remaining === 0 && settled > 0;
  const nothingIsDue = !busy && remaining === 0 && settled === 0 && !unmeasured && isWholeReading(reading) && mapCheck?.found.state !== 'failed' && mapCheck?.found.state !== 'newer';
  const { gone, moved } = staleParts(triage);
  const onlyGone = remaining > 0 && gone === remaining;
  const isConnected = searched.some((source) => source.connected);
  /* More files missing than found says the map stands beside the wrong code before it says each file is gone. */
  const doubtsFolder = !busy && !isConnected && onOpenFolder !== null && gone > moved + reading.intact;
  const lookedIn = onlyGone ? t(searched.length > 1 ? 'lookedInSeveral' : isConnected ? 'lookedInConnected' : 'lookedIn', { folder: new Intl.ListFormat(locale).format(searched.map((source) => folderName(source.root))) }) : null;
  const checkGroups = recheck.groups.filter(isCheckGroup);
  if (isListUnread(reading, board, queue)) return <section aria-labelledby={headingId} aria-busy data-testid="recheck-section" className="pt-6">
    <h2 id={headingId} className="sr-only">{t('title')}</h2>
    <p role="status" data-testid="recheck-unread" className="text-body text-[color:var(--color-text-tertiary)]">{t('listReading')}</p>
  </section>;
  const groups = checkGroups.map((group) => <CheckGroupList key={group.reason} group={group} />);
  /** What the rows alone would not say of themselves. */
  const notices = <>
    {onlyGone ? <p className="text-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{t('ledeGone', { count: remaining })}. {lookedIn}</p> : null}
    {doubtsFolder ? <div data-testid="recheck-right-folder" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-[var(--card-pad)]">
      <p className="min-w-0 flex-1 basis-56 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">{t('rightFolder')}</p>
      <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button>
    </div> : null}
    {board.causesUnread && remaining > 0 ? <p role="status" data-testid="recheck-causes-unread" className="text-body text-[color:var(--color-danger-text)]">{t('causesUnread')}</p> : null}
    {unreached.length > 0 ? <div data-testid="recheck-code-unreached" className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
        {unreached[0]!.root === '' ? t('codeUnreadRecord') : t('codeUnreached', { folder: new Intl.ListFormat(locale).format(unreached.map((source) => folderName(source.root))) })}
      </p>
      <Button variant="outline" size="md" className="flex-none" onClick={onSeeMerged}>{codeFolder('connect')}</Button>
    </div> : null}
    <HistoryCutNote untold={untold} className="max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]" />
  </>;
  if (fillsPage(reading, board, queue, agent)) {
    const enter = () => {
      list.showContent();
      intent.focus(() => pane.current?.querySelector<HTMLElement>('[data-asked]'), { preventScroll: true });
    };
    return <section aria-labelledby={headingId} aria-busy={busy} data-testid="recheck-section" data-recheck-total={busy ? undefined : remaining} className="flex min-h-0 flex-1">
      <h2 id={headingId} className="sr-only">{t('title')}</h2>
      <div id={listId} onClickCapture={list.onClickCapture} className={cn('flex w-77 flex-none flex-col px-2 @max-fold/page:w-auto @max-fold/page:flex-1 @max-fold/page:px-7', !list.isShown && FOLDED_AWAY)}>
        <div ref={listScroll} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto pt-3">
          {runner && board.canWrite ? <HandOverCard runner={runner} waiting={waitsForAgent(queue, board).length} hold={board.hold} cutShort={agent.cutShort} readSoFar={agent.readSoFar} /> : null}
          <div className="space-y-4 px-3 pb-4 empty:hidden">{notices}</div>
          <div ref={rows} className="relative">
            <ReviewList queue={drawn} heightsKey={`${folder}:review-list`} onEnter={enter} />
            <ConfirmedList confirmed={confirmed} chosen={shown?.concept.slug ?? null} isOpen={isConfirmedOpen} onOpen={setConfirmedOpen} onChoose={(slug) => {
              setSeen(slug);
              list.showContent();
            }} />
          </div>
          {mapCheck?.found.state === 'ready' ? <div className="space-y-4 px-3 pt-6 pb-4">
            <div className="space-y-1 text-label text-[color:var(--color-text-tertiary)] empty:hidden"><LeftOut found={mapCheck.found} /></div>
            {groups}
          </div> : null}
        </div>
        <AsideLine aside={board.unmerged} />
        <ReviewFoot availability={unmeasured === undefined ? null : availability as 'no-paths' | 'unreadable'} mapCheck={mapCheck} onOpenFolder={onOpenFolder} />
      </div>
      <Area ref={pane} left="fold" right="sheet" className={cn('flex-1', list.isShown && FOLDED_AWAY)}>
        {shown && runner ? <ConfirmedPane key={shown.concept.slug} reading={shown} aside={board.aside} scrollKey={`${folder}:review-confirmed:${shown.concept.slug}`} onUndo={runner.undoRecheck} onUndone={listed.choose} onRead={setSeen}
          onNext={confirmed.length > 1 ? () => setSeen(confirmed[(confirmed.indexOf(shown) + 1) % confirmed.length]!.concept.slug) : null} />
          : queue.question ? <QuestionPane queue={queue} board={board} beside={beside} />
          : <div data-testid="review-nothing-left" className="flex h-full flex-col justify-center gap-6 px-8">
            <p className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [word-break:keep-all]">{busy || agent.handover ? review('nothingYet') : confirmed.length > 0 ? review('confirmed.all', { agent: nameOfProgram('claude-code'), count: confirmed.length }) : t('allSettled')}</p>
            <div className="max-w-sm empty:hidden"><PressReceipts board={board} onUndone={queue.choose} /></div>
            {busy || agent.handover ? null : confirmed.length > 0 ? <Button variant="outline" size="md" data-testid="review-confirmed-look" className="self-start" onClick={() => {
              setConfirmedOpen(true);
              setSeen(confirmed[0]!.concept.slug);
            }}>{review('confirmed.look')}</Button>
              : <Button variant="outline" size="md" className="self-start" onClick={onSeeMerged}>{t('seeMerged')}</Button>}
          </div>}
      </Area>
    </section>;
  }
  const findings = mapCheck ? <MapCheckFindings mapCheck={mapCheck}>{groups}</MapCheckFindings> : null;
  return <section aria-labelledby={headingId} aria-busy={busy} data-testid="recheck-section" data-recheck-total={busy ? undefined : remaining} className="flex flex-1 flex-col gap-6 pt-6">
    {allSettled ? <h2 id={headingId} className="text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [word-break:keep-all]">{isWholeReading(reading) ? t('allSettled') : t('progress', { done: settled })}</h2>
      : <h2 id={headingId} className="sr-only">{t('title')}</h2>}
    {notices}
    {allSettled ? <div className="max-w-sm"><PressReceipts board={board} onUndone={queue.choose} /></div> : null}
    <div className="max-w-sm empty:hidden"><AsideLine aside={board.unmerged} /></div>
    {allSettled ? <Button variant="outline" size="md" data-testid="recheck-see-merged" className="self-start" onClick={onSeeMerged}>{t('seeMerged')}</Button> : null}
    {nothingIsDue ? <p data-testid="recheck-empty" className="text-body text-[color:var(--color-text-secondary)]">{t('empty')}</p> : null}
    {unmeasured ? <div data-testid="recheck-unmeasured" className="flex items-center gap-6">
      <p className="min-w-0 max-w-[72ch] text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t(unmeasured)}</p>
      {unmeasured === 'unmeasured' ? <Link to="/$locale/topology/" className={OPEN_MAP}>{t('openMap')}</Link>
        : onOpenFolder ? <Button variant="outline" size="md" className="flex-none" onClick={onOpenFolder}>{t('openOther')}</Button> : null}
    </div> : null}
    {findings}
  </section>;
}
