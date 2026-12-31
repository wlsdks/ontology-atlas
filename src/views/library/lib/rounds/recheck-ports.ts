import { workRuns } from "@/features/work-run";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import type { RevisionPast } from "@/entities/vault-session";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { gitRecheckCommit, gitRecheckDiffs, gitRecheckState, gitUncommittedPaths } from "@/shared/lib/git/tauri-recheck";
import { readTauriVaultText } from "@/shared/lib/vault-folder/native-vault/tauri-vault-files";

import { readStaleCandidates } from "./recheck-candidates";
import type { RecheckPassPorts } from "./recheck-pass";

/** A recheck's ports onto the desktop, for the folder at `rootPath`; `seatKey` names the run in the list of runs. */
export function recheckPorts({ rootPath, seatKey, openFolder, revisionPast, agentTurn }: {
  rootPath: string;
  seatKey: string;
  openFolder: () => OpenVaultIdentity | null;
  revisionPast: RevisionPast;
  agentTurn: RecheckPassPorts["agentTurn"];
}): RecheckPassPorts {
  return {
    gitState: (listed) => gitRecheckState(rootPath, listed),
    staleCandidates: () => readStaleCandidates(openFolder, revisionPast),
    uncommitted: async (vaultPaths, codePaths, source) => {
      const answer = await gitUncommittedPaths(rootPath, vaultPaths, codePaths, source);
      // A path Git was not asked about counts as changed, so its concept is skipped.
      return answer ? [...answer.changed, ...answer.unchecked] : null;
    },
    readDocument: async (path) => {
      workRuns.observeScheduledDocument(seatKey, path, true);
      // Unread, the concept is skipped this run and stays a candidate for the next.
      return readTauriVaultText(rootPath, path).catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      });
    },
    diffs: (requests, maxLines) => gitRecheckDiffs(rootPath, requests, maxLines),
    agentTurn,
    commit: (input) => gitRecheckCommit({ vaultPath: rootPath, ...input }),
  };
}
