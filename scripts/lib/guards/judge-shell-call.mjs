// The program behind the shell guards in `.claude/hooks/`: reads one tool call of either host on
// stdin and prints a refusal, or nothing when the call may run. The argument names the guard.

import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Claude's shell tools send `command`, Codex's `cmd`. */
const SHELL_TOOLS = new Set(['Bash', 'Monitor', 'exec_command', 'functions.exec_command']);
/** Only the named guard is loaded. Each path stands in its own `import()`, which the dead-code check follows. */
const VERDICTS = { git: () => import('./git-verdict.mjs'), landing: () => import('./landing-verdict.mjs'), publish: () => import('./publish-verdict.mjs') };

const { guard, refusal } = await VERDICTS[process.argv[2]]();
let reason = null;
try {
  const { tool_name: tool, tool_input: input, cwd = process.cwd() } = JSON.parse(readFileSync(0, 'utf8'));
  // Codex names the folder of one call in `workdir`.
  if (SHELL_TOOLS.has(tool)) reason = refusal(String(input?.command ?? input?.cmd ?? ''), { folder: path.resolve(cwd, input?.workdir ?? '') });
} catch (error) {
  // A guard that cannot read its input refuses instead of letting the call through.
  reason = `The call could not be read: ${error instanceof RangeError ? 'its brackets or quotes are nested too deep' : error.message}.`;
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
