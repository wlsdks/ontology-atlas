// The fake Tauri bridge: one handler per native command the app calls, answered
// from the sample library, a real repository and its git history, or, for the
// organization folder, from the organization-documents crate's committed answers.
import { existsSync, statSync } from "node:fs";

import { citedPaths } from "../../design/look/cited-paths.mjs";
import { askLayoutProgram } from "../../design/look/layout-program.mjs";
import { HELD_FOLDER_QUESTIONS, resyncOpenFolder, startOpenFolder } from "../../design/look/open-folder-program.mjs";
import { askAgentFileScan } from "../../design/look/agent-file-scan-program.mjs";
import { answerProjectSource } from "../../design/look/project-source-program.mjs";
import { askServeProgram } from "../../design/look/source-text-program.mjs";
import { ATLAS_REPOSITORY, MTIME, sha256, VAULT_PATH } from "./capture-context.mjs";
import * as files from "./fake-filesystem.mjs";
import {
  changeBriefing,
  commitDiff,
  evidenceTextPairs,
  gitHistory,
  lastChange,
} from "./repo-history.mjs";

const BUNDLED_MCP_SERVER = "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp";

/**
 * `repository` is the one the app is shown (this one by default), `folder` the root the first-run door
 * opens (that repository's ontology by default), `answers` the organization commands, by name, for an
 * organization folder, `sourcesAsOf` the moment the source files' history is read as of
 * (`lastChange`), and `runtimes` the coding agents found on this computer (none by default).
 */
