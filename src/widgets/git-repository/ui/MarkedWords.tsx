import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

/** Values, not letters of the message: `<` starts a tag there. */
const MARKS = { start: "<<<<<<<", middle: "=======", end: ">>>>>>>" };

/** A sentence about the marks of a conflict, with the marks as they stand in the file. */
export function MarkedWords({ says }: { says: "merge.howToResolve" | "files.conflictNoAct" }) {
  const t = useTranslations("atlasGit");
  return t.rich(says, { ...MARKS, code: (mark: ReactNode) => <span className="font-mono whitespace-nowrap">{mark}</span> });
}
