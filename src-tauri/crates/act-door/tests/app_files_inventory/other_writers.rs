//! The writers no line of `app-files.toml` names: those that write the path their caller gives,
//! whose callers are looked at in their place, and those that write no file of the app's own.

/// Each writes the path it is given, so a call of it is a write call.
pub const PASSES_ON: [&str; 46] = [
    "agent_undo::durable_write::write_durably",
    "agent_undo::undo_store::write_json",
    "confined_files::atomic_write::StagedFile::beside",
    "confined_files::atomic_write::StagedFile::take_place",
    "confined_files::atomic_write::write_atomically",
    "confined_files::durable_write::create_temporary",
    "confined_files::durable_write::write_file_durably",
    "confined_files::durable_write::write_file_durably_with",
    "confined_files::held_folder::HeldFolder::create_file_with",
    "confined_files::held_folder::HeldFolder::create_new",
    "confined_files::held_folder::HeldFolder::create_temporary",
    "confined_files::held_folder::HeldFolder::publish",
    "confined_files::held_folder::HeldFolder::write_file_with",
    "confined_files::held_folder::create_new_in",
    "confined_files::held_folder::open_relative",
    "confined_files::held_folder::rename_within",
    "confined_files::held_folder::set_rename",
    "confined_files::plain_file::create_append",
    "confined_files::plain_file::create_new",
    "confined_files::plain_file::open_append",
    "confined_files::plain_file::platform::create_append",
    "confined_files::plain_file::platform::create_new",
    "confined_files::plain_file::platform::open_append",
    "confined_files::set_aside::set_aside",
    "confined_files::vault_sidecar::VaultSidecar::append_line",
    "confined_files::vault_sidecar::VaultSidecar::create_text_exclusive",
    "confined_files::vault_sidecar::VaultSidecar::replace_text",
    "confined_files::write_plan::apply_all_or_nothing",
    "confined_files::write_plan::apply_with_rollback",
    "ontology_atlas::agent_setup::stable_copy::fill_temp",
    "ontology_atlas::agent_setup::stable_copy::write_then_rename",
    "ontology_atlas::confined_files::create_entry_atomically",
    "ontology_atlas::confined_files::create_first_free_entry_with",
    "ontology_atlas::confined_files::write_entry_atomically_with_guard",
    "ontology_atlas::directory_handles::create_new_file_at",
    "ontology_atlas::directory_handles::link_at",
    "ontology_atlas::harness_improve::runtime::store::write_json",
    "ontology_atlas::llm::embed::builtin::disk::open_for_sync",
    "ontology_atlas::llm::embed::builtin::disk::write_synced",
    "ontology_atlas::vault::grants::write_record",
    "ontology_atlas::vault::write::write_noting_conflict",
    "ontology_atlas::vault::write::write_vault_bytes_after_validation",
    "ontology_atlas::vault::write::write_vault_bytes_blocking",
    "ontology_atlas::vault::write::write_vault_text_file_blocking",
    "ontology_atlas::vault::write::write_vault_text_file_checked",
    "vault_index::lifecycle::create_private_file",
];

/// Each writes, and what it writes is no file of the app's own: the person's Markdown, a file they
/// chose the place of, or none.
pub const NO_APP_FILE: [(&str, &str); 22] = [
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
        "mcp_server::write_checkpoint::Permit::apply",
        "notes, from an agent",
    ),
    (
        "ontology_atlas::agent_undo::PersonWriter::write",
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
        "ontology_atlas::harness_improve::memory::writes::keep_with",
        "a note of the agent's memory folder, on Keep",
    ),
    (
        "ontology_atlas::harness_improve::memory::writes::swap_index",
        "the index of the agent's memory folder, on Keep",
    ),
    (
        "ontology_atlas::library::source_copy::copy_source_into",
        "a source the person adds to the vault",
    ),
    (
        "ontology_atlas::library::source_copy::create_copy",
        "a source the person adds to the vault",
    ),
    (
        "ontology_atlas::library::source_copy::place_source_at",
        "a source the person adds to the vault",
    ),
    (
        "ontology_atlas::llm::embed::builtin::disk::sync_file",
        "nothing: Windows flushes only a handle that may write",
    ),
    ("ontology_atlas::organization::hand::write_one", "a note"),
    ("ontology_atlas::organization::write_prepared", "a note"),
    (
        "ontology_atlas::update_install::StagedPackage::create",
        "the downloaded update, in Downloads",
    ),
    (
        "ontology_atlas::update_install::folder_is_writable",
        "an empty probe beside the AppImage, removed at once",
    ),
    (
        "ontology_atlas::update_install::keep_verified_package",
        "the downloaded update, in Downloads",
    ),
    (
        "ontology_atlas::update_install::write_new_copy",
        "the downloaded update, in Downloads",
    ),
    (
        "ontology_atlas::vault::create::create_vault_text_file_after_validation",
        "a note",
    ),
    (
        "ontology_atlas::vault::write::write_vault_text_file",
        "the path the page names: a note, or a file whose line a page file owns",
    ),
];
