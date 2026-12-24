import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

/**
 * A `#[tauri::command]` without `(async)` runs on the main thread and stops the event loop, which
 * also delivers emitted progress events. Commands that wait on network, subprocess or filesystem
 * must be async; `pick_vault_directory` stays sync because `NSOpenPanel` needs the main thread.
 * Every command that stays sync is named below with its reason, so a new one is a decision.
 * A command that is `(async)` on a plain `fn` runs on a worker of the async runtime instead, and
 * hands that worker on before it waits.
 * An operation of the catalogue names no thread: a query is answered on the main thread and a fetch
 * on the blocking pool, so a read that waits must be declared a fetch.
 */

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const crateSource = join(repoRoot, 'src-tauri/src');

/** Commands whose body waits on something the app does not control. Each must be `(async)`. */
const MUST_NOT_BLOCK_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  { file: 'acp/runtime.rs', fn: 'acp_install_node', because: 'downloads a 52 MB runtime, bounded at 600s' },
  { file: 'acp/runtime.rs', fn: 'acp_install_cli', because: 'waits on npm install, measured at 30-90s' },
  { file: 'acp/runtime.rs', fn: 'acp_prepare_adapter', because: 'waits on the npx adapter download, measured at 2.5 min for 425 MB' },
  { file: 'acp/runtime.rs', fn: 'acp_detect_runtimes', because: 'launches each installed CLI behind a 5s probe' },
  { file: 'acp/runtime.rs', fn: 'acp_diagnose', because: 'runs the login and keychain probes' },
  { file: 'acp/runtime.rs', fn: 'acp_repair', because: 'runs the doctor context, then repairs' },
  { file: 'acp/runtime.rs', fn: 'acp_reset_connection', because: 'waits up to two minutes for a keychain password between two doctor contexts' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_plan', because: 'resolves programs on disk and runs the sign-in probe' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_signed_in', because: 'runs the sign-in probe on the app folder' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_stop', because: 'waits up to a second for the install\'s processes to end' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_stop_sign_in', because: 'waits up to three seconds for the sign-in\'s processes to end' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_run', because: 'downloads Node, runs npm and fetches the adapter, about 300 MB' },
  { file: 'acp/install/setup/commands.rs', fn: 'acp_setup_remove', because: 'waits up to two minutes for a keychain password, then deletes the app\'s folders' },
  { file: 'agent_files/mod.rs', fn: 'scan_agent_files', because: 'lists and reads a repository\'s agent files, each up to 4 MiB' },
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
  { file: 'project_source/screen.rs', fn: 'read_project_source_bindings', because: 'reads a vault file' },
  { file: 'project_source/screen.rs', fn: 'read_project_source', because: 'reads the notes of a project and may walk its code folder' },
  { file: 'project_source/screen.rs', fn: 'propose_project_source', because: 'walks and hashes up to 4000 files / 32 MiB' },
  { file: 'project_source/screen.rs', fn: 'measure_project_source', because: 'walks and hashes up to 4000 files / 32 MiB' },
  { file: 'llm/agent_turn/command.rs', fn: 'agent_turn', because: 'runs a whole agent turn: model round trips, tool calls and the gates between them' },
  { file: 'llm/agent_turn/compile/command.rs', fn: 'compile_turn', because: 'runs a whole Compile turn: model round trips and folder reads' },
  { file: 'vault_agent_tools.rs', fn: 'vault_agent_apply_held', because: 'starts the tool server and waits on a write, bounded at 120s' },
  { file: 'llm/verify.rs', fn: 'secret_verify', because: 'waits on the network to test a key' },
  { file: 'git/remote.rs', fn: 'git_pull', because: 'network git' },
  { file: 'git/remote.rs', fn: 'git_fetch', because: 'network git' },
  { file: 'acp/session.rs', fn: 'acp_start', because: 'runs keychain subprocesses and spawns the adapter' },
  { file: 'acp/session.rs', fn: 'acp_stop', because: 'waits for the process tree to exit' },
  { file: 'acp/session.rs', fn: 'acp_send', because: 'writes to the agent\'s stdin, which waits for as long as the agent does not read' },
  { file: 'vault/walk.rs', fn: 'list_vault_directory', because: 'lists a folder of any size' },
  { file: 'vault/read.rs', fn: 'read_vault_text_file', because: 'reads a file of any size' },
  { file: 'vault/read.rs', fn: 'read_vault_text_tail', because: 'reads the end of a file' },
  { file: 'vault/read.rs', fn: 'read_vault_binary_file', because: 'reads a file of any size' },
  { file: 'vault/library_collections.rs', fn: 'read_library_collections', because: 'reads a vault file' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknowns', because: 'reads every concept document in the vault' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknown_counts', because: 'reads every concept document in the vault' },
  { file: 'vault/for_you.rs', fn: 'for_you_rows', because: 'reads every concept document in the vault' },
  { file: 'vault/for_you.rs', fn: 'for_you_row_count', because: 'reads every concept document in the vault' },
  { file: 'vault/document_answers.rs', fn: 'document_answers', because: 'lists the vault and reads a document' },
  { file: 'vault/map_analysis_record.rs', fn: 'read_map_analysis_record', because: 'reads the end of the map analysis record' },
  { file: 'vault/last_place.rs', fn: 'last_place_read', because: 'resolves the folder and reads the last-places file' },
  { file: 'vault/last_place.rs', fn: 'last_place_write', because: 'syncs the last-places file before its rename' },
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
  { file: 'automations/map_check.rs', fn: 'run_map_check', because: 'reads every concept document and walks Git history for up to 5 minutes' },
  { file: 'organization/mod.rs', fn: 'organization_deliverables', because: 'reads every organization document, the sources they cite and every deliverable' },
  { file: 'organization/mod.rs', fn: 'organization_judge_write', because: 'reads the organization folder and the sources a write cites' },
  { file: 'organization/mod.rs', fn: 'organization_rule', because: 'reads the organization folder and syncs a document' },
  { file: 'organization/mod.rs', fn: 'organization_ask_rule_out', because: 'reads the organization folder' },
  { file: 'organization/mod.rs', fn: 'organization_rule_out', because: 'reads the organization folder and syncs a document' },
  { file: 'organization/mod.rs', fn: 'organization_restore', because: 'reads and syncs a document' },
  { file: 'organization/mod.rs', fn: 'organization_log_read', because: 'reads and syncs the read log' },
  { file: 'organization/hand.rs', fn: 'organization_add_document', because: 'reads the organization folder and creates a document' },
  { file: 'organization/hand.rs', fn: 'organization_add_relation', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_add_reading', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_set_target', because: 'reads the organization folder and the sources it cites, then writes three files' },
  { file: 'organization/hand.rs', fn: 'organization_undo_hand_write', because: 'reads and rewrites or removes the files of a hand write' },
  { file: 'source_search.rs', fn: 'search_source_units', because: 'reads and folds up to 200 sources of 20 MiB in all' },
  { file: 'source_search.rs', fn: 'close_source_search', because: 'frees up to 64 MiB of kept text' },
  { file: 'source_text.rs', fn: 'read_source_units', because: 'reads and unpacks a source up to 100 MiB' },
  { file: 'source_text.rs', fn: 'read_source_passage', because: 'reads and unpacks a source up to 100 MiB' },
  { file: 'library/file_hashing.rs', fn: 'hash_vault_files', because: 'hashes whole scans' },
  { file: 'library/source_import.rs', fn: 'import_source_files', because: 'copies and hashes whole documents' },
  { file: 'library/source_discovery.rs', fn: 'discover_source_candidates', because: 'walks granted roots' },
  { file: 'git/status.rs', fn: 'git_status', because: 'runs up to seven git commands' },
  { file: 'git/enclosing.rs', fn: 'git_enclosing_repository', because: 'reads the binding file and runs git' },
  { file: 'git/commits.rs', fn: 'git_history', because: 'runs git log over up to 1,500 commits' },
  { file: 'git/commits.rs', fn: 'git_diff', because: 'runs git status and git diff' },
  { file: 'git/commits.rs', fn: 'git_commit_diff', because: 'runs git show' },
  { file: 'git/summary_freshness.rs', fn: 'summary_freshness', because: 'runs git log for up to 64 notes' },
  { file: 'git/passages.rs', fn: 'git_passages', because: 'runs git and reads up to 32 MiB of documents' },
  { file: 'git/repository_changes.rs', fn: 'git_repository_changes', because: 'runs git and reads every changed file' },
  { file: 'git/repository_changes.rs', fn: 'git_file_lines', because: 'runs git status and a git diff for each file' },
  { file: 'git/repository_changes.rs', fn: 'git_changed_file_count', because: 'runs git status' },
  { file: 'work_status/mod.rs', fn: 'git_agents_here', because: 'may run claude agents, bounded at 10s' },
  { file: 'git/repository_commit.rs', fn: 'git_commit_chosen', because: 'runs git commit and the hooks of the repository' },
  { file: 'git/repository_commit.rs', fn: 'git_commit_stop', because: 'asks git for the repository' },
  { file: 'app_shell/open_in_editor.rs', fn: 'git_open_in_editor', because: 'runs git status and waits on open' },
  { file: 'git/incoming.rs', fn: 'git_incoming', because: 'runs git log and git diff' },
  { file: 'git/identity.rs', fn: 'git_identity', because: 'runs git config and git log' },
  { file: 'git/identity.rs', fn: 'git_identity_set', because: 'runs git and writes the settings file of the repository' },
  { file: 'git/identity.rs', fn: 'git_identity_undo', because: 'runs git and writes the settings file of the repository' },
  { file: 'git/repository_history.rs', fn: 'git_repository_history', because: 'runs git log, over the whole history for a search' },
  { file: 'git/repository_history/opened.rs', fn: 'git_repository_commit', because: 'runs git log and git diff' },
  { file: 'git/document/version_text.rs', fn: 'git_text_at', because: 'runs git' },
  { file: 'git/document/version_text.rs', fn: 'git_text_before', because: 'runs git' },
  { file: 'git/document.rs', fn: 'git_document_diff', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_recheck_state', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_recheck_diffs', because: 'runs git diff for up to 256 cited files' },
  { file: 'git/recheck.rs', fn: 'git_recheck_marks_hold', because: 'runs git' },
  { file: 'git/recheck.rs', fn: 'git_uncommitted_paths', because: 'runs git status' },
  { file: 'git/recheck.rs', fn: 'git_recheck_commit', because: 'writes documents and runs the commit hooks of the repository' },
  { file: 'git/recheck.rs', fn: 'git_recheck_recover', because: 'reads and writes vault documents' },
  { file: 'git/recheck.rs', fn: 'git_recheck_undo', because: 'writes documents and runs the commit hooks of the repository' },
  { file: 'git/recheck/causes.rs', fn: 'git_recheck_causes', because: 'runs git log' },
  { file: 'git/setup.rs', fn: 'git_probe', because: 'runs git' },
  { file: 'git/setup.rs', fn: 'git_init', because: 'runs git' },
  { file: 'git/remote.rs', fn: 'git_set_remote', because: 'runs git' },
  { file: 'git/document.rs', fn: 'git_restore_file', because: 'runs git' },
  { file: 'git/discard.rs', fn: 'git_discard_ask', because: 'runs git' },
  { file: 'git/discard.rs', fn: 'git_discard', because: 'runs git and moves a file' },
  { file: 'git/discard.rs', fn: 'git_show_trashed', because: 'starts another program and waits for it' },
  { file: 'git/held_text.rs', fn: 'git_held_texts', because: 'looks for the repository on disk' },
  { file: 'git/held_text.rs', fn: 'git_held_text', because: 'looks for the repository on disk' },
  { file: 'git/held_text.rs', fn: 'git_put_back', because: 'reads and writes a file' },
  { file: 'git/merge_stop.rs', fn: 'git_stopped', because: 'runs git and reads each file in conflict' },
  { file: 'git/merge_stop.rs', fn: 'git_conflict_lines', because: 'runs git and reads a file' },
  { file: 'git/merge_stop.rs', fn: 'git_conflict_image', because: 'runs git and reads up to 8 MiB' },
  { file: 'git/merge_stop.rs', fn: 'git_conflict_settle', because: 'runs git and writes a file' },
  { file: 'git/merge_stop.rs', fn: 'git_merge_finish', because: 'runs git commit and the hooks of the repository' },
  { file: 'git/merge_stop.rs', fn: 'git_merge_abort_ask', because: 'runs git and reads each edited file' },
  { file: 'git/merge_stop.rs', fn: 'git_merge_abort', because: 'runs git and moves files' },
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
  { file: 'vault/edit.rs', fn: 'vault_edit_frontmatter', because: 'reads, edits and syncs a vault file' },
  { file: 'vault/edit.rs', fn: 'vault_edit_body', because: 'reads, edits and syncs a vault file' },
  { file: 'vault/edit.rs', fn: 'vault_edit_new_file', because: 'syncs a new vault file' },
  { file: 'vault/edit.rs', fn: 'vault_edit_rename', because: 'moves a vault file and rewrites the files that link to it' },
  { file: 'vault/edit.rs', fn: 'vault_edit_slug', because: 'is asked per keystroke while a save may be running' },
  { file: 'vault/edit.rs', fn: 'vault_edit_description', because: 'edits a note of any size' },
  { file: 'vault/edit.rs', fn: 'vault_edit_evidence_mark', because: 'edits a note of any size' },
  { file: 'vault/edit.rs', fn: 'vault_edit_patch_preview', because: 'edits a note of any size' },
  { file: 'vault/note_texts.rs', fn: 'read_note_texts', because: 'reads note texts of any size' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknowns_in_texts', because: 'reads note texts of any size' },
  { file: 'library/round_texts.rs', fn: 'read_round_texts', because: 'reads page texts of any size' },
  { file: 'open_vault/listed_folder.rs', fn: 'read_listed_folder', because: 'walks and reads a whole folder' },
  { file: 'open_vault/picked_folder.rs', fn: 'read_picked_folder', because: 'reads the notes a folder may keep its map in' },
  { file: 'vault_agent_tools/code_reach.rs', fn: 'read_code_reach', because: 'asks Git which repository the map stands in' },
  { file: 'open_vault/picked_folder.rs', fn: 'read_project_outline', because: 'lists the names of a whole project' },
  { file: 'vault/edit.rs', fn: 'vault_edit_check_text', because: 'reads every note for a claimed uid' },
  { file: 'vault/edit.rs', fn: 'vault_edit_moved_text', because: 'edits a note of any size' },
  { file: 'vault/edit.rs', fn: 'vault_edit_text', because: 'edits a held text while a save may be running' },
  { file: 'library/page_write_judgement.rs', fn: 'wiki_judge_page_write', because: 'reads the wiki folder' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_prepare', because: 'digests a record of up to 1 MB' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_verify', because: 'digests a record of up to 1 MB' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_parse', because: 'parses a record of up to 1 MB' },
  { file: 'acp/task_baseline.rs', fn: 'acp_task_baseline_capture', because: 'reads and hashes a turn\'s files, each up to 500,000 bytes' },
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
  { file: 'open_vault/search.rs', fn: 'open_vault_search', because: 'ranks every concept of the open folder' },
  { file: 'open_vault/search.rs', fn: 'open_vault_name_filter', because: 'matches every concept or document of the open folder' },
  { file: 'open_vault/search.rs', fn: 'open_vault_similar_title', because: 'compares the title with every concept of its kind' },
  { file: 'open_vault/search.rs', fn: 'open_vault_rank_projects', because: 'scores every project of the open folder' },
  { file: 'open_vault/search/documents.rs', fn: 'open_vault_rank_documents', because: 'ranks every document of the open folder and reads up to 15 of their files' },
  { file: 'app_shell/app_log.rs', fn: 'reveal_app_log_dir', because: 'waits on the file manager, over D-Bus on Linux' },
  { file: 'connectors/runtimes.rs', fn: 'resolve_connector_runtimes', because: 'looks for five programs in every PATH folder' },
  { file: 'work_status/mod.rs', fn: 'work_status_stop_server', because: 'writes a log line and waits for the signalled server to end' },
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
    file: 'library/note_vault.rs',
    fn: 'pick_note_vault',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
  {
    file: 'app_shell/save_text_file.rs',
    fn: 'save_text_file',
    because: 'NSSavePanel must open on the main thread; the one text a screen holds is written when it closes',
  },
  {
    file: 'harness_scopes/mod.rs',
    fn: 'pick_harness_scope_file',
    because: 'NSOpenPanel must open on the main thread and runs its own modal event loop',
  },
];

/** Sync commands that only read memory or hand off a signal, so they never wait on the main thread. */
const NEVER_WAIT_ON_THE_MAIN_THREAD: { file: string; fn: string; because: string }[] = [
  { file: 'app_shell/deep_link.rs', fn: 'take_install_link', because: 'hands over an address held in memory' },
  { file: 'app_shell/quit.rs', fn: 'quit_words_held', because: 'keeps one flag in memory' },
  { file: 'app_shell/quit.rs', fn: 'quit_question_answered', because: 'keeps the answer in memory, or asks the event loop to end' },
  { file: 'acp/runtime.rs', fn: 'acp_install_progress', because: 'reads the last install event kept in memory' },
  { file: 'acp/session.rs', fn: 'acp_fix_agent_start', because: 'reads the fix start kept with the session in memory' },
  { file: 'acp/runtime.rs', fn: 'acp_node_plan', because: 'formats the pinned Node download address' },
  { file: 'acp/runtime.rs', fn: 'acp_install_plan', because: 'formats the pinned install command' },
  { file: 'agent_attention.rs', fn: 'attention_readiness', because: 'asks whether the notification plugin is loaded' },
  { file: 'agent_attention.rs', fn: 'attention_notify', because: 'hands one notification to the system without waiting for it to show' },
  { file: 'agent_attention.rs', fn: 'attention_request', because: 'asks the window for attention, which the main thread serves' },
  { file: 'agent_attention.rs', fn: 'attention_window_focused', because: 'reads the window focus, which the main thread serves' },
  { file: 'vault/map_analysis_record.rs', fn: 'widest_mapped_share', because: 'divides the few counts it is given' },
  { file: 'automations/map_check.rs', fn: 'stop_map_check', because: 'sets the stop flag of a map check' },
  { file: 'open_vault/session.rs', fn: 'open_vault_resync', because: 'hands a resync to the open folder\'s own worker without waiting for it' },
  { file: 'open_vault/parts_in_flight.rs', fn: 'open_vault_part_taken', because: 'counts down the open\'s parts in flight under one lock' },
  { file: 'library/dropped.rs', fn: 'arm_source_drop', because: 'sets one flag' },
  { file: 'library/note_vault.rs', fn: 'stop_note_vault_scan', because: 'sets one flag' },
  { file: 'library/running_imports.rs', fn: 'stop_source_import', because: 'sets the stop flag of a running import' },
  { file: 'llm/agent_turn/command.rs', fn: 'agent_turn_gate', because: 'stores the answer of the tool call a turn waits on and wakes it' },
  { file: 'llm/requests.rs', fn: 'llm_chat_prepare', because: 'registers a request id in memory' },
  { file: 'llm/requests.rs', fn: 'llm_chat_cancel', because: 'signals a request in memory to stop' },
  { file: 'organization/hand.rs', fn: 'organization_relation_choices', because: 'reads a fixed table' },
  { file: 'organization/map.rs', fn: 'organization_map_find', because: 'matches titles the page sent and reads no file' },
  { file: 'update_install.rs', fn: 'update_install_target', because: 'reads the bundle kind the build and its environment name' },
  { file: 'update_offer.rs', fn: 'update_required_system_version', because: 'compares the feed the page sent with the running macOS version' },
  { file: 'vault_agent_tools.rs', fn: 'vault_agent_tools_close', because: 'sends a kill signal without waiting for the call in flight' },
];

/**
 * Sync commands doing brief local work the main thread should not do. Known debt: each should
 * become async, and the list may only shrink (`MAIN_THREAD_DEBT_BASELINE`).
 */
const MAIN_THREAD_DEBT: { file: string; fn: string; because: string }[] = [
  { file: 'acp/session.rs', fn: 'acp_command_verdict', because: 'resolves paths and reads the project binding file' },
  { file: 'app_shell/mod.rs', fn: 'open_external_url', because: 'starts the system opener, without waiting for it' },
  { file: 'meaning_transition_archive.rs', fn: 'observe_meaning_transition_root', because: 'resolves the vault folder and reads its metadata' },
  { file: 'vault/location.rs', fn: 'ensure_default_vault_parent_dir', because: 'creates and resolves a folder' },
];
const MAIN_THREAD_DEBT_BASELINE = 5;

/** Both hand the worker on; the second also makes a quit wait for the body. */
const HANDS_ON = /\bin_place(?:_to_the_end)?\(/;

/**
 * `(async)` commands whose every call stays in the app's memory, so they run on the runtime's
 * worker as they are. Any other hands the worker on with `crate::blocking::in_place`, or with
 * `in_place_to_the_end` where a quit has to wait for it, before it waits: once as many commands wait as the runtime has workers, nothing else on it moves.
 * This file sees a wait only in the command's own file, one call deep. A wait in another file, or
 * a lock another thread keeps while it waits, is for whoever adds a name here to rule out.
 */
const NEVER_WAIT_ON_A_WORKER: { file: string; fn: string; because: string }[] = [
  { file: 'audit_read.rs', fn: 'audit_read_cancel', because: 'drops one reader from the registry, behind a lock no holder keeps across a wait' },
  { file: 'library/round_texts.rs', fn: 'read_round_texts', because: 'reads the round out of texts the page sent' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_prepare', because: 'checks and prints one record from its input' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_verify', because: 'checks one record text' },
  { file: 'meaning_transition_archive/record.rs', fn: 'meaning_transition_parse', because: 'parses one record text' },
  { file: 'vault/edit.rs', fn: 'vault_edit_text', because: 'edits the frontmatter of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_moved_text', because: 'rewrites a text the page sent for its new name' },
  { file: 'vault/edit.rs', fn: 'vault_edit_description', because: 'edits the description of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_evidence_mark', because: 'marks the evidence of a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_patch_preview', because: 'previews a patch over a text the page sent' },
  { file: 'vault/edit.rs', fn: 'vault_edit_slug', because: 'derives a slug from a title' },
  { file: 'vault/note_texts.rs', fn: 'read_note_texts', because: 'parses texts the page sent' },
  { file: 'vault/recorded_unknowns.rs', fn: 'recorded_unknowns_in_texts', because: 'reads the unknowns out of texts the page sent' },
  { file: 'work_status/cleanup.rs', fn: 'work_status_cleanup_close', because: 'forgets the offered plan, behind a lock no holder keeps across a wait' },
];

/** Operations answered on the main thread, each with why it never waits. Any other read is a `Fetch`. */
const QUERIES: { operation: string; because: string }[] = [];

/** Steps of `setup` in `lib.rs`, which runs on the main thread before the window shows, so a wait there delays every launch. */
const LAUNCH_STEPS: { file: string; fn: string }[] = [{ file: 'app_shell/tray.rs', fn: 'install_native_tray' }];

function source(file: string): string {
  return readFileSync(join(crateSource, file), 'utf8').replace(/\r\n/g, '\n');
}

function rustFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return rustFiles(path);
    return entry.name.endsWith('.rs') ? [path] : [];
  });
}

