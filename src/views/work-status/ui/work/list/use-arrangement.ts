import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { ProjectBoxes, ProjectList, ProjectPlace } from '@/shared/lib/features/list-seat';
import { movedByKey } from '@/shared/lib/list-rows/line-keys';
import { useLineDrag } from '@/shared/lib/list-rows/use-line-drag';

import { projectDesk } from '../desk';
import { projectOrder } from './list-view';
import type { ProjectGroup } from './project-groups';
import { folderRowKey } from './ProjectHead';
import { arranged, boxOf, placeIn, putAfter } from './project-line';

/** Between two projects of the list, as `mb-2` draws it: what a dragged one leaves behind it. */
const GROUP_GAP_PX = 8;
/** The same inside a box, as `mb-1` draws it. */
const INSIDE_GAP_PX = 4;

/** Where the projects stand in the list, and what moves them: the pointer, `Alt` with an arrow, and a menu. `all` holds those the list leaves out too; `own` are the boxes a feature puts among them. */
export function useArrangement({ all, isSeen, pane, own }: { all: readonly ProjectGroup[]; isSeen: (group: ProjectGroup) => boolean; pane: RefObject<HTMLElement | null>; own: Pick<ProjectBoxes, 'boxes' | 'put' | 'told'> }) {
  const t = useTranslations('workStatus.startWork');
  const order = projectOrder.use();
  const inPlace = arranged(all, order, own.boxes);
  const loose = inPlace.loose.filter(isSeen);
  const boxes = inPlace.boxes
    .map(({ box, projects }) => ({ box, groups: projects.filter(isSeen) }))
    // One whose projects are of another code folder says nothing here.
    .filter(({ box, groups }) => groups.length > 0 || box.projects.length === 0);
  const line = [...loose.map(({ path }) => path), ...boxes.flatMap(({ box, groups }) => [box.key, ...(box.isFolded ? [] : groups.map(({ path }) => path))])];

  const nodes = useRef(new Map<string, HTMLElement>());
  const [said, setSaid] = useState('');
  const focus = (key: string) => pane.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  /** The row that keeps the keyboard, which a box that is put elsewhere in the page loses. */
  const keepsFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (keepsFocus.current === null) return;
    projectDesk.forgoFocus();
    pane.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(keepsFocus.current)}"]`)?.focus();
    keepsFocus.current = null;
  }, [order, own.boxes, pane]);
  const focusOnceDrawn: ProjectList['focusOnceDrawn'] = (row) => {
    const project = row !== null && 'project' in row ? row.project : loose[0]?.path;
    keepsFocus.current = row !== null && 'box' in row ? row.box : project === undefined ? null : folderRowKey(project);
  };
  const tellPlace = (name: string, place: number, count: number) => setSaid(t('list.moved', { project: name, place, count }));

  const put = (path: string, place: ProjectPlace) => {
    const into = own.boxes.find(({ key }) => key === place.into);
    focusOnceDrawn(into?.isFolded ? { box: into.key } : { project: path });
    const whole = [...order, ...all.flatMap((group) => (order.includes(group.path) ? [] : [group.path]))];
    projectOrder.write(place.into === null ? putAfter(whole, path, place.after) : whole);
    own.put(path, place);
  };
  const drag = useLineDrag({
    axis: 'y',
    keys: line,
    nodes,
    gapPx: (key) => (boxOf(own.boxes, key) ? INSIDE_GAP_PX : GROUP_GAP_PX),
    onArrange: (keys, path) => {
      put(path, placeIn(keys, path, own.boxes));
      // The pointer moved it, and the keyboard stays where it is.
      keepsFocus.current = null;
    },
  });
  return {
    loose,
    boxes,
    said,
    drag,
    refOf: (key: string) => (node: HTMLElement | null) => {
      if (!node) return undefined;
      nodes.current.set(key, node);
      return () => void nodes.current.delete(key);
    },
    focus,
    focusOnceDrawn,
    tellPlace,
    moveProject: (event: KeyboardEvent, { path, name }: ProjectGroup) =>
      movedByKey(event, line, path, (next, to) => {
        const place = placeIn(next, path, own.boxes);
        const words = own.told({ path, name }, place.into);
        put(path, place);
        const paths = next.filter((key) => all.some((group) => group.path === key));
        if (words === null) tellPlace(name, Math.min(to, paths.indexOf(path)) + 1, paths.length);
        else setSaid(words);
      }),
    /** Puts a project last in a box, or in none. */
    putLast(path: string, into: string | null) {
      const others = into === null ? order.filter((one) => boxOf(own.boxes, one) === null) : (own.boxes.find(({ key }) => key === into)?.projects ?? []);
      put(path, { into, after: others.findLast((one) => one !== path) ?? null });
    },
  };
}
