/** The two `VaultDoc` fields needed here, declared locally to avoid a sideways entity import. */
interface VaultDocRef {
  path: string;
  slug: string;
}

/**
 * Which AI tool reads which instruction file, plus drift checks. The app's Harness tab and
 * `pnpm agents:check` (`.agents/check-instructions.mjs`) both classify through this module.
 * Detection and display only; nothing is written.
 */

export const CODEX_PROJECT_DOC_CAP_BYTES = 32 * 1024;

const CLAUDE_SKILLS_PREFIX = '.claude/skills/';
const AGENTS_SKILLS_PREFIX = '.agents/skills/';
const CLAUDE_AGENTS_PREFIX = '.claude/agents/';
const AGENTS_AGENTS_PREFIX = '.agents/agents/';

type AgentFileKind =
  /** A file telling an agent what it may not see; not counted as a guide. */
  | 'exclusion'
  | 'instructions'
  | 'rules'
  | 'skill'
  | 'agent'
  | 'config'
  | 'mcp-config';

export type AgentTool =
  | 'claude-code'
  | 'codex'
  | 'cursor'
  | 'antigravity'
  | 'gemini-cli'
  | 'copilot';

type AgentDriftCheckStatus = 'ok' | 'drift' | 'not-applicable';

/** `gemini-cli` stays beside `antigravity`: paid Gemini Code Assist and API access still reach it. */
export const AGENT_TOOL_LABELS: Readonly<Record<AgentTool, string>> = Object.freeze({
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  antigravity: 'Antigravity CLI',
  'gemini-cli': 'Gemini CLI',
  copilot: 'Copilot',
});

interface AgentFileRule {
  readonly id: string;
  readonly kind: AgentFileKind;
  readonly tools: readonly AgentTool[];
  readonly pattern: RegExp;
}

const MCP_TOOL_RE = /\bmcp__([a-z0-9][a-z0-9_-]*)__[a-z0-9_]+/gi;

/** Codex TOML section headers read without a parser; `[mcp_servers.name.env]` still names `name`. */
const TOML_MCP_SECTION_RE =
  /^[ \t]*\[[ \t]*(?:mcp_servers|"mcp_servers"|'mcp_servers')[ \t]*\.[ \t]*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))/gm;

const MCP_JSON_PATH = '.mcp.json';
const CODEX_CONFIG_PATH = '.codex/config.toml';

/** The MCP servers a config file names, in its order; none for any other file and for one that cannot be parsed. O(text). */
export function mcpServerNames(path: string, text: string): string[] {
  if (path === CODEX_CONFIG_PATH) {
    return [...new Set([...text.matchAll(TOML_MCP_SECTION_RE)].map((match) => (match[1] ?? match[2] ?? match[3])!))];
  }
  if (path !== MCP_JSON_PATH) return [];
  try {
    const servers = (JSON.parse(text) as { mcpServers?: unknown } | null)?.mcpServers;
    return servers && typeof servers === 'object' ? Object.keys(servers) : [];
  } catch {
    return [];
  }
}

const NON_ENGLISH_SCRIPT_RE =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/gu;

