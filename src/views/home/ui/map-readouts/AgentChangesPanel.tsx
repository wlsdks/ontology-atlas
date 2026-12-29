import { useId, useState, type ReactNode } from 'react';
import { Check, Plus } from 'lucide-react';
import { useFormatter, useTranslations } from 'use-intl';

import {
  decisionSentence,
  formatTurnDuration,
  problemSentence,
  turnSentence,
  type AgentActivityFeed,
  type AgentChangesGap,
  type AgentDecision,
  type AgentTurn,
  type OutsideWait,
} from '@/features/agent-activity';
import type { FolderNotice } from '@/shared/lib/agent-activity/agent-notifications';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { Tooltip } from '@/shared/ui/hints/tooltip';
import { MapListPanel, MAP_PANEL_ROW, MAP_PANEL_ROW_CHOSEN } from '@/shared/ui/surfaces/map-list-panel';
import { Surface } from '@/shared/ui/surfaces/surface';
import { changedName, leadConcept } from '../../lib/agent/change-names';
import { AGENT_CHANGES_PANEL_ID } from './AgentChangesChip';

/** Lines of one group before the rest waits behind a press. */
const LINES_SHOWN = 3;

const NOTICE_HEADING = {
  'domain-added': 'event.domainAdded',
  'domain-removed': 'event.domainRemoved',
  'bridge-inserted': 'event.bridgeInserted',
  'vault-problem': 'problemSentence',
} as const satisfies Record<FolderNotice['kind'], string>;

interface AgentChangesPanelProps {
  isOpen: boolean;
  feed: AgentActivityFeed;
  turnId: string | null;
  onChooseTurn: (id: string | null) => void;
  /** Takes a concept by its document; the map finds it. */
  onOpenConcept: (slug: string) => void;
  /** Opens the conversation, where a turn of this app can be undone. */
  onOpenConversation: () => void;
  /** Leaves the panel for the list of what to tidy up. */
  onOpenTidyList: () => void;
  onClose: () => void;
}

/** What agents changed on this map, turn by turn, in the concept list's seat; a pressed turn lights its concepts. */
export function AgentChangesPanel({ isOpen, feed, turnId, onChooseTurn, onOpenConcept, onOpenConversation, onOpenTidyList, onClose }: AgentChangesPanelProps) {
  const t = useTranslations('agentActivity');
  const { changes, conceptOf, gaps, markAllSeen, nowMs } = feed;
  return (
    <Surface
      open={isOpen}
      motion="overlay"
      id={AGENT_CHANGES_PANEL_ID}
      data-toast-wall="left"
      data-map-name-obstacle="controls"
      className="topology-ui-scale pointer-events-none absolute left-[var(--topology-index-inset)] top-[var(--topology-index-top)] z-20"
    >
      <MapListPanel
        titleId="agent-changes-title"
        data-testid="agent-changes-panel"
        title={t('changes.title')}
        line={
          <span className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">{t('changes.what')}</span>
            {changes.unseen > 0 ? (
              <button
                type="button"
                data-testid="agent-changes-mark-seen"
                onClick={markAllSeen}
                className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong', className: 'shrink-0' })}
              >
                <Check aria-hidden className="size-3" />
                {t('changes.markSeen')}
              </button>
            ) : null}
          </span>
        }
        closeLabel={t('changes.close')}
        onClose={onClose}
      >
        <div className="flex flex-col gap-2 border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] py-2.5">
          {changes.waiting ? <WaitingRow wait={changes.waiting} isOnMap={changes.waiting.slug !== null && conceptOf(changes.waiting.slug) !== null} onOpenConcept={onOpenConcept} /> : null}
          {gaps.map((gap) => <GapLine key={gap.kind} gap={gap} />)}
          {changes.rows.length === 0 && gaps.length === 0 && !changes.waiting ? (
            <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{t('changes.empty')}</p>
          ) : null}
          {changes.rows.length > 0 ? (
            <ul className="flex flex-col">
              {changes.rows.map((row) => row.kind === 'turn' ? (
                <TurnRow
                  key={row.id}
                  turn={row}
                  isChosen={row.id === turnId}
                  nowMs={nowMs}
                  conceptOf={conceptOf}
                  onChoose={() => onChooseTurn(row.id === turnId ? null : row.id)}
                  onOpenConcept={onOpenConcept}
                  onOpenConversation={onOpenConversation}
                  onOpenTidyList={onOpenTidyList}
                />
              ) : <DecisionRow key={row.id} row={row} nowMs={nowMs} />)}
            </ul>
          ) : null}
        </div>
      </MapListPanel>
    </Surface>
  );
}

