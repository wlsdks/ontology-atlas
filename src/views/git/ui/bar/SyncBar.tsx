import type { ReactNode, Ref } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitOperation } from "@/shared/lib/git/tauri-git";
import { Button } from "@/shared/ui";
import { ChromeDivider, ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { ACTIONS_FOLDED } from "@/shared/ui/layout/page-header-bar";
import { LastFetch, useLastFetch, type RemoteAction } from "@/widgets/atlas-git-panel";

import type { BarFact, SyncBar as Reading, WaitReason } from "../../model/sync-bar";
import type { SyncMessage } from "../../model/use-sync-acts";
import { SyncMenu, type SyncMenuItem } from "./SyncMenu";

/** Only what is due wears a box, so the bar says at a look what there is to do. */
const DUE = "border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)]";
const FACT = "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-body leading-body";
/** What gives way first when the window is narrower than 1100: the page beside the rail is then under 1036. */
const ROOMY = "hidden @min-[1036px]/git:inline-flex";
/** What gives way next, there and only while a line on an agent stands beside the branch. */
const BESIDE_AN_AGENT = "@max-[1036px]/git:[main:has([data-agent-here])_&]:hidden";

/** A folded bar shows the mark of a fact, and the page under it says the words. */
const WORDS_FOLDED = "in-[[data-actions-folded]]:sr-only";

/** Each act Git can stop in the middle of, as the messages name it. */
const STOPPED: Readonly<Record<Exclude<GitOperation, "merge">, string>> = {
  rebase: "rebase",
  patches: "patches",
  "cherry-pick": "cherryPick",
  revert: "revert",
  bisect: "bisect",
};

/**
 * The one place to sync, whatever the sidebar has open: what stands between this branch and its remote, and
 * Fetch, Pull and Push. A press that cannot act keeps its focus and says why in the same line.
 */
export function SyncBar({
  reading,
  lastFetchMs,
  neverFetched,
  skipsHook,
  message,
  wordsFor,
  whyItWaits,
  onPress,
  connecting,
  connectRef,
  onConnect,
  newBranch,
  newBranchRef,
  stash,
}: {
  reading: Reading;
  /** `null` when it is not known or no fetch is on record. */
  lastFetchMs: number | null;
  neverFetched: boolean;
  skipsHook: boolean;
  message: SyncMessage | null;
  /** The act whose words stand in the line while it runs. */
  wordsFor: RemoteAction | null;
  whyItWaits: (waits: WaitReason) => string;
  onPress: (kind: RemoteAction, waits: WaitReason | null) => void;
  /** The form that takes a remote's address is open. */
  connecting: boolean;
  /** The press that opens the form, which takes the focus back when it closes. */
  connectRef: Ref<HTMLButtonElement>;
  onConnect: () => void;
  /** `form` stands under the press while it is asked for a name. */
  newBranch: { isOpen: boolean; onPress: () => void; form: ReactNode };
  newBranchRef: Ref<HTMLDivElement>;
  /** `waits` says why there is nothing to do now; `null` where no stash can be made, and then the press is not there. */
  stash: { waits: string | null; onPress: () => void } | null;
}) {
  const t = useTranslations("atlasGit");
  const words =
    wordsFor === "fetch" ? t("remoteBusy") : wordsFor === "pull" ? t("track.pulling") : wordsFor === "push" ? t("track.pushing") : null;
  const told = message?.place === "bar" ? message.text : words;
  const { presses } = reading;
  const fetched = useLastFetch(lastFetchMs);
  const press = (kind: RemoteAction, label: string, hint?: string, beside?: ReactNode) => {
    if (!presses) return null;
    const { waits, calls, count } = presses[kind];
    const spoken = kind === "fetch" ? (fetched?.whole ?? null) : count > 0 ? t(kind === "pull" ? "bar.toPull" : "bar.toPush", { count }) : null;
    return (
      <ChromeSegment
        data-testid={`git-${kind}`}
        tone="secondary"
        emphasis={calls}
        waiting={waits !== null}
        title={[spoken, hint].filter(Boolean).join(". ") || undefined}
        badge={count > 0 ? <span aria-hidden className="tabular-nums">{count}</span> : beside}
        onClick={() => onPress(kind, waits)}
        className={cn("min-w-12 justify-center", calls && DUE)}
      >
        {label}
        {spoken ? <span className="sr-only">, {spoken}</span> : null}
      </ChromeSegment>
    );
  };
  const firstSend = reading.facts.find((fact) => fact.kind === "never-sent");
  // A fact takes no focus, so the press it concerns says it to the keyboard too.
  const pushHint =
    [firstSend && t("sendBranchHint", { branch: firstSend.branch }), skipsHook && t("bar.pushSkipsHook")].filter(Boolean).join(" ") || undefined;
  const toPull = presses?.pull.count ?? 0;
  const toPush = presses?.push.count ?? 0;
  const inMenu = (kind: RemoteAction, label: string, notes: readonly ReactNode[]): SyncMenuItem[] => {
    if (!presses) return [];
    const { waits, calls } = presses[kind];
    return [{ kind, label, press: { calls, isWaiting: waits !== null }, onPress: () => onPress(kind, waits), notes: [...notes, waits !== null && waits !== "running" && whyItWaits(waits)].filter(Boolean) }];
  };
  return (
    <div data-testid="git-bar" className="flex min-w-0 items-center gap-2 text-[color:var(--color-text-secondary)]">
      <p role="status" data-testid="git-bar-told" data-gives-way="" title={told ?? undefined} className={cn("min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]", !told && "sr-only", ACTIONS_FOLDED.gone)}>
        {told}
      </p>
      <ul data-testid="git-bar-facts" className="contents">
        {reading.facts.map((fact) => (
          <li
            key={fact.kind}
            data-fact={fact.kind}
            data-gives-way={fact.kind === "never-sent" ? "" : undefined}
            className={cn(fact.kind === "never-sent" ? "min-w-0 truncate text-body leading-body" : FACT, fact.kind !== "stopped" && ACTIONS_FOLDED.gone)}
          >
            <FactWords fact={fact} />
          </li>
        ))}
        {neverFetched ? (
          <li data-fact="never-fetched" className={cn(FACT, "@max-fold/page:hidden", "text-[color:var(--color-text-tertiary)]")}>{t("bar.noFetch")}</li>
        ) : null}
        {skipsHook ? (
          <li data-fact="skips-hook" className={cn(FACT, BESIDE_AN_AGENT, "@max-fold/page:hidden", "text-[color:var(--color-text-tertiary)]")}>
            <Tooltip side="bottom" content={t("bar.pushSkipsHook")}>
              <span>{t("bar.pushSkipsHookShort")}</span>
            </Tooltip>
          </li>
        ) : null}
      </ul>
      <div ref={newBranchRef} className="relative flex shrink-0 items-center gap-2">
        <div role="group" aria-label={t(stash === null ? "act.newBranch" : "act.branchAndStash")} data-testid="git-branch-acts" className={cn(stash === null ? ROOMY : "inline-flex", "shrink-0 items-center gap-1", ACTIONS_FOLDED.gone)}>
          <ChromeSegment data-testid="git-new-branch" tone="secondary" active={newBranch.isOpen} aria-expanded={newBranch.isOpen} onClick={newBranch.onPress} className={ROOMY}>{t("act.newBranch")}</ChromeSegment>
          {stash === null ? null : <ChromeSegment data-testid="git-stash-press" tone="secondary" waiting={stash.waits !== null} title={stash.waits ?? undefined} onClick={stash.onPress}>{t("act.stash")}</ChromeSegment>}
        </div>
        {newBranch.form}
        <SyncMenu
          className={ACTIONS_FOLDED.only}
          toPull={toPull}
          toPush={toPush}
          words={words}
          items={[
            { kind: "newBranch", label: t("act.newBranch"), press: { calls: false, isWaiting: false }, notes: [], onPress: newBranch.onPress },
            ...(stash === null ? [] : [{ kind: "stash" as const, label: t("act.stash"), press: { calls: false, isWaiting: stash.waits !== null }, notes: stash.waits === null ? [] : [stash.waits], onPress: stash.onPress }]),
            ...inMenu("fetch", t("remoteFetch"), [lastFetchMs !== null ? <LastFetch key="last-fetch" atMs={lastFetchMs} /> : neverFetched && t("bar.noFetch")]),
            ...inMenu("pull", t("track.pullLabel"), [toPull > 0 && t("bar.toPull", { count: toPull })]),
            ...inMenu("push", t("remotePush"), [toPush > 0 && t("bar.toPush", { count: toPush }), pushHint]),
          ]}
        />
      </div>
      {presses ? (
          <div role="group" aria-label={t("track.remoteBare")} data-testid="git-sync" className={cn("inline-flex shrink-0 items-center gap-1", ACTIONS_FOLDED.gone)}>
            <ChromeDivider className={cn("mr-2 ml-0", stash === null && ROOMY)} />
            {press("fetch", t("remoteFetch"), undefined, fetched && <span aria-hidden data-fact="last-fetch" className={cn(ROOMY, "text-label text-[color:var(--color-text-tertiary)] tabular-nums")}>{fetched.age}</span>)}
            {press("pull", t("track.pullLabel"))}
            {press("push", t("remotePush"), pushHint)}
          </div>
      ) : (
        <Button ref={connectRef} variant="outline" size="sm" data-testid="git-connect" aria-expanded={connecting} aria-controls="git-connect-remote" onClick={onConnect}>
          {t("remoteToggle")}
        </Button>
      )}
    </div>
  );
}

function FactWords({ fact }: { fact: BarFact }): ReactNode {
  const t = useTranslations("atlasGit");
  switch (fact.kind) {
    case "stopped":
      return (
        <>
          <TriangleAlert size={ICON_SIZE.md} aria-hidden className="text-[color:var(--color-status-warning)]" />
          <span className={cn("text-[color:var(--color-text-primary)]", WORDS_FOLDED)}>
            {fact.operation === "merge" ? t("merge.title") : t("stopped.title", { operation: t(`stopped.operation.${STOPPED[fact.operation]}`) })}
          </span>
        </>
      );
    case "never-sent":
      return t("neverSent");
    case "no-upstream":
      return t("upstreamUnknown");
    case "no-remote":
      return t("bar.noRemote");
  }
}
