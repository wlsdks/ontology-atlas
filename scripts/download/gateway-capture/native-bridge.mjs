// The fake Tauri bridge: one handler per native command the app calls, answered
// from the sample library, a real repository and its git history, or, for the
// organization folder, from the organization-documents crate's committed answers.
import { existsSync, statSync } from "node:fs";

import { citedPaths } from "../../design/look/cited-paths.mjs";
import { askHeldFolder, HELD_FOLDER_QUESTIONS, readListedFolder, readPickedFolder, readProjectOutline, resyncOpenFolder, startOpenFolder } from "../../design/look/open-folder-program.mjs";
import { answerProjectSource } from "../../design/look/project-source-program.mjs";
import { ANALYSES, analysesAnswer, askServeProgram, isRecordFetch, RECORD_FILES, recordAnswer, TEXT_COMMANDS } from "../../design/look/source-text-program.mjs";
import { ATLAS_REPOSITORY, MTIME, sha256 } from "./capture-context.mjs";
import * as files from "./fake-filesystem.mjs";
import { branchFacts, changedFileCount, fileLines, mergedCommits, repositoryChanges, repositoryCommit, repositoryHistory } from "./git-screen-answers.mjs";
import {
  commitDiff,
  evidenceTextPairs,
  gitHistory,
  headCommit,
  lastChange,
} from "./repo-history.mjs";

/** A made-up Mac's figures, for the bar at the foot: those of the website's pictures (`work/shop-work.ts`). */
const THIS_COMPUTER = { kind: "read", cpuCores: 5.2, coreCount: 12, memoryUsedBytes: 21 * 1024 ** 3, memoryTotalBytes: 36 * 1024 ** 3, isMemoryShort: false, ports: null };
const BUNDLED_MCP_SERVER = "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp";

/**
 * `repository` is the one the app is shown (this one by default), `folder` the root the first-run door
 * opens (that repository's ontology by default), `answers` the organization commands, by name, for an
 * organization folder, `sourcesAsOf` the moment the source files' history is read as of
 * (`lastChange`), and `runtimes` the coding agents found on this computer (none by default). Only a
 * `repository` with `showsChanges` is asked for its uncommitted files; any other has none in a picture.
 */
