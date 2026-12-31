import { useFormatter, useTranslations } from "use-intl";

import type { ChangedByRequest, Shows } from "@/shared/contract/agent-changes";
import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";

import type { ChangeGroup, GroupedBy } from "../../lib/agents/groups";
import { useDayWords } from "../history/use-day-words";

/** How the place words a request, a group of them, and a file without lines. */
export function useAgentsWords() {
  const t = useTranslations("atlasGit.agents");
  const format = useFormatter();
  const dayOf = useDayWords();
  const when = (isoTime: string | null) => (isoTime === null ? "" : `${dayOf(isoTime).text} ${format.dateTime(new Date(isoTime), { hour: "numeric", minute: "2-digit" })}`);
  const agent = (command: string) => agentDisplayName(command) ?? command;
  return {
    t,
    when,
    agent,
    request: (request: ChangedByRequest) => t("asked", { when: when(request.askedAt) }),
    group: ({ name, number }: ChangeGroup, by: GroupedBy) =>
      by === "agent" ? agent(name ?? "") : by === "task" ? (name ?? t("taskGone")) : number === null ? t("noTicket") : [number, name].filter(Boolean).join(" "),
    withoutLines: ({ kind }: Shows) => (kind === "binary" || kind === "image" ? t("noText") : kind === "only-mode" ? t("onlyMode") : kind === "empty" ? t("empty") : t("noLines")),
  };
}
