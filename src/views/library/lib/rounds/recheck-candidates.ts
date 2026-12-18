import { recheckBasis, type RecheckCandidate } from "@/features/library-rounds";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { StaleNote } from "@/shared/lib/open-vault/evidence-protocol";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { staleNotesOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-evidence";
import { isOutdatedCode } from "@/shared/lib/open-vault/use-held-answer";

/** A save moves the folder while the question is out; the page hears the next revision soon after. */
const MAX_ATTEMPTS = 5;
const NEXT_REVISION_MS = 200;

/**
 * The notes whose cited code changed after them, by the rule `validate_vault` and the map use, each
 * with the commit that dates it. `openFolder` names the folder as the page holds it now. `null` when
 * Git could not be read.
 */
export async function readStaleCandidates(openFolder: () => OpenVaultIdentity | null): Promise<RecheckCandidate[] | null> {
  // A pass acts on the answer, so it is of Git as it is now, not as a screen last saw it.
  const look = lookAtGitAgain();
  for (let attempt = 1; ; attempt += 1) {
    const at = openFolder();
    try {
      if (!at) return null;
      const reply = await staleNotesOfOpenVault(at, look);
      return reply.answer === "stale-notes" ? reply.notes.map(candidateOf) : null;
    } catch (error) {
      if (attempt === MAX_ATTEMPTS || !isOutdatedCode(failureCodeOf(error) ?? "")) return null;
      await new Promise((resolve) => setTimeout(resolve, NEXT_REVISION_MS));
    }
  }
}

function candidateOf(note: StaleNote): RecheckCandidate {
  return {
    slug: note.slug,
    path: note.path,
    docCommit: note.commit,
    docChangedAt: note.changedAt,
    moved: note.moved.map((file) => file.path),
    basis: recheckBasis(note.commit, note.moved),
  };
}
