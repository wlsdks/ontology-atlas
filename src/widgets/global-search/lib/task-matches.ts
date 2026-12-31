import { findAcrossSpaces, findHangulMatch } from "@/shared/lib/search-match/hangul-match";
import { normalizeForMatch } from "@/shared/lib/search-match/normalize-for-match";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

/** A task of Work, which the palette opens there. */
export interface SearchTask {
  id: string;
  address: AppAddress;
  name: string;
  project: string;
  branch: string;
}

export interface FoundTask {
  task: SearchTask;
  /** Its branch, where only that has the typed words. */
  foundBy?: string;
}

const TASK_ROWS = 5;

/** Whether `text` holds the query, or each word of it. */
function holds(text: string, query: string): boolean {
  const said = normalizeForMatch(text);
  return said.includes(query) || findAcrossSpaces(said, query) !== null || findHangulMatch(said, query) !== null || query.split(" ").every((word) => said.includes(word));
}

/** The tasks whose name, project or branch holds `query`, named ones first, in the order given. O(tasks · words). */
export function tasksNamed(query: string, tasks: readonly SearchTask[]): { rows: readonly FoundTask[]; total: number } {
  const typed = normalizeForMatch(query);
  if (typed === "") return { rows: [], total: 0 };
  const byName: FoundTask[] = [];
  const byPlace: FoundTask[] = [];
  for (const task of tasks) {
    if (holds(task.name, typed)) byName.push({ task });
    else if (holds(task.branch, typed)) byPlace.push({ task, foundBy: task.branch });
    else if (holds(`${task.project} ${task.name}`, typed)) byPlace.push({ task });
  }
  const found = [...byName, ...byPlace];
  return { rows: found.slice(0, TASK_ROWS), total: found.length };
}
