import { Fragment } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { RunningAgent, RunningBoard } from '@/shared/lib/work-status/signals/running-board';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import { ClockAxis, ClockGrid, RUN_TEXT_LEFT } from '../clock/ClockAxis';
import type { RunFigure } from '../clock/run-figure';
import { RUN_AXIS_PX } from '../clock/row-geometry';
import { AgentDetail } from '../detail/AgentDetail';
import type { MapOfRepository } from '../detail/FilesOnMap';
import { AgentRow, type RowActions } from './AgentRow';

export interface ListHold {
  /** The pointer or keyboard focus came into the list, or left it. */
  onHold: (held: boolean) => void;
}

/**
 * The list on the shared clock: the axis row, then the groups in their order, an empty group not
 * drawn and each group set apart by a larger gap than any inside it. State is said by the word
 * beside each name, so a group has no visible heading, only its name for a screen reader.
 */
export function RunningList({ board, nowMs, figure, panelRef, opened, actions, activity, map, hold, repo, reading, noAgentHere, noProcessSource }: {
  board: RunningBoard;
  nowMs: number;
  figure: RunFigure;
  panelRef: (element: HTMLElement | null) => void;
  opened: string | null;
  actions: RowActions;
  activity: ReadonlyMap<string, WorktreeActivity>;
  map: MapOfRepository;
  hold: ListHold;
  repo: string;
  /** The first reads have not answered: no row is invented. */
  reading: boolean;
  /** No coding agent is on this computer, so the empty list leads to setting one up. */
  noAgentHere: boolean;
  /** This system cannot list running programs, so an empty list is not "no agent is running". */
  noProcessSource: boolean;
}) {
  const t = useTranslations('workStatus');
  const names = new Map<string, string>(board.groups.flatMap(group => group.agents.map(agent => [agent.key, nameOf(agent)] as const)));
  const empty = board.groups.length === 0;
  return (
    <section
      ref={panelRef}
      data-testid="agents-working"
      aria-label={t('title')}
      className="relative flex min-h-0 flex-col overflow-hidden rounded-panel bg-[color:var(--color-panel)] shadow-[inset_0_0_0_1px_var(--color-border-soft)]"
      onPointerEnter={() => hold.onHold(true)}
      onPointerLeave={() => hold.onHold(false)}
      onFocus={() => hold.onHold(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) hold.onHold(false);
      }}
    >
      <ClockGrid width={figure.width} nowMs={nowMs} top={RUN_AXIS_PX} />
      <ClockAxis width={figure.width} nowMs={nowMs} />
      <div className="relative min-h-0 flex-1 snap-y snap-proximity overflow-y-auto overscroll-contain pb-8 [mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]">
        {empty ? (
          <div className="grid gap-1 pt-4 pb-4 text-body leading-body" style={{ paddingLeft: RUN_TEXT_LEFT }}>
            {reading ? null : noAgentHere ? (
              <div data-testid="running-no-agent" className="grid justify-items-start gap-3">
                <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('noAgentHere.title')}</p>
                <Link {...AGENTS_CHAT_ADDRESS} className={buttonVariants({ variant: 'primary', size: 'md' })}>{t('noAgentHere.action')}</Link>
              </div>
            ) : noProcessSource ? (
              <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('noProcessSource')}</p>
            ) : (
              <>
                <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('start.none.title')}</p>
                <p className="text-[color:var(--color-text-tertiary)]">{t('empty.body', { repo })}</p>
              </>
            )}
          </div>
        ) : (
          board.groups.map((group, groupIndex) => (
            <section
              key={group.key}
              data-testid="running-group"
              data-group={group.key}
              aria-label={t(`group.${group.key}`)}
              className={groupIndex > 0 ? 'mt-2 border-t border-[color:var(--color-border-soft)]' : undefined}
            >
              {group.agents.map((agent, index) => (
                <Fragment key={agent.key}>
                  <AgentRow agent={agent} nowMs={nowMs} figure={figure} open={opened === agent.key} actions={actions} divider={index > 0} />
                  {opened === agent.key ? (
                    <AgentDetail
                      agent={agent}
                      activity={agent.worktreeId ? (activity.get(agent.worktreeId) ?? null) : null}
                      nowMs={nowMs}
                      sharedWith={agent.sharesWith.map(key => names.get(key) ?? key)}
                      map={map}
                    />
                  ) : null}
                </Fragment>
              ))}
            </section>
          ))
        )}
      </div>
    </section>
  );
}

/** What a row calls an agent: its session's name, else its branch. */
export const nameOf = (agent: RunningAgent): string => agent.name ?? agent.branch ?? agent.folder ?? agent.key;
