import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import type { FieldLight } from '@/shared/lib/work-status/tauri-work-status-field';

import type { MonitorSession } from '../../../model/monitor-view';
import { BranchName } from '../../BranchName';
import { SessionTile } from '../../SessionTile';
import { fitPath } from '../fit-words';
import { useAgeWords } from '../use-age';
import type { Mark, MarkPart } from './field-marks';

const PATH_ROOM = 46;

/** A session by its number, or the grey square of a worktree that is no one session's. */
const Owner = ({ session, size }: { session: MonitorSession | null; size?: 16 | 18 }) =>
  session ? <SessionTile number={session.number} hue={session.hue} size={size} /> : <span aria-hidden className="mx-1.25 size-2 flex-none bg-[color:var(--work-unheld)]" />;

interface Line { key: string; part: MarkPart; uncommitted: boolean; atMs: number | null }

/** What each session did with the file, newest first. */
function linesOf(parts: readonly MarkPart[]): Line[] {
  const lines = parts.flatMap((part, index): Line[] => [
    ...(part.uncommitted ? [{ key: `${index}:changed`, part, uncommitted: true, atMs: part.changedAtMs }] : []),
    ...(part.readAtMs !== null || !part.uncommitted ? [{ key: `${index}:read`, part, uncommitted: false, atMs: part.readAtMs ?? part.openedAtMs }] : []),
  ]);
  return lines.sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));
}

export function FileCard({ mark, light, branchOf, nowMs }: { mark: Mark; light: FieldLight | null; branchOf: (worktreeId: string) => string; nowMs: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const { path } = mark.parts[0]!;
  const others = new Set(mark.parts.map(part => part.path)).size - 1;
  return (
    <>
      <p className="flex gap-2 font-mono text-body leading-body text-[color:var(--color-text-primary)]" title={path}>
        <span className="min-w-0 truncate">{fitPath(path, PATH_ROOM)}</span>
        {others > 0 ? <span className="flex-none font-sans text-[color:var(--color-text-tertiary)]">{t('field.moreFiles', { count: others })}</span> : null}
      </p>
      {light?.isNew ? <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('field.newFile')}</p> : null}
      <ul className="mt-1.5 grid gap-0.5">
        {linesOf(mark.parts).map(({ key, part, uncommitted, atMs }) => (
          <li key={key} className="flex h-5.5 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
            <Owner session={part.session} />
            {t(uncommitted ? 'field.changed' : 'field.read')}
            {part.session === null && part.worktreeId ? <BranchName branch={branchOf(part.worktreeId)} className="min-w-0 text-[color:var(--color-text-tertiary)]" /> : null}
            {atMs === null ? null : <span className="ml-auto flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{t(uncommitted ? 'field.changedAgo' : 'age.ago', { age: words(stepAgeOf(Math.min(atMs, nowMs), nowMs, 'active').text) })}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The files not committed in two worktrees, each with both branches. The words never say who edited: Git does not. */
export function TwiceFiles({ files, titleId, ownerOf, branchOf }: { files: readonly FieldLight[]; titleId: string; ownerOf: (worktreeId: string) => MonitorSession | null; branchOf: (worktreeId: string) => string }) {
  const t = useTranslations('workStatus.field');
  return (
    <>
      <h3 id={titleId} className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('twice')} <span className="tabular-nums">{files.length}</span></h3>
      <ul className="mt-3 grid gap-2">
        {files.map(file => (
          <li key={file.path} className="min-h-9.5" title={file.path}>
            <p className="truncate font-mono text-body leading-body text-[color:var(--color-text-primary)]">{fitPath(file.path, PATH_ROOM + 2)}</p>
            <p className="mt-0.5 flex min-w-0 flex-wrap gap-x-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
              {file.uncommitted.map(({ worktreeId }) => (
                <span key={worktreeId} className="flex min-w-0 items-center gap-1.25">
                  <Owner session={ownerOf(worktreeId)} size={16} />
                  <BranchName branch={branchOf(worktreeId)} className="min-w-0" />
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
