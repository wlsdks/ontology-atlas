import { useId, useMemo } from "react";
import { createPortal } from "react-dom";

import type { ChangedByRequest } from "@/shared/contract/agent-changes";
import { cn } from "@/shared/lib/cn";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { openTaskInWork } from "@/shared/lib/navigation/session-arrival";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { Button, Chip } from "@/shared/ui";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { gitListColumn } from "@/shared/ui/surfaces/git-list-column";

import { canBeTakenBack, filesIn, GROUPED_BY, groupsOf, taskOfFolders, type ChangeGroup, type GroupedBy } from "../../lib/agents/groups";
import { readAgentChanges, useAgentChanges } from "../../model/agents/use-agent-changes";
import { useTakeBack } from "../../model/agents/use-take-back";
import { ListNotice } from "../files/ListNotice";
import { HEAD_NAME, HeadLine } from "../HeadLine";
import { PlaceHead } from "../PlaceHead";
import { useIsSideFolded } from "../PlacesOver";
import { EMPTY_PAGE, LIST_AND_PAGE, LIST_END } from "../section-class";
import { AgentsList } from "./AgentsList";
import { RequestFiles } from "./RequestFiles";
import { SaidBack } from "./SaidBack";
import { TakeBackQuestion } from "./TakeBackQuestion";
import { useAgentsWords } from "./use-agents-words";

/** What is open: one request, or all of a group. */
interface Opened {
  key: string;
  title: string;
  requests: readonly ChangedByRequest[];
}

/**
 * What agents of tasks changed, by ticket, task or agent, down to one request. Any of these is taken back at
 * once and the rest stays, whoever wrote it.
 */
