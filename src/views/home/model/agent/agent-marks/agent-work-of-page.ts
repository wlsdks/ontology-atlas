import { isTrackedByUndo, subscribeToUndoChanges } from '@/shared/lib/agent-undo';
import { FILES_PER_QUESTION_MAX } from '@/shared/lib/open-vault/evidence-protocol';
import { conceptsOfFilesInOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { readTurnChanges, undoRecordClosed } from '@/widgets/agent-talk-panel';
import { publishAgentMarks } from '@/widgets/ontology-map';

import { AgentWork } from './agent-work';

/** The one follower of this page's conversations, whichever screen is up. */
export const agentWork = new AgentWork({
  conceptsOf: conceptsOfFilesInOpenVault,
  filesPerQuestion: FILES_PER_QUESTION_MAX,
  isTracked: (folder, path) => isTrackedByUndo(folder, [path]),
  readChanges: readTurnChanges,
  onUndoChanges: subscribeToUndoChanges,
  recordClosed: undoRecordClosed,
  publish: (folder, marks) => publishAgentMarks(folder, marks, performance.now()),
});
