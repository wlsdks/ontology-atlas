import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";

import { checkedOutCommits, hasLeftTree, newestInTree } from "../lib/tree/checked-out";
import type { TreeRead } from "../lib/tree/rows";
import { canTakeBack } from "../model/take-back";
import { NONE_MEANWHILE, useOpenedCommit, type NameCommit } from "../model/use-opened-commit";
import type { ForkRead } from "../model/use-fork";
import { hasLeft, usePastCommits, type CommitsOf } from "../model/use-past-commits";
import type { ListHandle } from "./files/use-file-rows";
import { ListNotice } from "./files/ListNotice";
import { CommitList } from "./history/CommitList";
import { CommitSearch, FoldedSearch } from "./history/CommitSearch";
import type { SearchReturn } from "./history/use-return";
import { HeadLine } from "./HeadLine";
import { useIsSideFolded } from "./PlacesOver";
import { CommitPane } from "./pane/CommitPane";
import { readingPlace } from "./pane/reading-place";
import { LIST_ALONE, LIST_AND_PAGE, LIST_END } from "./section-class";
import { BranchTree } from "./tree/BranchTree";
import { useWidth } from "./use-width";

/** Ends before the press that opens the search. */
const BEFORE_SEARCH = "pr-10";
/** Git answers where a branch left the default one in a few milliseconds; a slow answer keeps no commit from the screen. */
const FORK_WAITED_FOR_MS = 300;

