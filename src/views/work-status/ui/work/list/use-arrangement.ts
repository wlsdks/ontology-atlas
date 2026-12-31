import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { useLineDrag } from '@/shared/lib/list-rows/use-line-drag';

import { projectDesk } from '../desk';
import { arranged, folderKey, folderOf, placeIn, putProject, type Place } from './project-folders';
import type { ProjectGroup } from './project-groups';
import { foldedProjects, projectFolders, projectOrder } from './list-view';
import { folderRowKey } from './ProjectHead';

/** Between two boxes of the list, as `mb-2` draws it: what a dragged one leaves behind it. */
const GROUP_GAP_PX = 8;
/** The same inside a folder, as `mb-1` draws it. */
const INSIDE_GAP_PX = 4;

const stepOf = (event: KeyboardEvent): -1 | 1 | null =>
  !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ? null : event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : null;

/** Where the projects stand in the list and in the person's folders, and what moves them: the pointer, `Alt` with an arrow, and a menu. `all` holds those the list leaves out too. */
export function useArrangement({ all, isSeen, pane }: { all: readonly ProjectGroup[]; isSeen: (group: ProjectGroup) => boolean; pane: RefObject<HTMLElement | null> }) {
  const t = useTranslations('workStatus.startWork');
  const order = projectOrder.use();
  const folders = projectFolders.use();
  const folded = foldedProjects.use();
  const inPlace = arranged(all, { order, folders });
  const loose = inPlace.loose.filter(isSeen);
  const shownFolders = inPlace.folders
    .map(({ folder, projects }) => ({ folder, groups: projects.filter(isSeen) }))
    // One whose projects are of another code folder says nothing here.
    .filter(({ folder, groups }) => groups.length > 0 || folder.projects.length === 0);
  const isFolded = (id: string) => folded.includes(folderKey(id));
  const line = [...loose.map(({ path }) => path), ...shownFolders.flatMap(({ folder, groups }) => [folderKey(folder.id), ...(isFolded(folder.id) ? [] : groups.map(({ path }) => path))])];

  const nodes = useRef(new Map<string, HTMLElement>());
  const folderNodes = useRef(new Map<string, HTMLElement>());
  const nodeIn = (map: RefObject<Map<string, HTMLElement>>, key: string) => (node: HTMLElement | null) => {
    if (!node) return undefined;
    map.current.set(key, node);
    return () => void map.current.delete(key);
  };
  const [said, setSaid] = useState('');
  /** The row that keeps the keyboard, which a box that is put elsewhere in the page loses. */
  const keepsFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (keepsFocus.current === null) return;
    projectDesk.forgoFocus();
    pane.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(keepsFocus.current)}"]`)?.focus();
    keepsFocus.current = null;
  }, [order, folders, pane]);

  const put = (path: string, place: Place) => {
    const whole = [...order, ...all.flatMap((group) => (order.includes(group.path) ? [] : [group.path]))];
    const next = putProject({ order: whole, folders }, path, place);
    projectOrder.write(next.order);
    projectFolders.write(next.folders);
  };
  const arrangeFolders = (keys: readonly string[]) => {
    const places = keys.values();
    const byKey = new Map(folders.map((folder) => [folderKey(folder.id), folder]));
    projectFolders.write(folders.map((folder) => (keys.includes(folderKey(folder.id)) ? byKey.get(places.next().value!)! : folder)));
  };
  const drag = useLineDrag({ axis: 'y', keys: line, nodes, gapPx: (key) => (folderOf(folders, key) ? INSIDE_GAP_PX : GROUP_GAP_PX), onArrange: (keys, path) => put(path, placeIn(keys, path)) });
  const folderKeys = shownFolders.map(({ folder }) => folderKey(folder.id));
  const folderDrag = useLineDrag({ axis: 'y', keys: folderKeys, nodes: folderNodes, gapPx: GROUP_GAP_PX, onArrange: arrangeFolders });

  /** Handles the key where it moves something; `false` leaves it to others. */
  const moved = (event: KeyboardEvent, keys: readonly string[], key: string, move: (next: readonly string[], to: number) => void): boolean => {
    const step = stepOf(event);
    if (step === null) return false;
    event.preventDefault();
    event.stopPropagation();
    const to = keys.indexOf(key) + step;
    if (to >= 0 && to < keys.length) move(keys.filter((one) => one !== key).toSpliced(to, 0, key), to);
    return true;
  };
  /** How far a folder's box reaches past its place while a project is dragged: its head moves with the line, and it ends where the next folder begins. */
  const reachOf = (id: string) => {
    const next = folderKeys[folderKeys.indexOf(folderKey(id)) + 1];
    return { top: drag.offsetOf(folderKey(id)), bottom: next === undefined ? 0 : -drag.offsetOf(next) };
  };
  return {
    loose,
    reachOf,
    folders: shownFolders,
    isFolded,
    folderOf: (path: string) => folderOf(folders, path),
    said,
    drag,
    folderDrag,
    refOf: (key: string) => nodeIn(nodes, key),
    refOfFolder: (id: string) => nodeIn(folderNodes, folderKey(id)),
    moveProject: (event: KeyboardEvent, { path, name }: ProjectGroup) =>
      moved(event, line, path, (next, to) => {
        const place = placeIn(next, path);
        const from = folderOf(folders, path);
        const into = folders.find(({ id }) => id === place.folder) ?? null;
        keepsFocus.current = into && isFolded(into.id) ? folderKey(into.id) : folderRowKey(path);
        put(path, place);
        const paths = next.filter((key) => all.some((group) => group.path === key));
        setSaid(into && into !== from ? t('list.movedInto', { project: name, folder: into.name }) : from && !into ? t('list.movedOut', { project: name, folder: from.name }) : t('list.moved', { project: name, place: Math.min(to, paths.indexOf(path)) + 1, count: paths.length }));
      }),
    moveFolder: (event: KeyboardEvent, id: string, name: string) =>
      moved(event, folderKeys, folderKey(id), (next, to) => {
        keepsFocus.current = folderKey(id);
        arrangeFolders(next);
        setSaid(t('list.moved', { project: name, place: to + 1, count: next.length }));
      }),
    /** Puts a project last in a folder, or in none. */
    putInto(path: string, id: string | null) {
      const into = folders.find((folder) => folder.id === id);
      keepsFocus.current = into && isFolded(into.id) ? folderKey(into.id) : folderRowKey(path);
      const last = (paths: readonly string[]) => paths.findLast((one) => one !== path) ?? null;
      put(path, { folder: id, after: last(into ? into.projects : order.filter((one) => folderOf(folders, one) === null)) });
    },
    /** Makes a folder, with a project in it or empty, and tells its id. */
    make(path: string | null): string {
      const id = crypto.randomUUID();
      const others = folders.map((folder) => ({ ...folder, projects: folder.projects.filter((one) => one !== path) }));
      projectFolders.write([...others, { id, name: t('list.newFolder'), projects: path === null ? [] : [path] }]);
      return id;
    },
    rename: (id: string, name: string) => projectFolders.write(folders.map((folder) => (folder.id === id ? { ...folder, name } : folder))),
    /** Its projects stand outside again. */
    remove(id: string) {
      const first = shownFolders.find(({ folder }) => folder.id === id)?.groups[0] ?? loose[0];
      keepsFocus.current = first ? folderRowKey(first.path) : null;
      projectFolders.write(folders.filter((folder) => folder.id !== id));
      foldedProjects.write(folded.filter((key) => key !== folderKey(id)));
    },
    fold: (id: string) => foldedProjects.toggle(folderKey(id)),
  };
}
