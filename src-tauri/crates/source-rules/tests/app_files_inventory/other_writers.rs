//! The writers no line of `app-files.toml` names: those that write the path their caller gives,
//! whose callers are looked at in their place, and those that write no file of the app's own; and the
//! file names a writer spells without writing that file.

/// Each writes the path it is given, so a call of it is a write call.
pub const PASSES_ON: [&str; 94] = [
    "agent_undo::durable_write::create_empty",
    "agent_undo::durable_write::open_to_append",
    "agent_undo::durable_write::write_durably",
    "agent_undo::undo_store::write_json",
    "confined_files::atomic_write::StagedFile::beside",
    "confined_files::atomic_write::StagedFile::take_place",
    "confined_files::atomic_write::write_atomically",
    "confined_files::durable_write::create_temporary",
    "confined_files::durable_write::write_file_durably",
    "confined_files::durable_write::write_file_durably_with",
    "confined_files::format_folders::mark_opened",
    "confined_files::free_name::rename_to_free_name",
    "confined_files::held_folder::HeldFolder::create_file_checked",
    "confined_files::held_folder::HeldFolder::create_file_with",
    "confined_files::held_folder::HeldFolder::create_first_free_with",
    "confined_files::held_folder::HeldFolder::create_temporary",
    "confined_files::held_folder::HeldFolder::place_first_free",
    "confined_files::held_folder::HeldFolder::write_file_with",
    "confined_files::held_folder::create_new_in",
    "confined_files::held_folder::rename_within",
    "confined_files::held_folder::set_rename",
    "confined_files::own_log::OwnLog::lock_and_open",
    "confined_files::own_log::in_turn::lock_in_turn",
    "confined_files::own_log::lock",
    "confined_files::own_log::open_or_create",
    "confined_files::plain_file::create_append",
    "confined_files::plain_file::create_new",
    "confined_files::plain_file::open_append",
    "confined_files::plain_file::platform::create_append",
    "confined_files::plain_file::platform::create_new",
    "confined_files::plain_file::platform::open_append",
    "confined_files::relative_open::open_relative",
    "confined_files::relative_open::open_through",
    "confined_files::relative_open::open_through_share",
    "confined_files::relative_open::open_units",
    "confined_files::set_aside::set_aside",
    "confined_files::stored_record::has_put_back",
    "confined_files::stored_record::replace_stored",
    "confined_files::stored_record::set_aside_stored",
    "confined_files::vault_sidecar::VaultSidecar::append_line",
    "confined_files::vault_sidecar::VaultSidecar::create_text_exclusive",
    "confined_files::vault_sidecar::VaultSidecar::replace_text",
    "confined_files::write_plan::apply_all_or_nothing",
    "confined_files::write_plan::apply_with_rollback",
    "hardened_git::index_copy::IndexCopy::to_be_written",
    "hardened_git::index_copy::OpenIndex::write_to",
    "agent_setup::install::node::download_with_progress",
    "vault_agent::agent_setup::stable_copy::fill_temp",
    "vault_agent::agent_setup::stable_copy::replace",
    "vault_agent::agent_setup::stable_copy::write_then_rename",
    "vault_archives::analysis_append::publish_exclusively",
    "vault_archives::analysis_append::publish_held",
    "confined_files::folder_entries::create_entry_atomically",
    "confined_files::folder_entries::create_first_free_entry_with",
    "confined_files::folder_entries::publish_entry_with_guard",
    "confined_files::folder_entries::write_entry_atomically_with_guard",
    "confined_files::directory_handles::claim_then_rename_at",
    "confined_files::directory_handles::create_new_file_at",
    "confined_files::directory_handles::rename_over_claimed_at",
    "confined_files::directory_handles::link_then_remove_at",
    "confined_files::directory_handles::move_new_at",
    "git_review::held_text::aside::make_link",
    "git_review::held_text::aside::move_exclusively",
    "git_review::held_text::aside::move_where_nothing_stands",
    "git_accounts::identity::own_config::create_with",
    "document_recheck::recheck::Vault::keep_undone",
    "document_recheck::recheck::Vault::write_over",
    "agent_harness::harness_improve::runtime::store::save",
    "model_calls::embed::builtin::convert::convert",
    "model_calls::embed::builtin::disk::open_for_sync",
    "model_calls::embed::builtin::disk::write_synced",
    "model_calls::embed::builtin::download::open_part",
    "model_calls::llm_audit::log_file::open_audit_file",
    "model_calls::llm_audit::log_file::windows::open_audit_file",
    "vault_archives::meaning_transition_archive::confined::publish_confined",
    "vault_archives::meaning_transition_archive::confined::publish_in_open_parent",
    "granted_vault::grants::record::change_record",
    "granted_vault::grants::save",
    "granted_vault::write::take_name",
    "granted_vault::write::write_noting_conflict",
    "granted_vault::write::write_vault_bytes_after_validation",
    "granted_vault::write::write_vault_bytes_blocking",
    "granted_vault::write::write_moved_vault_text_file",
    "granted_vault::write::write_text_for_person",
    "granted_vault::write::write_vault_text_file_checked",
    "terminal_host::own_folder::OwnFolder::new",
    "terminal_host::own_folder::file_that_may_be_there",
    "terminal_host::own_folder::new_file",
    "vault_index::lifecycle::create_private_file",
    "vault_index::lifecycle::discard_file",
    "vault_index::lifecycle::empty_rows_in_place",
    "vault_index::lifecycle::reset_in_place",
    "vault_index::lifecycle::retire_unattached",
    "vault_index::lifecycle::set_aside_file",
];

