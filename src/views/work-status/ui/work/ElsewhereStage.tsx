import { useRef, useState } from 'react';

import { cn } from '@/shared/lib/cn';

import type { Monitor } from '../../model/monitor-view';
import { createFieldPointing } from '../sessions/field/field-pointing';
import { LIST_FORM, type ListRow } from '../sessions/list-layout';
import { OpenedSession } from '../sessions/OpenedSession';
import { SessionRow, type RowForm } from '../sessions/SessionRow';
import { PROBE, useCodeAdvance } from '../sessions/use-code-advance';

const PROBE_CLASS = 'pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-mono';

/** An agent started in the person's own terminal: Atlas holds no terminal of it, so its opened row says what it does. */
export function ElsewhereStage({ monitor, session }: { monitor: Monitor; session: ListRow }) {
  const bodyProbe = useRef<HTMLSpanElement>(null);
  const labelProbe = useRef<HTMLSpanElement>(null);
  const advance = useCodeAdvance(bodyProbe, labelProbe);
  const [pointing] = useState(createFieldPointing);
  const [isScrolled, setIsScrolled] = useState(false);
  const [commitsAsked, setCommitsAsked] = useState(0);
  const { nowMs, activity, actions, trail, map, sessions, worktrees } = monitor;
  const form: RowForm = { list: LIST_FORM.w, dense: false, air: 0, denseHeight: '', advance };
  const own = activity.get(session.agent.worktreeId ?? '') ?? null;
  const names = new Map(sessions.map((each) => [each.agent.key, each.name]));
  return (
    <section aria-label={session.name} data-testid="work-elsewhere-stage" onScroll={(event) => setIsScrolled(event.currentTarget.scrollTop > 0)} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-[color:var(--color-elevated)] px-3 py-4">
      <span ref={bodyProbe} aria-hidden className={cn(PROBE_CLASS, 'text-body')}>{PROBE}</span>
      <span ref={labelProbe} aria-hidden className={cn(PROBE_CLASS, 'text-label')}>{PROBE}</span>
      <ul style={{ maxWidth: form.list.width }}>
        <SessionRow row={session} form={form} nowMs={nowMs} held={false} open card={false} divider={false} activity={own} actions={actions} onStop={actions.stops.get(session.agent.key) ?? null} onSelect={() => undefined} onSeeCommits={() => setCommitsAsked((times) => times + 1)}>
          <OpenedSession row={session} form={form} nowMs={nowMs} alone held={false} scrolled={isScrolled} activity={own} worktreePath={worktrees.find((each) => each.id === session.agent.worktreeId)?.path ?? null} trail={trail} pointing={pointing} map={map} sharedWith={session.agent.sharesWith.map((key) => names.get(key) ?? key)} commitsAsked={commitsAsked} />
        </SessionRow>
      </ul>
    </section>
  );
}
