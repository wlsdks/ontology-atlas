import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useOpenFolderManifest } from '@/entities/vault-session';
import { useFileConcepts } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { useAgeWords, useFrozen } from '@/widgets/work-monitor';

import { byFolder, type LeftFile, type LeftFiles } from '../../../model/work/left-to-do';
import { FilePath } from '../FilePath';
import { useHandHold } from '../use-hand-hold';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';

/** So few stand open, with no folder to press. */
const FEW = 5;
/** Of one folder, before a press for the rest. */
const SHOWN = 12;
const ROW_CLASS = 'mx-2 flex h-7 w-[calc(100%-1rem)] min-w-0 items-center gap-2 rounded-chip px-2 text-left text-body leading-body tabular-nums';
const PRESS_CLASS = cn('transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS);
const COUNT_CLASS = 'flex-none text-[color:var(--color-text-secondary)]';

function FileRow({ file, inFolder, nowMs }: { file: LeftFile; /** Its folder's name and the slash after it, said by the row above. */ inFolder: string; nowMs: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  return (
    <li data-testid="monitor-opened-file" data-file={file.path} className={cn(ROW_CLASS, 'gap-4', inFolder !== '' && 'pl-8')}>
      <FilePath path={file.path.slice(inFolder.length)} className="flex-1 text-[color:var(--color-text-secondary)]" />
      {file.atMs === null ? null : <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{t('age.ago', { age: words(stepAgeOf(file.atMs, nowMs, 'active').text) })}</span>}
    </li>
  );
}

/** A row that opens what it counts. */
function Fold({ testId, name, count, isOpenAtFirst = false, children }: { testId: string; name: ReactNode; count: ReactNode; isOpenAtFirst?: boolean; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(isOpenAtFirst);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li>
      <button type="button" data-testid={testId} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className={cn(ROW_CLASS, PRESS_CLASS)}>
        <Chevron aria-hidden size={14} className="flex-none text-[color:var(--color-text-secondary)]" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className={COUNT_CLASS}>{count}</span>
      </button>
      {isOpen ? children : null}
    </li>
  );
}

function FolderFiles({ files, inFolder, nowMs }: { files: readonly LeftFile[]; inFolder: string; nowMs: number }) {
  const t = useTranslations('workStatus');
  const [all, setAll] = useState(false);
  const shown = all ? files : files.slice(0, SHOWN);
  return (
    <ul>
      {shown.map((file) => <FileRow key={file.path} file={file} inFolder={inFolder} nowMs={nowMs} />)}
      {files.length > shown.length ? <li><button type="button" data-testid="monitor-more-files" onClick={() => setAll(true)} className={cn(ROW_CLASS, PRESS_CLASS, 'pl-8 text-[color:var(--color-text-secondary)]')}>{t('resources.rest', { count: files.length - shown.length })}</button></li> : null}
    </ul>
  );
}

/** The changed files of one worktree under the folders they lie in, and the concepts of the open map that cite them. */
export function LeftFilesCard({ of, isOneOfSeveral, isMapOfThis, nowMs }: { of: LeftFiles; /** Its worktree is named. */ isOneOfSeveral: boolean; isMapOfThis: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const card = useRef<HTMLElement>(null);
  const [files] = useFrozen<readonly LeftFile[]>(of.files, useHandHold(card));
  const folders = byFolder(files);
  const unnamed = of.count - of.files.length;
  return (
    <section ref={card} data-testid="work-left-files" className={cn('flex-none rounded-panel py-2', RAISED_CLASS)}>
      <h3 className="flex h-8 items-center gap-3 px-4 text-body leading-body font-[var(--font-weight-emphasis)] tabular-nums">
        <span className="flex-none">{t('left.files', { count: of.count })}</span>
        {isOneOfSeveral ? <span title={of.tree.name} className="ml-auto min-w-0 truncate font-terminal text-code font-normal leading-code text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]">{of.tree.name}</span> : null}
      </h3>
      {files.length <= FEW ? <ul>{files.map((file) => <FileRow key={file.path} file={file} inFolder="" nowMs={nowMs} />)}</ul> : (
        <ul>
          {folders.map(({ folder, files: held }) => (
            <Fold key={folder} testId="work-left-folder" isOpenAtFirst={folders.length === 1} name={folder === '' ? t('startWork.pane.top') : <span title={folder} className="font-terminal text-code leading-code [font-variant-ligatures:none]">{folder}</span>} count={t('left.count', { count: held.length })}>
              <FolderFiles files={held} inFolder={folder === '' ? '' : `${folder}/`} nowMs={nowMs} />
            </Fold>
          ))}
        </ul>
      )}
      {unnamed > 0 ? <p data-testid="work-left-unnamed" className="px-4 pt-1 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('field.moreFiles', { count: unnamed })}</p> : null}
      {isMapOfThis ? <Concepts files={files} worktreePath={of.tree.path} /> : null}
    </section>
  );
}

/** The concepts of the open map that cite these files, each with how many. */
function Concepts({ files, worktreePath }: { files: readonly LeftFile[]; worktreePath: string }) {
  const t = useTranslations('workStatus.left');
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
    <ul className="mt-2 border-t border-[color:var(--color-divider)] pt-2">
      <Fold testId="work-left-concepts" name={t('concepts')} count={t('count', { count: concepts.length })}>
        <ul data-testid="monitor-opened-concepts">
          {concepts.map(({ slug, title, cited }) => (
            <li key={slug} className={cn(ROW_CLASS, 'pl-8')}>
              <span title={title} className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{title}</span>
              <span className={COUNT_CLASS}>{t('citedFiles', { count: cited })}</span>
            </li>
          ))}
        </ul>
      </Fold>
    </ul>
  );
}
