import type {
  AgentFileScan,
  HookConfigFacts,
  ScanProgress,
  ScopeDeclaration,
  SkippedPath,
} from '@/shared/lib/project-source/agent-file-scan-protocol';

import { analyzeAgentFiles, type AgentFilesAnalysis } from './agent-files';

/**
 * The Harness tab's report: the app's scan of the connected repository
 * (`src-tauri/crates/agent-file-scan`), with the classifier's findings over the files it read.
 */

export type HarnessScanProgress = ScanProgress;
export type { HookConfigFacts, ScopeDeclaration };

const PAIR_DRIFT_CODES = new Set([
  'skill-copy-diverged',
  'skill-copy-file-missing',
  'agent-copy-diverged',
  'agent-copy-file-missing',
]);

export function isPairDrift(code: string): boolean {
  return PAIR_DRIFT_CODES.has(code);
}

export interface HarnessReport {
  analysis: AgentFilesAnalysis;
  hookGroups: readonly HookConfigFacts[];
  contents: ReadonlyMap<string, string>;
  /** Skill entry file to what its frontmatter says of the skill. */
  skillDescriptions: ReadonlyMap<string, string>;
  checkScripts: readonly string[];
  declarations: readonly ScopeDeclaration[];
  gitHookFiles: readonly string[];
  workflowFiles: readonly string[];
  /** Git hook name to its text; an unreadable hook is the empty string. */
  gitHookTexts: ReadonlyMap<string, string>;
  /** Workflow path to its text. */
  workflowTexts: ReadonlyMap<string, string>;
  /** Check script name to its command, as `checkScripts` lists them. */
  checkScriptCommands: ReadonlyMap<string, string>;
  checkProgramsFile: { path: string; text: string } | null;
  topLevelFolders: readonly string[];
  /** Paths the source refused one by one, sorted; the counts above leave them out. */
  skipped: readonly SkippedPath[];
}

/** A rule or a guide, by its place: a top-level link to a folder is not counted as one. */
const GUIDE_PLACE = /^(?!\.(?:githooks|github\/workflows)(?:\/|$))(?:\.|.*\.md$)/;

/** Whether a file an agent may read as it starts was left out, so an empty reading says nothing of what it reads. O(skipped). */
export function leavesGuidesOut({ skipped }: Pick<HarnessReport, 'skipped'>): boolean {
  return skipped.some(({ path }) => GUIDE_PLACE.test(path));
}

/** O(the files the scan read). */
export function harnessReportOf(scan: AgentFileScan): HarnessReport {
  const files = scan.files.map(({ path, text, bytes }) => ({ path, content: text, bytes }));
  const gitHookTexts = new Map(scan.gitHooks.map((hook) => [hook.name, hook.text]));
  const workflowTexts = new Map(scan.workflows.map((workflow) => [workflow.path, workflow.text]));
  return {
    analysis: analyzeAgentFiles({ files, existingPaths: files.map((file) => file.path) }),
    hookGroups: scan.hookGroups,
    contents: new Map(scan.files.map((file) => [file.path, file.text])),
    skillDescriptions: new Map(scan.files.flatMap((file) => (file.description ? [[file.path, file.description] as const] : []))),
    checkScripts: scan.checkScripts.map((check) => check.name),
    declarations: scan.declarations,
    gitHookFiles: [...gitHookTexts.keys()].sort(),
    workflowFiles: [...workflowTexts.keys()].sort(),
    gitHookTexts,
    workflowTexts,
    checkScriptCommands: new Map(scan.checkScripts.map((check) => [check.name, check.command])),
    checkProgramsFile: scan.checkPrograms,
    topLevelFolders: scan.topLevelFolders,
    skipped: scan.skipped,
  };
}