/** The commits of what is checked out, or of a branch, tag or worktree beside it, and the one that is open. */
export function CommitsView({ vaultPath, of, tree, agents, fork, isBranch, status, upstream, ownName, uncommitted, acts, landing, said, head, result, commit: named, nameCommit, onCommitGone, listSeat }: {
  vaultPath: string;
  of: CommitsOf;
  /** The branches beside what is checked out, which stand here while nothing is searched for; `null` where the plain list does. */
  tree: { read: TreeRead | null; isRefused: boolean; again: () => void } | null;
  /** For the tree: the agents seen on each branch, by its name. */
  agents: ComponentProps<typeof BranchTree>["agents"];
  /** Where they left the default branch; the list waits a moment for it, so that no line of it moves later. */
  fork: { read: ForkRead | null; isAnswered: boolean };
  /** A branch holds them. On no branch, as in a bisect, a commit missing here may well stand on the one left behind. */
  isBranch: boolean;
  status: GitStatusResult;
  /** Where the branch it follows stood at the last fetch. */
  upstream: { name: string; hash: string } | null;
  /** The name this repository commits with. */
  ownName: string | null;
  /** Changed files, for a repository without a commit. */
  uncommitted: number;
  /** What a person did since they arrived: each reads the commits again. */
  acts: number;
  /** For the tree: the commit a merge just brought, and what the heading of the checked-out branch says of it. */
  landing: ComponentProps<typeof BranchTree>["landing"];
  said: ComponentProps<typeof BranchTree>["said"];
  /** What these are the commits of, over them. */
  head: ReactNode;
  /** What the last act came to, when it is said over the list. */
  result: object | null;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  /** The commit the address named is not in this repository. */
  onCommitGone: (hash: string) => void;
  listSeat: HTMLElement | null;
}) {
  const t = useTranslations("atlasGit");
  const isOfBranch = of.id !== null && isBranch;
  const [search, setSearch] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [returnTo, setReturnTo] = useState<SearchReturn | null>(null);
  const [opened, setOpened] = useOpenedCommit(vaultPath, of.id, named, nameCommit, (hash) => {
    if (hash !== null && search.trim() === "") setReturnTo({ hash, merge: null, scrollTop: scrollRef.current?.scrollTop ?? 0, align: "auto" });
  });
  /** The tree cannot be read, so the plain list stands in. */
  const isPlain = tree === null || (tree.isRefused && tree.read === null);
  const past = usePastCommits(vaultPath, of, search, acts, isPlain, (before, now) => {
    if (opened && isBranch && hasLeft(opened.hash, before, now)) setOpened(null, { replace: true });
  });
  const drawnTree = tree?.read?.tree ?? null;
  const treeBefore = useRef(drawnTree);
  const onTreeRead = useEffectEvent(() => {
    const before = treeBefore.current;
    treeBefore.current = drawnTree;
    if (before && drawnTree && opened && isBranch && hasLeftTree(opened.hash, before, drawnTree)) setOpened(null, { replace: true });
  });
  useEffect(() => onTreeRead(), [drawnTree]);
  const openCommit = useCallback(
    (hash: string) => {
      readingPlace(vaultPath, hash).forget();
      setOpened({ hash, changedMeanwhile: NONE_MEANWHILE });
    },
    [vaultPath, setOpened],
  );
  /** Until the person opens one, the commits have the whole page. */
  const commitShown = opened?.hash ?? null;
  /** While a search is typed and not answered, what stood before it stays. */
  const isTreeShown = !isPlain && (search.trim() === "" || (past.shown?.query ?? null) === null);

  const keptScroll = useKeptScroll(`${vaultPath}:git-commits-list${of.id === null ? "" : `:${of.id}`}`, scrollRef);
  const room = useWidth(scrollRef);
  const commitListRef = useRef<Pick<ListHandle, "focus"> | null>(null);

  const list = useFoldedList(commitShown !== null, "[data-row-index]", { result });
  const listId = useId();
  const { showList, showContent } = list;
  const away = list.isShown ? null : FOLDED_AWAY;
  /** Where the history stood when a search began, and the commit then open. */
  const beforeSearch = useRef({ scrollTop: 0, opened: commitShown });
  const onSearch = (text: string) => {
    showList();
    const [wasOn, isOn] = [search.trim() !== "", text.trim() !== ""];
    if (!wasOn && isOn) {
      beforeSearch.current = { scrollTop: scrollRef.current?.scrollTop ?? 0, opened: commitShown };
      setReturnTo(null);
      scrollRef.current?.scrollTo({ top: 0 });
    } else if (wasOn && !isOn) {
      const hash = commitShown === beforeSearch.current.opened ? null : commitShown;
      const merge = past.shown?.commits.find((commit) => commit.hash === hash)?.broughtBy?.hash ?? null;
      setReturnTo({ hash, merge, scrollTop: beforeSearch.current.scrollTop, align: "center" });
    }
    setSearch(text);
  };
  const closeCommit = () => {
    if (commitShown === null) return;
    flushSync(() => setOpened(null));
    commitListRef.current?.focus(commitShown);
  };
  // From anywhere on the page: after a return the keyboard stands on neither the list nor the commit.
  useScreenEscape(commitShown !== null, closeCommit);
  const onOpenFirst = () =>
    past.whenFound((found) => {
      const first = found.commits[0];
      if (!first) return;
      openCommit(first.hash);
      showContent();
    });
  const isSideFolded = useIsSideFolded();
  const [isSearchOpen, setSearchOpen] = useState(false);
  const isSearching = isSearchOpen || search !== "";
  const searching = {
    search,
    hint: t(isOfBranch ? "history.findInBranch" : "history.find"),
    onSearch,
    onOpenFirst,
    onEnterList: () => {
      const first = isTreeShown ? drawnTree && newestInTree(drawnTree) : past.shown?.commits[0]?.hash;
      if (first) commitListRef.current?.focus(first);
    },
  };
  const isForkLate = useDelayedVisible(!fork.isAnswered, FORK_WAITED_FOR_MS);
  const [isListed, setListed] = useState(false);
  if (!isListed && !isTreeShown && past.shown !== null && (fork.isAnswered || isForkLate)) setListed(true);
  const forkAt = fork.read?.fork ?? null;
  const isReading = useDelayedVisible(isTreeShown ? drawnTree === null : past.shown === null && !past.failed);
  const count = isTreeShown ? null : past.shown ? (past.shown.more ? `${past.shown.commits.length}+` : past.shown.commits.length) : null;

  return (
    <section data-testid="git-repository" data-folder={vaultPath} className={LIST_AND_PAGE}>
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="commits" count={count} />, listSeat) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        data-git-list=""
        className={cn("@container/list", gitListColumn(isSideFolded), commitShown === null && LIST_ALONE, list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-[calc(var(--git-edge)-var(--area-gap))]" : "@max-fold/page:mb-0 @max-fold/page:px-0")}
      >
        {isSideFolded ? (
          <div data-searching={isSearching ? "" : undefined} className={cn("relative shrink-0", away)}>
            {head ?? <HeadLine kind="history" className={BEFORE_SEARCH} />}
            {of.head === null ? null : <FoldedSearch {...searching} isOpen={isSearching} onOpen={setSearchOpen} />}
          </div>
        ) : (
          <>
            {head === null ? null : <div className="shrink-0">{head}</div>}
            <div className={cn("flex shrink-0", head === null ? "h-(--page-toolbar-height) items-center" : "h-10 items-start", LIST_END)}>
              {of.head === null ? null : <CommitSearch {...searching} className="w-full" />}
            </div>
          </>
        )}
        <div
          ref={keptScroll}
          data-testid="git-column"
          className={cn("relative -ml-(--git-row-out) min-h-0 flex-1 @max-fold/page:-mr-3.5 @max-fold/page:pr-3.5 overflow-y-auto overscroll-contain pl-(--git-row-out) [scrollbar-width:none]", away)}
        >
          <div className={LIST_END}>
            {isReading ? <ListNotice live>{t("loading")}</ListNotice> : null}
            {isTreeShown && tree?.isRefused ? <ListNotice live onAgain={tree.again}>{t("stale.commits")}</ListNotice> : null}
            {past.failed ? <ListNotice live onAgain={past.retry}>{t("stale.commits")}</ListNotice> : null}
            {!isTreeShown && past.shown && past.shown.commits.length === 0 ? (
              <p role="status" className="pt-3 pr-3 text-body text-[color:var(--color-text-secondary)]">
                {past.shown.query !== null ? t("history.noMatch", { query: past.shown.query }) : t("history.noCommits", { count: uncommitted })}
              </p>
            ) : null}
          </div>
          <div data-closes-up="" className={cn("pb-4", isSideFolded ? "pt-2" : "pt-1")}>
            {isTreeShown && tree?.read ? (
              <BranchTree
                ref={commitListRef}
                vaultPath={vaultPath}
                read={tree.read}
                agents={agents}
                upstream={upstream}
                ownName={ownName}
                opened={commitShown}
                room={room}
                scrollRef={scrollRef}
                returnTo={returnTo}
                landing={landing}
                said={said}
                onReturned={() => setReturnTo(null)}
                onOpen={openCommit}
              />
            ) : null}
            {!isTreeShown && isListed && past.shown && past.shown.commits.length > 0 ? (
              <CommitList
                ref={commitListRef}
                vaultPath={vaultPath}
                fork={forkAt?.hash ? { hash: forkAt.hash, against: forkAt.against } : null}
                upstream={upstream}
                past={past.shown}
                ownName={ownName}
                opened={commitShown}
                room={room}
                scrollRef={scrollRef}
                returnTo={returnTo}
                onReturned={() => setReturnTo(null)}
                onOpen={openCommit}
                onNearEnd={past.readMore}
              />
            ) : null}
          </div>
        </div>
      </div>
      {commitShown === null ? null : (
        <div className={cn("git-fade-in flex min-w-0 flex-1 @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY)}>
          <CommitPane
            vaultPath={vaultPath}
            hash={commitShown}
            changedMeanwhile={opened?.changedMeanwhile ?? NONE_MEANWHILE}
            takesBack={of.id === null && canTakeBack(opened?.hash ?? null, status, isPlain ? (past.plain?.commits ?? []) : drawnTree === null ? [] : checkedOutCommits(drawnTree))}
            onOpen={openCommit}
            onEscape={closeCommit}
            onClose={closeCommit}
            onGone={() => {
              setOpened(null, { replace: true });
              onCommitGone(commitShown);
            }}
          />
        </div>
      )}
    </section>
  );
}
