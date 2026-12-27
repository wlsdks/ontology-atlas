import type { AskedQuestion } from '@/shared/contract/task-asks';

export interface TalkPermissionRequest {
  /** Exact JSON-RPC request id. Numeric zero is valid and is never replaced. */
  requestId?: string | number | null;
  sessionId?: string | null;
  title: string | null;
  toolCallId: string | null;
  /** The identifier (such as `mcp__atlas-vault__add_concept`); policy reads it because an MCP tool call has no file path. */
  toolName: string | null;
  toolKind: string | null;
  filePath: string | null;
  /** Files a change names beside `filePath`. The card shows them and words itself by them. */
  statedPaths?: readonly string[];
  rawInput: Record<string, unknown>;
  reviewKind: 'permission' | 'ontology-write';
  writerCorrelation?: { status: 'verified'; server: string; tool: string; toolCall: 'structured-mcp'; approval: 'structured-mcp' };
  options: Array<{ optionId: string; kind: string; name: string | null }>;
  /** A question that is no permission: a plan to go ahead with, or a choice between answers. */
  onlyPerson?: 'plan' | 'choice';
  /** What a choice asks. */
  questions?: readonly AskedQuestion[];
}

/** The argument name differs per tool: our server uses `filePath`, claude built-ins `file_path`; folder sweeps take `rootPath`. */
export const PATH_ARGUMENT_KEYS = ['file_path', 'filePath', 'rootPath', 'root_path', 'path', 'targetPath'] as const;

/** Every path a request names, in its path arguments and in its stated list, without repeats. */
export function pathsNamedBy({ filePath, rawInput, statedPaths }: Pick<TalkPermissionRequest, 'filePath' | 'rawInput' | 'statedPaths'>): string[] {
  const named = [filePath, ...PATH_ARGUMENT_KEYS.map((key) => rawInput[key]), ...(statedPaths ?? [])];
  return [...new Set(named.filter((path): path is string => typeof path === 'string' && path.trim() !== ''))];
}
