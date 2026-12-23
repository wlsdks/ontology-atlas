// The program behind the shell guards in `.claude/hooks/`: reads one tool call of either host on
// stdin and prints a refusal, or nothing when the call may run. The argument names the guard.

import { readFileSync } from 'node:fs';

/** Claude's shell tools send `command`, Codex's `cmd`. */
const SHELL_TOOLS = new Set(['Bash', 'Monitor', 'exec_command', 'functions.exec_command']);
const VERDICTS = { git: './git-verdict.mjs', landing: './landing-verdict.mjs', publish: './publish-verdict.mjs' };

const { guard, refusal } = await import(VERDICTS[process.argv[2]]);
let reason = null;
try {
  const { tool_name: tool, tool_input: input } = JSON.parse(readFileSync(0, 'utf8'));
  if (SHELL_TOOLS.has(tool)) reason = refusal(String(input?.command ?? input?.cmd ?? ''));
} catch (error) {
  // A guard that cannot read its input refuses instead of letting the call through.
  reason = `The call could not be read: ${error.message}.`;
}
if (reason) {
  const entry = process.env.ATLAS_HOOK_ENTRY || `.claude/hooks/${guard.hook}`;
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `${guard.name}: ${reason}\n\nBasis: ${guard.basis}.\n\nIf the user explicitly asked for this, have them run it themselves in the terminal, or disable ${entry} for that one run.`,
    },
  }));
}
