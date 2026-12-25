import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";
import { inTurn } from "./turn-wait";

/** Typed wrappers over `src-tauri/crates/git-review/src/identity.rs`, which owns the contract. */

/** Why a name set here would not count: `file` is a settings file, or a variable's name. */
export interface GitSettingsElsewhere {
  file: string;
  why: "outside" | "variable" | "overruled";
}

/** Rust `GitIdentity`: the name the next commit here will carry. */
export interface GitIdentity {
  name: string | null;
  email: string | null;
  source: "repository" | "person" | "worktree" | "environment" | null;
  sourceName: string | null;
  /** Rust's word on whether the person has to see it before the press. */
  draw: boolean;
  setTwice: boolean;
  mayBeUnsigned: boolean;
  settingsElsewhere: GitSettingsElsewhere | null;
}

/** `null` outside a repository. */
export async function gitIdentity(vaultPath: string): Promise<GitIdentity | null> {
  return (await nativeInvoke()?.<GitIdentity | null>("git_identity", { vaultPath })) ?? null;
}

/** Writes both to this repository's own settings, never to the person's. `undo` goes to `gitIdentityUndo`. */
export async function gitIdentitySet(
  vaultPath: string,
  asked: { name: string; email: string },
): Promise<{ state: "set"; undo: number; identity: GitIdentity } | ({ state: "elsewhere" } & GitSettingsElsewhere) | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return (await inTurn(vaultPath, "settings", () => invoke<Awaited<ReturnType<typeof gitIdentitySet>>>("git_identity_set", { vaultPath, ...asked }))) ?? null;
}

export async function gitIdentityUndo(vaultPath: string, undo: number): Promise<GitIdentity | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return (await inTurn(vaultPath, "settings", () => invoke<GitIdentity | null>("git_identity_undo", { vaultPath, undo }))) ?? null;
}