/// Each writes, and what it writes is no file of the app's own: the person's Markdown, a file they
/// chose the place of, or none.
pub const NO_APP_FILE: [(&str, &str); 85] = [
    (
        "agent_steps::files::link",
        "a link in the person's worktree, as it stood before an agent changed it",
    ),
    (
        "agent_steps::files::put",
        "a file in the person's worktree, as it stood before an agent changed it",
    ),
    (
        "confined_files::laid_folder::lay_folder",
        "the .gitignore of that folder in a task's worktree, taken away with it",
    ),
    (
        "confined_files::laid_folder::write_new",
        "a rule file in the worktree of a task, taken away when its agent ends",
    ),
    (
        "confined_files::walked_folder::open_from_the_drive",
        "nothing: it opens what is there, to read it",
    ),
    (
        "confined_files::walked_folder::open_name",
        "nothing: it opens what is there, to read it",
    ),
    (
        "hook_relay::windows::connect",
        "the pipe of a run, which it only opens; no file lies there",
    ),
    (
        "machine_calls::macos::inherited::replace_if_socket",
        "/dev/null, which it points a socket Atlas was handed at; it writes no file",
    ),
    (
        "agent_setup::install::node::older::a_program_runs_from",
        "nothing: Windows refuses to open a running program for writing, and that is the question",
    ),
    (
        "confined_files::held_folder::delete_on_close",
        "nothing: it deletes",
    ),
    (
        "confined_files::held_folder::name_is_held",
        "nothing: it looks for a name",
    ),
    (
        "confined_files::held_folder::open_or_create_folder_in",
        "a folder",
    ),
    (
        "confined_files::write_plan::put_back",
        "a note a failed plan had changed",
    ),
    (
        "hardened_git::index_copy::IndexCopy::of",
        "a copy of Git's index in the system's temporary folder, for one question and removed at once",
    ),
    (
        "mcp_server::write_checkpoint::Permit::apply",
        "notes, from an agent",
    ),
    (
        "mcp_server::write_receipts::append",
        "the file named by whoever starts the server; the app's own has the line of `ReceiptsFile`",
    ),
    (
        "vault_archives::undo_commands::PersonWriter::write",
        "the person's own version of a note, on undo",
    ),
    (
        "ontology_atlas::app_shell::save_text_file::fill",
        "the file the person chose in the save panel",
    ),
    (
        "ontology_atlas::app_shell::save_text_file::write_text",
        "the file the person chose in the save panel",
    ),
    (
        "branch_acts::stashes::held_there::MadeWay::undo",
        "that file, back at its own place where the held ones could not come",
    ),
    (
        "branch_acts::stashes::held_there::put_beside",
        "a file in a task's folder that was left half made, renamed beside its own place",
    ),
    (
        "branch_acts::stashes::holding::make_room",
        "a task's folder, given its own name again after a press that was cut off",
    ),
    (
        "branch_acts::stashes::holding::remove_folder",
        "a task's folder, renamed beside its place on the way to be deleted",
    ),
    (
        "branch_acts::stashes::making::copied_index",
        "a copy of Git's index in a folder of the system's temporary one, gone with the press",
    ),
    (
        "branch_acts::stashes::set_aside::Alone::enter",
        "the empty lock file in the Git folder of the repository, which every press of these holds",
    ),
    (
        "branch_acts::stashes::set_aside::Press::stood",
        "the person's file, back at its place or beside it",
    ),
    (
        "branch_acts::stashes::set_aside::Press::take_away",
        "the committed file Atlas laid down, out of the way of the person's again",
    ),
    (
        "branch_acts::stashes::set_aside::Press::write",
        "the list of the files one press sets aside, in the worktree until the press ends",
    ),
    (
        "branch_acts::stashes::set_aside::SetAside::begin",
        "the rule by which Git ignores the folder of files set aside, gone with it",
    ),
    (
        "branch_acts::stashes::set_aside::SetAside::delete",
        "that list, under the name that says the worktree is cleared",
    ),
    (
        "branch_acts::stashes::set_aside::SetAside::take",
        "the person's file, moved aside for a stash, and the committed one in its place",
    ),
    (
        "branch_acts::stashes::set_aside::clear_files",
        "Atlas's copies of committed files, renamed with their folder on the way to be deleted",
    ),
    (
        "branch_acts::stashes::set_aside::copied",
        "a committed file of the repository, on its way to its place",
    ),
    (
        "branch_acts::stashes::set_aside::copied_link",
        "that file, where it is a link",
    ),
    (
        "branch_acts::stashes::set_aside::keep_below",
        "the person's file, kept in the worktree under its own name after a crash",
    ),
    (
        "git_review::discard::act::last_commit_over_trashed",
        "the person's file, out of the Trash again when Git could not write the other",
    ),
    (
        "git_review::document::replacing::Replacing::give_back",
        "the person's document, out of the Trash again when the version could not take its place",
    ),
    (
        "git_review::held_text::aside::Aside::move_back",
        "the person's file, back where it stood",
    ),
    (
        "git_review::held_text::aside::Aside::note_written",
        "beside a file aside in the Git folder, gone with it",
    ),
    (
        "git_review::held_text::aside::Aside::take",
        "the person's file, moved aside for the length of one act",
    ),
    (
        "git_review::held_text::aside::Ready::beside",
        "the person's own text, on its way back into the file it was taken from",
    ),
    (
        "git_review::held_text::aside::Ready::place",
        "that text, into the file",
    ),
    (
        "git_review::held_text::aside::Ready::replace",
        "that text, over the file the person agreed to give up",
    ),
    (
        "git_review::held_text::aside::Ready::with_text",
        "a version of the person's file, beside the place it takes",
    ),
    (
        "git_review::held_text::aside::lock_folder",
        "the lock beside a file aside, with the worktree's place, in its Git folder until the act ends",
    ),
    (
        "git_review::remote::Fetched::note_again",
        "Git's own note of the last fetch, after a pull from the repository itself wrote over it",
    ),
    (
        "git_accounts::identity::own_config::LockedConfig::of",
        "the lock Git itself takes to write the repository's settings, removed or put in their place",
    ),
    (
        "git_accounts::identity::own_config::LockedConfig::take_place",
        "the name and email in the repository's own Git settings, on a press",
    ),
    (
        "git_accounts::identity::own_config::LockedConfig::write_whole",
        "the text those settings had, in that lock, on Undo",
    ),
    (
        "document_recheck::recheck::Vault::write",
        "a note of the recheck, over the text it was read with",
    ),
    (
        "git_review::repository_commit::expected::Expected::of_the_index",
        "a copy of Git's index beside it, removed once the commit was compared",
    ),
    (
        "shown_changes::second_names::Folder::make",
        "the names of the person's files that have a second one in Git's folder while Git merges",
    ),
    (
        "git_calls::index_lock::IndexLock::take",
        "in the folder of that lock, what it says, the commit checked out and the index as it was",
    ),
    (
        "git_calls::index_lock::IndexLock::write",
        "a copy of that index in the folder of the lock",
    ),
    (
        "git_calls::index_lock::folder_beside",
        "who has that folder, beside Git's index",
    ),
    (
        "git_calls::index_lock::put_in_place",
        "Git's index of the person's repository, whole in one move",
    ),
    (
        "git_calls::index_lock::lock",
        "Git's own lock of that index, a link that goes with the step",
    ),
    (
        "git_calls::index_lock::write_lock",
        "the same lock as a file, on a disk without hard links, and a note beside it meanwhile",
    ),
    (
        "shown_changes::second_names::GivesBack::give_back",
        "the person's file, back at its place after a merge Git gave up",
    ),
    (
        "shown_changes::second_names::GivesBack::out_of_the_way",
        "what stood there meanwhile, which goes into Git's folder",
    ),
    (
        "branch_acts::merging::taking_back::note_open",
        "Git's own three notes of an open merge, for one that is in the index already",
    ),
    (
        "shown_changes::second_names::Folder::note",
        "beside those names, the commit that holds the edits Git can see, or what a merge was to bring",
    ),
    (
        "shown_changes::second_names::SecondNames::of",
        "that second name, a link to the same file",
    ),
    (
        "shown_changes::unseen_edits::IndexCopy::of",
        "a copy of Git's index beside it, for one question and removed at once",
    ),
    (
        "shown_changes::unseen_edits::IndexCopy::set_time",
        "nothing: it dates that copy",
    ),
    (
        "agent_harness::harness_improve::memory::writes::keep_with",
        "a note of the agent's memory folder, on Keep",
    ),
    (
        "agent_harness::harness_improve::memory::writes::swap_index",
        "the index of the agent's memory folder, on Keep",
    ),
    (
        "source_library::library::source_copy::copy_source_into",
        "a source the person adds to the vault",
    ),
    (
        "source_library::library::source_copy::create_copy",
        "a source the person adds to the vault",
    ),
    (
        "source_library::library::source_copy::place_source_at",
        "a source the person adds to the vault",
    ),
    (
        "model_calls::embed::builtin::disk::sync_file",
        "nothing: Windows flushes only a handle that may write",
    ),
    ("vault_screens::organization::hand::write_one", "a note"),
    ("vault_screens::organization::write_prepared", "a note"),
    (
        "ontology_atlas::app_shell::update_install::StagedPackage::create",
        "the downloaded update, in Downloads",
    ),
    (
        "ontology_atlas::app_shell::update_install::folder_is_writable",
        "an empty probe beside the AppImage, removed at once",
    ),
    (
        "ontology_atlas::app_shell::update_install::keep_verified_package",
        "the downloaded update, in Downloads",
    ),
    (
        "ontology_atlas::app_shell::update_install::write_new_copy",
        "the downloaded update, in Downloads",
    ),
    (
        "granted_vault::create::create_vault_text_file_after_validation",
        "a note",
    ),
    (
        "vault_screens::open_vault::edit::move_file",
        "a note of the vault, by its slug",
    ),
    (
        "vault_screens::open_vault::edit::save_new_file",
        "a note of the vault, by its slug",
    ),
    (
        "vault_screens::open_vault::edit::write_save",
        "a note of the vault, by its slug",
    ),
    (
        "granted_vault::write::write_vault_text_file",
        "the path the page names: a note, or a file whose line a page file owns",
    ),
    (
        "terminal_host::pseudo_terminal::start",
        "the system's terminal device, `/dev/ptmx`",
    ),
    (
        "workarounds::fix_worktree::repository::renamed",
        "Git's record of where a fix's worktree is, as Atlas renames it to delete it",
    ),
    (
        "ontology_atlas::compositions::tickets::rule::RuleFiles::add_it",
        "the instruction files of the person's repository, `AGENTS.md` and `CLAUDE.md`",
    ),
];

