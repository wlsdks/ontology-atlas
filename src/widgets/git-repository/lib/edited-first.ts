import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

/** What a person changed stands over what is new, so an agent's many new files never bury it. Rust's order holds in each. */
export function editedFirst<Row extends Pick<GitChangedRow, "change">>(rows: readonly Row[]): Row[] {
  return [...rows.filter((row) => row.change !== "added"), ...rows.filter((row) => row.change === "added")];
}
