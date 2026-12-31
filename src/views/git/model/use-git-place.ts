import { useCallback, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";

import type { ListedRefs } from "@/shared/contract/git-history";
import { useIsStepOfAnother } from "@/features/vault-switch";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { gitSearch, type GitSearch } from "@/shared/lib/navigation/screen-searches";
import { useReplaceSearch } from "@/shared/lib/navigation/use-replace-search";
import { useScreenSearch } from "@/shared/lib/navigation/use-screen-search";
import { CHANGES, keepOpenedCommit, lookedAt, placeId, placeOfId, type GitPlace, type NameCommit, type OpenedCommit } from "@/widgets/git-repository";

const NOTHING_NAMED: GitSearch = {};

/** A place as the address names it. */
function fieldsOf(place: GitPlace): Pick<GitSearch, "tab" | "at"> {
  if (place.kind === "changes" || place.kind === "history" || place.kind === "agents" || place.kind === "github" || place.kind === "ontology") return { tab: place.kind, at: undefined };
  return { tab: undefined, at: placeId(place) };
}

/** An address from before the sidebar names a document or a commit alone. */
const namedIn = ({ at, tab, document, commit }: GitSearch): string | null => at ?? tab ?? (document ? "changes" : commit ? "history" : null);

/**
 * What of Git's sidebar is open. The address names it; a plain arrival, as the rail makes, opens what this
 * folder was left on, else the uncommitted files, or the history where there is none. That first choice is
 * written into the address and not remembered: until the person goes anywhere, the next arrival chooses again.
 */
export function useGitPlace(search: GitSearch, vaultPath: string | null, { changedFiles, refs, hasOntology, standsAnyway }: {
  /** Uncommitted files; `null` before they are counted. */
  changedFiles: number | null;
  /** What the repository names, as read since the person arrived; `null` before that. */
  refs: ListedRefs | null;
  hasOntology: boolean;
  /** Places that stand though `refs` does not name them: what an act just made, and a deleted stash that can come back. */
  standsAnyway: (id: string) => boolean;
}): {
  place: GitPlace;
  /** Opens another one: a step Back returns from. */
  goTo: (place: GitPlace) => void;
  /** The document an arrival asks for, until `dropDocument` takes it out of the address. */
  document: string | undefined;
  dropDocument: () => void;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  openInHistory: (opened: OpenedCommit) => void;
} {
  const read = useScreenSearch(search, gitSearch);
  /** For the moment until the project of a step Back is open, its address says nothing about this one. */
  const isOfAnother = useIsStepOfAnother(vaultPath);
  const current: GitSearch = isOfAnother ? NOTHING_NAMED : read;
  const [left, remember] = useArrivalMemory<string | null>(vaultPath && `${vaultPath}:git-place`, null);
  const replaceSearch = useReplaceSearch<GitSearch>();
  const navigate = useNavigate({ from: "/$locale/git" });

  const isThere = (id: string): boolean => {
    const place = placeOfId(id);
    if (place === null || (place.kind === "ontology" && !hasOntology)) return false;
    return refs === null || standsAnyway(id) || !gitSearch({ at: id }).at || lookedAt(refs, place) !== null;
  };
  const named = namedIn(current);
  const kept = left !== null && isThere(left) ? left : null;
  const id = named !== null && isThere(named) ? named : (kept ?? (changedFiles === 0 ? "history" : "changes"));
  const place = useMemo(() => placeOfId(id) ?? CHANGES, [id]);

  /** What the page chose by itself for this arrival. */
  const chosen = useRef<string | null>(null);
  /** The commit the list has just named, which the address does not hold yet when the place is written after it. */
  const justNamed = useRef<string | null | undefined>(undefined);
  // The documents of a folder may still be on their way, so an address that asks for them is left as it is.
  const isAnswered = isOfAnother || named === "ontology" || named === id;
  const isKnown = kept !== null || changedFiles !== null;
  useEffect(() => {
    const commit = justNamed.current;
    justNamed.current = undefined;
    if (isAnswered || !isKnown) return;
    chosen.current = kept === null ? id : null;
    void replaceSearch((previous) => ({ ...previous, ...fieldsOf(place), commit: commit === undefined ? (named === null ? previous.commit : undefined) : (commit ?? undefined) }));
  }, [isAnswered, isKnown, kept, id, place, named, replaceSearch]);
  useEffect(() => {
    if (named === null || named !== id || named === chosen.current) return;
    chosen.current = null;
    remember(named);
  }, [named, id, remember]);

  const goTo = useCallback(
    (next: GitPlace) => {
      const nextId = placeId(next);
      chosen.current = null;
      remember(nextId);
      if (nextId === id) return;
      void navigate({ to: "/$locale/git/", search: (previous) => ({ ...previous, ...fieldsOf(next), document: undefined, commit: undefined }), hash: true, resetScroll: false });
    },
    [id, navigate, remember],
  );
  const dropDocument = useCallback(() => void replaceSearch((previous) => ({ ...previous, ...fieldsOf(CHANGES), document: undefined })), [replaceSearch]);
  const nameCommit = useCallback<NameCommit>(
    (hash, { replace }) => {
      const named = { ...fieldsOf(place), commit: hash ?? undefined };
      justNamed.current = hash;
      if (replace) return replaceSearch((previous) => ({ ...previous, ...named }));
      chosen.current = null;
      remember(placeId(place));
      return navigate({ to: "/$locale/git/", search: (previous) => ({ ...previous, ...named }), hash: true, resetScroll: false });
    },
    [place, navigate, replaceSearch, remember],
  );
  const openInHistory = useCallback(
    (opened: OpenedCommit) => {
      if (vaultPath) keepOpenedCommit(vaultPath, opened);
      chosen.current = null;
      remember("history");
      void navigate({ to: "/$locale/git/", search: (previous) => ({ ...previous, tab: "history", at: undefined, commit: opened.hash }), hash: true, resetScroll: false });
    },
    [vaultPath, navigate, remember],
  );
  return { place, goTo, document: current.document, dropDocument, commit: current.commit ?? null, nameCommit, openInHistory };
}
