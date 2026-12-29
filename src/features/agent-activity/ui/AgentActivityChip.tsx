import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';
import { Bell } from 'lucide-react';

import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Link } from '@/shared/ui/routing/link';
import { topologyFocusAddress } from '@/entities/project';
import { CHROME_SEGMENT_COUNT_CLASS, ChromeDivider, ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { controlClass } from '@/shared/ui/control-class';
import { RowButton } from '@/shared/ui/controls/controls';
import { Surface } from '@/shared/ui/surfaces/surface';
import { cn } from '@/shared/lib/cn';
import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { AgentInboxPanel } from './AgentInboxPanel';
import { MarkAllReadDoor } from './MarkAllReadDoor';
import { AgentWorkFact } from './AgentWorkFact';
import { AgentMascotPresence } from './AgentMascotPresence';
import { deriveBellInbox } from '../model/bell-inbox';
import { useAgentActivityFeed } from '../model/use-agent-activity-feed';
import type { AgentLiveWorkInput } from '../model/agent-work-projection';

/**
 * The status segment and the bell share one feed (no separate hooks, to avoid duplicating disk polling and read criteria); this root owns the feed, outer click, Escape and focus return.
 * Atlas does not claim the agent is "Connected": only fresh heartbeats are present tense, otherwise "Last task N minutes ago".
 */
export function AgentActivityChip({
  conversation,
  groupLabel,
  className,
  suppressed = false,
  liveWork = null,
  conversationOpen = false,
  toldElsewhere = null,
  compact = false,
  onOpenChange,
  onOpenNode,
  onOpenConversation,
  onOpenWork,
}: {
  /**
   * The way into the conversation, in the form the group needs: `entry` (the agent's word) while no
   * status is shown, else `caret`, the ▾ that ends the status segment, so the agent is named once.
   */
  conversation?: (form: 'entry' | 'caret') => ReactNode;
  /** The activity group's accessible name. */
  groupLabel?: string;
  className?: string;
  suppressed?: boolean;
  liveWork?: AgentLiveWorkInput | null;
  /**
   * The conversation panel is open beside the map and already streams the in-app turn, so an in-app
   * turn's status leaves the toolbar. Work the panel does not show still speaks here.
   */
  conversationOpen?: boolean;
  /**
   * Something else on the screen tells of this app's own talk: the status leaves its
   * work out, as the heartbeat of `agent`, its name there, does while it works; what it wrote by
   * `lastEndMs` is no news after. An agent outside this app keeps its status, also beside that talk.
   */
  toldElsewhere?: { isAtWork: boolean; agent: string | null; lastEndMs: number | null } | null;
  /**
   * The lane is in its crowded state (a docked panel beside it, or a focus). The status then
   * folds to its dot and the agent's name, as it does below `xl`.
   */
  compact?: boolean;
  /**
   * Reports when the notification box opens and closes. The utility lane is `z-20` and creates a
   * stacking context, so the box's `z-30` only works inside it; the lane is raised only while open so
   * the scrim (`--z-map-scrim`, 25) can still cover it.
   */
  onOpenChange?: (open: boolean) => void;
  onOpenNode?: (slug: string) => void;
  /** The todo tab's door for a waiting request: the panel of the talk holds the answer, and an ontology write is reviewed against a directional diff in the permission card, so a 352px popover is the wrong place to decide it. */
  onOpenConversation?: () => void;
  /** Opens the conversation the status speaks of; not given for an agent at work outside this app. */
  onOpenWork?: () => void;
} = {}) {
  const t = useTranslations('agentActivity');
  const format = useFormatter();
  const feed = useAgentActivityFeed(liveWork, toldElsewhere !== null);
  // Derived here: the bell's badge must know whether anything waits on the person before the panel opens.
  const inbox = useMemo(
    () =>
      deriveBellInbox({
        sessions: feed.sessions,
        notifications: feed.notifications,
        receipts: feed.workReceipts,
        work: feed.inboxWork,
        readAt: feed.readAt,
        nowMs: feed.nowMs,
      }),
    [feed.sessions, feed.notifications, feed.workReceipts, feed.inboxWork, feed.readAt, feed.nowMs],
  );
  const todoCount = inbox.todos.length;
  // One badge, two grades: something waiting on the person wins, else unread results. Not `feed.unreadCount`, which counts raw notifications while a task's start and end fold into one row.
  const badgeCount = todoCount > 0 ? todoCount : inbox.unreadResults;
  const [openSurface, setOpenSurface] = useState<'status' | 'notifications' | null>(null);
  /* Which view the box holds, kept through the exit: `openSurface` goes null as the box starts closing, so a child conditioned on it would unmount and the rounded box fade out empty. Set by the press that opens a view and never cleared. */
  const [renderedSurface, setRenderedSurface] = useState<'status' | 'notifications'>('notifications');
  const open = openSurface !== null;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const [panelVersion, setPanelVersion] = useState(0);
  const attachPanel = useCallback((node: HTMLElement | null) => {
    panelRef.current = node;
    setPanelVersion(value => value + 1);
  }, []);
  const statusRef = useRef<HTMLButtonElement | null>(null);
  const bellRef = useRef<HTMLButtonElement | null>(null);
  const openTriggerRef = useRef<'status' | 'bell'>('status');

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const toolbar = rootRef.current?.closest<HTMLElement>('[data-popover-boundary]');
    const parent = panel?.offsetParent;
    if (!open || !panel || !toolbar || !(parent instanceof HTMLElement)) return;
    const place = () => {
      const parentRect = parent.getBoundingClientRect();
      const scale = parent.offsetWidth > 0 ? parentRect.width / parent.offsetWidth : 1;
      const toolbarBottom = toolbar.getBoundingClientRect().bottom;
      const top = (toolbarBottom - parentRect.top) / scale + 8;
      panel.style.top = `${top}px`;
      panel.style.maxHeight = `calc(100dvh / ${scale} - ${(toolbarBottom / scale) + 8}px - var(--map-panel-bottom-reserve))`;
    };
    const observer = new ResizeObserver(place);
    observer.observe(toolbar);
    window.addEventListener('resize', place);
    place();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open, panelVersion]);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  // Also report closed on unmount (when a datasheet opens and the stack recedes) — without it the
  // lane freezes in its raised state.
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  const close = useCallback(
    (returnFocus: boolean) => {
      setOpenSurface(null);
      if (returnFocus) {
        const trigger = openTriggerRef.current === 'bell' ? bellRef.current : statusRef.current;
        trigger?.focus();
      }
    },
    [],
  );

  // The transient-surface contract (same as the settings gear and the trail): a self-closing anchored
  // popover with no dim.
  useEscapeLayer({ open, onEscape: () => close(true) });
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      close(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open, close]);

  // The inbox behind the bell is the one place that says the activity log could not be read, or that a newer Atlas wrote some of the work.
  const showBell =
    (feed.notificationsEnabled && feed.notifications.length > 0) || feed.workReceipts.length > 0 || feed.newerWorkLines > 0 || feed.newerHeartbeat || feed.activityLogUnreadable;
  // Only a session at work has a status; finished work is the bell's, and the surface reads as the entry.
  const sessionAtWork = feed.work.mode === 'live' || feed.work.mode === 'recent-write';
  const isToldElsewhere = toldElsewhere !== null && (toldElsewhere.isAtWork
    // Our own turn writes the heartbeat too, so it is another's only under another name.
    ? feed.work.mode !== 'live' || feed.work.rawAgentName === toldElsewhere.agent
    : (feed.work.updatedAt ?? 0) <= (toldElsewhere.lastEndMs ?? 0));
  const showStatus = !isToldElsewhere && feed.showStatus && sessionAtWork && !(toldElsewhere === null && liveWork !== null && conversationOpen);
  // While the stack has receded (during a datasheet investigation) its segments **unmount** — the
  // stack disappears by `opacity-0` alone, so leaving them makes an invisible but pressable control.
  // With nothing to say and nothing to open, they take up no space; the conversation entry stays.
  if ((suppressed || (!showStatus && !showBell)) && !conversation) return null;
  if (suppressed || (!showStatus && !showBell)) {
    return (
      <ChromeGroup aria-label={groupLabel} data-testid="map-activity-group" data-chrome-group="agent-activity" className={className}>
        {conversation?.('entry')}
      </ChromeGroup>
    );
  }

  const relative = (at: number) => format.relativeTime(new Date(at), feed.nowMs);
  const phase = feed.work.phase ? t(`phase.${feed.work.phase}`) : null;
  const age = feed.lastAt === null ? null : relative(feed.lastAt);
  /*
   * Elapsed time comes from the turn's own start, not the last heartbeat, so a long silent tool call
   * still counts.
   */
  const elapsed = (() => {
    const startedAt = feed.work.startedAt ?? null;
    if (feed.work.mode !== 'live' || startedAt === null) return null;
    const { hours, minutes, seconds } = elapsedParts(feed.nowMs - startedAt);
    if (hours > 0) return t('elapsedHours', { hours, minutes });
    if (minutes > 0) return t('elapsedMinutes', { minutes, seconds });
    return t('elapsedSeconds', { seconds });
  })();
  const liveLabel = feed.agentName && phase ? t('liveAgent', { agent: feed.agentName, phase }) : phase ?? t('writing');
  const statusLabel =
    feed.work.mode === 'live'
      ? elapsed
        ? `${liveLabel} · ${elapsed}`
        : liveLabel
      : feed.agentName && age
        ? t('recentWriteAgent', { agent: feed.agentName, age })
        : age
          ? t('recentWrite', { age })
          : t('quietUnknown');
  const targetPrefix = feed.work.mode === 'live' ? t('currentTarget') : t('lastTarget');
  // What a folded status keeps beside its dot: who works, or the step when the name is unknown.
  const foldedName = feed.agentName ?? (feed.work.mode === 'live' ? phase : null);
  const openPanel = (trigger: 'status' | 'bell') => {
    const surface = trigger === 'status' ? 'status' : 'notifications';
    if (openSurface === surface) {
      close(false);
      return;
    }
    openTriggerRef.current = trigger;
    setRenderedSurface(surface);
    setOpenSurface(surface);
  };

  const currentWork = (
    <>
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-label text-[color:var(--color-text-primary)]">
          {feed.agentName ?? t('unknownAgent')}
        </span>
        <span className="min-w-0 font-mono text-caption text-[color:var(--color-text-tertiary)]">
          <AgentWorkFact text={feed.work.mode === 'live' ? phase ?? t('writing') : t('recentWriteShort')} />
        </span>
      </span>
      {feed.work.summary ? (
        <span className="mt-1.5 block text-label leading-label text-[color:var(--color-text-secondary)]">
          {feed.work.summary}
        </span>
      ) : null}
    </>
  );

  const segments = (
    <>
      {showStatus ? (
        <>
          <ChromeSegment
            ref={statusRef}
            aria-haspopup="true"
            aria-expanded={openSurface === 'status'}
            aria-label={t('statusAria', { status: statusLabel })}
            title={statusLabel}
            data-testid="agent-activity-status-trigger"
            data-writing={feed.writing ? 'true' : 'false'}
            data-status-fold={compact ? 'compact' : 'labelled'}
            onClick={() => openPanel('status')}
            active={openSurface === 'status'}
            className="gap-2"
            icon={
              <span
                aria-hidden
                data-testid="agent-activity-dot"
                className={cn(
                  'size-[7px] shrink-0 rounded-full',
                  feed.writing
                    ? /* The halo breathes only while the agent writes (`motion-work.css`); the dot unmounts with the work. */
                      'motion-writing-dot size-[7px] bg-[color:var(--color-indigo-accent)] [--color-source-page:var(--color-indigo-accent)]'
                    : 'inline-block bg-[color:var(--color-text-quaternary)]',
                )}
              />
            }
            badge={feed.work.mode === 'live' && elapsed ? (
              <span
                data-testid="agent-activity-elapsed"
                className={cn(
                  'shrink-0 font-mono text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]',
                  compact ? 'hidden' : 'max-xl:hidden',
                )}
              >
                {elapsed}
              </span>
            ) : null}
          >
            {/* Who and which step from `xl`; below it, or beside a docked panel, the name alone. `aria-label` and `title` keep the whole sentence. */}
            <span
              data-testid="agent-activity-status"
              className={cn(
                'inline-flex min-w-0 max-w-56 items-baseline font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
                compact ? 'sr-only' : 'max-xl:sr-only',
              )}
            >
              <AgentWorkFact text={feed.work.mode === 'live' ? liveLabel : statusLabel} />
            </span>
            {foldedName ? (
              <span
                data-testid="agent-activity-folded-name"
                aria-hidden
                className={cn(
                  'shrink-0 whitespace-nowrap font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]',
                  compact ? undefined : 'xl:hidden',
                )}
              >
                {foldedName}
              </span>
            ) : null}
          </ChromeSegment>
          {conversation?.('caret')}
        </>
      ) : null}
      {!showStatus ? conversation?.('entry') : null}
      {showBell ? (
        <>
          {showStatus || conversation ? <ChromeDivider /> : null}
          <ChromeSegment
            ref={bellRef}
            active={openSurface === 'notifications'}
            onClick={() => openPanel('bell')}
            aria-haspopup="true"
            aria-expanded={openSurface === 'notifications'}
            aria-label={
              todoCount > 0
                ? t('bellTodoAria', { count: todoCount })
                : inbox.unreadResults > 0
                  ? t('bellUnreadAria', { count: inbox.unreadResults })
                  : t('bellAria')
            }
            data-testid="agent-activity-bell"
            data-agent-activity-bell-slot="utility-row-end"
            /* The bell carries its own state: the glyph fills and the ink lifts to primary, so unread survives a squint and does not rely on the count or colour alone. */
            className={cn(badgeCount > 0 && 'text-[color:var(--color-text-primary)]')}
            icon={<Bell aria-hidden fill={badgeCount > 0 ? 'currentColor' : 'none'} />}
            badge={
              badgeCount > 0 ? (
                <span
                  data-testid="agent-activity-unread"
                  data-badge-grade={todoCount > 0 ? 'waiting' : 'unread'}
                  className={cn(
                    CHROME_SEGMENT_COUNT_CLASS,
                    'motion-swap-in',
                    todoCount > 0 && 'bg-[color:var(--color-indigo-brand)] text-[color:var(--color-text-on-accent)]',
                  )}
                >
                  {badgeCount > 99 ? '99+' : badgeCount}
                </span>
              ) : null
            }
          >
            {/* With a count to show, below 1200px or beside a docked panel the word folds into the
               accessible name, so the agent surface keeps the command bar's row; without one it is the last
               word the map's toolbar gives up (`data-toolbar-folded`). */}
            <span className={cn('group-data-[toolbar-folded~=bell-word]/map-toolbar:sr-only', badgeCount > 0 && (compact ? 'sr-only' : 'max-[1199px]:sr-only'))}>
              {t('notificationTitle')}
            </span>
          </ChromeSegment>
        </>
      ) : null}
    </>
  );

  return (
    <div
      ref={rootRef}
      className="contents"
      data-testid="agent-activity-chip"
      data-work-mode={feed.work.mode}
    >
      {!suppressed && <AgentMascotPresence feed={feed} />}
      {/* One activity group: the agent, what it is doing, and what it left. */}
      <ChromeGroup
        aria-label={groupLabel}
        data-testid="map-activity-group"
        data-chrome-group="agent-activity"
        className={className}
      >
        {showStatus || showBell ? (
          <div
            className="contents"
            data-testid="agent-activity-dock"
            data-agent-activity-status-slot={showStatus ? 'utility-row-segment' : undefined}
          >
            {segments}
          </div>
        ) : null}
      <Surface
        ref={attachPanel}
        open={open}
        origin="top right"
        role="group"
        aria-label={t(renderedSurface === 'notifications' ? 'notificationTitle' : 'inboxTitle')}
        data-testid="agent-activity-inbox"
        data-agent-activity-panel={openSurface ?? undefined}
        data-agent-activity-rendered={renderedSurface}
        className={cn(
          /*
           * The viewport is the hard ceiling: height is the viewport minus this box's own anchor, since
           * `--map-panel-max-height` is written for another anchor. `--map-panel-bottom-reserve` covers the
           * tab bar below `lg`.
           */
          'absolute z-30 flex max-h-[calc(100dvh-var(--chrome-inset)-var(--chrome-tile-size)-60px-var(--map-panel-bottom-reserve))] w-[var(--map-panel-width)] flex-col overflow-hidden whitespace-normal rounded-[var(--map-panel-radius)] border border-[color:var(--topology-floating-panel-border)] bg-[color:var(--topology-floating-panel-surface)] shadow-[var(--topology-floating-panel-shadow)]',
          'right-0 top-[calc(100%+8px)]',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--topology-floating-panel-divider)] px-3 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
          <span className="min-w-0 flex-1 truncate">
            {t(renderedSurface === 'notifications' ? 'notificationTitle' : 'inboxTitle')}
          </span>
          {/* Moves the read boundary in one press; shown only with something unread behind it, since a control that can change nothing is noise. */}
          {renderedSurface === 'notifications' && inbox.unreadResults > 0 ? (
            <MarkAllReadDoor
              onPress={feed.markAllRead}
              label={t('markAllReadCount', { count: inbox.unreadResults })}
            />
          ) : null}
        </div>

        {renderedSurface === 'notifications' ? (
          <AgentInboxPanel
            inbox={inbox}
            feed={feed}
            onOpenNode={onOpenNode}
            onOpenConversation={onOpenConversation}
            onClose={() => close(true)}
          />
        ) : feed.work.mode !== 'idle' ? (
          <section
            data-testid="agent-activity-current-work"
            className="min-h-0 overflow-y-auto px-3 py-3"
          >
            {onOpenWork && !toldElsewhere ? (
              <RowButton
                hoverSurface="lift"
                data-testid="agent-activity-open-work"
                title={t('openInConversation')}
                className="flex-col items-stretch px-2 py-1.5"
                onClick={() => {
                  close(false);
                  onOpenWork();
                }}
              >
                {currentWork}
              </RowButton>
            ) : currentWork}
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-caption leading-label">
              {feed.lastNode ? (
                <>
                  <dt className="text-[color:var(--color-text-quaternary)]">{targetPrefix}</dt>
                  <dd className="min-w-0">
                    {onOpenNode ? (
                      <button
                        type="button"
                        onClick={() => onOpenNode(feed.lastNode!.slug)}
                        data-testid="agent-activity-target"
                        aria-label={t('openOnMap', { name: feed.lastNode.name })}
                        className={controlClass({
                          shape: 'link',
                          tone: 'accent',
                          hoverInk: 'strong',
                          className: 'min-w-0',
                        })}
                      >
                        <span className="min-w-0 truncate">{feed.lastNode.name}</span>
                      </button>
                    ) : (
                      <Link
                        {...topologyFocusAddress(feed.lastNode.slug)}
                        data-testid="agent-activity-target"
                        aria-label={t('openOnMap', { name: feed.lastNode.name })}
                        className={controlClass({
                          shape: 'link',
                          tone: 'accent',
                          hoverInk: 'strong',
                          className: 'min-w-0',
                        })}
                      >
                        <span className="min-w-0 truncate">{feed.lastNode.name}</span>
                      </Link>
                    )}
                  </dd>
                </>
              ) : null}
              {feed.work.nextStep ? (
                <>
                  <dt className="text-[color:var(--color-text-quaternary)]">{t('nextStepLabel')}</dt>
                  <dd className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">
                    {feed.work.nextStep}
                  </dd>
                </>
              ) : null}
              {feed.work.lastTool ? (
                <>
                  <dt className="text-[color:var(--color-text-quaternary)]">{t('toolLabel')}</dt>
                  <dd className="min-w-0 truncate font-mono text-[color:var(--color-text-tertiary)]">
                    {feed.work.lastTool}
                  </dd>
                </>
              ) : null}
            </dl>
          </section>
        ) : null}

        <p className="shrink-0 border-t border-[color:var(--topology-floating-panel-divider)] px-3 py-2 text-caption leading-label text-[color:var(--color-text-quaternary)]">
          {t('inboxFooter')}
        </p>
      </Surface>
      </ChromeGroup>
    </div>
  );
}
