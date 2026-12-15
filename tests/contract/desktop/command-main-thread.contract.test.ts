import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A `#[tauri::command]` without `(async)` runs on the main thread and stops the event loop, which
 * also delivers emitted progress events. Commands that wait on network, subprocess or filesystem
 * must be async; `pick_vault_directory` stays sync because `NSOpenPanel` needs the main thread.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/** Commands whose body waits on something the app does not control. Each must be `(async)`. */
const MUST_NOT_BLOCK_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  { file: 'acp/runtime.rs', fn: 'acp_install_node', because: 'downloads a 52 MB runtime, bounded at 600s' },
  { file: 'acp/runtime.rs', fn: 'acp_install_cli', because: 'waits on npm install, measured at 30-90s' },
  { file: 'acp/runtime.rs', fn: 'acp_prepare_adapter', because: 'waits on the npx adapter download, measured at 2.5 min for 425 MB' },
  { file: 'acp/runtime.rs', fn: 'acp_detect_runtimes', because: 'launches each installed CLI behind a 5s probe' },
  { file: 'acp/runtime.rs', fn: 'acp_diagnose', because: 'runs the login and keychain probes' },
  { file: 'acp/runtime.rs', fn: 'acp_repair', because: 'runs the doctor context, then repairs' },
  { file: 'acp/runtime.rs', fn: 'acp_reset_connection', because: 'runs the doctor context twice around a keychain delete' },
  { file: 'harness_source/mod.rs', fn: 'list_harness_source_directory', because: 'lists a folder of any size' },
  { file: 'harness_source/mod.rs', fn: 'read_harness_source_text', because: 'reads a file up to 4 MiB' },
  { file: 'harness_source/mod.rs', fn: 'harness_source_path_exists', because: 'resolves a path on disk' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_state', because: 'reads the ledger, findings and state files of a repository' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_notice_shown', because: 'writes and syncs the state file of a repository' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_check_now', because: 'reads the state file before it asks the check thread' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_keep', because: 'writes a memory note and its index line, then syncs the ledger' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_undo', because: 'restores a memory index and moves a note, then syncs the ledger' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_dismiss', because: 'writes and syncs the dismissed file' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_restore', because: 'writes and syncs the dismissed file' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_choose_memory_folder', because: 'writes and syncs the state file of a repository' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_settings', because: 'sizes every file of the store' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_set_enabled', because: 'writes and syncs the settings file' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_set_interval', because: 'writes and syncs the settings file' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_set_retention', because: 'rewrites every ledger it shortens' },
  { file: 'harness_improve/runtime/commands.rs', fn: 'harness_improve_delete_history', because: 'deletes the ledger, findings and versions of every repository' },
  { file: 'harness_scopes/mod.rs', fn: 'read_harness_scopes', because: 'reads up to 11 settings files and runs git' },
  { file: 'project_source/mod.rs', fn: 'inspect_project_source', because: 'walks and hashes up to 4000 files / 32 MiB' },
  { file: 'llm/chat.rs', fn: 'llm_chat', because: 'waits on the network for a model round trip' },
  { file: 'llm/verify.rs', fn: 'secret_verify', because: 'waits on the network to test a key' },
  { file: 'git/remote.rs', fn: 'git_pull', because: 'network git' },
  { file: 'git/remote.rs', fn: 'git_fetch', because: 'network git' },
  { file: 'git/snapshot.rs', fn: 'git_snapshot', because: 'may push, which is network git' },
  { file: 'acp/session.rs', fn: 'acp_start', because: 'runs keychain subprocesses and spawns the adapter' },
  { file: 'acp/session.rs', fn: 'acp_stop', because: 'waits for the process tree to exit' },
  { file: 'vault/walk.rs', fn: 'vault_fingerprint', because: 'walks the whole vault' },
  { file: 'vault/walk.rs', fn: 'list_vault_directory', because: 'lists a folder of any size' },
  { file: 'vault/read.rs', fn: 'read_vault_text_file', because: 'reads a file of any size' },
  { file: 'vault/read.rs', fn: 'read_vault_text_files', because: 'reads up to 256 files of any size' },
  { file: 'vault/read.rs', fn: 'read_vault_text_tail', because: 'reads the end of a file' },
  { file: 'vault/read.rs', fn: 'read_vault_binary_file', because: 'reads a file of any size' },
  { file: 'vault/library_collections.rs', fn: 'read_library_collections', because: 'reads a vault file' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknowns', because: 'reads every concept document in the vault' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknown_counts', because: 'reads every concept document in the vault' },
  { file: 'organization/mod.rs', fn: 'organization_overview', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/mod.rs', fn: 'organization_meeting_brief', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/mod.rs', fn: 'organization_chart', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/mod.rs', fn: 'organization_report', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/map.rs', fn: 'organization_map', because: 'reads every organization document and the sources they cite, then lays them out' },
  { file: 'organization/map.rs', fn: 'organization_map_ways', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/measures.rs', fn: 'organization_measures', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/flow.rs', fn: 'organization_flow', because: 'reads every organization document and the sources they cite' },
  { file: 'organization/today.rs', fn: 'organization_today', because: 'reads every organization document, the sources they cite and every deliverable' },
  { file: 'organization/today.rs', fn: 'organization_certainty', because: 'reads every organization document and the sources they cite' },
  { file: 'automations.rs', fn: 'list_automations', because: 'walks the folder and reads every automation file' },
  { file: 'organization/mod.rs', fn: 'organization_deliverables', because: 'reads every organization document, the sources they cite and every deliverable' },
  { file: 'organization/mod.rs', fn: 'organization_judge_write', because: 'reads the organization folder and the sources a write cites' },
  { file: 'organization/mod.rs', fn: 'organization_rule', because: 'reads the organization folder and syncs a document' },
  { file: 'organization/mod.rs', fn: 'organization_restore', because: 'reads and syncs a document' },
  { file: 'organization/mod.rs', fn: 'organization_log_read', because: 'reads and syncs the read log' },
  { file: 'organization/hand.rs', fn: 'organization_add_document', because: 'reads the organization folder and creates a document' },
  { file: 'organization/hand.rs', fn: 'organization_add_relation', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_add_reading', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_set_target', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_undo_hand_write', because: 'reads and rewrites or removes the files of a hand write' },
  { file: 'source_text.rs', fn: 'read_source_units', because: 'reads and unpacks a source up to 100 MiB' },
  { file: 'source_text.rs', fn: 'read_source_passage', because: 'reads and unpacks a source up to 100 MiB' },
  { file: 'source_text.rs', fn: 'read_source_outline', because: 'reads and unpacks a source up to 100 MiB' },
  { file: 'library/file_hashing.rs', fn: 'hash_vault_files', because: 'hashes whole scans' },
  { file: 'library/source_import.rs', fn: 'import_source_files', because: 'copies and hashes whole documents' },
  { file: 'library/source_discovery.rs', fn: 'discover_source_candidates', because: 'walks granted roots' },
  { file: 'git/status.rs', fn: 'git_status', because: 'runs up to seven git commands' },
  { file: 'git/enclosing.rs', fn: 'git_enclosing_repository', because: 'reads the binding file and runs git' },
  { file: 'git/commits.rs', fn: 'git_history', because: 'runs git log over up to 1,500 commits' },
  { file: 'git/commits.rs', fn: 'git_diff', because: 'runs git status and git diff' },
  { file: 'git/commits.rs', fn: 'git_commit_diff', because: 'runs git show' },
  { file: 'git/history.rs', fn: 'vault_node_revisions', because: 'runs git' },
  { file: 'git/history.rs', fn: 'vault_node_revision_content', because: 'reads a bounded historical Git body' },
  { file: 'git/evidence.rs', fn: 'git_paths_last_change', because: 'runs git' },
  { file: 'git/evidence/text.rs', fn: 'git_evidence_text_pairs', because: 'runs git and reads up to 256 files of 1 MiB' },
  { file: 'git/document.rs', fn: 'git_document_diff', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_recheck_state', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_recheck_diffs', because: 'runs git diff for up to 256 cited files' },
  { file: 'git/recheck.rs', fn: 'git_recheck_marks_hold', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_uncommitted_paths', because: 'runs git status' },
  { file: 'git/recheck.rs', fn: 'git_recheck_commit', because: 'writes documents and runs the commit hooks of the repository' },
  { file: 'git/recheck.rs', fn: 'git_recheck_recover', because: 'reads and writes vault documents' },
  { file: 'git/recheck.rs', fn: 'git_recheck_undo', because: 'writes documents and runs the commit hooks of the repository' },
  { file: 'git/setup.rs', fn: 'git_probe', because: 'runs git' },
  { file: 'git/setup.rs', fn: 'git_init', because: 'runs git' },
  { file: 'git/remote.rs', fn: 'git_set_remote', because: 'runs git' },
  { file: 'git/document.rs', fn: 'git_restore_file', because: 'runs git' },
  { file: 'connectors.rs', fn: 'discover_mcp_connectors', because: 'parses agent config files of any size' },
  { file: 'analysis_archive.rs', fn: 'read_analysis_record_text', because: 'reads a vault file' },
  { file: 'meaning_transition_archive/read.rs', fn: 'read_meaning_transition_record_text', because: 'reads a vault file' },
  { file: 'meaning_transition_archive/read.rs', fn: 'read_meaning_transition_artifact_text', because: 'reads and digests a vault file' },
  { file: 'vault/write.rs', fn: 'write_vault_text_file', because: 'syncs a file to disk before the rename' },
  { file: 'vault/write.rs', fn: 'remove_vault_entry', because: 'may remove a whole folder' },
  { file: 'vault/write.rs', fn: 'ensure_vault_directory', because: 'creates and syncs folders' },
  { file: 'vault/write.rs', fn: 'vault_path_exists', because: 'resolves a path on disk' },
  { file: 'vault/create.rs', fn: 'create_vault_text_file', because: 'syncs a file to disk before publishing it' },
  { file: 'vault/library_collections.rs', fn: 'write_library_collections', because: 'syncs a vault file under a lock' },
  { file: 'analysis_archive.rs', fn: 'append_analysis_record', because: 'syncs a vault file' },
  { file: 'meaning_transition_archive/append.rs', fn: 'append_meaning_transition_bundle', because: 'syncs up to 33 files' },
  { file: 'secrets.rs', fn: 'secret_set', because: 'may wait on a Keychain prompt' },
  { file: 'secrets.rs', fn: 'secret_clear', because: 'may wait on a Keychain prompt' },
  { file: 'connectors/secrets.rs', fn: 'connector_secret_set', because: 'may wait on a Keychain prompt' },
  { file: 'connectors/secrets.rs', fn: 'connector_secret_status', because: 'may wait on a Keychain prompt' },
  { file: 'connectors/secrets.rs', fn: 'connector_secret_delete', because: 'may wait on a Keychain prompt' },
  { file: 'jev.rs', fn: 'jev_secret_set', because: 'may wait on a Keychain prompt' },
  { file: 'jev.rs', fn: 'jev_secret_clear', because: 'may wait on a Keychain prompt' },
  { file: 'library/reveal.rs', fn: 'reveal_vault_file', because: 'waits on the file manager, over D-Bus on Linux' },
  { file: 'vault/location.rs', fn: 'open_vault_in_finder', because: 'waits on the file manager, over D-Bus on Linux' },
  { file: 'open_vault/layout.rs', fn: 'open_vault_layout', because: 'lays out up to 11,000 concepts, 0.35 s measured at 20,000 files' },
  { file: 'open_vault/mod.rs', fn: 'open_vault_snapshot', because: 'decodes a snapshot body of up to 32 MiB' },
  { file: 'open_vault/search.rs', fn: 'open_vault_search', because: 'ranks every concept of the open folder' },
  { file: 'open_vault/search.rs', fn: 'open_vault_name_filter', because: 'matches every concept or document of the open folder' },
  { file: 'open_vault/search.rs', fn: 'open_vault_similar_title', because: 'compares the title with every concept of its kind' },
  { file: 'open_vault/search.rs', fn: 'open_vault_rank_projects', because: 'parses and ranks up to 2,000 project cards' },
  { file: 'app_shell/app_log.rs', fn: 'reveal_app_log_dir', because: 'waits on the file manager, over D-Bus on Linux' },
];

/** Commands that must stay on the main thread, with the reason they are exceptions. */
const MUST_STAY_ON_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  {
    file: 'vault/location.rs',
    fn: 'pick_vault_directory',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'library/source_picker.rs',
    fn: 'pick_source_files',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'harness_scopes/mod.rs',
    fn: 'pick_harness_scope_file',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
];

function source(file: string): string {
  return readFileSync(join(repoRoot, 'src-tauri/src', file), 'utf8').replace(/\r\n/g, '\n');
}

/** The attribute immediately above the definition, or null when the function is not a command. */
function commandAttributeOf(body: string, fn: string): string | null {
  const match = new RegExp(`(#\\[tauri::command[^\\]]*\\])\\n(?:pub(?:\\(crate\\))? )?(async )?fn ${fn}\\b`).exec(body);
  return match ? (match[2] ? '#[tauri::command(async)]' : match[1]) : null;
}

describe('slow Tauri commands do not hold the macOS main thread', () => {
  it('finds every command this rule names', () => {
    // A renamed or deleted command must fail loudly here rather than silently dropping out of the
    // list — a rule that quietly stops covering something is worse than no rule.
    for (const { file, fn } of [...MUST_NOT_BLOCK_THE_MAIN_THREAD, ...MUST_STAY_ON_THE_MAIN_THREAD]) {
      expect(commandAttributeOf(source(file), fn), `${file}::${fn} is no longer a #[tauri::command]`).not.toBe(
        null,
      );
    }
  });

  it('runs every waiting command off the main thread', () => {
    const blocking = MUST_NOT_BLOCK_THE_MAIN_THREAD.filter(
      ({ file, fn }) => commandAttributeOf(source(file), fn) !== '#[tauri::command(async)]',
    );

    expect(
      blocking.map(({ file, fn, because }) => `${file}::${fn} — ${because}`),
      'these commands wait on something the app does not control, so a bare #[tauri::command] ' +
        'freezes the window and queues every event the wait was supposed to report',
    ).toEqual([]);
  });

  it('keeps the folder picker on the main thread', () => {
    for (const { file, fn, because } of MUST_STAY_ON_THE_MAIN_THREAD) {
      expect(commandAttributeOf(source(file), fn), `${file}::${fn} must stay sync — ${because}`).toBe(
        '#[tauri::command]',
      );
    }
  });
});

it.each([
  ['#[tauri::command]\npub async fn wait()', '#[tauri::command(async)]'],
  ['#[tauri::command(async)]\npub fn wait()', '#[tauri::command(async)]'],
  ['#[tauri::command]\npub fn wait()', '#[tauri::command]'],
  ['#[tauri::command]\npub(crate) async fn wait()', '#[tauri::command(async)]'],
  ['pub async fn wait()', null],
])('classifies native command dispatch from %s', (body, expected) => {
  expect(commandAttributeOf(body, 'wait')).toBe(expected);
});
