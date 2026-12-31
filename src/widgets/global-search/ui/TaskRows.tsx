import { Command } from "cmdk";
import type { ReactNode } from "react";

import { DESTINATION_ICON } from "@/shared/config/destinations";
import { HighlightedText } from "@/shared/ui";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";

import type { FoundTask, SearchTask } from "../lib/task-matches";

interface TaskRowsProps {
  tasks: readonly FoundTask[];
  heading: ReactNode;
  query: string;
  rowClass: string;
  onOpen: (task: SearchTask) => void;
}

/** The tasks of Work the typed words name. A name that is cut stands whole in its tooltip. */
export function TaskRows({ tasks, heading, query, rowClass, onOpen }: TaskRowsProps) {
  if (tasks.length === 0) return null;
  return (
    <Command.Group data-testid="global-search-tasks" heading={heading}>
      {tasks.map(({ task, foundBy }) => (
        <Command.Item key={task.id} value={`task:${task.id}`} onSelect={() => onOpen(task)} className={rowClass}>
          <span className="inline-flex w-5 shrink-0 items-center justify-center text-[color:var(--color-text-tertiary)]">
            <AtlasIcon name={DESTINATION_ICON.workStatus} className="size-4" />
          </span>
          <span className="min-w-0 truncate text-[color:var(--color-text-primary)]" title={task.name}>
            <HighlightedText text={task.name} query={query} />
          </span>
          {foundBy ? (
            <span data-search-result-reason="branch" className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">
              <HighlightedText text={foundBy} query={query} />
            </span>
          ) : null}
          <span className="ml-auto shrink-0 text-label text-[color:var(--color-text-tertiary)]">{task.project}</span>
        </Command.Item>
      ))}
    </Command.Group>
  );
}
