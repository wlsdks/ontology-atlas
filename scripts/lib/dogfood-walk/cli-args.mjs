// CLI argument + timeout parsing for the dogfood MCP walk.
import { closestDogfoodOption, stripLeadingPnpmSeparator } from "./dogfood-args.mjs";

export function dogfoodUsage() {
  return [
    "Usage:",
    "  pnpm dogfood:help",
    "  pnpm dogfood:walk -- [--help]",
    "  node scripts/dogfood/dogfood-mcp-walk.mjs [--help]",
    "",
    "Runs the source-checkout MCP dogfood walk against this repo's docs/ontology vault.",
    "The walk starts the local MCP stdio server, asks every read tool and query operation,",
    "and exits non-zero when an answer, a refusal, tools/list or the instructions drift.",
    "No positional vault argument is accepted; this script intentionally dogfoods the",
    "repo's own ontology vault.",
    "",
    "Options:",
    "  -h, --help                 Print this help without starting the MCP server.",
    "",
    "Environment:",
    `  OATLAS_DOGFOOD_TIMEOUT_MS   How long to wait for each answer, in milliseconds (default ${DEFAULT_ANSWER_WAIT_MS}).`,
    "                              Example: OATLAS_DOGFOOD_TIMEOUT_MS=90000 pnpm dogfood:walk",
    "",
    "Lighter dogfood gates:",
    "  pnpm dogfood:compile       Fast compile_ontology summary over docs/ontology.",
    "  pnpm dogfood:health        Fail-closed health JSON gate over docs/ontology.",
    "  pnpm dogfood:agent         Claude Code/Codex agent_brief JSON handoff over docs/ontology.",
    "  pnpm dogfood:brief         First-contact workspace_brief JSON snapshot over docs/ontology.",
    "  pnpm dogfood:growth        growth_plan JSON snapshot over docs/ontology.",
    "  pnpm dogfood:maintenance   maintenance_plan JSON snapshot over docs/ontology.",
    "  pnpm dogfood:status        Human-readable health + workspace_brief + maintenance over docs/ontology; ends with [dogfood:status] health:N · workspace-brief:N · maintenance:N and focused hints before pnpm dogfood:walk on failure.",
    "",
    "Focused checks:",
    "  pnpm test:dogfood:args          Shared dogfood shortcut argument helper contract.",
    "  pnpm test:dogfood:script-refs   Shared help/package-script reference + focused filter parser/wrapper summary contract.",
    "  pnpm test:dogfood:status        Narrow dogfood status shortcut runner contract.",
    "  pnpm test:mcp:registration      Narrow source-checkout .mcp.json/.mcp.json.example/.codex/config.toml registration template contract.",
    "  pnpm test:mcp:maintenance       Narrow maintenance_plan filter/cursor/resume/work-queue formatter gates.",
    "  pnpm test:mcp:dogfood           The walk's target selection, step list and answer checks, with its help, argument and timeout handling.",
    "  pnpm test:mcp:dogfood:timeout   Narrow the walk's help, argument and timeout handling.",
    "  pnpm dogfood:test               The same suite through its entry file.",
  ].join("\n");
}

export function parseDogfoodArgs(argv = process.argv.slice(2)) {
  const args = stripLeadingPnpmSeparator(Array.isArray(argv) ? argv : []);
  const help = args.includes("--help") || args.includes("-h");
  const unsupported = args.filter((arg) => arg !== "--help" && arg !== "-h");
  if (help) return { help: true, error: null };
  if (unsupported.length > 0) {
    return {
      help: false,
      error: formatUnsupportedDogfoodArgs(unsupported),
    };
  }
  return { help: false, error: null };
}

function formatUnsupportedDogfoodArgs(args) {
  const values = args.join(", ");
  const suggestion = args.length === 1 ? closestDogfoodOption(args[0], ["--help", "-h"]) : null;
  const suffix = suggestion ? `. Did you mean ${suggestion}?` : "";
  return [
    `dogfood:walk does not accept arguments: ${values}${suffix}`,
    "Run pnpm dogfood:walk -- --help for usage.",
  ].join("\n");
}

// A hang detector, not a budget: the slowest answer, validate_vault's first read, took up to 5 s on
// a 4-vCPU Linux runner and 1.3 s on an 18-core Mac (2026-12-16).
const DEFAULT_ANSWER_WAIT_MS = 30_000;

export function parseDogfoodTimeoutMs(value, fallback = DEFAULT_ANSWER_WAIT_MS) {
  if (value == null || value === "") return fallback;
  if (!/^[1-9]\d*$/.test(String(value))) return false;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : false;
}

export function dogfoodTimeoutErrorMessage(value) {
  const received = value == null ? "undefined" : JSON.stringify(String(value));
  return [
    "OATLAS_DOGFOOD_TIMEOUT_MS must be a positive integer: how long to wait for each answer, in milliseconds.",
    `Received: ${received}.`,
    "Example: OATLAS_DOGFOOD_TIMEOUT_MS=90000 pnpm dogfood:walk",
  ].join("\n");
}
