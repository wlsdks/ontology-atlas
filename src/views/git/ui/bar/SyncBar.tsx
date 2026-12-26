import type { ReactNode, Ref } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitOperation } from "@/shared/lib/git/tauri-git";
import { Button } from "@/shared/ui";
import { ChromeGroup, ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { ACTIONS_FOLDED } from "@/shared/ui/layout/page-header-bar";
import { LastFetch, type RemoteAction } from "@/widgets/atlas-git-panel";

import type { BarFact, SyncBar as Reading, WaitReason } from "../../model/sync-bar";
import type { SyncMessage } from "../../model/use-sync-acts";
import { SyncMenu, type SyncMenuItem } from "./SyncMenu";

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
 * The one place to sync, the same on both tabs: what stands between this branch and its remote, and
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
}) {
  const t = useTranslations("atlasGit");
  const words =
    wordsFor === "fetch" ? t("remoteBusy") : wordsFor === "pull" ? t("track.pulling") : wordsFor === "push" ? t("track.pushing") : null;
  const told = message?.place === "bar" ? message.text : words;
  const { presses } = reading;
  const press = (kind: RemoteAction, label: string, hint?: string) => {
    if (!presses) return null;
    const { waits, calls } = presses[kind];
    return (
      <ChromeSegment
        data-testid={`git-${kind}`}
        tone="secondary"
        emphasis={calls}
        waiting={waits !== null}
        title={hint}
        onClick={() => onPress(kind, waits)}
        className="min-w-12 justify-center"
      >
        {label}
      </ChromeSegment>
    );
  };
  const firstSend = reading.facts.find((fact) => fact.kind === "never-sent");
  // A fact takes no focus, so the press it concerns says it to the keyboard too.
  const pushHint =
    [firstSend && t("sendBranchHint", { branch: firstSend.branch }), skipsHook && t("bar.pushSkipsHook")].filter(Boolean).join(" ") || undefined;
  const count = (kind: "to-pull" | "to-push") => reading.facts.reduce((sum, fact) => sum + (fact.kind === kind ? fact.count : 0), 0);
  const toPull = count("to-pull");
  const toPush = count("to-push");
  const inMenu = (kind: RemoteAction, label: string, notes: readonly ReactNode[]): SyncMenuItem[] => {
    if (!presses) return [];
    const { waits } = presses[kind];
    return [{ kind, label, press: presses[kind], notes: [...notes, waits !== null && waits !== "running" && whyItWaits(waits)].filter(Boolean) }];
  };
  return (
    <div data-testid="git-bar" className="flex min-w-0 items-center gap-4 text-[color:var(--color-text-secondary)]">
      <p role="status" data-testid="git-bar-told" data-gives-way="" title={told ?? undefined} className={cn("min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]", !told && "sr-only", ACTIONS_FOLDED.gone)}>
        {told}
      </p>
      <ul data-testid="git-bar-facts" className="contents">
        {reading.facts.map((fact) => (
          <li
            key={fact.kind}
            data-fact={fact.kind}
            data-gives-way={fact.kind === "never-sent" ? "" : undefined}
            className={cn(fact.kind === "never-sent" ? "min-w-0 truncate text-body leading-body" : FACT, told && fact.kind === "clean" && ROOMY, fact.kind !== "stopped" && fact.kind !== "clean" && ACTIONS_FOLDED.gone)}
          >
            <FactWords fact={fact} />
          </li>
        ))}
        {lastFetchMs !== null ? (
          <li data-fact="last-fetch" className={cn(FACT, ROOMY, "text-[color:var(--color-text-tertiary)]")}><LastFetch atMs={lastFetchMs} /></li>
        ) : neverFetched ? (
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
      {presses ? (
        <>
          <ChromeGroup aria-label={t("track.remoteBare")} data-testid="git-sync" className={cn(ACTIONS_FOLDED.gone, "bg-[color:var(--color-overlay-1)] shadow-none")}>
            {press("fetch", t("remoteFetch"))}
            {press("pull", t("track.pullLabel"))}
            {press("push", t("remotePush"), pushHint)}
          </ChromeGroup>
          <SyncMenu
            className={ACTIONS_FOLDED.only}
            toPull={toPull}
            toPush={toPush}
            words={words}
            onPress={onPress}
            items={[
              ...inMenu("fetch", t("remoteFetch"), [lastFetchMs !== null ? <LastFetch key="last-fetch" atMs={lastFetchMs} /> : neverFetched && t("bar.noFetch")]),
              ...inMenu("pull", t("track.pullLabel"), [toPull > 0 && t("bar.toPull", { count: toPull })]),
              ...inMenu("push", t("remotePush"), [toPush > 0 && t("bar.toPush", { count: toPush }), pushHint]),
            ]}
          />
        </>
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
    case "clean":
      return (
        <>
          <Check size={ICON_SIZE.md} aria-hidden className="text-[color:var(--color-status-success)]" />
          <span className={WORDS_FOLDED}>{t("calm.clean")}</span>
        </>
      );
    case "to-pull":
      return t("bar.toPull", { count: fact.count });
    case "to-push":
      return t("bar.toPush", { count: fact.count });
    case "never-sent":
      return t("neverSent");
    case "no-upstream":
      return t("upstreamUnknown");
    case "no-remote":
      return t("bar.noRemote");
  }
}
