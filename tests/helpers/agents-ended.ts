import { openTalks } from '@/features/agent-talk/model/talk/past-talks';
import { earlyEnds } from '@/features/agent-talk/model/turns/ended-early';
import { undoneFiles } from '@/shared/lib/agent-undo/files-undone';
import { openingLedger } from '@/widgets/agent-talk-panel/model/opening-ledger';

/**
 * A closed panel asks what its agent left running before it ends that agent, a few promises after
 * `cleanup()`. An `afterEach` waits here before it clears its fake bridge, or the ending counts in
 * the next case. What the app remembers by the id of a session or a terminal, or by a request's
 * number, goes too: cases use the same ones again, which the app never does.
 */
export async function agentsEnded(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  earlyEnds.reset();
  openTalks.reset();
  openingLedger.reset();
  undoneFiles.reset();
}
