import { useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ProjectList, ShownBox } from '@/shared/lib/features/list-seat';
import { draggedClass, shiftOf } from '@/shared/lib/list-rows/line-drag-look';
import { isMenuKey, movedByKey } from '@/shared/lib/list-rows/line-keys';
import { useLineDrag } from '@/shared/lib/list-rows/use-line-drag';

import { foldedFolders, folderKey, idIn, projectFolders, type ProjectFolder } from '../model/project-folders';
import { FolderHead } from './FolderHead';

/** Between two folders, as `mb-2` draws it. */
const GAP_PX = 8;

interface FolderBoxesProps {
  folders: readonly ProjectFolder[];
  folded: readonly string[];
  shown: readonly ShownBox[];
  list: ProjectList;
  /** The folder whose name is being written. */
  renaming: string | null;
  onRename: (id: string | null) => void;
}

/** Each folder as a dark box around its projects. Its name moves it among the others. */
export function FolderBoxes({ folders, folded, shown, list, renaming, onRename }: FolderBoxesProps) {
  const t = useTranslations('listFolders');
  const { line, menu } = list;
  const nodes = useRef(new Map<string, HTMLElement>());
  const keys = shown.map(({ key }) => key);
  const arrange = (next: readonly string[]) => {
    const places = next.values();
    const byKey = new Map(folders.map((folder) => [folderKey(folder.id), folder]));
    projectFolders.write(folders.map((folder) => (next.includes(folderKey(folder.id)) ? byKey.get(places.next().value!)! : folder)));
  };
  const drag = useLineDrag({ axis: 'y', keys, nodes, gapPx: GAP_PX, onArrange: arrange });
  const write = (id: string, name: string) => projectFolders.write(folders.map((folder) => (folder.id === id ? { ...folder, name } : folder)));
  /** How far a box reaches past its place while a project is dragged: its head moves with the line, and it ends where the next folder begins. */
  const reachOf = (key: string) => {
    const next = keys[keys.indexOf(key) + 1];
    return { top: line.offsetOf(key), bottom: next === undefined ? 0 : -line.offsetOf(next) };
  };
  return shown.map(({ key, projects }) => {
    const id = idIn(key);
    const folder = folders.find((one) => one.id === id);
    if (!folder) return null;
    const isFolded = folded.includes(id);
    return (
      <section
        key={key}
        ref={(node) => {
          if (!node) return undefined;
          nodes.current.set(key, node);
          return () => void nodes.current.delete(key);
        }}
        aria-label={folder.name}
        data-testid="work-folder-box"
        style={shiftOf(drag, key)}
        className={cn('relative mx-1 mb-2 flow-root rounded-page px-1', isFolded && 'py-1', draggedClass(drag, key, ''))}
      >
        <span aria-hidden style={reachOf(key)} className={cn('absolute inset-0 -z-1 rounded-page bg-[color:var(--frame-canvas)]', line.draggedKey !== null && 'transition-[top,bottom] duration-(--motion-fast) motion-reduce:transition-none')} />
        <FolderHead
          ref={line.refOf(key)}
          style={shiftOf(line, key)}
          className={draggedClass(line, key)}
          folder={folder}
          projects={projects}
          list={list}
          isFolded={isFolded}
          isRenaming={renaming === id}
          isMenuOpen={menu.isOpenFor(key)}
          acts={{
            ...drag.handlersOf(key),
            onContextMenu: (event) => menu.open(key, event),
            onKeyDown: (event) => {
              const isMoved = movedByKey(event, keys, key, (next, to) => {
                list.focusOnceDrawn({ box: key });
                arrange(next);
                list.tellPlace(folder.name, to + 1, next.length);
              });
              if (isMoved) return;
              if (event.key === 'F2') onRename(id);
              else if (isMenuKey(event)) menu.open(key, event);
            },
          }}
          onFold={(event) => {
            if (!drag.endsDrag(event)) foldedFolders.write(isFolded ? folded.filter((one) => one !== id) : [...folded, id]);
          }}
          onMenu={(opener) => menu.toggle(key, opener)}
          onRename={(name) => write(id, name)}
          onRenamed={() => {
            onRename(null);
            // A press elsewhere closed it too, and has its own focus.
            if (document.activeElement === document.body) list.focus(key);
          }}
        />
        {isFolded ? null : projects.length > 0 ? projects.map(({ path }) => list.project(path)) : <p className="px-2 pb-2.5 pt-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('folderEmpty')}</p>}
      </section>
    );
  });
}
