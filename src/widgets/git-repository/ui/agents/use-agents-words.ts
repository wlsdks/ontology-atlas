import { useMemo } from "react";
import { useFormatter, useTranslations } from "use-intl";

import type { ChangedByRequest, Shows } from "@/shared/contract/agent-changes";
import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";

import type { ChangeGroup, GroupedBy } from "../../lib/agents/groups";
import { sharingAMinute } from "../../lib/agents/same-minute";
import { useDayWords } from "../history/use-day-words";

const NONE: readonly ChangedByRequest[] = [];

/** How the place words a request among `requests`, a group of them, and a file without lines. */
export function useAgentsWords(requests = NONE) {
  const t = useTranslations("atlasGit.agents");
  const format = useFormatter();
  const dayOf = useDayWords();
  const crowded = useMemo(() => sharingAMinute(requests), [requests]);
  const when = (isoTime: string | null, second?: "2-digit") => (isoTime === null ? "" : `${dayOf(isoTime).text} ${format.dateTime(new Date(isoTime), { hour: "numeric", minute: "2-digit", second })}`);
  const askedAt = (request: ChangedByRequest) => when(request.askedAt, crowded.has(request.id) ? "2-digit" : undefined);
  const agent = (command: string) => agentDisplayName(command) ?? command;
  return {
    t,
    when,
    askedAt,
    agent,
    request: (request: ChangedByRequest) => t("asked", { when: askedAt(request) }),
    group: ({ name, number }: ChangeGroup, by: GroupedBy) =>
      by === "agent" ? agent(name ?? "") : by === "task" ? (name ?? t("taskGone")) : number === null ? t("noTicket") : [number, name].filter(Boolean).join(" "),
    withoutLines: ({ kind }: Shows) => (kind === "binary" || kind === "image" ? t("noText") : kind === "only-mode" ? t("onlyMode") : kind === "empty" ? t("empty") : t("noLines")),
  };
}
