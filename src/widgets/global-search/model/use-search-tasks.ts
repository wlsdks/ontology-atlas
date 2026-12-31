import { useEffect, useMemo, useState } from "react";

import type { StartedTask } from "@/shared/lib/started-work/started-work-link";
import { startedWorkLink } from "@/shared/lib/started-work/tauri-started-work-link";
import { folderName } from "@/shared/lib/work-status/work-tracks";

import type { SearchTask } from "../lib/task-matches";

const NO_TASKS: readonly StartedTask[] = [];

/** The tasks of every project, the newest first, read as the palette opens; those of the last opening stand until then. */
export function useSearchTasks(open: boolean): readonly SearchTask[] {
  const [tasks, setTasks] = useState(NO_TASKS);
  useEffect(() => {
    if (!open) return undefined;
    let isWanted = true;
    startedWorkLink.list().then(
      (told) => {
        if (isWanted) setTasks(told.is === "done" ? told.value : NO_TASKS);
      },
      () => undefined,
    );
    return () => {
      isWanted = false;
    };
  }, [open]);
  return useMemo(
    () =>
      [...tasks]
        .sort((one, other) => other.startedAt - one.startedAt)
        .map((task) => ({
          id: task.id,
          address: { to: "/$locale/work-status/", search: { task: task.id } },
          name: task.name || task.title || task.branch,
          project: folderName(task.repository),
          branch: task.branch,
        })),
    [tasks],
  );
}