/// A writer, a file name it spells, and what it does with that file in place of writing it.
pub const NAMED_ONLY: [(&str, &str, &str); 14] = [
    (
        "git_calls::index_lock::IndexLock::take",
        "head",
        "writes it into its folder beside Git's index, in no place of the app's own",
    ),
    (
        "git_calls::index_lock::folder_beside",
        "owner",
        "makes it in its folder beside Git's index, in no place of the app's own",
    ),
    (
        "git_calls::index_lock::IndexLock::take",
        "before",
        "writes it into its folder beside Git's index, in no place of the app's own",
    ),
    (
        "git_calls::index_lock::IndexLock::take",
        "lock",
        "writes it into its folder beside Git's index, in no place of the app's own",
    ),
    (
        "branch_acts::stashes::set_aside::Alone::enter",
        "atlas-set-aside.lock",
        "makes it in the Git folder of the person's repository, empty, in no place of the app's own",
    ),
    (
        "hardened_git::index_copy::IndexCopy::of",
        "index.lock",
        "creates one beside its copy of Git's index, in no place of the app's own",
    ),
    (
        "git_history::briefing::prs::cache::confined::Store::open",
        "copies.json",
        "removes another format's once unopened for 30 days",
    ),
    (
        "git_review::held_text::aside::Aside::note_written",
        "written",
        "writes one into the folder of a file aside, in no place of the app's own",
    ),
    (
        "git_review::held_text::aside::lock_folder",
        "in-use",
        "writes one into the folder of a file aside, in no place of the app's own",
    ),
    (
        "git_accounts::identity::own_config::LockedConfig::of",
        "config.lock",
        "creates it as Git does, beside the repository's own settings: Git's file, not the app's",
    ),
    (
        "model_calls::llm_audit::log_file::open_audit_file",
        "llm-audit.jsonl",
        "names it below the folder `llm_audit::append` gives, which its line lists",
    ),
    (
        "shown_changes::second_names::Folder::make",
        "names",
        "writes one into the folder of second names, in Git's own, in no place of the app's own",
    ),
    (
        "vault_index::lifecycle::delete_locked",
        "index.lock",
        "removes it",
    ),
    (
        "workarounds::fix_worktree::repository::renamed",
        "gitdir",
        "says in it where the worktree is now: Git's record in the person's repository",
    ),
];
