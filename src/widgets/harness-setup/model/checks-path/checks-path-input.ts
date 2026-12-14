import { hookEventStep, type HarnessReport } from '@/entities/agent-files';

import type { AgentHookCommand, ChecksPathInput, HostSystem } from './checks-path-types';

/** `navigator.platform` as the system a CI job's runner is compared with. */
export function hostSystemOf(platform: string): HostSystem {
  if (/^mac/i.test(platform)) return 'macos';
  if (/^win/i.test(platform)) return 'windows';
  if (/linux/i.test(platform)) return 'linux';
  return 'unknown';
}

/** Hooks that run after an edit or a reply ends: the only agent hooks that check the work. */
function agentHookCommands(report: HarnessReport): AgentHookCommand[] {
  return report.hookGroups.flatMap((group) =>
    group.hooks
      .filter((hook) => hook.events.split(' · ').some((event) => hookEventStep(event) === 'verification'))
      .map((hook) => ({ hook: hook.events, command: hook.ref.command })),
  );
}

/** The scan's report narrowed to what the Checks path is built from; reads and runs nothing. */
export function checksPathInput(report: HarnessReport, { editCount, platform }: { editCount: number; platform: string }): ChecksPathInput {
  return {
    gitHookTexts: report.gitHookTexts,
    workflowTexts: report.workflowTexts,
    checkScriptCommands: report.checkScriptCommands,
    agentHookCommands: agentHookCommands(report),
    checkProgramsFile: report.checkProgramsFile,
    host: hostSystemOf(platform),
    editCount,
  };
}
