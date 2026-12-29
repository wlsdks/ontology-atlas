import type { ReactNode, Ref } from "react";
import { Archive, ArrowDownToLine, ArrowUpFromLine, Cloud, GitBranchPlus, RefreshCw, type LucideIcon } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { TooltipProvider } from "@/shared/ui/hints/tooltip";
import { GIT_EDGE, GIT_PAGE_GROUND } from "@/shared/ui/tokens/git-frame";
import { useLastFetch, type RemoteAction } from "@/widgets/atlas-git-panel";

import type { SyncBar as Reading, WaitReason } from "../../model/sync-bar";
import type { SyncMessage } from "../../model/use-sync-acts";
import { BarPress } from "./BarPress";

const ICON: Readonly<Record<RemoteAction, LucideIcon>> = { fetch: RefreshCw, pull: ArrowDownToLine, push: ArrowUpFromLine };
/** Each keeps its width whatever stands in it, so no press moves another. */
const WIDTH: Readonly<Record<RemoteAction, string>> = { fetch: "w-21", pull: "w-14", push: "w-15" };
const COUNT = "font-[var(--font-weight-strong)]";
const QUIET = "text-[color:var(--color-text-tertiary)]";

/**
 * What the checked-out branch and its files need next, over the lists on every place of the page: Fetch, Pull and
 * Push, then a new branch and a stash, always in this order. One at most wears a box, the one that is due. A press
 * that cannot act keeps its focus and says why in the same line.
 */
export function SyncBar({ band, reading, upstream, lastFetchMs, neverFetched, skipsHook, message, running, wordsFor, whyItWaits, onPress, connecting, connectRef, onConnect, newBranch, newBranchRef, stash, end }: {
  /** Where the person stands, while no sidebar beside the bar says it. */
  band: ReactNode;
  reading: Reading;
  /** The branch it follows. */
  upstream: string | null;
  /** `null` when it is not known or no fetch is on record. */
  lastFetchMs: number | null;
  neverFetched: boolean;
  skipsHook: boolean;
  message: SyncMessage | null;
  running: RemoteAction | null;
  /** The act whose words a screen reader hears while it runs. */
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
  /** `waits` says why there is nothing to do now. */
  stash: { waits: string | null; onPress: () => void };
  /** At the right end, after what the bar answers. */
  end: ReactNode;
}) {
  const t = useTranslations("atlasGit");
  const words = wordsFor === "fetch" ? t("remoteBusy") : wordsFor === "pull" ? t("track.pulling") : wordsFor === "push" ? t("track.pushing") : null;
  const { presses } = reading;
  const fetched = useLastFetch(lastFetchMs);
  const firstSend = reading.facts.find((fact) => fact.kind === "never-sent");
  const hints: Readonly<Record<RemoteAction, string>> = {
    fetch: t("bar.hint.fetch"),
    pull: t("bar.hint.pull", { upstream: upstream ?? t("track.remoteBare") }),
    push: [firstSend ? t("sendBranchHint", { branch: firstSend.branch }) : t("bar.hint.push", { upstream: upstream ?? t("track.remoteBare") }), skipsHook && t("bar.pushSkipsHook")].filter(Boolean).join(" "),
  };
  const press = (kind: RemoteAction, label: string) => {
    if (!presses) return null;
    const { waits, calls, count } = presses[kind];
    const spoken = kind === "fetch" ? (fetched?.whole ?? (neverFetched ? t("bar.noFetch") : null)) : count > 0 ? t(kind === "pull" ? "bar.toPull" : "bar.toPush", { count }) : null;
    const value =
      kind !== "fetch" ? (count > 0 ? <span className={COUNT}>{count}</span> : null) : fetched === null ? null : <span data-fact="last-fetch" className={cn("text-label leading-body @max-[44rem]/git:hidden", QUIET)}>{fetched.age}</span>;
    return (
      <BarPress
        data-testid={`git-${kind}`}
        icon={ICON[kind]}
        value={value}
        label={label}
        spoken={spoken}
        hint={waits === null || waits === "running" ? hints[kind] : whyItWaits(waits)}
        isDue={calls}
        isWaiting={waits !== null}
        isRunning={running === kind}
        className={WIDTH[kind]}
        onClick={() => onPress(kind, waits)}
      />
    );
  };
  return (
    <TooltipProvider delayDuration={300}>
      <div data-testid="git-bar" className={cn("relative flex h-16 shrink-0 items-center pr-5 shadow-[inset_0_-1px_0_var(--color-divider)]", GIT_EDGE, GIT_PAGE_GROUND)}>
        {band}
        {/* No column below it ends where the band does, so a line parts it from the presses and not a ground. */}
        {band === null ? null : <span aria-hidden data-bar-divider="" className="h-6 w-px shrink-0 bg-[color:var(--color-divider)]" />}
        <div className="flex shrink-0 items-center pl-3">
          {presses ? (
            <div role="group" aria-label={t("track.remoteBare")} data-testid="git-sync" className="flex items-center">
              {press("fetch", t("remoteFetch"))}
              {press("pull", t("track.pullLabel"))}
              {press("push", t("remotePush"))}
            </div>
          ) : (
            <BarPress ref={connectRef} data-testid="git-connect" icon={Cloud} label={t("remoteToggle")} isDue isOpen={connecting} aria-expanded={connecting} aria-controls="git-connect-remote" onClick={onConnect} className="w-auto px-4" />
          )}
          <span aria-hidden data-bar-divider="" className="mx-2 h-6 w-px bg-[color:var(--color-divider)]" />
          <div role="group" aria-label={t("act.branchAndStash")} data-testid="git-branch-acts" className="flex items-center">
            <div ref={newBranchRef} className="relative">
              <BarPress data-testid="git-new-branch" icon={GitBranchPlus} label={t("act.newBranch")} hint={t("bar.hint.newBranch")} isOpen={newBranch.isOpen} aria-expanded={newBranch.isOpen} onClick={newBranch.onPress} className="w-25" />
              {newBranch.form}
            </div>
            <BarPress data-testid="git-stash-press" icon={Archive} label={t("act.stash")} hint={stash.waits ?? t("bar.hint.stash")} isWaiting={stash.waits !== null} onClick={stash.onPress} className="w-16" />
          </div>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-4 pl-3">
          <p role="status" data-testid="git-bar-told" title={message?.text} className={cn("min-w-0 truncate text-body leading-body text-[color:var(--color-text-secondary)]", !message && "sr-only")}>
            {message?.text ?? words}
          </p>
          {skipsHook && !message ? <span data-fact="skips-hook" className={cn("min-w-0 truncate text-label @max-[81rem]/git:hidden", QUIET)}>{t("bar.pushSkipsHookShort")}</span> : null}
        </div>
        {end}
      </div>
    </TooltipProvider>
  );
}
