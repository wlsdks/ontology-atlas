import { mcpServerNames, type HarnessReport } from '@/entities/agent-files';

import type { SetupGroupId, SetupItem } from '../model/harness-setup';

/** The server Atlas names itself by in the settings it writes for an agent. */
const ATLAS_SERVER = 'ontology-atlas';

const CODEX_CONFIG = '.codex/config.toml';

export interface OwnFile {
  item: SetupItem;
  /** The file's own name; a skill's folder, and for a file beside its `SKILL.md` the path in that folder. */
  name: string;
}

export interface OwnFileGroup {
  id: SetupGroupId;
  files: readonly OwnFile[];
}

/** What a file does for the agents that read it: a sentence of the page's, or words the file itself holds. */
export type FilePurpose =
  | { says: 'readEverySession' | 'sendsToAgentsMd' | 'connectsClaude' | 'connectsCodex' }
  | { says: 'group'; group: SetupGroupId }
  | { says: 'words'; words: string };

function serversOf(item: SetupItem, contents: HarnessReport['contents']): string[] {
  return mcpServerNames(item.path, contents.get(item.path) ?? '');
}

function nameOf(item: SetupItem, group: SetupGroupId): string {
  return group === 'skills' ? item.label.slice(item.label.lastIndexOf('/') + 1) : item.label;
}

/**
 * Context's groups for a folder with no code folder connected. A Codex settings file that names an MCP
 * server stands with the MCP settings, where the person looks for what connects their agents. O(files).
 */
export function ownFileGroups(
  groups: readonly { id: SetupGroupId; items: readonly SetupItem[] }[],
  contents: HarnessReport['contents'],
): OwnFileGroup[] {
  const isCodexMcp = (item: SetupItem) => item.path === CODEX_CONFIG && serversOf(item, contents).length > 0;
  const configs = groups.find((group) => group.id === 'configs')?.items ?? [];
  const itemsOf = ({ id, items }: (typeof groups)[number]) =>
    id === 'mcp' ? [...items, ...configs.filter(isCodexMcp)]
    : id === 'configs' ? items.filter((item) => !isCodexMcp(item))
    : items;
  return groups
    .map((group) => ({
      id: group.id,
      files: itemsOf(group).flatMap((item) => [
        { item, name: nameOf(item, group.id) },
        ...(item.files ?? []).filter((file) => file.path !== item.path).map((file) => ({ item: file, name: file.path.slice(item.label.length + 1) })),
      ]),
    }))
    .filter((group) => group.files.length > 0);
}

/** A text up to its first full stop, without it; the whole text when it has none. */
export function firstSentence(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  return /^(.+?)(?:\.(?=\s|$)|。)/u.exec(line)?.[1] ?? line;
}

export function purposeOf(item: SetupItem, group: SetupGroupId, report: HarnessReport): FilePurpose {
  if (item.ruleId === 'agents-md') return { says: 'readEverySession' };
  if (item.ruleId === 'claude-md') {
    return { says: report.analysis.checks.claudeAgentsBridge.status === 'ok' ? 'sendsToAgentsMd' : 'readEverySession' };
  }
  if (item.description) return { says: 'words', words: firstSentence(item.description) };
  const servers = serversOf(item, report.contents);
  if (servers.includes(ATLAS_SERVER)) return { says: item.path === CODEX_CONFIG ? 'connectsCodex' : 'connectsClaude' };
  return servers.length > 0 ? { says: 'words', words: servers.join(', ') } : { says: 'group', group };
}

/** Whether an agent that follows this folder's `AGENTS.md` can ask the map, as one of its settings connects it. */
export function connectsThisMap(report: HarnessReport): boolean {
  return [...report.contents].some(([path, text]) => mcpServerNames(path, text).includes(ATLAS_SERVER));
}
