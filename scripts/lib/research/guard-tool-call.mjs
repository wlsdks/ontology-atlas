// The program behind `.claude/hooks/block-refused-source.sh`: reads one tool call on stdin and
// prints a refusal, or nothing when the call may run.

import { readFileSync } from 'node:fs';

import { refusedFetch, setsOverrule } from './command-verdict.mjs';
import { researcherProblem } from './researcher-shell.mjs';
import { OVERRULE_VARIABLE, explainRefusal, judgeUrl, overruledPages } from './source-verdict.mjs';

const SHELL_TOOLS = new Set(['Bash', 'Monitor', 'exec_command', 'functions.exec_command']);

/** The reason to refuse this tool call, or null. */
function refusal(call, env = process.env) {
  const tool = String(call.tool_name ?? '');
  const input = call.tool_input ?? {};
  if (SHELL_TOOLS.has(tool)) {
    const command = String(input.command ?? input.cmd ?? '');
    if (command === '') return null;
    if (setsOverrule(command)) {
      return `${OVERRULE_VARIABLE} is the owner's own switch: it is set when a person starts the session, never by an agent.`;
    }
    if (call.agent_type === 'web-researcher') {
      const problem = researcherProblem(command, { cwd: call.cwd ?? process.cwd() });
      if (problem) return `The web-researcher reads pages that may try to give orders, so it runs reading commands only: ${problem}.`;
    }
    const found = refusedFetch(command, { env });
    return found && `${explainRefusal(found)} If the command only mentions the site and fetches something else, run the two apart.`;
  }
  const addresses = [input.url, ...(Array.isArray(input.urls) ? input.urls : [])].filter((url) => typeof url === 'string' && url !== '');
  for (const address of addresses) {
    if (overruledPages(env).includes(address)) continue;
    const verdict = judgeUrl(address);
    if (verdict.refused) return explainRefusal(verdict);
  }
  return null;
}

let reason;
try {
  reason = refusal(JSON.parse(readFileSync(0, 'utf8')));
} catch (error) {
  // A guard that cannot read its input refuses instead of letting the call through.
  reason = `The call could not be read (${error.message}).`;
}
if (reason) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `source guard: ${reason}\n\nBasis: docs/research/README.md and scripts/data/research-sources.json.`,
    },
  }));
}