/** Its answer is taken only where the agent runs, so the row says where that is and leads to the concept it is about. */
function WaitingRow({ wait, isOnMap, onOpenConcept }: { wait: OutsideWait; isOnMap: boolean; onOpenConcept: (slug: string) => void }) {
  const t = useTranslations('agentActivity');
  const words = (
    <>
      <span aria-hidden className="mt-[7px] size-1.5 shrink-0 self-start rounded-full bg-[color:var(--color-status-warning)]" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body text-[color:var(--map-panel-text-primary)]">{wait.agent ? t('askSentence', { agent: wait.agent }) : t('askSentenceUnknown')}</span>
        {wait.summary ? <span className="line-clamp-2 text-label leading-label text-[color:var(--map-panel-text-secondary)]">{wait.summary}</span> : null}
        <span className="truncate text-caption text-[color:var(--map-panel-text-tertiary)]">{wait.agent ? t('waitingWhere', { agent: wait.agent }) : t('waitingWhereUnknown')}</span>
      </span>
    </>
  );
  return isOnMap ? (
    <button type="button" data-testid="agent-changes-waiting" onClick={() => onOpenConcept(wait.slug!)} className={cn(MAP_PANEL_ROW, 'py-1.5')}>{words}</button>
  ) : (
    <div data-testid="agent-changes-waiting" className="flex items-center gap-2 py-1.5">{words}</div>
  );
}

function GapLine({ gap }: { gap: AgentChangesGap }) {
  const t = useTranslations('agentActivity');
  return (
    <p data-testid="agent-changes-gap" data-gap={gap.kind} className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">
      {gap.kind === 'unreadable' ? t('activityLogUnreadable') : gap.kind === 'newerLines' ? t('newerWorkLines', { count: gap.count }) : t('newerHeartbeat')}
    </p>
  );
}