export function AgentsView({ vaultPath, top, onActed, listSeat }: {
  vaultPath: string;
  /** The top of the worktree that is open. */
  top: string | null;
  /** Files changed by a press here. */
  onActed: () => void;
  listSeat: HTMLElement | null;
}) {
  const { changes, hasFailed } = useAgentChanges(vaultPath);
  const [by, setBy] = useArrivalMemory<GroupedBy>(`${vaultPath}:git-agents-by`, "ticket");
  const [openKey, setOpenKey] = useArrivalMemory<string | null>(`${vaultPath}:git-agents-open`, null);
  const requests = useMemo(() => changes?.requests ?? [], [changes]);
  const words = useAgentsWords(requests);
  const { t } = words;
  const groups = useMemo(() => groupsOf(requests, by), [requests, by]);
  const takeBack = useTakeBack(vaultPath, onActed);

  const ofGroup = (group: ChangeGroup): Opened => ({ key: group.key, title: words.group(group, by), requests: group.requests });
  const findOpened = (): Opened | null => {
    const request = requests.find(({ id }) => id === openKey);
    if (request) return { key: request.id, title: words.request(request), requests: [request] };
    const group = groups.find(({ key }) => key === openKey) ?? groups[0];
    return group ? ofGroup(group) : null;
  };
  const opened = findOpened();
  const askOf = (of: readonly ChangedByRequest[]) => takeBack.ask({ picked: of.map(({ id }) => id), bringsBack: false, hasOwnFolder: of.some(({ folder }) => folder !== null && folder !== top) });

  const taskIn = takeBack.said === null ? null : taskOfFolders(takeBack.said, requests, changes?.takenBack ?? []);

  const isSideFolded = useIsSideFolded();
  const list = useFoldedList(opened !== null, "[data-row-index]");
  const listId = useId();
  const open = (key: string) => {
    setOpenKey(key);
    list.showContent();
  };
  return (
    <section data-testid="git-agents" className={LIST_AND_PAGE}>
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="files" count={null} />, listSeat) : null}
      <div
        id={listId}
        onClickCapture={list.onClickCapture}
        className={cn(gitListColumn(isSideFolded), list.isShown ? "@max-fold/page:min-h-0 @max-fold/page:flex-1 @max-fold/page:pr-[calc(var(--git-edge)-var(--area-gap))]" : FOLDED_AWAY)}
      >
        {isSideFolded ? (
          <>
            <HeadLine kind="agents" className={LIST_END} />
            <p title={t("facts")} className={cn("min-h-6.5 shrink-0 truncate text-body text-[color:var(--color-text-secondary)]", LIST_END)}>{t("facts")}</p>
          </>
        ) : <PlaceHead kind="agents" name={t("place")} facts={t("facts")} />}
        <div role="group" aria-label={t("groupedBy.label")} className="flex shrink-0 gap-1.5 pr-5 pb-3">
          {GROUPED_BY.map((each) => (
            <Chip key={each} size="sm" active={each === by} aria-pressed={each === by} onClick={() => setBy(each)}>{t(`groupedBy.${each}`)}</Chip>
          ))}
        </div>
        <div className="-ml-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 [scrollbar-width:none]">
          <div className={LIST_END}>
            {hasFailed ? <ListNotice live onAgain={() => void readAgentChanges(vaultPath)}>{t("notRead")}</ListNotice> : null}
            {changes !== null && requests.length === 0 ? <p className="px-3 text-body text-pretty text-[color:var(--color-text-secondary)]">{t("none")}</p> : null}
            <AgentsList
              groups={groups}
              by={by}
              takenBack={changes?.takenBack ?? []}
              open={opened?.key ?? null}
              onOpen={open}
              onBringBack={(one) => takeBack.ask({ picked: [one.id], bringsBack: !one.bringsBack, hasOwnFolder: false })}
            />
            {changes === null ? null : <p data-testid="git-agents-limits" className="px-3 pt-2 text-label text-pretty text-[color:var(--color-text-tertiary)]">{t("limits")}</p>}
          </div>
        </div>
      </div>
      <div className={cn("flex min-w-0 flex-1 flex-col @max-fold/page:min-h-0", list.isShown && FOLDED_AWAY)}>
        {takeBack.said === null ? null : <SaidBack said={takeBack.said} onOpenWork={taskIn === null ? null : () => openTaskInWork(taskIn, { repository: top ?? vaultPath, openFolder: vaultPath })} onClose={takeBack.closeSaid} onReturn={() => takeBack.ask({ picked: takeBack.said!.ids, bringsBack: !takeBack.said!.bringsBack, hasOwnFolder: false })} />}
        {opened === null ? <div className={EMPTY_PAGE} /> : (
          <div data-testid="git-agents-page" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--git-edge) pb-8">
            <header className="flex items-start gap-4 pt-3.5 pb-3">
              <div className="min-w-0 flex-1">
                <h2 className={cn(HEAD_NAME, "text-pretty break-words")}>{opened.title}</h2>
                <Facts opened={opened} />
              </div>
              <Button size="sm" data-testid="git-take-back" disabled={!canBeTakenBack(opened.requests)} onClick={() => askOf(opened.requests)}>{t("takeBack")}</Button>
            </header>
            {opened.requests.map((request) => (
              <RequestFiles key={`${opened.key}:${request.id}`} vaultPath={vaultPath} request={request} requests={requests} heading={opened.requests.length > 1 ? words.request(request) : null} opensFiles={opened.requests.length === 1} />
            ))}
          </div>
        )}
      </div>
      <TakeBackQuestion takeBack={takeBack} requests={requests} />
    </section>
  );
}

/** Who did it, for what, and where. */
function Facts({ opened: { requests } }: { opened: Opened }) {
  const words = useAgentsWords();
  const { t } = words;
  const once = (of: (string | null)[]) => [...new Set(of.filter((each) => each !== null && each !== ""))].join(", ");
  const tasks = new Set(requests.map(({ task }) => task)).size;
  const facts = [
    t("filesOf", { count: filesIn(requests), requests: requests.length }),
    once(requests.map(({ agent }) => words.agent(agent))),
    ...(tasks > 1 ? [t("tasksOf", { count: tasks })] : [once(requests.map(({ taskTitle }) => taskTitle)), once(requests.map(({ branch }) => branch))]),
  ];
  return <p data-testid="git-agents-facts" className="mt-0.5 text-body [overflow-wrap:anywhere] text-[color:var(--color-text-secondary)]">{facts.filter(Boolean).join(" · ")}</p>;
}
