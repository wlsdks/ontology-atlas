import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";

/** Why a copy into `sources/` failed, as a key of `library.drop.failureReasons`; the rest read as `other`. */
export type CopyFailureWord =
  | "sourceChanged" | "copyChanged" | "sourceMissing" | "sourceUnreadable" | "notOffered" | "secretName" | "destination"
  | "permission" | "diskFull" | "nameLimit" | "unusableName" | "busy" | "other";

const FAILURE_WORDS: Record<string, CopyFailureWord> = {
  "source-changed-since-offered": "sourceChanged",
  "copy-changed-here": "copyChanged",
  "source-missing": "sourceMissing",
  "source-unreadable": "sourceUnreadable",
  "source-not-offered": "notOffered",
  "source-secret-name": "secretName",
  "import-destination-not-a-folder": "destination",
  "import-destination-unwritable": "destination",
  "permission-denied": "permission",
  "disk-full": "diskFull",
  "file-name-conflict-limit": "nameLimit",
  "unusable-file-name": "unusableName",
  "import-already-running": "busy",
};

/** The word for a reason code or a whole rejection, so no code or system text reaches a sentence. */
export function copyFailureWord(failure: unknown): CopyFailureWord {
  const code = parseNativeError(failure).code ?? failureCodeOf(failure);
  return (code !== null && FAILURE_WORDS[code]) || "other";
}
