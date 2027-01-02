import { talkBoxes } from '@/features/talk-box';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { agentTerminalOf } from '@/widgets/work-monitor';

import { createTellEach } from '../../../../model/work/cut-off/tell-each';
import { workDesk } from '../../desk';

/** What the tasks Atlas cut off at work are told, each on its own press. */
export const tellEach = createTellEach({
  draftOf: (task) => talkBoxes.read(task).draft,
  write: talkBoxes.write,
  noticeOf: (task) => talkBoxes.read(task).notice,
  async send(task) {
    const listed = workDesk.read().tasks?.find(({ id }) => id === task);
    const terminal = listed ? agentTerminalOf(listed) : null;
    if (terminal === null) return 'refused';
    const became = await talkBoxes.send(task, terminal.id);
    if (became === 'not-entered' || became === 'typed-only' || became === 'unknown') return 'unsure';
    return became === 'refused' || became === null ? 'refused' : 'told';
  },
  now: Date.now,
  wait: (ms) => new Promise((resolve) => void pollAgain(resolve, ms)),
});