/** Exported so `entities/harness-inventory` can cite a source for every (rule, tool) claim; mirrors the CLI table. */
export const AGENT_FILE_RULES: readonly AgentFileRule[] = Object.freeze([
  { id: 'claude-md', kind: 'instructions', tools: ['claude-code'], pattern: /^CLAUDE\.md$/ },
  { id: 'agents-md', kind: 'instructions', tools: ['codex', 'cursor', 'antigravity', 'gemini-cli', 'copilot'], pattern: /^AGENTS\.md$/ },
  { id: 'gemini-md', kind: 'instructions', tools: ['antigravity', 'gemini-cli'], pattern: /^GEMINI\.md$/ },
  // One level only; deeper copies such as `templates/starter-vault/en/AGENTS.md` are starter data.
  { id: 'nested-agents-md', kind: 'instructions', tools: ['codex', 'cursor', 'antigravity', 'gemini-cli', 'copilot'], pattern: /^[^/]+\/AGENTS\.md$/ },
  { id: 'claude-rules', kind: 'rules', tools: ['claude-code'], pattern: /^\.claude\/rules\/.+\.md$/ },
  { id: 'claude-skills', kind: 'skill', tools: ['claude-code'], pattern: /^\.claude\/skills\/.+/ },
  { id: 'claude-agents', kind: 'agent', tools: ['claude-code'], pattern: /^\.claude\/agents\/.+/ },
  { id: 'agents-skills', kind: 'skill', tools: ['codex'], pattern: /^\.agents\/skills\/.+/ },
  { id: 'agents-agents', kind: 'agent', tools: ['codex'], pattern: /^\.agents\/agents\/.+/ },
  // `.cursorrules` is ignored in agent mode; `.cursor/rules/*.mdc` is current.
  { id: 'cursor-rules', kind: 'rules', tools: ['cursor'], pattern: /^\.cursor\/rules\/.+\.mdc$/ },
  { id: 'cursorrules', kind: 'rules', tools: ['cursor'], pattern: /^\.cursorrules$/ },
  { id: 'copilot-instructions', kind: 'instructions', tools: ['copilot'], pattern: /^\.github\/copilot-instructions\.md$/ },
  { id: 'claude-hooks', kind: 'config', tools: ['claude-code'], pattern: /^\.claude\/hooks\/.+/ },
  { id: 'claude-settings', kind: 'config', tools: ['claude-code'], pattern: /^\.claude\/settings\.json$/ },
  { id: 'codex-dir', kind: 'config', tools: ['codex'], pattern: /^\.codex\/.+/ },
  { id: 'mcp-json', kind: 'mcp-config', tools: ['claude-code', 'cursor'], pattern: /^\.mcp\.json$/ },
  /*
   * Exclusion files, one product each (sources in `guide-citations.ts`): `.cursorignore` and
   * `.cursorindexingignore` Cursor, `.codeiumignore` Windsurf, `.aiexclude` Gemini Code Assist
   * (not Gemini CLI), `.aiignore` JetBrains. `tools` stays empty for products outside `AgentTool`.
   * `.claudeignore`, `.windsurfignore` and `.agentignore` are absent on purpose: no product reads them.
   */
  { id: 'cursor-ignore', kind: 'exclusion', tools: ['cursor'], pattern: /^\.cursorignore$/ },
  { id: 'cursor-indexing-ignore', kind: 'exclusion', tools: ['cursor'], pattern: /^\.cursorindexingignore$/ },
  { id: 'codeium-ignore', kind: 'exclusion', tools: [], pattern: /^\.codeiumignore$/ },
  { id: 'ai-exclude', kind: 'exclusion', tools: [], pattern: /^\.aiexclude$/ },
  { id: 'ai-ignore', kind: 'exclusion', tools: [], pattern: /^\.aiignore$/ },
  { id: 'gemini-ignore', kind: 'exclusion', tools: ['gemini-cli'], pattern: /^\.geminiignore$/ },
] satisfies AgentFileRule[]);

export interface AgentFileEntry {
  path: string;
  content?: string | null;
  bytes?: number;
}

interface AgentFileRecord {
  path: string;
  ruleId: string;
  kind: AgentFileKind;
  tools: AgentTool[];
  bytes: number;
  drift: string[];
}

