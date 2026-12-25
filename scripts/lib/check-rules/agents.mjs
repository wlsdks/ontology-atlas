/** Agent instructions and harness: hooks, agent files, PO and skill routing instruments. */

export const rules = [
  {
    order: 590,
    command: 'pnpm test:claude:hooks',
    reason: 'agent hook wiring, a guard, or the commit-message gate changed',
    /* Match the hook directories, not an enumerated file list, so a new hook is covered the day it lands. */
    matches: [
      /^\.claude\/hooks\/.+\.sh$/,
      /^\.claude\/settings\.json$/,
      /^\.codex\/hooks\.json$/,
      /^\.codex\/hooks\/.+\.sh$/,
      /^\.githooks\/commit-msg(?:-[a-z]+\.(?:mjs|off))?$/,
      /^\.gitignore$/,
      /^scripts\/harness\/(?:claude-hooks|commit-map)\.test\.mjs$/,
      /^scripts\/(?:lib\/)?vault\/map-looks\.mjs$/,
      /^scripts\/lib\/vault\/vault-freshness-drift\.mjs$/,
      /^scripts\/lib\/(?:guards|research)\/.+\.mjs$/,
      /^scripts\/data\/research-sources\.json$/,
    ],
  },
  {
    order: 600,
    command: 'pnpm agents:check',
    reason: 'agent instructions changed: per-harness integrity, references, MCP grants, and the Codex cap',
    matches: [
      /^CLAUDE\.md$/,
      /^AGENTS\.md$/,
      /^[^/]+\/AGENTS\.md$/,
      /^\.claude\/(?:agents|skills|hooks|rules)\/.+/,
      /^\.claude\/settings\.json$/,
      /^\.agents\/.+/,
      /^\.codex\/.+/,
      /^\.mcp\.json$/,
      // What the skills' scripts import from a checkout named at run time, so no import shows it.
      /^scripts\/design\/look\/(?:folder-files|open-folder-program)\.mjs$/,
      /^scripts\/lib\/benchmark\/construction-prompts\.mjs$/,
      /^mcp\/scripts\/call-tool\.mjs$/,
    ],
  },
];
