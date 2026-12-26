import { useMemo } from "react";

import { useConversationChanges } from "@/features/agent-undo";
import type { WikiVerdictLike } from "@/features/library";

import { pagesToLookAt, type PageToLookAt, type WrittenPages } from "./written-pages";

const NONE: readonly PageToLookAt[] = [];

/** What the last request wrote that needs a look, read again as pages are mended and writes are taken back. */
export function usePagesToLookAt(rootPath: string | null, written: WrittenPages | null, verdicts: ReadonlyMap<string, WikiVerdictLike>, knownPages: ReadonlyMap<string, unknown>): readonly PageToLookAt[] {
  const { changes } = useConversationChanges(rootPath, written?.conversation ?? null);
  return useMemo(() => (written === null ? NONE : pagesToLookAt({ written, changes, verdicts, knownPages })), [changes, knownPages, verdicts, written]);
}