export function makeBridge(overlay, unstubbed, { repository = ATLAS_REPOSITORY, folder = repository.vaultRoot, answers = {}, sourcesAsOf = null, runtimes = [] } = {}) {
  const realPath = (root, relativePath) => files.realPath(root, relativePath, repository);
  const listDirectory = (root, relativePath) => files.listDirectory(root, relativePath, overlay, repository);
  const readText = (root, relativePath) => files.readText(root, relativePath, overlay, repository);
  const vaultRootOf = (input) => input.rootPath ?? input.vaultPath ?? folder;
  /** Every file of the folder under `root`, hidden ones left out, as the app's reader walks it. */
  const folderFiles = (root, relativePath = "") =>
    listDirectory(root, relativePath)
      .filter(({ name }) => !name.startsWith("."))
      .flatMap(({ name, kind }) => {
        const child = relativePath ? `${relativePath}/${name}` : name;
        if (kind === "directory") return folderFiles(root, child);
        try {
          return [{ relativePath: child, mtimeMs: MTIME, content: readText(root, child) }];
        } catch {
          return [];
        }
      });
  /** The app's Rust code reads the folder (`open-folder-program.mjs`); the page hands its messages to the open's channel. */
  const told = async (answer) => {
    if ("error" in answer) throw new Error(answer.error);
    return { openId: answer.ok.openId, messages: answer.ok.messages };
  };
  const askHeld = async (command, input) => {
    const answered = await askServeProgram({ ...input, command });
    if ("error" in answered) throw new Error(answered.error);
    return answered.ok;
  };
  let history = null;
  /** What Git would say of the folder's notes and the code they cite, read once from the repository shown. */
  const historyFor = async (at) => {
    if (history) return history;
    const notes = folderFiles(folder).filter(({ relativePath }) => relativePath.endsWith(".md"));
    const changes = (repoPaths, vaultPaths) =>
      Object.fromEntries(lastChange(repoPaths, vaultPaths, { sourcesAsOf, repository }).map((row) => [row.path, row]));
    const dates = {
      documents: changes([], notes.map(({ relativePath }) => relativePath)),
      cited: changes(citedPaths(notes.map(({ content }) => content)), []),
    };
    // The moved files, named before their texts are read; the texts tell which moved in comments alone.
    const { notes: stale } = await askHeld("open_vault_evidence_states", { at, question: { ask: "stale-notes" }, history: dates });
    const moved = stale.flatMap((note) => note.moved.map((file) => ({ path: file.path, commit: note.commit })));
    history = { ...dates, texts: evidenceTextPairs(moved, repository) };
    return history;
  };
  return async (command, input = {}) => {
    if (Object.hasOwn(answers, command)) return answers[command](input);
    if (command === "open_vault_evidence_states" || command === "open_vault_doc_dates") {
      return askHeld(command, { ...input, history: await historyFor(input.at) });
    }
    if (HELD_FOLDER_QUESTIONS.includes(command)) return askHeld(command, input);
    switch (command) {
      case "pick_vault_directory":
        return folder;
      case "vault_path_exists": {
        const root = vaultRootOf(input);
        const { full, rel } = realPath(root, input.relativePath);
        const onDisk = full !== null && existsSync(full);
        if (input.kind === "directory") {
          if (onDisk && statSync(full).isDirectory()) return true;
          return root === folder && (rel === "" || [...overlay.keys()].some((file) => file.startsWith(`${rel}/`)));
        }
        if (root === folder && overlay.has(rel)) return true;
        return onDisk && statSync(full).isFile();
      }
      case "open_vault_start":
        return told(await startOpenFolder(folderFiles(vaultRootOf(input))));
      case "open_vault_resync":
        return told(await resyncOpenFolder(input.openId));
      // The capture's folder never changes, so a check finds it at its first revision.
      case "open_vault_check":
        return 1;
      case "list_vault_directory":
        return listDirectory(vaultRootOf(input), input.relativePath);
      case "read_vault_text_file":
        return { text: readText(vaultRootOf(input), input.relativePath), lastModified: MTIME };
      case "read_vault_binary_file": {
        const text = readText(vaultRootOf(input), input.relativePath);
        return { base64: Buffer.from(text, "utf8").toString("base64"), lastModified: MTIME };
      }
      case "write_vault_text_file":
      case "create_vault_text_file": {
        const { rel } = realPath(vaultRootOf(input), input.relativePath);
        overlay.set(rel, String(input.content ?? input.contents ?? input.text ?? ""));
        return null;
      }
      case "vault_fingerprint":
        return `capture-${overlay.size}`;
      case "hash_vault_files":
        return (input.relativePaths ?? []).map((relativePath) => {
          try {
            return { relativePath, sha256: sha256(readText(vaultRootOf(input), relativePath)) };
          } catch {
            return { relativePath, sha256: null };
          }
        });
      case "git_probe":
        return { installed: true, version: "git version 2.49.0", platform: "macos" };
      case "git_status":
        return {
          ok: true,
          initialized: true,
          repoRoot: repository.sourceRoot,
          branch: "main",
          upstream: "origin/main",
          changedCount: 0,
          changes: [],
          ahead: 0,
          behind: 0,
          stagedOutsideVault: [],
        };
      case "git_history":
        return gitHistory(input.limit, input.path, repository);
      case "summary_freshness":
        return { checked: false, verdicts: [], unavailable: [] };
      case "read_project_source_bindings":
      case "read_project_source":
      case "propose_project_source":
        // The connected repository is not walked for a picture.
        return answerProjectSource(command, input, {
          readText: async (relativePath) => {
            try {
              return readText(vaultRootOf(input), relativePath);
            } catch {
              return null;
            }
          },
          inspect: async () => null,
        });
      case "read_map_analysis_record":
        return { kind: "absent" };
      case "widest_mapped_share": {
        const answered = await askServeProgram({ command, lines: input.lines });
        if ("error" in answered) throw new Error(answered.error);
        return answered.ok;
      }
      case "git_diff":
        return {
          count: 0,
          files: [],
          diff: "",
          tooLarge: false,
          summary: "ontology snapshot: no concept changes",
          counts: { added: 0, modified: 0, deleted: 0, renamed: 0, total: 0 },
        };
      case "git_commit_diff":
        return commitDiff(input.hash, repository);
      case "git_document_diff":
        return { path: input.relativePath, diff: "", untracked: false, tooLarge: false };
      case "scan_agent_files": {
        const answer = await askAgentFileScan({ ...files.harnessTree(repository), excludedFolder: VAULT_PATH });
        if ("error" in answer) throw answer.error;
        return answer.ok.scan;
      }
      case "read_vault_text_files":
        return {
          binary: vaultTextFrames(
            (input.relativePaths ?? []).map((relativePath) => {
              try {
                return { relativePath, text: readText(vaultRootOf(input), relativePath), error: null };
              } catch (error) {
                return { relativePath, text: null, error: String(error.message ?? error) };
              }
            }),
          ),
        };
      case "read_vault_text_tail":
        return readText(vaultRootOf(input), input.relativePath).split("\n").slice(-input.maxLines).join("\n");
      case "git_change_briefing":
        return changeBriefing(input.startEpoch, input.endEpoch, repository);
      case "git_briefing_repositories":
        return [];
      case "git_briefing_saved_pull_descriptions":
        return { status: "unsupported", pulls: null, omitted: 0, ignored: 0 };
      case "git_change_briefing_patch":
        return { status: "unavailable", patch: "", truncated: false };
      case "plugin:event|listen":
        return Number(input.handler);
      case "plugin:event|unlisten":
        return null;
      case "acp_detect_runtimes":
        return runtimes;
      case "acp_start":
        return new Promise(() => {});
      case "discover_mcp_connectors":
        return { servers: [], problems: [] };
      case "discover_source_candidates":
        return { candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] };
      case "mcp_bundled_server":
        // Where the installed app keeps its MCP server, so a config the app writes is one it accepts.
        return { path: BUNDLED_MCP_SERVER, available: true, reason: null };
      case "secret_status":
      case "connector_secret_status":
        return { provider: input.provider, stored: false, last4: null };
      case "open_vault_layout":
        // The Flat map is laid out by the app's own Rust code, here the program `site-data layout`.
        return { binary: Buffer.from(await askLayoutProgram(Buffer.from(input.base64, "base64"))) };
      case "start_vault_watch":
      case "ensure_vault_directory":
      case "log_webview_error":
        return null;
      default:
        unstubbed.add(command);
        throw new Error(`unstubbed native command: ${command}`);
    }
  };
}

/** The framing `read_vault_text_files` answers; `src/shared/lib/vault-folder/vault-text-frames.ts` decodes it. */
export function vaultTextFrames(reads) {
  const framed = (text) => {
    const bytes = Buffer.from(text, "utf8");
    const length = Buffer.alloc(4);
    length.writeUInt32LE(bytes.length);
    return [length, bytes];
  };
  const count = Buffer.alloc(4);
  count.writeUInt32LE(reads.length);
  const parts = [count];
  for (const read of reads) {
    parts.push(Buffer.of(read.text === null ? 1 : 0), ...framed(read.relativePath));
    if (read.text === null) {
      parts.push(...framed(read.error));
      continue;
    }
    const stamp = Buffer.alloc(8);
    stamp.writeDoubleLE(MTIME);
    parts.push(stamp, ...framed(read.text));
  }
  return Buffer.concat(parts);
}