/** The operations `body` declares, by kind; its tests declare their own. */
function readsOf(body: string): { queries: string[]; fetches: string[] } {
  const declared = (kind: string) => [...codeOnly(body).matchAll(new RegExp(`^[ \\t]*impl(?:<[^\\n]*>)? (?:\\w+::)*${kind} for (\\w+)`, 'gm'))].map((match) => match[1]!);
  return { queries: declared('Query'), fetches: declared('Fetch') };
}

const COMMAND_ATTRIBUTE = /^[ \t]*#\[tauri::command\b/gm;
/** The attribute, any attributes or comments rustfmt keeps between it and the `fn`, then the `fn`. */
const COMMAND_DEFINITION =
  /^[ \t]*#\[tauri::command(\([^)]*\))?\][ \t]*\n(?:[ \t]*(?:#\[[^\n]*\]|\/\/[^\n]*)[ \t]*\n)*[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?(async[ \t]+)?fn[ \t]+(\w+)/gm;

interface CommandDefinition {
  file: string;
  fn: string;
  sync: boolean;
  /** `(async)` on a plain `fn`: Tauri runs the body on a worker of the async runtime. */
  onWorker: boolean;
}

/** Every command in `body`, and how many command attributes it holds, so none escapes the parse. */
function commandsOf(file: string, body: string): { commands: CommandDefinition[]; attributes: number } {
  const commands = [...body.matchAll(COMMAND_DEFINITION)].map((match) => ({
    file,
    fn: match[3],
    sync: !match[1]?.includes('async') && !match[2],
    onWorker: Boolean(match[1]?.includes('async')) && !match[2],
  }));
  return { commands, attributes: body.match(COMMAND_ATTRIBUTE)?.length ?? 0 };
}

