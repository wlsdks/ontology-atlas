import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { useOpenFolderManifest } from '@/entities/vault-session';
import { useFileConcepts } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { Monitor } from '../../../model/monitor-view';
import type { ListRow } from '../../sessions/list-layout';
import { heldInPlace, openedFiles, type OpenedFile } from '../../sessions/opened-facts';
import { useAgeWords } from '../../sessions/use-age';
import { useFrozen } from '../../sessions/use-frozen';
import { FilePath } from '../FilePath';
import { useHandHold } from '../use-hand-hold';
import { FOCUS_CLASS, RAISED_CLASS, RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS } from '../work-classes';

const SHOWN = 12;
const HEAD_CLASS = 'flex h-10 items-center px-4 text-body leading-body font-[var(--font-weight-emphasis)] tabular-nums';
const ROW_CLASS = 'flex h-6 min-w-0 items-center gap-4 px-4';
const SAID_CLASS = 'px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]';
const PART_CLASS = 'border-t border-[color:var(--color-divider)] pb-2';

/** What a session changed, drawn once there is something (`hasChanges`): its files not committed, the concepts that cite them, and its commits. `beside` its steps it is the panel a task's result has, else a card over them. */
export function ElsewhereChanged({ ref, monitor, session, form, commitsAsked }: { ref?: RefObject<HTMLElement | null>; monitor: Monitor; session: ListRow; form: 'beside' | 'over'; /** Rises when its commits were asked for from its request. */ commitsAsked: number }) {
  const t = useTranslations('workStatus');
  const inner = useRef<HTMLDivElement>(null);
  const commitsRef = useRef<HTMLElement>(null);
  const { activity, worktrees, map, nowMs } = monitor;
  const read = activity.get(session.agent.worktreeId ?? '');
  const isHeld = useHandHold(inner);
  useEffect(() => {
    if (commitsAsked > 0) commitsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [commitsAsked]);
  if (!read) return null;
  const { uncommitted: count } = read;
  const commits = read.onBase ? [] : (read.commits ?? []);
  const latest = openedFiles(session.agent, read);
  return (
    <aside ref={ref} aria-label={t('side.files')} data-testid="work-elsewhere-changed" className={form === 'beside' ? cn('min-h-0 flex-none overflow-y-auto', RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS) : '-mx-4'}>
      <div ref={inner} className={cn(form === 'beside' ? 'rounded-panel' : 'rounded-card', 'py-1', RAISED_CLASS)}>
        {count === null ? <p className={SAID_CLASS}>{t('computer.verdict.unread')}</p>
          : count === 0 ? <p className={SAID_CLASS}>{t('startWork.pane.none')}</p>
            : (
              <>
                <h3 className={HEAD_CLASS}>{t('row.uncommitted', { count })}</h3>
                <Files latest={latest} count={count} isHeld={isHeld} nowMs={nowMs} />
                {map === 'same' ? <Concepts files={latest} worktreePath={worktrees.find(({ id }) => id === session.agent.worktreeId)?.path ?? null} /> : null}
              </>
            )}
        {commits.length > 0 ? (
          <section ref={commitsRef} data-testid="monitor-commits" className={PART_CLASS}>
            <h3 className={HEAD_CLASS}>{t('row.commits', { count: commits.length })}</h3>
            <ul>
              {commits.map(({ hash, subject }) => (
                <li key={hash} title={subject} className={ROW_CLASS}>
                  <code className="flex-none font-terminal text-code leading-code text-[color:var(--color-text-tertiary)]">{hash.slice(0, 7)}</code>
                  <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{subject}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </aside>
  );
}

function Files({ latest, count, isHeld, nowMs }: { latest: readonly OpenedFile[]; count: number; isHeld: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const [all, setAll] = useState(false);
  const [kept] = useFrozen(all ? latest : latest.slice(0, SHOWN), isHeld);
  const files = heldInPlace<OpenedFile>(kept, latest);
  // Past the names that were read too.
  const rest = count - files.length;
  return (
    <>
      <ul>
        {files.map(({ key, path, atMs }) => (
          <li key={key} data-testid="monitor-opened-file" data-file={path} className={ROW_CLASS}>
            <FilePath path={path} className="flex-1 text-[color:var(--color-text-secondary)]" />
            {atMs === null ? null : <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('age.ago', { age: words(stepAgeOf(atMs, nowMs, 'active').text) })}</span>}
          </li>
        ))}
      </ul>
      {rest <= 0 ? <div className="h-2" /> : all ? <p className="px-4 py-2 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('field.moreFiles', { count: rest })}</p>
        : <button type="button" data-testid="monitor-more-files" onClick={() => setAll(true)} className={cn('mx-2 mb-1 h-8 rounded-card px-2 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{t('resources.rest', { count: rest })}</button>}
    </>
  );
}

/** The concepts of the open map that cite the files not committed yet, each with how many. */
function Concepts({ files, worktreePath }: { files: readonly OpenedFile[]; worktreePath: string | null }) {
  const t = useTranslations('workStatus.row');
  const { docs } = useOpenFolderManifest();
  const key = files.map((file) => file.path).join('\0');
  const paths = useMemo(() => (key ? key.split('\0') : []), [key]);
  const answers = useFileConcepts(paths, worktreePath, null);
  const concepts = useMemo(() => {
    const titles = new Map(docs.map((doc) => [doc.slug, doc.title || doc.slug]));
    const count = new Map<string, number>();
    for (const answer of answers?.values() ?? []) {
      if (answer.kind !== 'touches') continue;
      for (const { note, reason } of answer.marks) if (reason.kind === 'path') count.set(note, (count.get(note) ?? 0) + 1);
    }
    return [...count].map(([slug, cited]) => ({ slug, title: titles.get(slug) ?? slug, cited })).sort((a, b) => b.cited - a.cited);
  }, [answers, docs]);
  if (concepts.length === 0) return null;
  return (
    <ul data-testid="monitor-opened-concepts" className={cn(PART_CLASS, 'pt-2')}>
      {concepts.map(({ slug, title, cited }) => (
        <li key={slug} className={ROW_CLASS}>
          <span className="min-w-0 flex-1 truncate text-body leading-body">{title}</span>
          <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{t('uncommitted', { count: cited })}</span>
        </li>
      ))}
    </ul>
  );
}
