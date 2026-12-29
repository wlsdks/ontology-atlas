import { folderMemory } from "../folder-memory";

const NONE: ReadonlySet<string> = new Set();

/** The branches whose rows the sidebar draws with a mark that moves: History's mark of the same branch stands still beside it. */
export const sideMoving = folderMemory<{ branches: ReadonlySet<string> }>("git-side-moving", { branches: NONE });

/** Tells what the sidebar draws; a set of the same names tells nothing new. */
export function tellSideMoving(vaultPath: string, branches: readonly string[]): void {
  const told = sideMoving.of(vaultPath).branches;
  if (told.size !== branches.length || branches.some((name) => !told.has(name))) sideMoving.change(vaultPath, { branches: new Set(branches) });
}
