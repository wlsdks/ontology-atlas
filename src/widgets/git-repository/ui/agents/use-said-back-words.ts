import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";

import type { ChangedByRequest } from "@/shared/contract/agent-changes";
import type { SaidBack } from "../../model/agents/use-take-back";
import { useAgentsWords } from "./use-agents-words";

/** How an answered undo is worded, here and beside the task whose agent it was. */
export function useSaidBackWords(requests?: readonly ChangedByRequest[]) {
  const { t, alsoWritten } = useAgentsWords(requests);
  const failureOf = useFailureLookup();
  return {
    title: ({ files, bringsBack }: Pick<SaidBack, "files" | "bringsBack">) => (files === 0 ? t("said.nothing") : t(bringsBack ? "said.broughtBack" : "said.takenBack", { count: files })),
    bringBack: t("bringBack"),
    alsoWritten,
    /** What was not done, or may not have been. */
    lacks: ({ isUnknown, isHere, elsewhere, moved, failures }: SaidBack): string[] => {
      const folders = elsewhere.join(", ");
      return [
        ...(isUnknown ? [isHere || folders === "" ? t("said.unknown") : t("said.unknownThere", { folders })] : []),
        ...(moved.length > 0 ? [t("said.moved", { count: moved.length, names: moved.slice(0, 3).join(", ") })] : []),
        ...new Set(failures.map(({ code }) => failureOf(code) ?? t("ask.refusedBody"))),
      ];
    },
    /** A commit made now would hold these as they were before. */
    staged: ({ stagedApart }: SaidBack): string[] => (stagedApart.length > 0 ? [t("said.stagedApart", { count: stagedApart.length, names: stagedApart.slice(0, 3).join(", ") })] : []),
  };
}