export interface AgentDriftFinding {
  check: string;
  code: string;
  path: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface AgentFilesAnalysis {
  records: AgentFileRecord[];
  checks: {
    claudeAgentsBridge: { status: AgentDriftCheckStatus };
    skillCopy: {
      status: AgentDriftCheckStatus;
      comparedFiles: number;
      divergedFiles: number;
      oneSidedFiles: number;
      sharedSkills: string[];
      claudeOnlySkills: string[];
      agentsOnlySkills: string[];
    };
    agentCopy: {
      status: AgentDriftCheckStatus;
      comparedFiles: number;
      divergedFiles: number;
      oneSidedFiles: number;
    };
    atRefs: {
      status: AgentDriftCheckStatus;
      refsChecked: number;
      missingRefs: number;
      unverifiedRefs: number;
    };
    agentLanguage: {
      status: AgentDriftCheckStatus;
      scannedFiles: number;
      flaggedFiles: number;
      codePoints: number;
    };
    mcpGrants: {
      status: AgentDriftCheckStatus;
      briefsChecked: number;
      grantsChecked: number;
      undeclaredServers: string[];
      unparseableConfigs: string[];
    };
    codexSizeCap: {
      status: AgentDriftCheckStatus;
      agentsMdBytes: number | null;
      nestedFiles: number;
      worstNestedPath: string | null;
      worstCaseBytes: number | null;
      capBytes: number;
    };
  };
  drift: AgentDriftFinding[];
  summary: {
    files: number;
    byTool: Record<string, number>;
    byKind: Record<string, number>;
    driftCount: number;
    checkStatuses: Record<string, AgentDriftCheckStatus>;
  };
}

export function classifyAgentFilePath(
  path: string,
): { ruleId: string; kind: AgentFileKind; tools: AgentTool[] } | null {
  for (const rule of AGENT_FILE_RULES) {
    if (rule.pattern.test(path)) {
      return { ruleId: rule.id, kind: rule.kind, tools: [...rule.tools] };
    }
  }
  return null;
}

const AT_REF_EXTENSIONS = Object.freeze([
  '.md', '.mdc', '.mjs', '.js', '.ts', '.tsx', '.json', '.toml', '.sh', '.yml', '.yaml',
]);

const AT_REF_RE = /(?:^|[\s(`"'])@([A-Za-z0-9._/-]+)/gm;

/** Boundary rules (no emails, npm scopes or CSS at-rules) match the CLI twin. */
export function extractAtRefs(content: string | null | undefined): Array<{ ref: string; line: number }> {
  const out: Array<{ ref: string; line: number }> = [];
  const seen = new Set<string>();
  const lines = String(content ?? '').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    AT_REF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = AT_REF_RE.exec(lines[i])) !== null) {
      const ref = match[1].replace(/[.,;:]+$/, '');
      if (!AT_REF_EXTENSIONS.some((ext) => ref.endsWith(ext))) continue;
      if (seen.has(ref)) continue;
      seen.add(ref);
      out.push({ ref, line: i + 1 });
    }
  }
  return out;
}

function utf8ByteLength(content: string): number {
  return new TextEncoder().encode(content).length;
}

function entryBytes(entry: AgentFileEntry): number {
  if (typeof entry.bytes === 'number') return entry.bytes;
  return utf8ByteLength(String(entry.content ?? ''));
}

const MARKDOWN_LINK_TARGET = /(\]\()([^()\s]+)(?=\))/;

/**
 * Two copies say the same when their text is equal, or when they differ only in how a Markdown link
 * spells its target and both spellings reach one file: each copy writes the path from its own folder.
 */
function givesSameGuidance(pathA: string, textA: string, pathB: string, textB: string): boolean {
  if (textA === textB) return true;
  const a = textA.split(MARKDOWN_LINK_TARGET);
  const b = textB.split(MARKDOWN_LINK_TARGET);
  const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
  return a.length === b.length && a.every((part, index) => {
    const other = b[index]!;
    if (part === other) return true;
    if (index % 3 !== 2) return false;
    const reached = normalizePath(folderOf(pathA) + part);
    return reached !== null && reached === normalizePath(folderOf(pathB) + other);
  });
}

function normalizePath(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join('/');
}

function dirnamePath(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function hasClaudeAgentsImport(content: string | null | undefined): boolean {
  const withoutFences = String(content ?? '').replace(/```[\s\S]*?```/g, '');
  const withoutInlineCode = withoutFences.replace(/`[^`\n]*`/g, '');
  return /(^|\s)@AGENTS\.md(?=\s|$)/m.test(withoutInlineCode);
}

interface InternalRecord extends AgentFileRecord {
  entry: AgentFileEntry;
}

interface AnalyzeAgentFilesInput {
  files: AgentFileEntry[];
  existingPaths?: string[];
  unverifiablePrefixes?: string[];
  verifiableExtensions?: string[] | null;
  /** Off by default so another repository is never held to this repository's language policy. */
  requireEnglish?: boolean;
}

function checkClaudeAgentsBridge(
  recordByPath: Map<string, InternalRecord>,
  existingPathSet: Set<string>,
  drift: AgentDriftFinding[],
): { status: AgentDriftCheckStatus } {
  const claude = recordByPath.get('CLAUDE.md');
  if (!claude) return { status: 'not-applicable' };
  const agentsExists = recordByPath.has('AGENTS.md') || existingPathSet.has('AGENTS.md');
  const hasImport = hasClaudeAgentsImport(claude.entry.content);
  if (hasImport && agentsExists) return { status: 'ok' };
  if (hasImport && !agentsExists) {
    drift.push({
      check: 'claude-agents-bridge',
      code: 'broken-agents-import',
      path: 'CLAUDE.md',
      message: 'CLAUDE.md imports @AGENTS.md but AGENTS.md does not exist',
      detail: { ref: 'AGENTS.md' },
    });
    claude.drift.push('broken-agents-import');
    return { status: 'drift' };
  }
  if (!hasImport && agentsExists) {
    drift.push({
      check: 'claude-agents-bridge',
      code: 'missing-agents-import',
      path: 'CLAUDE.md',
      message:
        'CLAUDE.md does not import @AGENTS.md: Claude Code and AGENTS.md readers see different instructions',
      detail: { ref: 'AGENTS.md' },
    });
    claude.drift.push('missing-agents-import');
    return { status: 'drift' };
  }
  return { status: 'not-applicable' };
}

function markDrift(record: InternalRecord, code: string): void {
  if (!record.drift.includes(code)) record.drift.push(code);
}

function recordsUnder(records: InternalRecord[], prefix: string): Map<string, InternalRecord> {
  const byRelativePath = new Map<string, InternalRecord>();
  for (const record of records) {
    if (record.path.startsWith(prefix)) byRelativePath.set(record.path.slice(prefix.length), record);
  }
  return byRelativePath;
}

// Codes stay literal: `agent-drift-code-messages.contract.test.ts` reads them from this file.
interface CopyTree {
  check: 'skill-copy' | 'agent-copy';
  diverged: { code: string };
  missing: { code: string };
  noun: string;
  claudeDir: string;
  agentsDir: string;
}

const SKILL_TREE: CopyTree = {
  check: 'skill-copy',
  diverged: { code: 'skill-copy-diverged' },
  missing: { code: 'skill-copy-file-missing' },
  noun: 'skill file',
  claudeDir: '.claude/skills',
  agentsDir: '.agents/skills',
};

const AGENT_TREE: CopyTree = {
  check: 'agent-copy',
  diverged: { code: 'agent-copy-diverged' },
  missing: { code: 'agent-copy-file-missing' },
  noun: 'agent brief',
  claudeDir: '.claude/agents',
  agentsDir: '.agents/agents',
};

function compareCopyTrees(
  keys: readonly string[],
  claudeByKey: Map<string, InternalRecord>,
  agentsByKey: Map<string, InternalRecord>,
  tree: CopyTree,
  drift: AgentDriftFinding[],
): { comparedFiles: number; divergedFiles: number; oneSidedFiles: number } {
  let comparedFiles = 0;
  let divergedFiles = 0;
  let oneSidedFiles = 0;
  for (const key of keys) {
    const claude = claudeByKey.get(key);
    const agents = agentsByKey.get(key);
    if (claude && agents) {
      comparedFiles += 1;
      const claudeText = claude.entry.content;
      const agentsText = agents.entry.content;
      const differs = typeof claudeText === 'string' && typeof agentsText === 'string'
        ? !givesSameGuidance(claude.path, claudeText, agents.path, agentsText)
        : claude.bytes !== agents.bytes;
      if (differs) {
        divergedFiles += 1;
        const { code } = tree.diverged;
        drift.push({
          check: tree.check,
          code,
          path: key,
          message: `duplicated ${tree.noun} diverged between ${tree.claudeDir} and ${tree.agentsDir}: ${key}`,
          detail: {
            claudePath: claude.path,
            agentsPath: agents.path,
            claudeBytes: claude.bytes,
            agentsBytes: agents.bytes,
          },
        });
        claude.drift.push(code);
        agents.drift.push(code);
      }
    } else {
      oneSidedFiles += 1;
      const { code } = tree.missing;
      drift.push({
        check: tree.check,
        code,
        path: key,
        message: `${tree.noun} exists in only one of the duplicated trees: ${key}`,
        detail: { presentIn: claude ? tree.claudeDir : tree.agentsDir },
      });
      (claude ?? agents)!.drift.push(code);
    }
  }
  return { comparedFiles, divergedFiles, oneSidedFiles };
}

function copyTreeStatus(
  counts: { divergedFiles: number; oneSidedFiles: number },
  anyCompared: boolean,
): AgentDriftCheckStatus {
  if (counts.divergedFiles > 0 || counts.oneSidedFiles > 0) return 'drift';
  return anyCompared ? 'ok' : 'not-applicable';
}

function checkSkillCopy(records: InternalRecord[], drift: AgentDriftFinding[]) {
  const claudeByRel = recordsUnder(records, CLAUDE_SKILLS_PREFIX);
  const agentsByRel = recordsUnder(records, AGENTS_SKILLS_PREFIX);
  const skillName = (rel: string) => rel.split('/')[0];
  const claudeSkills = new Set([...claudeByRel.keys()].map(skillName));
  const agentsSkills = new Set([...agentsByRel.keys()].map(skillName));
  const sharedSkills = [...claudeSkills].filter((name) => agentsSkills.has(name)).sort();
  const claudeOnlySkills = [...claudeSkills].filter((name) => !agentsSkills.has(name)).sort();
  const agentsOnlySkills = [...agentsSkills].filter((name) => !claudeSkills.has(name)).sort();
  const sharedSet = new Set(sharedSkills);
  const rels = [...new Set([...claudeByRel.keys(), ...agentsByRel.keys()])]
    .filter((rel) => sharedSet.has(skillName(rel)))
    .sort();
  const counts = compareCopyTrees(rels, claudeByRel, agentsByRel, SKILL_TREE, drift);
  const status = copyTreeStatus(counts, sharedSkills.length > 0);
  return { status, ...counts, sharedSkills, claudeOnlySkills, agentsOnlySkills };
}

// Unlike skills, a brief present on one side only is drift: the registry and its reference
// document must both exist.
function checkAgentCopy(records: InternalRecord[], drift: AgentDriftFinding[]) {
  const claudeByName = recordsUnder(records, CLAUDE_AGENTS_PREFIX);
  const agentsByName = recordsUnder(records, AGENTS_AGENTS_PREFIX);
  const names = [...new Set([...claudeByName.keys(), ...agentsByName.keys()])].sort();
  const counts = compareCopyTrees(names, claudeByName, agentsByName, AGENT_TREE, drift);
  return { status: copyTreeStatus(counts, counts.comparedFiles > 0), ...counts };
}

function checkAtRefs(
  records: InternalRecord[],
  knownPaths: { existing: Set<string>; records: Set<string> },
  unverifiable: { prefixes: string[]; extensions: string[] | null },
  drift: AgentDriftFinding[],
) {
  let refsChecked = 0;
  let missingRefs = 0;
  let unverifiedRefs = 0;
  for (const record of records) {
    if (!/\.(md|mdc)$/.test(record.path)) continue;
    if (typeof record.entry.content !== 'string') continue;
    for (const { ref } of extractAtRefs(record.entry.content)) {
      if (ref.includes('*')) continue;
      refsChecked += 1;
      const directory = dirnamePath(record.path);
      const candidates: string[] = [];
      const fileRelative = normalizePath(directory ? `${directory}/${ref}` : ref);
      if (fileRelative) candidates.push(fileRelative);
      const rootRelative = normalizePath(ref);
      if (rootRelative && !candidates.includes(rootRelative)) candidates.push(rootRelative);
      const exists = candidates.some(
        (candidate) => knownPaths.existing.has(candidate) || knownPaths.records.has(candidate),
      );
      if (exists) continue;
      const extUnverifiable =
        Array.isArray(unverifiable.extensions) &&
        !unverifiable.extensions.some((ext) => ref.endsWith(ext));
      const prefixUnverifiable =
        unverifiable.prefixes.length > 0 &&
        candidates.every((candidate) =>
          unverifiable.prefixes.some((prefix) => candidate.startsWith(prefix)),
        );
      if (extUnverifiable || prefixUnverifiable) {
        unverifiedRefs += 1;
        continue;
      }
      missingRefs += 1;
      drift.push({
        check: 'at-refs',
        code: 'at-ref-missing',
        path: record.path,
        message: `@reference target not found: ${ref} (referenced from ${record.path})`,
        detail: { ref },
      });
      markDrift(record, 'at-ref-missing');
    }
  }
  const status: AgentDriftCheckStatus =
    missingRefs > 0 ? 'drift' : refsChecked > 0 ? 'ok' : 'not-applicable';
  return { status, refsChecked, missingRefs, unverifiedRefs };
}

/** English-only agent text: an agent reads a file's whole content, not only its comments. */
function checkAgentLanguage(
  records: InternalRecord[],
  requireEnglish: boolean,
  drift: AgentDriftFinding[],
) {
  // Opt-in: a user's own vault may be Korean.
  if (!requireEnglish) {
    const status: AgentDriftCheckStatus = 'not-applicable';
    return { status, scannedFiles: 0, flaggedFiles: 0, codePoints: 0 };
  }
  let scannedFiles = 0;
  let flaggedFiles = 0;
  let codePoints = 0;
  for (const record of records) {
    if (typeof record.entry.content !== 'string') continue;
    scannedFiles += 1;
    const hits = record.entry.content.match(NON_ENGLISH_SCRIPT_RE);
    if (!hits) continue;
    flaggedFiles += 1;
    codePoints += hits.length;
    const sample = Array.from(new Set(hits)).slice(0, 8).join('');
    drift.push({
      check: 'agent-language',
      code: 'non-english-agent-text',
      path: record.path,
      message:
        `${record.path} carries ${hits.length} non-English code point(s) (${sample}); `
        + 'agent files are English-only because their text is what a blocked or '
        + 'steered agent reads',
      detail: { codePoints: hits.length, sample },
    });
    markDrift(record, 'non-english-agent-text');
  }
  const status: AgentDriftCheckStatus =
    flaggedFiles > 0 ? 'drift' : scannedFiles > 0 ? 'ok' : 'not-applicable';
  return { status, scannedFiles, flaggedFiles, codePoints };
}

/**
 * Brief MCP grants, each tree against its own reader's config (`.claude` → `.mcp.json`,
 * `.agents` → `.codex/config.toml`). A config declaring nothing makes every grant undeclared.
 */
function checkMcpGrants(
  records: InternalRecord[],
  recordByPath: Map<string, InternalRecord>,
  drift: AgentDriftFinding[],
) {
  const sources = [
    { prefix: '.claude/agents/', configPath: MCP_JSON_PATH },
    { prefix: '.agents/agents/', configPath: CODEX_CONFIG_PATH },
  ];

  const undeclared = new Set<string>();
  const unparseableConfigs: string[] = [];
  let briefsChecked = 0;
  let grantsChecked = 0;
  let anyConfig = false;

  for (const source of sources) {
    const configRecord = recordByPath.get(source.configPath);
    const briefs = records.filter(
      (r) => r.path.startsWith(source.prefix) && typeof r.entry.content === 'string',
    );
    if (!configRecord || typeof configRecord.entry.content !== 'string') continue;
    if (briefs.length === 0) continue;
    anyConfig = true;
    briefsChecked += briefs.length;

    const declared = new Set(mcpServerNames(source.configPath, configRecord.entry.content));
    if (declared.size === 0) {
      unparseableConfigs.push(source.configPath);
      drift.push({
        check: 'mcp-grants',
        code: 'mcp-config-unparseable',
        path: source.configPath,
        message:
          `${source.configPath} exists but declares no MCP server: every agent-brief grant in `
          + `${source.prefix} is undeclared and a fresh clone silently loses those tools`,
        detail: { prefix: source.prefix },
      });
      markDrift(configRecord, 'mcp-config-unparseable');
    }

    for (const record of briefs) {
      const frontmatter = (record.entry.content as string).split('\n---')[0];
      const seen = new Set<string>();
      for (const [, server] of frontmatter.matchAll(MCP_TOOL_RE)) {
        grantsChecked += 1;
        if (declared.has(server) || seen.has(server)) continue;
        seen.add(server);
        undeclared.add(server);
        drift.push({
          check: 'mcp-grants',
          code: 'undeclared-mcp-server',
          path: record.path,
          message:
            `${record.path} grants tools from the MCP server "${server}", which `
            + `${source.configPath} does not declare; a fresh clone gets the seat without the `
            + 'tools and no error',
          detail: { server, configPath: source.configPath },
        });
        markDrift(record, 'undeclared-mcp-server');
      }
    }
  }

  if (!anyConfig) {
    const status: AgentDriftCheckStatus = 'not-applicable';
    return { status, briefsChecked: 0, grantsChecked: 0, undeclaredServers: [] as string[], unparseableConfigs: [] as string[] };
  }
  return {
    status: (undeclared.size > 0 || unparseableConfigs.length > 0 ? 'drift' : 'ok') as AgentDriftCheckStatus,
    briefsChecked,
    grantsChecked,
    undeclaredServers: [...undeclared].sort(),
    unparseableConfigs: unparseableConfigs.sort(),
  };
}

// Codex merges AGENTS.md files from the root down the working path and nested files are one
// level deep, so the worst case is root plus the largest nested file, not the sum.
function checkCodexSizeCap(
  records: InternalRecord[],
  recordByPath: Map<string, InternalRecord>,
  drift: AgentDriftFinding[],
) {
  const agents = recordByPath.get('AGENTS.md');
  const nested = records.filter((r) => r.ruleId === 'nested-agents-md');
  const nestedBytes = nested.reduce((max, r) => Math.max(max, r.bytes), 0);
  const worst = nested.reduce<InternalRecord | null>((a, b) => (a && a.bytes >= b.bytes ? a : b), null);
  const worstCaseBytes = agents ? agents.bytes + nestedBytes : null;
  const shared = {
    agentsMdBytes: agents ? agents.bytes : null,
    nestedFiles: nested.length,
    worstNestedPath: worst?.path ?? null,
    worstCaseBytes,
    capBytes: CODEX_PROJECT_DOC_CAP_BYTES,
  };
  if (!agents || worstCaseBytes === null) {
    return { status: 'not-applicable' as AgentDriftCheckStatus, ...shared };
  }
  if (worstCaseBytes > CODEX_PROJECT_DOC_CAP_BYTES) {
    const via = worst ? ` (AGENTS.md ${agents.bytes} + ${worst.path} ${worst.bytes})` : '';
    drift.push({
      check: 'codex-size-cap',
      code: 'agents-md-over-codex-cap',
      path: worst?.path ?? 'AGENTS.md',
      message:
        `the merged Codex instruction set reaches ${worstCaseBytes} bytes${via}: over the `
        + `project_doc_max_bytes default of ${CODEX_PROJECT_DOC_CAP_BYTES}, past which Codex `
        + 'truncates silently',
      detail: shared,
    });
    (worst ?? agents).drift.push('agents-md-over-codex-cap');
    return { status: 'drift' as AgentDriftCheckStatus, ...shared };
  }
  return { status: 'ok' as AgentDriftCheckStatus, ...shared };
}

export function analyzeAgentFiles({
  files,
  existingPaths = [],
  unverifiablePrefixes = [],
  verifiableExtensions = null,
  requireEnglish = false,
}: AnalyzeAgentFilesInput): AgentFilesAnalysis {
  const records: InternalRecord[] = [];
  for (const entry of files) {
    const hit = classifyAgentFilePath(entry.path);
    if (!hit) continue;
    records.push({
      path: entry.path,
      ruleId: hit.ruleId,
      kind: hit.kind,
      tools: hit.tools,
      bytes: entryBytes(entry),
      drift: [],
      entry,
    });
  }
  records.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const recordByPath = new Map(records.map((r) => [r.path, r]));
  const recordPathSet = new Set(records.map((r) => r.path));
  const existingPathSet = new Set(existingPaths);
  const drift: AgentDriftFinding[] = [];

  const claudeAgentsBridge = checkClaudeAgentsBridge(recordByPath, existingPathSet, drift);
  const skillCopy = checkSkillCopy(records, drift);
  const agentCopy = checkAgentCopy(records, drift);
  const atRefs = checkAtRefs(
    records,
    { existing: existingPathSet, records: recordPathSet },
    { prefixes: unverifiablePrefixes, extensions: verifiableExtensions },
    drift,
  );
  const agentLanguage = checkAgentLanguage(records, requireEnglish, drift);
  const mcpGrants = checkMcpGrants(records, recordByPath, drift);
  const codexSizeCap = checkCodexSizeCap(records, recordByPath, drift);

  const byTool: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  for (const record of records) {
    byKind[record.kind] = (byKind[record.kind] ?? 0) + 1;
    for (const tool of record.tools) byTool[tool] = (byTool[tool] ?? 0) + 1;
  }

  const checks = {
    claudeAgentsBridge,
    skillCopy,
    agentCopy,
    atRefs,
    codexSizeCap,
    agentLanguage,
    mcpGrants,
  };
  const publicRecords: AgentFileRecord[] = records.map((record) => ({
    path: record.path,
    ruleId: record.ruleId,
    kind: record.kind,
    tools: record.tools,
    bytes: record.bytes,
    drift: record.drift,
  }));
  return {
    records: publicRecords,
    checks,
    drift,
    summary: {
      files: publicRecords.length,
      byTool,
      byKind,
      driftCount: drift.length,
      checkStatuses: Object.fromEntries(
        Object.entries(checks).map(([name, check]) => [name, check.status]),
      ) as Record<string, AgentDriftCheckStatus>,
    },
  };
}

/** FSA cannot see dot entries, so the agent-file group renders only when the vault is the repo root. */
export function manifestIncludesRepoRoot(docs: Array<Pick<VaultDocRef, 'path'>>): boolean {
  return docs.some((doc) => doc.path === 'CLAUDE.md' || doc.path === 'AGENTS.md');
}

export function selectAgentFileDocs<T extends Pick<VaultDocRef, 'path' | 'slug'>>(docs: T[]): T[] {
  return docs.filter((doc) => classifyAgentFilePath(doc.path) !== null);
}

/** Refs into dot paths or non-`.md` files are `unverified`, not `missing`, because FSA cannot see them. */
export const WEB_SCAN_ANALYZE_OPTIONS = Object.freeze({
  unverifiablePrefixes: Object.freeze(['.']) as unknown as string[],
  verifiableExtensions: Object.freeze(['.md']) as unknown as string[],
});

interface AgentFilesUiRecord {
  slug: string;
  path: string;
  kind: AgentFileKind;
  tools: AgentTool[];
  drift: string[];
}

export interface AgentFilesUiModel {
  records: AgentFilesUiRecord[];
  driftCount: number;
}

export function buildAgentFilesUiModel(
  analysis: AgentFilesAnalysis,
  docs: Array<Pick<VaultDocRef, 'path' | 'slug'>>,
): AgentFilesUiModel {
  const slugByPath = new Map(docs.map((doc) => [doc.path, doc.slug]));
  const records: AgentFilesUiRecord[] = [];
  for (const record of analysis.records) {
    const slug = slugByPath.get(record.path);
    if (!slug) continue;
    records.push({
      slug,
      path: record.path,
      kind: record.kind,
      tools: record.tools,
      drift: record.drift,
    });
  }
  return {
    records,
    driftCount: records.reduce((sum, record) => sum + record.drift.length, 0),
  };
}
