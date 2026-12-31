import type { AgentChangesTakeBackShown, FileToTakeBack, FolderToTakeBackIn } from "@/shared/contract/agent-changes";

type Becomes = FileToTakeBack["becomes"];
export type GoesBack = Extract<Becomes, { shows: unknown }>;

/** What a press would do in one folder. */
export interface PlannedFolder extends Omit<FolderToTakeBackIn, "files"> {
  goes: { path: string; becomes: GoesBack }[];
  stays: { path: string; why: Extract<Becomes, { kind: "stays" }>["why"] }[];
  /** Files in which nothing of the change stands. */
  asTheyAre: number;
}

export const plannedFolders = ({ folders }: AgentChangesTakeBackShown): PlannedFolder[] =>
  folders.map(({ files, ...folder }) => {
    const planned: PlannedFolder = { ...folder, goes: [], stays: [], asTheyAre: 0 };
    for (const { path, becomes } of files) {
      if (becomes.kind === "stays") planned.stays.push({ path, why: becomes.why });
      else if (becomes.kind === "as-it-is") planned.asTheyAre += 1;
      else planned.goes.push({ path, becomes });
    }
    return planned;
  });
