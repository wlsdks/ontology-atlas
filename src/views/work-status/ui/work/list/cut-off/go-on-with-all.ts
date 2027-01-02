import { letCutOffTasksBe } from '@/shared/lib/started-work/tauri-started-work-link';

import { createGoOnWithAll } from '../../../../model/work/cut-off/go-on-with-all';
import { workDesk } from '../../desk';
import { tellEach } from './tell-each';

/** The press that opens every task Atlas cut off as it closed. `says`: what those at work are told later, each on its own press. */
export const goOnWithAll = createGoOnWithAll({
  tasks() {
    const { tasks, takenOffAtMs } = workDesk.read();
    return (tasks ?? []).filter(({ id }) => takenOffAtMs[id] === undefined);
  },
  open: workDesk.continueAmongOthers,
  onUntold: tellEach.wasOpened,
  async letBe(ids) {
    const pressed = await letCutOffTasksBe(ids);
    await workDesk.refresh();
    // The list tells, also where the answer was lost.
    if (!workDesk.read().tasks?.some(({ id, cutOff }) => cutOff !== null && ids.includes(id))) return null;
    if (pressed.kind === 'failed') return pressed.failure;
    const notDone = pressed.kind === 'ok' ? pressed.value.find((became) => became.kind === 'not-done') : undefined;
    return notDone?.failure;
  },
});
