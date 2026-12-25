//! The folders a person opened to Atlas, and every read and write of a file in one. What other
//! modules may ask stands here, and the compiler refuses them everything below but `commands`,
//! `launch`, `operations` and `reads`, which the structure rules leave to `lib.rs` (T24).
//!
//! A read starts from a [`GrantedVault`] or a [`GrantedSource`], which only the check of the person's
//! grants makes. A write takes the path the page named and asks the grant itself, at each call.

#[cfg(test)]
mod another_writer;
pub(crate) mod asked_vault;
mod chosen_projects;
pub(crate) mod commands;
mod connectors_change;
mod create;
#[cfg(test)]
mod grant_doors_tests;
mod granted;
mod grants;
mod index;
mod last_place;
pub(crate) mod launch;
mod library_collections;
mod location;
mod merged_looks;
mod newer_sidecars;
mod note_texts;
mod opened_project;
pub(crate) mod operations;
mod project_binding;
mod read;
pub(crate) mod reads;
mod record_reads;
mod removal;
mod remove_entry;
mod save_over;
mod scope;
mod temporary_files;
mod undo_store;
mod vectors;
mod walk;
mod watch;
mod write;

// May Atlas touch this folder?

/// All that a feature gets of an [`AskedVault`]: names below it, and never a path.
pub(crate) use asked_vault::VaultFiles;
/// The vault an operation's caller names, opened once its grant is asked, and why it was not.
pub(crate) use asked_vault::{AskedVault, VaultRefused};
/// A folder that passed the check, and what is read in it.
pub(crate) use granted::{GrantedSource, GrantedVault};
/// The folders the person chose, for whoever asks which project a session belongs to.
#[cfg(target_os = "macos")]
pub(crate) use grants::chosen_folders;
/// Whether a vault lies in this folder, or is it.
pub(crate) use grants::holds_a_vault_root;
/// Why a code folder was refused, with the newer Atlas that keeps its grant when one does.
pub(crate) use grants::{SourceRefusal, explain_refusal};
/// Whether a path the caller already resolved lies in a granted folder. It opens nothing.
pub(crate) use grants::{is_source_granted, is_vault_granted};
/// The real place of a folder picked to be looked through, which grants nothing.
pub(crate) use location::{
    allow_as_one, allow_chosen_projects, folder_to_look_through, may_open_project,
};
#[cfg(test)]
pub(crate) use operations::asked_page_tests::Page as AskedPage;
/// Whether the disk may be asked about a path that a file or the page names.
pub(crate) use scope::may_look_at;
/// Why a folder is never a vault nor code: home, a system folder, an app.
pub(crate) use scope::vault_root_rejection;

// Which path does this name in a vault?

/// The parts below the vault, or a refusal of a path that climbs out.
pub(crate) use scope::normalize_relative_path;

// Which code belongs to a vault?

/// The folder the app makes its own vaults in.
pub(crate) use location::just_start_container;
/// The project whose `atlas` folder the vault is, by its real path or as the page spells it.
pub(crate) use opened_project::{
    bound_inside_a_hidden_folder, opened_code, opened_project, project_root,
};
/// The code folder the vault's own record connects to a project, with its grant asked or not yet.
pub(crate) use project_binding::{BoundSource, resolve_binding, resolve_binding_metadata};

// Where did a person stop reading?

/// The merged changes last seen on one branch, and where this visit's list starts.
pub(crate) use merged_looks::{Look, Looks, looks_at};

// Changes a person makes. An agent's open turn is told, so its undo leaves them.

/// Creates a text file, and never replaces one.
pub(crate) use create::create_vault_text_file;
/// What the change was made from: anything else in the file by then is a conflict.
pub(crate) use save_over::{EditOf, SaveOver};
/// Saves and removals that tell a conflict from a failure.
pub(crate) use write::{
    CheckedWriteError, changed_on_disk, ensure_vault_directory, remove_as_person,
    remove_vault_entry_checked, write_vault_text_file_checked,
};

// Changes Atlas makes by itself, as an undo does. The caller stands off the main thread.

pub(crate) use save_over::Over;
pub(crate) use write::{
    ensure_vault_directory_blocking, remove_vault_entry_blocking, vault_path_exists_blocking,
    write_vault_bytes_blocking,
};

/// Where the copies of a vault's agent turns are, and a path as they name it.
pub(crate) use undo_store::{begin_turn, copied_files, copies_of, store_of, stores_root};

// A folder opens, and changes on the disk.

/// The person opened this folder: its pick is kept.
pub(crate) use location::opened;
pub(crate) use watch::{VaultChangeBatch, VaultWatcherState, watch_folder};

// What a test of another module sets up.

#[cfg(test)]
pub(crate) use another_writer::{AnotherWriter, may_change};
#[cfg(test)]
pub(crate) use connectors_change::vault_connectors_change;
#[cfg(test)]
pub(crate) use grants::{
    EnforcedScope, find_repositories_with, grant_launch_vault_root, grant_source_root,
};
#[cfg(test)]
pub(crate) use library_collections::write_library_collections;
/// A command of the app for the handler a test of the page's door builds.
#[cfg(test)]
pub(crate) use read::{
    __cmd__read_vault_binary_file, __tauri_command_name_read_vault_binary_file,
    read_vault_binary_file,
};
#[cfg(test)]
pub(crate) use temporary_files::sweep::{STALE_AFTER, sweep_stale_temporaries};
#[cfg(test)]
pub(crate) use undo_store::initialize as initialize_undo_store;
