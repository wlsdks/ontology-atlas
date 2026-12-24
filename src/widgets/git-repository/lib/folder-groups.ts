import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

/** A run of rows under one heading, in Git's order: `rows[start]` up to, not including, `rows[end]`. */
export interface RowGroup {
  /** The folder the heading names; `null` for conflicts and files at a folder's top, which have none. */
  heading: string | null;
  start: number;
  end: number;
}

/**
 * Eight rows and their heading are 258 px, which the shortest window (1040 x 720) shows whole above the
 * past commits' heading: reading any row of the group, a person still sees which folder it is in.
 */
const MOST_UNDER_ONE_HEADING = 8;

type Where = Pick<GitChangedRow, "path" | "change" | "document">;

export function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/**
 * Cuts the rows, whose order is Rust's and stays, into runs under folder headings. A folder with few
 * changes below it is one group, and a folder with many is split into its folders. A top folder such as
 * `src` says nothing about files deep below it, so it heads only files at most one folder down. A
 * document always stands under its own folder, which names its kind. A folder whose rows are not
 * neighbours in the given order gets one heading for each run, named after what that run holds.
 */
export function groupByFolder(rows: readonly Where[]): RowGroup[] {
  const below = new Map<string, number>();
  const deep = new Set<string>();
  for (const row of rows) {
    if (row.change === "conflict" || row.document) continue;
    const parts = row.path.split("/").slice(0, -1);
    let folder = "";
    for (const part of parts) {
      folder = folder ? `${folder}/${part}` : part;
      below.set(folder, (below.get(folder) ?? 0) + 1);
    }
    if (parts.length > 2) deep.add(parts[0]!);
  }

  const groupOf = (row: Where): string => {
    if (row.change === "conflict") return "conflict";
    const own = folderOf(row.path);
    if (row.document) return `document:${own}`;
    const parts = own ? own.split("/") : [];
    let folder = "";
    for (const [depth, part] of parts.entries()) {
      folder = folder ? `${folder}/${part}` : part;
      const saysTooLittle = depth === 0 && deep.has(folder);
      if (!saysTooLittle && (below.get(folder) ?? 0) <= MOST_UNDER_ONE_HEADING) break;
    }
    return `folder:${folder}`;
  };

  const groups: RowGroup[] = [];
  let last: string | null = null;
  for (const [index, row] of rows.entries()) {
    const group = groupOf(row);
    const own = row.change === "conflict" ? null : folderOf(row.path) || null;
    const open = groups.at(-1);
    if (open && group === last) {
      open.end = index + 1;
      open.heading = open.heading === null || own === null ? null : sharedFolder(open.heading, own);
    } else {
      groups.push({ heading: own, start: index, end: index + 1 });
    }
    last = group;
  }
  return groups;
}

function sharedFolder(a: string, b: string): string | null {
  const others = b.split("/");
  const parts = a.split("/");
  const differs = parts.findIndex((part, index) => part !== others[index]);
  return (differs === -1 ? a : parts.slice(0, differs).join("/")) || null;
}

/** The part of a file's folder its heading does not say, drawn beside the name. */
export function folderBesideName(path: string, heading: string | null): string {
  const own = folderOf(path);
  return heading === null ? own : own.slice(heading.length + 1);
}
