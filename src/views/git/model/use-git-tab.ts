import { useCallback, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";

import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { gitSearch, type GitSearch } from "@/shared/lib/navigation/screen-searches";
import { useReplaceSearch } from "@/shared/lib/navigation/use-replace-search";
import { useScreenSearch } from "@/shared/lib/navigation/use-screen-search";
import type { NameCommit } from "@/widgets/git-repository";

export type GitTab = "repository" | "ontology";

/**
 * The tab on show. The address names it (`?tab=ontology`, nothing for Repository); a plain arrival,
 * as the rail makes, opens the tab this folder was left on and writes it into the address.
 */
export function useGitTab(search: GitSearch, vaultPath: string | null): {
  tab: GitTab;
  selectTab: (tab: GitTab) => void;
  /** The document an arrival asks for, until `dropDocument` takes it out of the address. */
  document: string | undefined;
  dropDocument: () => void;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
} {
  const current = useScreenSearch(search, gitSearch);
  const [left, remember] = useArrivalMemory<GitTab>(vaultPath && `${vaultPath}:git-tab`, "repository");
  const replaceSearch = useReplaceSearch<GitSearch>();
  const { document } = current;
  const named: GitTab | undefined = current.tab ?? (document ? "repository" : undefined);
  const tab: GitTab = named ?? left;
  // Only an address that names a tab is remembered: right after a press it still names the old one.
  useEffect(() => {
    if (named) remember(named);
  }, [named, remember]);
  useEffect(() => {
    if (named === undefined && left === "ontology") replaceSearch((previous) => ({ ...previous, tab: left }));
  }, [named, left, replaceSearch]);

  const selectTab = useCallback(
    (next: GitTab) => {
      remember(next);
      replaceSearch((previous) => ({ ...previous, tab: next === "ontology" ? next : undefined }));
    },
    [remember, replaceSearch],
  );
  const dropDocument = useCallback(() => replaceSearch((previous) => ({ ...previous, document: undefined })), [replaceSearch]);
  const navigate = useNavigate({ from: "/$locale/git" });
  const nameCommit = useCallback<NameCommit>(
    (hash, { replace }) => {
      const commit = hash ?? undefined;
      if (replace) return replaceSearch((previous) => ({ ...previous, commit }));
      return navigate({ to: "/$locale/git/", search: (previous) => ({ ...previous, commit }), hash: true, resetScroll: false });
    },
    [navigate, replaceSearch],
  );
  return { tab, selectTab, document, dropDocument, commit: current.commit ?? null, nameCommit };
}