export function makeBridge(overlay, unstubbed, { repository = ATLAS_REPOSITORY, folder = repository.vaultRoot, answers = {}, sourcesAsOf = null, runtimes = [] } = {}) {
  const realPath = (root, relativePath) => files.realPath(root, relativePath, repository);
  const listDirectory = (root, relativePath) => files.listDirectory(root, relativePath, overlay, repository);
  const readText = (root, relativePath) => files.readText(root, relativePath, overlay, repository);
  const vaultRootOf = (input) => input.rootPath ?? input.vaultPath ?? folder;
  const analysisFiles = (root) => {
    let entries = [];
    try {
      entries = listDirectory(root, ANALYSES);
    } catch {
      // The folder has no archive.
    }
    return entries.filter(({ kind }) => kind === "file").map(({ name }) => [`${ANALYSES}/${name}`, readText(root, `${ANALYSES}/${name}`)]);
  };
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
  const answerOf = (answered) => {
    if ("error" in answered) throw new Error(answered.error);
    return answered.ok;
  };
  let history = null;
  let historyHead = null;
  /**
   * What Git would say of the folder's notes and the code they cite, read once per commit the
   * repository shown is at: the store's capture commits between two shots in one page.
   */
  const historyFor = async (at) => {
    const head = headCommit(repository);
    if (history && historyHead === head) return history;
    const notes = folderFiles(folder).filter(({ relativePath }) => relativePath.endsWith(".md"));
    const changes = (repoPaths, vaultPaths) =>
      Object.fromEntries(lastChange(repoPaths, vaultPaths, { sourcesAsOf, repository }).map((row) => [row.path, row]));
    const dates = {
      documents: changes([], notes.map(({ relativePath }) => relativePath)),
      cited: changes(citedPaths(notes.map(({ content }) => content)), []),
    };
    // The moved files, named before their texts are read; the texts tell which moved in comments alone.
    const { notes: stale } = await askHeldFolder("open_vault_evidence_states", { at, question: { ask: "stale-notes" }, history: dates });
    const moved = stale.flatMap((note) => note.moved.map((file) => ({ path: file.path, commit: note.commit })));
    history = { ...dates, texts: evidenceTextPairs(moved, repository) };
    historyHead = head;
    return history;
  };
  return async (command, input = {}) => {
    if (Object.hasOwn(answers, command)) return answers[command](input);
    if (TEXT_COMMANDS.includes(command)) return answerOf(await askServeProgram({ ...input, command }));
    if (HELD_FOLDER_QUESTIONS.includes(command)) {
      // The app's own Rust code answers from the folder `site-data serve` holds; a map request and its reply are bytes.
      const asksGit = command === "open_vault_evidence_states" || command === "open_vault_doc_dates";
      const asked = asksGit ? { ...input, history: await historyFor(input.at) } : input;
      const answer = await askHeldFolder(command, command === "open_vault_layout" ? Buffer.from(input.base64, "base64") : asked);
      return answer instanceof Uint8Array ? { binary: Buffer.from(answer) } : answer;
    }
    if (isRecordFetch(command)) {
      let content = null;
      try {
        content = readText(input.vaultPath, RECORD_FILES[command]);
      } catch {
        // The folder has no such file.
      }
      return recordAnswer(command, content);
    }
    switch (command) {
      case "projects_folder_pick":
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
          ...(repository.showsChanges ? branchFacts(repository) : {}),
        };
      case "git_changed_file_count":
        return repository.showsChanges ? changedFileCount(repository) : 0;
      case "git_repository_changes":
        return repositoryChanges(repository);
      case "git_file_lines":
        return fileLines(repository, input);
      case "git_repository_history":
        return repositoryHistory(repository, input);
      case "merged_commits":
        return { kind: "read", ...mergedCommits(repository, input) };
      case "git_repository_commit":
        return repositoryCommit(repository, input.commit);
      case "git_incoming":
        return { commits: [], inFolder: 0, lastCheck: repository.fetchedAt ?? null, shared: [], total: 0, upstream: "origin/main" };
      case "git_identity":
        // The commits here carry this name, so the page has no line to draw.
        return { draw: false, email: "store@example.com", mayBeUnsigned: false, name: "Online Store", setTwice: false, settingsElsewhere: null, source: "person", sourceName: null };
      case "git_held_texts":
        return [];
      case "git_agents_here":
        return { readSerial: 1, openWorktreeId: "main", sessions: [] };
      case "work_status_open_worktree":
        return { stamp: "still", watchedSinceAt: null, lastChangeAt: null };
      case "work_status_set_file_pulse":
      case "work_status_pause_file_pulse":
        return null;
      case "git_history":
        return gitHistory(input.limit, input.path, repository);
      case "summary_freshness":
        return { checked: false, verdicts: [], unavailable: [], cutShort: [] };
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
      case "widest_mapped_share":
        return answerOf(await askServeProgram({ command, lines: input.lines }));
      case "read_listed_folder":
        return readListedFolder(folderFiles(vaultRootOf(input)));
      case "read_picked_folder":
        return readPickedFolder(folderFiles(vaultRootOf(input)));
      case "read_project_outline":
        return readProjectOutline(folderFiles(vaultRootOf(input)), input.of);
      case "git_diff":
        return {
          count: 0,
          files: [],
          diff: "",
          tooLarge: false,
          counts: { added: 0, modified: 0, deleted: 0, renamed: 0, total: 0 },
        };
      case "git_commit_diff":
        return commitDiff(input.hash, repository);
      case "git_document_diff":
        return { path: input.relativePath, diff: "", untracked: false, tooLarge: false };
      case "vault_analyses":
        return analysesAnswer(analysisFiles(input.vaultPath));
      case "git_briefing_repositories":
        return [];
      case "git_briefing_saved_pull_descriptions":
        return { status: "unsupported", pulls: null, omitted: 0, ignored: 0 };
      case "last_work":
        return { kind: "unread", why: "no-history" };
      case "git_change_briefing_patch":
        return { status: "unavailable", patch: "", truncated: false };
      case "plugin:event|listen":
        return Number(input.handler);
      case "plugin:event|unlisten":
        return null;
      case "acp_detect_runtimes":
        return runtimes;
      case "panel_talks":
        return { talks: [], unreadable: 0 };
      case "talk_open":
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
      case "started_work_list":
      case "started_work_lost":
        return { is: "done", value: [] };
      case "acts_cut_off":
        return [];
      case "projects_folder_opened":
        return { number: 1, opened: null };
      case "projects_folder_seen":
        return { number: 1, look: { kind: "whole" }, isOver: true };
      case "projects_folder_as_one":
        return { path: folder };
      case "projects_folder_choices":
        return { choices: [] };
      case "projects_folder_stop":
      case "projects_folder_reopen":
        return null;
      case "hand_is_offered":
        return true;
      case "work_status_this_computer":
        return THIS_COMPUTER;
      case "build_output_rule_news":
        return { runs: 0, gainedBytes: 0 };
      case "open_vault_part_taken":
      case "work_status_set_agent_sessions_read":
      case "work_status_set_load":
      case "quit_words_held":
      case "take_install_link":
      case "plugin:updater|check":
      case "start_vault_watch":
      case "ensure_vault_directory":
      case "log_webview_error":
        return null;
      default:
        // The notices a feature hands the system: a capture has no person to call.
        if (command.startsWith("attention_")) return null;
        unstubbed.add(command);
        throw new Error(`unstubbed native command: ${command}`);
    }
  };
}
