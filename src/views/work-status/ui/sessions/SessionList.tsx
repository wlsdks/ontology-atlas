import { Fragment, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import type { Monitor } from '../../model/monitor-view';
import { useNoAgentHere } from '../../model/use-no-agent-here';
import type { FieldPointing } from './field/field-pointing';
import { inOrderOf, isDense, LIST_FORM, listRowsOf, type ListRow, type ListSize } from './list-layout';
import { ListHead } from './ListHead';
import { OpenedSession } from './OpenedSession';
import { SessionRow, type RowForm } from './SessionRow';
import { PROBE, useCodeAdvance } from './use-code-advance';
import { useFrozen } from './use-frozen';
import { useListHold } from './use-list-hold';
import { useRowGlide } from './use-row-glide';

/** The lines above and below the row under the pointer give way to its rounded ground; a group's hidden name may stand between. */
const NO_LINE_BY_HOVER = '[&>li:hover>span]:invisible [&>li:hover+li>span]:invisible [&>li:hover+.sr-only+li>span]:invisible';
const PROBE_CLASS = 'pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-mono';

/** Every session of the repository in one list that never moves under the person's hand. */
export function SessionList({ monitor, size, pointing }: { monitor: Monitor; size: ListSize; pointing: FieldPointing }) {
  const t = useTranslations('workStatus');
  const { nowMs, board, sessions, waits, activity, actions, go, selected, trail, reading, platform } = monitor;
  const list = LIST_FORM[size];
  const section = useRef<HTMLElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const bodyProbe = useRef<HTMLSpanElement>(null);
  const labelProbe = useRef<HTMLSpanElement>(null);
  const advance = useCodeAdvance(bodyProbe, labelProbe);
  const { held, release, handlers } = useListHold(section, actions.hold);
  const [scrolled, setScrolled] = useState(false);
  const [commitsAsked, setCommitsAsked] = useState<{ session: string; times: number }>({ session: '', times: 0 });

  // A session that ends while the hand is in the list keeps its row, so what was known of it is kept too.
  const [sessionsBefore] = useFrozen(sessions, held);
  const ordered = listRowsOf(board, sessionsBefore === sessions ? sessions : [...sessionsBefore, ...sessions]);
  const [keys] = useFrozen(ordered.map(row => row.key), held);
  const rows = inOrderOf(ordered, keys);

  const alone = rows.length === 1;
  const openKey = alone ? rows[0]!.key : (selected?.key ?? null);
  const { leaving } = useSurfaceSwap(openKey);
  const firstWait = rows.find(row => row.group === 'needsYou' && row.agent.ask !== null) ?? null;
  const card = rows[0] === firstWait ? firstWait : null;
  const dense = isDense(rows.length);
  const airless = dense || alone || openKey !== null;
  const form: RowForm = {
    list,
    dense,
    air: airless ? 0 : firstWait ? list.airWaiting : list.air,
    // The rows share what a card leaves of the pane, between two readable heights.
    denseHeight: `clamp(48px, calc((100cqh - 230px) / ${Math.max(1, rows.length - 1)}), 64px)`,
    advance,
  };
  useRowGlide(pane, `${rows.map(row => `${row.key}:${row.group}`).join()}|${openKey}|${leaving}`);

  const select = (row: ListRow) => {
    if (row.agent.state === 'finished' && row.agent.seenKey) actions.onSeen(row.agent.seenKey);
    go.select(selected?.key === row.key ? null : row.key);
  };
  const seeCommits = (row: ListRow) => {
    setCommitsAsked(before => ({ session: row.key, times: before.times + 1 }));
    if (openKey !== row.key) go.select(row.key);
  };
  const names = new Map(sessions.map(session => [session.agent.key, session.name]));
  const opened = (row: ListRow) => (
    <div inert={row.key !== openKey} className={row.key === openKey ? undefined : 'motion-swap-out'}>
      <OpenedSession
        row={row}
        form={form}
        nowMs={nowMs}
        alone={alone}
        held={held}
        scrolled={scrolled}
        activity={activityOf(row)}
        trail={trail}
        pointing={pointing}
        map={monitor.map}
        sharedWith={row.agent.sharesWith.map(key => names.get(key) ?? key)}
        commitsAsked={commitsAsked.session === row.key ? commitsAsked.times : 0}
      />
    </div>
  );
  const activityOf = (row: ListRow) => activity.get(row.agent.worktreeId ?? '') ?? null;

  return (
    <section
      ref={section}
      aria-label={t('tab.sessions')}
      data-testid="monitor-session-list"
      data-held={held}
      className="@container-[size] relative h-full flex-none"
      style={{ width: list.width }}
      {...handlers}
      onKeyDown={event => {
        if (event.key !== 'Escape' || selected === null) return;
        event.stopPropagation();
        go.select(null);
      }}
    >
      <span ref={bodyProbe} aria-hidden className={cn(PROBE_CLASS, 'text-body')}>{PROBE}</span>
      <span ref={labelProbe} aria-hidden className={cn(PROBE_CLASS, 'text-label')}>{PROBE}</span>
      <div
        ref={pane}
        data-testid="monitor-session-scroll"
        onPointerOver={event => pointing.pointAt(sessionAt(event.target))}
        onPointerLeave={() => pointing.pointAt(null)}
        onFocus={event => {
          if (event.target.matches(':focus-visible')) pointing.pointAt(sessionAt(event.target));
        }}
        onBlur={() => pointing.pointAt(null)}
        onScroll={event => setScrolled(event.currentTarget.scrollTop > 0)}
        className="relative h-full overflow-y-auto overscroll-contain pb-5.5 pt-2 [mask-image:linear-gradient(to_bottom,black_calc(100%-22px),transparent)] [scrollbar-width:none]"
      >
        {platform === 'linux' ? <p className="mb-2 pl-5 pr-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('platform.linux')}</p> : null}
        {reading || rows.length === 0 ? <NoRows reading={reading} claudeAbsent={monitor.sessionList === 'notFound'} repository={monitor.repository} /> : (
          <>
            {card ? null : (
              <div className={openKey === null ? 'h-9' : 'h-10.5'}>
                <ListHead status={monitor.sessionList} waits={waits} nowMs={nowMs} small={size === 's'} onShowWaits={() => {
                  release();
                  pane.current?.scrollTo({ top: 0 });
                }} />
              </div>
            )}
            <ul className={NO_LINE_BY_HOVER}>
              {rows.map((row, index) => {
                const before = rows[index - 1];
                const open = row.key === openKey;
                const plain = (each: ListRow | undefined) => each !== undefined && each.group !== 'needsYou' && each.key !== openKey;
                return (
                  <Fragment key={row.key}>
                    {before?.group === row.group ? null : <li className="sr-only">{t(`group.${row.group}`)}</li>}
                    <SessionRow
                      row={row}
                      form={form}
                      nowMs={nowMs}
                      held={held}
                      open={open}
                      card={row === card}
                      divider={!dense && plain(row) && plain(before)}
                      activity={activityOf(row)}
                      actions={actions}
                      onSelect={() => select(row)}
                      onSeeCommits={() => seeCommits(row)}
                    >
                      {open || row.key === leaving ? opened(row) : null}
                    </SessionRow>
                  </Fragment>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

/** The session whose row holds `target`. */
const sessionAt = (target: EventTarget): string | null => (target instanceof Element ? (target.closest<HTMLElement>('[data-session]')?.dataset.session ?? null) : null);

function NoRows({ reading, claudeAbsent, repository }: { reading: boolean; claudeAbsent: boolean; repository: string }) {
  const t = useTranslations('workStatus');
  const noAgentHere = useNoAgentHere(claudeAbsent);
  if (reading || noAgentHere === null) {
    return (
      <div aria-hidden data-testid="monitor-list-reading" className="grid gap-8 pl-5 pr-3 pt-12">
        {[0, 1, 2].map(row => (
          <div key={row} className="grid gap-2.5">
            {['w-2/3', 'w-4/5', 'w-1/2'].map(width => <span key={width} className={cn('h-2.5 rounded-full bg-[color:var(--color-overlay-2)]', width)} />)}
          </div>
        ))}
      </div>
    );
  }
  if (noAgentHere) {
    return (
      <div data-testid="monitor-no-agent" className="grid justify-items-start gap-3 pl-5 pr-8 pt-10">
        <p className="text-title leading-title tracking-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('noAgentHere.title')}</p>
        <Link {...AGENTS_CHAT_ADDRESS} className={buttonVariants({ variant: 'primary', size: 'md' })}>{t('noAgentHere.action')}</Link>
      </div>
    );
  }
  return (
    <div data-testid="monitor-list-empty" className="grid gap-2 pl-5 pr-8 pt-10">
      <p className="text-title leading-title tracking-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('start.none.title')}</p>
      <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('empty.body', { repo: repository })}</p>
    </div>
  );
}
