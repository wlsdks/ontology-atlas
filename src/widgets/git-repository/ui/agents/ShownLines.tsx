import { useMemo } from "react";
import { useTranslations } from "use-intl";

import type { Shows } from "@/shared/contract/agent-changes";
import { ChangedLines } from "@/shared/ui/changed-lines/changed-lines";

import { drawnLines } from "../../lib/agents/drawn-lines";
import { useAgentsWords } from "./use-agents-words";

/** Guessed for the height of what is not drawn yet. */
const COLUMNS = 80;

/** The changed lines of one file, or why there are none. */
export function ShownLines({ path, shows }: { path: string; shows: Shows | null }) {
  const t = useTranslations("atlasGit");
  const words = useAgentsWords();
  const lines = useMemo(() => (shows === null ? null : drawnLines(shows)), [shows]);
  const labels = useMemo(() => ({ added: t("docReaderAddedLine"), removed: t("docReaderRemovedLine") }), [t]);
  if (lines === null) return <p className="py-2 text-body text-[color:var(--color-text-secondary)]">{shows === null ? words.t("noLines") : words.withoutLines(shows)}</p>;
  return (
    <div className="py-1.5">
      <ChangedLines lines={lines} path={path} columns={COLUMNS} labels={labels} />
    </div>
  );
}
