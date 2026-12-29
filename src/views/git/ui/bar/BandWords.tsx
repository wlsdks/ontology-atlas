import { TriangleAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitOperation } from "@/shared/lib/git/tauri-git";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { SyncBar } from "../../model/sync-bar";

/** Each act Git can stop in the middle of, as the messages name it. */
const STOPPED: Readonly<Record<Exclude<GitOperation, "merge">, string>> = {
  rebase: "rebase",
  patches: "patches",
  "cherry-pick": "cherryPick",
  revert: "revert",
  bisect: "bisect",
};

/** Whether the bar's presses have anything to say of the branch, in the words they use themselves. */
export const hasBandWords = ({ facts, presses }: SyncBar): boolean => facts.length > 0 || (presses !== null && presses.pull.count + presses.push.count > 0);

/** What stands between the branch and its remote, under its name: what Git stopped in, that it was never sent, or the commits Pull and Push hold. */
export function BandWords({ reading: { facts, presses } }: { reading: SyncBar }) {
  const t = useTranslations("atlasGit");
  const [fact] = facts;
  if (fact === undefined) {
    const held = [presses !== null && presses.pull.count > 0 && t("bar.toPull", { count: presses.pull.count }), presses !== null && presses.push.count > 0 && t("bar.toPush", { count: presses.push.count })].filter((each) => each !== false);
    return <span data-fact="commits" className="truncate">{held.join(", ")}</span>;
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
