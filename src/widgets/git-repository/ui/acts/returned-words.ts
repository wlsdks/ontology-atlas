import { useTranslations } from "use-intl";

import type { Returned } from "../../model/branch-acts";
import { useNamedFiles } from "../../model/use-refusal-words";

/** What stands beside the files being back, one fact to a line. No list of rewritten files proves that the others are as they were, so nothing is said without one. */
export function useReturnedWords(): (returned: Returned) => string[] {
  const t = useTranslations("atlasGit.act");
  const named = useNamedFiles();
  return ({ kept, rewritten }) => [...(kept === null ? [] : [t(`kept.${kept}`)]), ...(rewritten === null || rewritten.length === 0 ? [] : [t("rewritten", { files: named(rewritten) })])];
}
