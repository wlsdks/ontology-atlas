import type { ChangedByRequest } from "@/shared/contract/agent-changes";

const MINUTE = "2026-12-31T01:20".length;

/** The requests that another one of the same agent was asked with in the same minute: only seconds tell them apart. */
export function sharingAMinute(requests: readonly ChangedByRequest[]): ReadonlySet<string> {
  const held = new Map<string, string[]>();
  for (const { id, agent, askedAt } of requests) {
    const key = `${agent}\n${askedAt?.slice(0, MINUTE) ?? id}`;
    held.set(key, [...(held.get(key) ?? []), id]);
  }
  return new Set([...held.values()].filter((ids) => ids.length > 1).flat());
}
