import type { GitIdentity } from "@/shared/lib/git/repository/identity";

/** Rust asks for a look at the name, and neither of its other two reasons holds: none of the last commits carries this email. */
export const isAuthorUnfamiliar = (identity: GitIdentity | null): boolean =>
  identity !== null && identity.draw && identity.source !== "repository" && identity.name !== null && identity.email !== null;