function everyCommand(): { commands: CommandDefinition[]; attributes: number } {
  const found = rustFiles(crateSource).map((path) => commandsOf(relative(crateSource, path), source(relative(crateSource, path))));
  return {
    commands: found.flatMap(({ commands }) => commands),
    attributes: found.reduce((sum, { attributes }) => sum + attributes, 0),
  };
}

/** Comments and string or char literals, so a word inside one is never read as a call. */
const NOT_CODE =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^\\"])*"|'(?:\\u\{[0-9a-fA-F]+\}|\\.|[^\\'\n])'/g;

function codeOnly(text: string): string {
  return text.replace(NOT_CODE, '""');
}

/** Each body of a `fn name` in `body`: rustfmt closes it on the first `}` line at the `fn`'s indent. */
function functionBodies(body: string, name: string): string[] {
  const lines = body.split('\n');
  const opening = new RegExp(`^(\\s*)(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+${name}\\b`);
  return lines.flatMap((line, index) => {
    const match = opening.exec(line);
    if (!match) return [];
    const end = lines.findIndex((closing, at) => at > index && closing === `${match[1]}}`);
    return end === -1 ? [] : [lines.slice(index, end + 1).join('\n')];
  });
}

/** Calls that wait on something outside the app's memory. */
const BLOCKING_CALLS: { pattern: RegExp; waitsOn: string }[] = [
  { pattern: /\.(?:write_all|read_to_end|read_to_string|read_line)\(|\.flush\(\)/, waitsOn: 'a stream' },
  { pattern: /\bCommand::new\(|\.(?:wait|wait_with_output|output)\(\)/, waitsOn: 'a program' },
  { pattern: /\bfs::|\bFile::(?:open|create)\(|\bcanonicalize\(/, waitsOn: 'the disk' },
  { pattern: /\.(?:recv|join|blocking_recv)\(\)|\.recv_timeout\(|\bthread::sleep\(|\bblock_on\(/, waitsOn: 'another thread' },
  { pattern: /\.(?:get_password|set_password|delete_credential)\(/, waitsOn: 'the Keychain' },
];

/**
 * What a command's own body, or the body of a function of its own file that it calls, waits on.
 * One step deep: it refuses a "never waits" reason the code beside it contradicts.
 */
function blockingCallsOf(body: string, fn: string): string[] {
  const [own] = functionBodies(body, fn);
  if (!own) return [`no body found for ${fn}`];
  const ownCode = codeOnly(own);
  const called = new Set([...ownCode.matchAll(/\b([a-z_][a-z0-9_]*)\s*(?:::<[^>]*>)?\(/g)].map((match) => match[1]));
  called.delete(fn);
  const scanned = [
    { name: fn, code: ownCode },
    ...[...called].flatMap((name) => functionBodies(body, name).map((helper) => ({ name, code: codeOnly(helper) }))),
  ];
  return scanned.flatMap(({ name, code }) =>
    BLOCKING_CALLS.filter(({ pattern }) => pattern.test(code)).map(({ waitsOn }) => `${name} waits on ${waitsOn}`),
  );
}

const BUILDS_A_VALUE = new Set(['Err', 'Ok', 'Some', 'into', 'to_string']);

/** Whether a body calls nothing: the answer of a platform that lacks the command. */
function onlyAnswersAConstant(own: string, fn: string): boolean {
  const block = codeOnly(own).split(/\{\n/).slice(1).join('{\n');
  const calls = [...block.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:::<[^>]*>)?\(/g)].map((match) => match[1]);
  return calls.every((name) => name !== fn && BUILDS_A_VALUE.has(name));
}

/**
 * Each body of command `fn` that neither hands its worker on nor only answers a constant, with
 * what it or a helper beside it waits on. A command built per platform has one body for each.
 */
function bodiesHoldingAWorker(body: string, fn: string): { waits: string[] }[] {
  const bodies = functionBodies(body, fn);
  return bodies
    .filter((own) => !HANDS_ON.test(codeOnly(own)) && !onlyAnswersAConstant(own, fn))
    .map((own) => {
      const withoutItsTwins = bodies.filter((twin) => twin !== own).reduce((text, twin) => text.replace(twin, ''), body);
      return { waits: blockingCallsOf(withoutItsTwins, fn) };
    });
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
    for (const { file, fn } of [
      ...MUST_NOT_BLOCK_THE_MAIN_THREAD,
      ...MUST_STAY_ON_THE_MAIN_THREAD,
      ...NEVER_WAIT_ON_THE_MAIN_THREAD,
      ...MAIN_THREAD_DEBT,
    ]) {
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

  it('answers no read on the main thread that is not named here with why it never waits', () => {
    const isTestFile = (path: string) => /(?:^|\/)(?:tests?|\w+_tests)(?:\.rs$|\/)/.test(path);
    const shipped = repositoryFiles('src-tauri')
      .filter((path) => /^src-tauri\/(?:crates\/[^/]+\/)?src\/.+\.rs$/.test(path) && !isTestFile(path))
      .map((path) => readsOf(readFileSync(join(repoRoot, path), 'utf8')));

    expect(shipped.flatMap(({ fetches }) => fetches).length, 'no fetch found').toBeGreaterThanOrEqual(12);
    expect(
      shipped.flatMap(({ queries }) => queries).sort(),
      'a query runs on the main thread, so one that waits on a disk, a program or a lock freezes the window: ' +
        'declare it a `Fetch`, or name it under QUERIES with why it never waits',
    ).toEqual(QUERIES.map(({ operation }) => operation).sort());
  });

  it('tells a query from a fetch by its declaration', () => {
    const declared = 'impl Query for OpenTabs {\n}\nimpl atlas_contract::Fetch for GitLog {\n}\n// impl Query for Commented {\n';
    expect(readsOf(declared)).toEqual({ queries: ['OpenTabs'], fetches: ['GitLog'] });
  });

  it('keeps the folder picker on the main thread', () => {
    for (const { file, fn, because } of MUST_STAY_ON_THE_MAIN_THREAD) {
      expect(commandAttributeOf(source(file), fn), `${file}::${fn} must stay sync — ${because}`).toBe(
        '#[tauri::command]',
      );
    }
  });

  it('names why each command left on the main thread is there', () => {
    const { commands, attributes } = everyCommand();
    expect(commands.length, 'every #[tauri::command] attribute must parse to its fn').toBe(attributes);
    const named = new Set(
      [...MUST_STAY_ON_THE_MAIN_THREAD, ...NEVER_WAIT_ON_THE_MAIN_THREAD, ...MAIN_THREAD_DEBT].map(
        ({ file, fn }) => `${file}::${fn}`,
      ),
    );
    const unnamed = commands.filter(({ sync }) => sync).map(({ file, fn }) => `${file}::${fn}`).filter((key) => !named.has(key));

    expect(
      unnamed,
      'these commands run on the main thread and no list here says why: make each async, or name it ' +
        'under NEVER_WAIT_ON_THE_MAIN_THREAD with what it does',
    ).toEqual([]);
  });

  it('lists only commands that still run on the main thread, and the debt never grows', () => {
    const sync = new Set(everyCommand().commands.filter((command) => command.sync).map(({ file, fn }) => `${file}::${fn}`));
    const moved = [...NEVER_WAIT_ON_THE_MAIN_THREAD, ...MAIN_THREAD_DEBT]
      .map(({ file, fn }) => `${file}::${fn}`)
      .filter((key) => !sync.has(key));

    expect(moved, 'these commands run off the main thread now; drop them from the list').toEqual([]);
    expect(MAIN_THREAD_DEBT.length).toBeLessThanOrEqual(MAIN_THREAD_DEBT_BASELINE);
  });

  it('refuses a "never waits" reason that the command or a helper beside it contradicts', () => {
    const contradicted = NEVER_WAIT_ON_THE_MAIN_THREAD.flatMap(({ file, fn }) =>
      blockingCallsOf(source(file), fn).map((call) => `${file}::${fn}: ${call}`),
    );

    expect(contradicted, 'a command that waits belongs off the main thread').toEqual([]);
  });

  it('waits on no program, file or other thread in a step the launch runs on the main thread', () => {
    const launch = source('lib.rs');
    for (const { fn } of LAUNCH_STEPS) expect(launch, `${fn} is no longer a launch step`).toContain(`${fn}(app)`);
    expect(
      LAUNCH_STEPS.flatMap(({ file, fn }) => blockingCallsOf(source(file), fn).map((call) => `${file}::${fn}: ${call}`)),
    ).toEqual([]);
  });
});

describe('a command that waits hands its async worker on', () => {
  const onWorker = everyCommand().commands.filter((command) => command.onWorker);
  const listed = new Set(NEVER_WAIT_ON_A_WORKER.map(({ file, fn }) => `${file}::${fn}`));

  it('reads the commands that run on a worker', () => {
    expect(onWorker.length, 'no `(async)` command on a plain fn was found').toBeGreaterThan(100);
  });

  it('hands the worker on in every command that is not listed as staying in memory', () => {
    const holding = onWorker
      .filter(({ file, fn }) => !listed.has(`${file}::${fn}`) && bodiesHoldingAWorker(source(file), fn).length > 0)
      .map(({ file, fn }) => `${file}::${fn}`);

    expect(
      [...new Set(holding)],
      'wrap the body in `crate::blocking::in_place(|| { … })`, or, when no call leaves memory, name the ' +
        'command under NEVER_WAIT_ON_A_WORKER with what it does',
    ).toEqual([]);
  });

  it('lists only commands that still run on a worker as they are, none of which waits', () => {
    const stale = NEVER_WAIT_ON_A_WORKER.filter(
      ({ file, fn }) =>
        !onWorker.some((command) => command.file === file && command.fn === fn) || bodiesHoldingAWorker(source(file), fn).length === 0,
    ).map(({ file, fn }) => `${file}::${fn}`);
    const contradicted = NEVER_WAIT_ON_A_WORKER.flatMap(({ file, fn }) =>
      bodiesHoldingAWorker(source(file), fn).flatMap(({ waits }) => waits.map((call) => `${file}::${fn}: ${call}`)),
    );

    const handsOnElsewhere = NEVER_WAIT_ON_A_WORKER.filter(({ file, fn }) =>
      functionBodies(source(file), fn).some((own) => HANDS_ON.test(codeOnly(own))),
    ).map(({ file, fn }) => `${file}::${fn}`);

    expect(stale, 'these hand the worker on, or are no `(async)` command on a plain fn; drop them from the list').toEqual([]);
    expect(handsOnElsewhere, 'a listed name covers every body of its command, and one of these hands on: drop the name').toEqual([]);
    expect(contradicted, 'a command that waits hands its worker on').toEqual([]);
  });

  it('tells a body that hands on from one that does not, and reads what the second waits on', () => {
    const handsOn = [
      '#[tauri::command(async)]',
      'pub fn read(path: String) -> Result<String, String> {',
      '    crate::blocking::in_place(|| fs::read_to_string(path).map_err(|err| err.to_string()))',
      '}',
    ].join('\n');
    const holds = handsOn.replace('crate::blocking::in_place(|| ', '// in_place( only in a comment\n    (').replace('to_string()))', 'to_string())');

    const builtPerPlatform = [
      holds.replace('#[tauri::command(async)]', '#[cfg(not(windows))]\n#[tauri::command(async)]'),
      '#[cfg(windows)]',
      '#[tauri::command(async)]',
      'pub fn read(_path: String) -> Result<String, String> {',
      '    Err(UNSUPPORTED.into())',
      '}',
    ].join('\n');

    expect(bodiesHoldingAWorker(handsOn, 'read')).toEqual([]);
    expect(bodiesHoldingAWorker(handsOn.replace('in_place(', 'in_place_to_the_end('), 'read')).toEqual([]);
    expect(bodiesHoldingAWorker(holds, 'read')).toEqual([{ waits: ['read waits on the disk'] }]);
    expect(bodiesHoldingAWorker(builtPerPlatform, 'read')).toEqual([{ waits: ['read waits on the disk'] }]);
  });
});

describe('the main-thread detector', () => {
  it('reads every command of a file, async or not, between attributes and comments', () => {
    const body = [
      '#[tauri::command]',
      'pub fn plain() {}',
      '#[tauri::command(async)]',
      'pub(crate) fn spawned() {}',
      '#[tauri::command]',
      '#[allow(clippy::too_many_arguments)]',
      '// a note',
      'pub async fn awaited() {}',
    ].join('\n');

    expect(commandsOf('example.rs', body)).toEqual({
      attributes: 3,
      commands: [
        { file: 'example.rs', fn: 'plain', sync: true, onWorker: false },
        { file: 'example.rs', fn: 'spawned', sync: false, onWorker: true },
        { file: 'example.rs', fn: 'awaited', sync: false, onWorker: false },
      ],
    });
  });

  it('finds a wait in a helper of the same file and ignores one named only in a string or comment', () => {
    const body = [
      '#[tauri::command]',
      'pub(crate) fn send(sessions: State<\'_, Sessions>, line: String) -> Result<(), String> {',
      '    // write_all( and fs:: in a comment, "Command::new(" in a string, and a brace: \'{\'',
      '    sessions.send_line(&line)',
      '}',
      '',
      'impl Sessions {',
      '    fn send_line(&self, line: &str) -> Result<(), String> {',
      '        let mut stdin = self.stdin.lock().unwrap();',
      '        stdin.write_all(line.as_bytes()).map_err(|err| format!("write-failed:{err}"))',
      '    }',
      '}',
    ].join('\n');

    expect(blockingCallsOf(body, 'send')).toEqual(['send_line waits on a stream']);
    expect(blockingCallsOf(body.replace('stdin.write_all(line.as_bytes())', 'Ok::<_, String>(line)'), 'send')).toEqual([]);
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
