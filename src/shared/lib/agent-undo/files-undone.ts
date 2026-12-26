import type { UndoOutcome } from './tauri-agent-undo';

/** Of each conversation, the files the person undid and its agent was not told of yet. */
const untold = new Map<string, readonly string[]>();

export interface FilesUndone {
  conversationId: string;
  files: readonly string[];
}

export const undoneFiles = {
  note({ conversationId, files }: FilesUndone): void {
    if (files.length > 0) untold.set(conversationId, [...new Set([...undoneFiles.in(conversationId), ...files])]);
  },
  in: (conversationId: string): readonly string[] => untold.get(conversationId) ?? [],
  toldOf({ conversationId, files }: FilesUndone): void {
    const left = undoneFiles.in(conversationId).filter((path) => !files.includes(path));
    if (left.length > 0) untold.set(conversationId, left);
    else untold.delete(conversationId);
  },
  /** For tests, whose cases name the same conversation again. */
  reset: () => untold.clear(),
};

export function filesPutBackBy({ restored, changes }: UndoOutcome): string[] {
  const back = new Set(restored);
  return [
    ...changes.groups.filter(({ id }) => back.has(id)).flatMap(({ files }) => files.map(({ path }) => path)),
    ...changes.cannotTell.filter(({ id }) => back.has(id)).map(({ path }) => path),
  ];
}
