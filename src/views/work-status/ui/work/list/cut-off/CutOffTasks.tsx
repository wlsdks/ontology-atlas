import { type RefObject, useEffect, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { talkBoxes } from '@/features/talk-box';
import { runsElsewhere, type WorkRow } from '@/widgets/work-monitor';

import { cardOf } from '../../../../model/work/cut-off/go-on-with-all';
import { cutOffTasksOf } from '../../../../model/work/cut-off/offer';
import type { Untold } from '../../../../model/work/cut-off/tell-each';
import { CutOffCard } from './CutOffCard';
import { goOnWithAll } from './go-on-with-all';
import { tellEach } from './tell-each';

function subscribeToUntold(listener: () => void) {
  const leaves = [talkBoxes.subscribe(listener), tellEach.subscribe(listener)];
  return () => leaves.forEach((leave) => leave());
}

export interface CutOffTasksProps {
  rows: readonly WorkRow[];
  /** The tasks and who works in them are read: before that one may run in another app unseen. */
  isRead: boolean;
  takenOffAtMs: Readonly<Record<string, number>>;
  nameOf: (row: WorkRow) => string;
  list: RefObject<HTMLElement | null>;
  onChoose: (row: WorkRow) => void;
}

/** The tasks Atlas cut off as it closed, the one press that opens them, and the presses that each tell one to go on. */
export function CutOffTasks({ rows, isRead, takenOffAtMs, nameOf, list, onChoose }: CutOffTasksProps) {
  const says = useTranslations('workStatus.startWork.cutOff')('says');
  const going = useSyncExternalStore(goOnWithAll.subscribe, goOnWithAll.read, goOnWithAll.read);
  const byId = new Map(rows.flatMap((row) => (row.kind === 'task' && takenOffAtMs[row.key] === undefined ? [[row.key, row] as const] : [])));
  const elsewhere = new Set([...byId.values()].filter(({ task, session }) => runsElsewhere(task, session)).map(({ key }) => key));
  const tasks = cutOffTasksOf([...byId.values()].map(({ task }) => task), { runsElsewhere: ({ id }) => elsewhere.has(id), failed: going.failed });
  useEffect(() => goOnWithAll.seesElsewhere(elsewhere));
  const readUntold = () => JSON.stringify(tellEach.untoldAmong([...byId.values()].filter(({ key }) => !elsewhere.has(key)).map(({ task }) => task), says));
  const untold = JSON.parse(useSyncExternalStore(subscribeToUntold, readUntold, readUntold)) as Untold[];
  const all = [...tasks.atWork, ...tasks.atRest, ...tasks.left.map(({ task }) => task)];
  return (
    <CutOffCard
      card={isRead || going.opens !== null ? cardOf(tasks, going, untold) : null}
      notLetBe={going.notLetBe}
      list={list}
      taskOf={(id) => byId.get(id)?.task}
      nameOf={(id) => (byId.has(id) ? nameOf(byId.get(id)!) : '')}
      onOpen={(id) => onChoose(byId.get(id)!)}
      onGoOn={() => void goOnWithAll.start(tasks, says, { isAll: tasks.left.length === 0, tellsIt: all.length === 1 })}
      onAgain={(again) => {
        const isAtWork = (id: string) => byId.get(id)?.task.cutOff === 'atWork';
        void goOnWithAll.start({ atWork: again.filter(isAtWork), atRest: again.filter((id) => !isAtWork(id)) }, says, { isAll: again.length === all.length, tellsIt: false });
      }}
      onStop={goOnWithAll.stop}
      onLetBe={() => void goOnWithAll.letBe(all)}
      onTell={(id) => void tellEach.tell(id).then((became) => became === 'unsure' && byId.has(id) && onChoose(byId.get(id)!))}
      onTellNone={() => tellEach.letBe(untold.map(({ task }) => task), says)}
      onRead={goOnWithAll.forgetEnd}
    />
  );
}
