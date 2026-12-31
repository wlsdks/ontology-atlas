import { useMemo, useRef, type ReactNode } from "react";

import type { ChangedByRequest, TakenBackAtOnce } from "@/shared/contract/agent-changes";
import { cn } from "@/shared/lib/cn";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";

import { filesIn, standsAs, type ChangeGroup, type GroupedBy } from "../../lib/agents/groups";
import { useAgentsWords } from "./use-agents-words";

/** The groups with their requests, and under them what was taken back; the arrows walk them as one list. */
export function AgentsList({ groups, by, takenBack, open, onOpen, onBringBack }: {
  groups: readonly ChangeGroup[];
  by: GroupedBy;
  takenBack: readonly TakenBackAtOnce[];
  /** The key of the group or the request that is open. */
  open: string | null;
  onOpen: (key: string) => void;
  onBringBack: (one: TakenBackAtOnce) => void;
}) {
  const requests = useMemo(() => groups.flatMap((group) => group.requests), [groups]);
  const words = useAgentsWords(requests);
  const { t } = words;
  const listRef = useRef<HTMLDivElement | null>(null);
  const count = groups.reduce((sum, { requests }) => sum + 1 + requests.length, takenBack.length);
  const { focusIndex, onKeyDown, onRowFocus } = useRovingRows({ count, listRef, scrollToRow: () => {} });
  let next = 0;
  const row = (key: string, press: () => void, className: string, children: ReactNode, isDisabled = false) => {
    const index = next++;
    return (
      <RowButton
        size="sm"
        data-row-index={index}
        tabIndex={index === focusIndex ? 0 : -1}
        aria-current={key === open ? "true" : undefined}
        disabled={isDisabled}
        onFocus={() => onRowFocus(index)}
        onClick={press}
        className={cn("h-8 min-h-0 w-full min-w-0 gap-3 px-3", key === open ? GIT_ROW_OPEN : "rounded-card", className)}
      >
        {children}
      </RowButton>
    );
  };
  const beside = (requests: readonly ChangedByRequest[]) => {
    const stands = standsAs(requests);
    return <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{stands === "here" ? t("files", { count: filesIn(requests) }) : t(`stands.${stands}`)}</span>;
  };
  return (
    <div ref={listRef} onKeyDown={onKeyDown} data-testid="git-agents-list">
      {groups.map((group) => (
        <section key={group.key} data-group={group.key} className="pb-3">
          {row(group.key, () => onOpen(group.key), "text-[color:var(--color-text-primary)]", <>
            <span className="min-w-0 flex-1 truncate font-[var(--font-weight-emphasis)]">{words.group(group, by)}</span>
            {beside(group.requests)}
          </>)}
          <ul>
            {group.requests.map((request) => (
              <li key={request.id}>
                {row(request.id, () => onOpen(request.id), "pl-6 text-[color:var(--color-text-secondary)]", <>
                  <span className="min-w-0 flex-1 truncate">{by === "agent" ? words.askedAt(request) : `${words.askedAt(request)} ${words.agent(request.agent)}`}</span>
                  {beside([request])}
                </>)}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {takenBack.length === 0 ? null : (
        <section data-testid="git-agents-taken-back" className="pb-3">
          <h3 className="px-3 pt-2 pb-1 text-label text-[color:var(--color-text-tertiary)]">{t("doneBefore")}</h3>
          <ul>
            {takenBack.map((one) => (
              <li key={one.id}>
                {row(one.id, () => onBringBack(one), "text-[color:var(--color-text-secondary)]", <>
                  <span className="min-w-0 flex-1 truncate">{t(one.bringsBack ? "broughtAt" : "takenAt", { when: words.when(one.at), count: one.files.length })}</span>
                  <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{t(one.isTakenBack ? "undone" : one.bringsBack ? "takeBack" : "bringBack")}</span>
                </>, one.isTakenBack)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