/** A row's words: its dot (its room is kept once seen, so names stay level), its name, its quiet line and its time. */
function RowWords({ isUnseen, name, quiet, time }: { isUnseen: boolean; name: string; quiet: string; time: ReactNode }) {
  const t = useTranslations('agentActivity');
  return (
    <>
      <span className={cn('size-1.5 shrink-0 rounded-full', isUnseen && 'bg-[color:var(--color-indigo-accent)]')}>
        {isUnseen ? <span className="sr-only">{t('changes.notSeen')}</span> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-body text-[color:var(--map-panel-text-primary)]">{name}</span>
          {time}
        </span>
        <span className="truncate text-caption text-[color:var(--map-panel-text-tertiary)]">{quiet}</span>
      </span>
    </>
  );
}

function RowTime({ at, startAt = at, nowMs }: { at: number; startAt?: number; nowMs: number }) {
  const t = useTranslations('agentActivity');
  const format = useFormatter();
  const when = format.dateTime(new Date(at), { dateStyle: 'medium', timeStyle: 'short' });
  const duration = formatTurnDuration(t, at - startAt);
  return (
    <time dateTime={new Date(at).toISOString()} title={duration ? t('changes.time', { at: when, duration }) : when} className="shrink-0 text-label tabular-nums text-[color:var(--map-panel-text-secondary)]">
      {format.relativeTime(new Date(at), Math.max(at, nowMs))}
    </time>
  );
}

function useAgentNames() {
  const t = useTranslations('agentActivity');
  return (agents: readonly string[]) => (agents.length > 1 ? t('changes.agents', { agent: agents[0]!, count: agents.length - 1 }) : (agents[0] ?? t('unknownAgent')));
}

function DecisionRow({ row, nowMs }: { row: AgentDecision; nowMs: number }) {
  const t = useTranslations('agentActivity');
  const agentNames = useAgentNames();
  return (
    <li data-testid="agent-changes-row" data-row="decision" className="flex h-11 items-center gap-2">
      <RowWords isUnseen={row.isUnseen} name={row.decided.request} quiet={[decisionSentence(t, row.decided), agentNames(row.agents)].join(' · ')} time={<RowTime at={row.at} nowMs={nowMs} />} />
    </li>
  );
}

function TurnRow({ turn, isChosen, nowMs, conceptOf, onChoose, onOpenConcept, onOpenConversation, onOpenTidyList }: {
  turn: AgentTurn;
  isChosen: boolean;
  nowMs: number;
  conceptOf: AgentActivityFeed['conceptOf'];
  onChoose: () => void;
} & Pick<AgentChangesPanelProps, 'onOpenConcept' | 'onOpenConversation' | 'onOpenTidyList'>) {
  const t = useTranslations('agentActivity');
  const agentNames = useAgentNames();
  const openedId = useId();
  const lead = leadConcept(turn.concepts, conceptOf);
  const did = turnSentence(t, turn);
  const leadName = lead && changedName(conceptOf, lead);
  const name = leadName === null ? did || t('unknownAgent') : turn.concepts.length > 1 ? t('changes.name', { name: leadName, count: turn.concepts.length - 1 }) : leadName;
  const quiet = [turn.isRunning ? t('runningTask') : null, leadName === null ? null : did, agentNames(turn.agents)].filter(Boolean).join(' · ');
  return (
    <li data-testid="agent-changes-row" data-row="turn">
      <button
        type="button"
        aria-expanded={isChosen}
        aria-controls={openedId}
        data-testid="agent-changes-turn"
        onClick={onChoose}
        className={cn(MAP_PANEL_ROW, 'h-11', isChosen && MAP_PANEL_ROW_CHOSEN)}
      >
        <RowWords isUnseen={turn.isUnseen} name={name} quiet={quiet} time={<RowTime at={turn.at} startAt={turn.startAt} nowMs={nowMs} />} />
      </button>
      <RowDisclosure open={isChosen} id={openedId} className="flex flex-col gap-2 pb-1 pl-3.5 pt-2">
        {turn.groups.map((group) => (
          <LineGroup key={group.kind} testId={group.kind} heading={t(`group.${group.kind}`)} count={group.count}>
            {group.lines.map((line) => {
              const from = changedName(conceptOf, line.slug);
              const to = line.toSlug === null ? null : changedName(conceptOf, line.toSlug);
              // A renamed concept stands on the map under its new name.
              const opens = group.kind === 'conceptsRenamed' ? (line.toSlug ?? line.slug) : line.slug;
              return (
                <ChangeLine
                  key={`${line.slug}\n${line.toSlug ?? ''}`}
                  label={to === null ? t('changes.openLine', { name: from }) : t('changes.openRelation', { name: changedName(conceptOf, opens), relation: `${from} → ${to}` })}
                  hint={line.why}
                  onPress={conceptOf(opens) ? () => onOpenConcept(opens) : null}
                >
                  {from}
                  {to === null ? null : <><span className="text-[color:var(--map-panel-text-tertiary)]"> → </span>{to}</>}
                </ChangeLine>
              );
            })}
          </LineGroup>
        ))}
        {turn.notices.map((notice) => <NoticeGroup key={notice.id} notice={notice} conceptOf={conceptOf} onOpenConcept={onOpenConcept} onOpenTidyList={onOpenTidyList} />)}
        {turn.answers ? (
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-caption text-[color:var(--map-panel-text-tertiary)]">
              {[
                turn.answers.allowed > 0 ? t('decidedAllowed', { count: turn.answers.allowed }) : null,
                turn.answers.rejected > 0 ? t('decidedRejected', { count: turn.answers.rejected }) : null,
                turn.answers.withoutReview > 0 ? t('decidedWithoutReview', { count: turn.answers.withoutReview }) : null,
              ].filter((part) => part !== null).join(' · ')}
            </span>
            <button type="button" data-testid="agent-changes-open-conversation" onClick={onOpenConversation} className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong', className: 'shrink-0' })}>
              {t('changes.openChat')}
            </button>
          </div>
        ) : null}
      </RowDisclosure>
    </li>
  );
}

function NoticeGroup({ notice, conceptOf, onOpenConcept, onOpenTidyList }: {
  notice: FolderNotice;
} & Pick<AgentActivityFeed, 'conceptOf'> & Pick<AgentChangesPanelProps, 'onOpenConcept' | 'onOpenTidyList'>) {
  const t = useTranslations('agentActivity');
  const heading = t(NOTICE_HEADING[notice.kind]);
  if (notice.problems) {
    const words = problemSentence(t, notice.problems);
    return (
      <LineGroup testId={notice.kind} heading={heading}>
        {[<ChangeLine key={notice.id} label={`${words}. ${t('problemDoor')}`} hint={null} onPress={onOpenTidyList}>{words}</ChangeLine>]}
      </LineGroup>
    );
  }
  const node = notice.node && conceptOf(notice.node.slug);
  const name = node?.name ?? notice.node?.name ?? notice.label ?? '';
  return (
    <LineGroup testId={notice.kind} heading={heading}>
      {[
        <ChangeLine key={notice.id} label={t('changes.openLine', { name })} hint={notice.childCount === undefined ? null : t('bridgeChildren', { count: notice.childCount })} onPress={node ? () => onOpenConcept(node.slug) : null}>
          {name}
        </ChangeLine>,
      ]}
    </LineGroup>
  );
}

/** One kind of change with its count, three lines and a press for the rest. */
function LineGroup({ testId, heading, count, children }: { testId: string; heading: string; count?: number; children: ReactNode[] }) {
  const t = useTranslations('agentActivity');
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? children : children.slice(0, LINES_SHOWN);
  const left = children.length - shown.length;
  return (
    <div data-testid="agent-changes-group" data-group={testId}>
      <div className="flex items-baseline justify-between gap-2 text-caption leading-label text-[color:var(--map-panel-text-tertiary)]">
        <h3 className="min-w-0 truncate">{heading}</h3>
        {count === undefined ? null : <span className="shrink-0 tabular-nums">{t('changes.count', { count })}</span>}
      </div>
      {shown}
      {left > 0 ? (
        <button type="button" data-testid="agent-changes-more" onClick={() => setShowsAll(true)} className={cn(MAP_PANEL_ROW, 'h-[22px] text-label text-[color:var(--map-panel-text-secondary)]')}>
          <Plus aria-hidden className="size-3 shrink-0" />
          {t('changes.more', { count: left })}
        </button>
      ) : null}
    </div>
  );
}

/** A changed relation or concept: the press opens it on the map, its hint holds the agent's reason. */
function ChangeLine({ label, hint, onPress, children }: { label: string; hint: string | null; onPress: (() => void) | null; children: ReactNode }) {
  const words = <span className="min-w-0 truncate">{children}</span>;
  // What is gone from the map keeps its line and its reason, and has nowhere to lead.
  const line = onPress ? (
    <button type="button" data-testid="agent-changes-line" aria-label={label} onClick={onPress} className={cn(MAP_PANEL_ROW, 'h-[22px] text-label text-[color:var(--map-panel-text-primary)]')}>{words}</button>
  ) : (
    <div data-testid="agent-changes-line" className="flex h-[22px] items-center text-label text-[color:var(--map-panel-text-secondary)]">{words}</div>
  );
  return hint ? <Tooltip content={hint} side="right" align="start">{line}</Tooltip> : line;
}
