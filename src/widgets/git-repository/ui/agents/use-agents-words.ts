import { useMemo } from "react";
import { useFormatter, useTranslations } from "use-intl";

import type { AlsoWritten, ChangedByRequest, Shows } from "@/shared/contract/agent-changes";
import { agentDisplayName } from "@/shared/lib/agent-activity/agent-display-name";
import { plainFileName } from "@/shared/lib/code-line-pieces";

import type { ChangeGroup, GroupedBy } from "../../lib/agents/groups";
import { sharingAMinute } from "../../lib/agents/same-minute";
import { useDayWords } from "../history/use-day-words";

const NONE: readonly ChangedByRequest[] = [];

/** The first of them: the sentence has how many there are. */
export const namesOf = (paths: readonly string[]) => paths.slice(0, 3).map(plainFileName).join(", ");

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
    /** Why files stay that another of `requests` left the same text in, a sentence for each of these. */
    alsoWritten: (files: readonly AlsoWritten[]): string[] => requests.flatMap((other) => {
      const same = files.filter(({ by }) => by[0] === other.id).map(({ path }) => path);
      return same.length > 0 ? [t("alsoWrittenFiles", { count: same.length, names: namesOf(same), agent: agent(other.agent), when: askedAt(other) })] : [];
    }),
    withoutLines: ({ kind }: Shows) => (kind === "binary" || kind === "image" ? t("noText") : kind === "only-mode" ? t("onlyMode") : kind === "empty" ? t("empty") : t("noLines")),
  };
}
