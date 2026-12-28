// Answers the app's read of the opened folder's own agent files (`scan_agent_files` with `ownFolder`)
// for a folder on disk, by the Rust scan the app runs. Every other scan goes on to the faked runtime.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { askAgentFileScan } from "./agent-file-scan-program.mjs";

const FILES = ["AGENTS.md", "CLAUDE.md", ".mcp.json", ".codex/config.toml", ".claude/settings.json"];
const FOLDERS = [".claude/skills", ".claude/rules", ".claude/agents", ".agents/skills"];

/** The files at `directory` the scan may name, by path; a link is left out. */
export function readOwnAgentFiles(directory) {
  const files = {};
  const walk = (relative) => {
    if (!existsSync(path.join(directory, relative))) return;
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files[child] = readFileSync(path.join(directory, child), "utf8");
    }
  };
  for (const file of FILES) if (existsSync(path.join(directory, file))) files[file] = readFileSync(path.join(directory, file), "utf8");
  FOLDERS.forEach(walk);
  return files;
}

function answerOwnScan(scan) {
  const internals = window.__TAURI_INTERNALS__;
  const inner = internals.invoke.bind(internals);
  internals.invoke = (command, args = {}) => (command === "scan_agent_files" && args.ownFolder ? Promise.resolve(scan) : inner(command, args));
}

export async function ownAgentFileScripts(directory) {
  const answered = await askAgentFileScan({ files: readOwnAgentFiles(directory) });
  if ("error" in answered) throw new Error(answered.error);
  return [{ script: answerOwnScan, arg: answered.ok.scan }];
}
