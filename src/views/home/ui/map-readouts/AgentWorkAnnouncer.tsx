import { useState } from "react";
import { useTranslations } from "use-intl";

import { LiveAnnouncer } from "@/shared/ui";
import { useAgentMarks, type AgentMarks } from "@/widgets/ontology-map";

const NAMED_MAX = 3;

/** What has been said already, so one request and one turn are each spoken once. */
interface Said { folder: string | null; waiting: string | null; ended: ReadonlySet<string>; message: string }

const endedRuns = (marks: AgentMarks): ReadonlySet<string> => new Set(marks.runs.filter((run) => run.phase === "ended").map((run) => run.turnId));

/**
 * The agents' work in words, for a person who hears the map: what a turn changed, once, as it ends,
 * and, while the chat that would say so is closed, that it waits for them. Reads say nothing; a turn
 * makes too many of them.
 */
export function AgentWorkAnnouncer({ folder, nodes, chatOpen }: { folder: string | null; nodes: readonly { id: string; title: string; display?: string }[] | null | undefined; chatOpen: boolean }) {
  const t = useTranslations("topology.agentWork");
  const tStatus = useTranslations("agentTalk.status");
  const marks = useAgentMarks(folder);
  const waiting = marks.rings.find((ring) => ring.state === "waiting") ?? null;
  const ended = endedRuns(marks);
  // What had ended before the person came is no news.
  const [said, setSaid] = useState<Said>({ folder, waiting: null, ended, message: "" });
  const nameOf = (id: string) => {
    const node = nodes?.find((candidate) => candidate.id === id);
    return node?.display ?? node?.title ?? id;
  };
  const finished = marks.runs.find((run) => run.phase === "ended" && run.changed.length > 0 && !said.ended.has(run.turnId));

  if (said.folder !== folder) setSaid({ folder, waiting: null, ended, message: "" });
  else if (finished) {
    const names = finished.changed.slice(0, NAMED_MAX).map(nameOf).join(", ");
    const more = finished.changed.length - NAMED_MAX;
    const message = `${t("changedCount", { count: finished.changed.length })}: ${names}${more > 0 ? ` ${t("changedMore", { count: more })}` : ""}`;
    setSaid({ ...said, ended: new Set([...said.ended, finished.turnId]), message });
  } else if (waiting && !chatOpen && said.waiting !== waiting.callId) {
    setSaid({ ...said, waiting: waiting.callId, message: `${tStatus("awaiting")}: ${nameOf(waiting.concept)}` });
  }
  return <LiveAnnouncer message={said.message} />;
}
