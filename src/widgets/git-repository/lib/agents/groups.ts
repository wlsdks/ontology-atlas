import type { ChangedByRequest, TakenBackAtOnce } from "@/shared/contract/agent-changes";

export const GROUPED_BY = ["ticket", "task", "agent"] as const;
export type GroupedBy = (typeof GROUPED_BY)[number];

/** What agents changed for one ticket, in one task, or by one program. */
export interface ChangeGroup {
  key: string;
  /** `null`: these have no ticket, or their task is not listed any more. */
  name: string | null;
  /** `T-214` of a ticket. */
  number: string | null;
  /** The one that worked last comes first. */
  requests: readonly ChangedByRequest[];
}

const keyOf = (request: ChangedByRequest, by: GroupedBy): string | null => (by === "ticket" ? (request.ticket?.number ?? null) : by === "task" ? request.task : request.agent);

/** In the order they were last worked on, what has no ticket at the end. */
export function groupsOf(requests: readonly ChangedByRequest[], by: GroupedBy): ChangeGroup[] {
  const held = new Map<string | null, ChangedByRequest[]>();
  for (const request of requests) {
    const key = keyOf(request, by);
    const among = held.get(key);
    if (among) among.push(request);
    else held.set(key, [request]);
  }
  const groups = [...held].map(([key, among]): ChangeGroup => {
    const [newest] = among;
    const name = by === "ticket" ? newest!.ticket?.title : by === "task" ? newest!.taskTitle : newest!.agent;
    return { key: `${by}:${key ?? ""}`, name: name ?? null, number: by === "ticket" ? key : null, requests: among };
  });
  return groups.toSorted((one, other) => Number(one.key === "ticket:") - Number(other.key === "ticket:"));
}

/** Each file once, however many of the requests changed it. */
export const filesIn = (requests: readonly ChangedByRequest[]): number => new Set(requests.flatMap(({ folder, branch, files }) => files.map(({ path }) => `${folder ?? branch}\n${path}`))).size;

export type StandsAs = "here" | "partly" | "takenBack";

/** Whether what was changed still stands, as far as Atlas took it back itself. */
export function standsAs(requests: readonly ChangedByRequest[]): StandsAs {
  const files = requests.flatMap((request) => request.files);
  const taken = files.filter((file) => file.isTakenBack).length;
  return taken === 0 ? "here" : taken === files.length ? "takenBack" : "partly";
}

export const canBeTakenBack = (requests: readonly ChangedByRequest[]): boolean => requests.some(({ files }) => files.some((file) => file.isKept && !file.isTakenBack));

/** The one listed task among those picked that worked in `elsewhere`; `null` for none or several. `picked` holds requests and earlier takings back. */
export function taskOfFolders({ picked, elsewhere }: { picked: readonly string[]; elsewhere: readonly string[] }, requests: readonly ChangedByRequest[], takenBack: readonly TakenBackAtOnce[]): string | null {
  const ids = new Set(picked.flatMap((id) => takenBack.find((one) => one.id === id)?.requests ?? [id]));
  const tasks = new Set(requests.filter(({ id, folder, taskTitle }) => ids.has(id) && taskTitle !== null && folder !== null && elsewhere.includes(folder)).map(({ task }) => task));
  const [only] = tasks;
  return tasks.size === 1 ? only! : null;
}
