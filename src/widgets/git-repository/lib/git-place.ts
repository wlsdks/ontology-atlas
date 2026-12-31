/** What the sidebar can open: one of the page's own places, or something the repository names. */
export type GitPlace =
  | { kind: "changes" | "history" | "agents" | "github" | "ontology" }
  | { kind: "branch" | "remote" | "tag"; name: string }
  | { kind: "stash"; hash: string }
  /** A commit on no branch, left behind by a switch. */
  | { kind: "left"; hash: string }
  /** By its folder, in full. */
  | { kind: "worktree"; path: string };

export const CHANGES: GitPlace = { kind: "changes" };
export const HISTORY: GitPlace = { kind: "history" };
export const AGENTS: GitPlace = { kind: "agents" };
export const GITHUB: GitPlace = { kind: "github" };
export const ONTOLOGY: GitPlace = { kind: "ontology" };

/** Names a place in the address and in what is remembered of it. A remote's branch has the remote's name before its own. */
export function placeId(place: GitPlace): string {
  switch (place.kind) {
    case "branch":
    case "remote":
    case "tag":
      return `${place.kind}:${place.name}`;
    case "stash":
    case "left":
      return `${place.kind}:${place.hash}`;
    case "worktree":
      return `worktree:${place.path}`;
    default:
      return place.kind;
  }
}

export function placeOfId(id: string): GitPlace | null {
  if (id === "changes" || id === "history" || id === "agents" || id === "github" || id === "ontology") return { kind: id };
  const [, kind, name] = /^(\w+):(.+)$/s.exec(id) ?? [];
  if (!name) return null;
  if (kind === "branch" || kind === "remote" || kind === "tag") return { kind, name };
  if (kind === "stash" || kind === "left") return { kind, hash: name };
  return kind === "worktree" ? { kind, path: name } : null;
}
