import { type RefObject, useEffect, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { runsElsewhere, type WorkRow } from '@/widgets/work-monitor';

import { cardOf } from '../../../../model/work/cut-off/go-on-with-all';
import { cutOffTasksOf } from '../../../../model/work/cut-off/offer';
import { CutOffCard } from './CutOffCard';
import { goOnWithAll } from './go-on-with-all';

export interface CutOffTasksProps {
  rows: readonly WorkRow[];
  /** The tasks and who works in them are read: before that one may run in another app unseen. */
  isRead: boolean;
  takenOffAtMs: Readonly<Record<string, number>>;
  nameOf: (row: WorkRow) => string;
  list: RefObject<HTMLElement | null>;
  onChoose: (row: WorkRow) => void;
}

/** The tasks Atlas cut off as it closed, and the one press that goes on with them. */
export function CutOffTasks({ rows, isRead, takenOffAtMs, nameOf, list, onChoose }: CutOffTasksProps) {
  const says = useTranslations('workStatus.startWork.cutOff')('says');
  const going = useSyncExternalStore(goOnWithAll.subscribe, goOnWithAll.read, goOnWithAll.read);
  const byId = new Map(rows.flatMap((row) => (row.kind === 'task' && takenOffAtMs[row.key] === undefined ? [[row.key, row] as const] : [])));
  const elsewhere = new Set([...byId.values()].filter(({ task, session }) => runsElsewhere(task, session)).map(({ key }) => key));
  const tasks = cutOffTasksOf([...byId.values()].map(({ task }) => task), { runsElsewhere: ({ id }) => elsewhere.has(id), failed: going.failed });
  useEffect(() => goOnWithAll.seesElsewhere(elsewhere));
  const all = [...tasks.atWork, ...tasks.atRest, ...tasks.left.map(({ task }) => task)];
  return (
    <CutOffCard
      card={isRead || going.opens !== null ? cardOf(tasks, going) : null}
      notLetBe={going.notLetBe}
      list={list}
      taskOf={(id) => byId.get(id)?.task}
      nameOf={(id) => (byId.has(id) ? nameOf(byId.get(id)!) : '')}
      onOpen={(id) => onChoose(byId.get(id)!)}
      onGoOn={() => void goOnWithAll.start(tasks, says, tasks.left.length === 0)}
      onAgain={(again) => {
        const isAtWork = (id: string) => byId.get(id)?.task.cutOff === 'atWork';
        void goOnWithAll.start({ atWork: again.filter(isAtWork), atRest: again.filter((id) => !isAtWork(id)) }, says, again.length === all.length);
      }}
      onStop={goOnWithAll.stop}
      onLetBe={() => void goOnWithAll.letBe(all)}
      onRead={goOnWithAll.forgetEnd}
    />
  );
}
