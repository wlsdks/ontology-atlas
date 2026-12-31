import type { RevisionPast } from "@/entities/vault-session";
import { recheckBasis, type RecheckCandidate } from "@/features/library-rounds";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { StaleNote } from "@/shared/lib/open-vault/evidence-protocol";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import type { OpenVaultIdentity } from "@/shared/lib/open-vault/open-vault-protocol";
import { staleNotesOfOpenVault } from "@/shared/lib/open-vault/tauri-open-vault-evidence";
import { isOutdatedCode } from "@/shared/lib/open-vault/use-held-answer";

/** A save moves the folder while the question is out; the page hears the next revision soon after. */
const MAX_ATTEMPTS = 5;
const NEXT_REVISION_WAIT_MS = 1000;

/**
 * The notes whose cited code changed after them, by the rule `validate_vault` and the map use, each
 * with the repository its code is in. `openFolder` names the folder as the page holds it now; a refusal at
 * an older revision is asked again once `revisionPast` says the page holds the next. `null` when Git
 * could not be read.
 */
export async function readStaleCandidates(
  openFolder: () => OpenVaultIdentity | null,
  revisionPast: RevisionPast,
): Promise<RecheckCandidate[] | null> {
  // A pass acts on the answer, so it is of Git as it is now, not as a screen last saw it.
  const look = lookAtGitAgain();
  for (let attempt = 1; ; attempt += 1) {
    const at = openFolder();
    try {
      if (!at) return null;
      const reply = await staleNotesOfOpenVault(at, look);
      return reply.answer === "stale-notes" ? reply.notes.map(candidateOf) : null;
    } catch (error) {
      if (attempt === MAX_ATTEMPTS || !at || !isOutdatedCode(failureCodeOf(error) ?? "")) return null;
      if (!(await revisionPast(at, NEXT_REVISION_WAIT_MS))) return null;
    }
  }
}

function candidateOf(note: StaleNote): RecheckCandidate {
  return {
    slug: note.slug,
    path: note.path,
    source: note.source,
    comparedFrom: note.comparedFrom,
    docChangedAt: note.changedAt,
    moved: note.moved.map((file) => file.path),
    earlierNames: Object.fromEntries(note.moved.filter((file) => file.earlierNames.length > 0).map((file) => [file.path, file.earlierNames])),
    basis: recheckBasis(note.commit, note.moved),
    row: { document: note.path, source: note.source, path: note.moved[0]?.path ?? note.path, commit: note.moved[0]?.commit ?? null },
  };
}
