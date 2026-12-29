import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitOperation } from "@/shared/lib/git/tauri-git";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { SyncBar } from "../../model/sync-bar";

/** Each act Git can stop in the middle of, as the messages name it. */
export const STOPPED: Readonly<Record<Exclude<GitOperation, "merge">, string>> = {
  rebase: "rebase",
  patches: "patches",
  "cherry-pick": "cherryPick",
  revert: "revert",
  bisect: "bisect",
};

/** Whether the bar's presses have anything to say of the branch, in the words they use themselves. */
export const hasBandWords = ({ facts, presses }: SyncBar): boolean => facts.length > 0 || (presses !== null && presses.pull.count + presses.push.count > 0);

/** What stands between the branch and its remote, under its name: what Git stopped in, that it was never sent, or the commits Pull and Push hold. */
export function BandWords({ reading: { facts, presses }, isBesideAgent = false }: { reading: SyncBar; /** In the bar what an agent does takes the room, and Pull and Push say their counts right there. */ isBesideAgent?: boolean }) {
  const t = useTranslations("atlasGit");
  const [fact] = facts;
  if (fact === undefined) {
    if (isBesideAgent) return null;
    const [pull, push] = presses === null ? [0, 0] : [presses.pull.count, presses.push.count];
    return <span data-fact="commits" className="truncate">{pull > 0 && push > 0 ? t("bar.toBoth", { pull, push }) : pull > 0 ? t("bar.toPull", { count: pull }) : t("bar.toPush", { count: push })}</span>;
  }
  if (fact.kind === "stopped")
    return (
      <span data-fact="stopped" className="flex min-w-0 items-center gap-1.5 text-[color:var(--color-text-primary)]">
        <TriangleAlert aria-hidden size={ICON_SIZE.sm} className="shrink-0 text-[color:var(--color-status-warning)]" />
        <span className="truncate">{fact.operation === "merge" ? t("merge.title") : t("stopped.title", { operation: t(`stopped.operation.${STOPPED[fact.operation]}`) })}</span>
      </span>
    );
  return <span data-fact={fact.kind} className="truncate">{fact.kind === "never-sent" ? t("neverSent") : fact.kind === "no-upstream" ? t("upstreamUnknown") : t("bar.noRemote")}</span>;
}
