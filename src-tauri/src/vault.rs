//! The folders a person opened to Atlas, and every read and write of a file in one. What other
//! modules may ask stands here, and the compiler refuses them everything below but `commands`,
//! `operations` and `reads`, which the structure rules leave to `lib.rs` (T24).
//!
//! A read starts from a [`GrantedVault`] or a [`GrantedSource`], which only the check of the person's
//! grants makes. A write takes the path the page named and asks the grant itself, at each call.

#[cfg(test)]
mod another_writer;
mod asked_vault;
pub(crate) mod commands;
mod create;
#[cfg(test)]
mod grant_doors_tests;
mod granted;
mod grants;
mod index;
mod last_place;
mod library_collections;
mod location;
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
mod start;
mod temporary_files;
mod undo_store;
mod vectors;
mod walk;
mod watch;
mod write;

// May Atlas touch this folder?

/// A folder that passed the check, and what is read in it.
pub(crate) use granted::{GrantedSource, GrantedVault};
/// Whether a vault lies in this folder, or is it.
pub(crate) use grants::holds_a_vault_root;
/// Why a code folder was refused, with the newer Atlas that keeps its grant when one does.
pub(crate) use grants::{SourceRefusal, explain_refusal};
/// Takes the code folder a person picked, or the one a verified launch names.
pub(crate) use grants::{grant_launch_vault_root, grant_source_root};
/// Whether a path the caller already resolved lies in a granted folder. It opens nothing.
pub(crate) use grants::{is_source_granted, is_vault_granted};
/// Whether the disk may be asked about a path that a file or the page names.
pub(crate) use scope::may_look_at;
/// Why a folder is never a vault nor code: home, a system folder, an app.
pub(crate) use scope::vault_root_rejection;

// Which path does this name in a vault?

/// The parts below the vault, or a refusal of a path that climbs out.
pub(crate) use scope::normalize_relative_path;
/// The file that is there, at its real path inside the granted vault.
pub(crate) use scope::resolve_existing_inside;
/// A folder of the vault held open for a write, on Windows, which has no `openat`.
#[cfg(windows)]
pub(crate) use scope::{create_directory_inside, held_parent, held_refusal};
#[cfg(not(unix))]
pub(crate) use scope::{resolve_directory_target_inside, resolve_write_target_inside};

// Which code belongs to a vault?

/// The folder the app makes its own vaults in.
pub(crate) use location::just_start_container;
/// Whether a connected folder lies in a hidden or secret-named one below its grant.
pub(crate) use opened_project::bound_inside_a_hidden_folder;
/// Folders told apart by where they lead, and spelled as another program takes them.
pub(crate) use opened_project::{is_same_folder, plainly_spelled, real_folder};
/// The project whose `atlas` folder the vault is, by its real path or as the page spells it.
pub(crate) use opened_project::{opened_project, project_root};
/// The code folder the vault's own record connects to a project, with its grant asked or not yet.
pub(crate) use project_binding::{BoundSource, resolve_binding, resolve_binding_metadata};

// Changes a person makes. An agent's open turn is told, so its undo leaves them.

/// Creates a text file, and never replaces one.
pub(crate) use create::create_vault_text_file;
/// What the change was made from: anything else in the file by then is a conflict.
pub(crate) use save_over::{EditOf, SaveOver};
/// Saves and removals that tell a conflict from a failure.
pub(crate) use write::{
    CheckedWriteError, changed_on_disk, ensure_vault_directory, remove_vault_entry_checked,
    write_vault_text_file_checked,
};

// Changes Atlas makes by itself, as an undo does. The caller stands off the main thread.

pub(crate) use save_over::Over;
pub(crate) use write::{
    ensure_vault_directory_blocking, remove_vault_entry_blocking, vault_path_exists_blocking,
    write_vault_bytes_blocking,
};

/// Where the copies of a vault's agent turns are, and a path as they name it.
pub(crate) use undo_store::{store_key, store_of, stores_root};

// A folder opens, and changes on the disk.

/// The person opened this folder: its pick is kept.
pub(crate) use location::opened;
pub(crate) use watch::{VaultChangeBatch, VaultWatcherState, watch_folder};

// The app starts and ends.

pub(crate) use index::ImproveHistory;
pub(crate) use start::{finish_removals, initialize};
pub(crate) use vectors::stop_all_on_exit;

// What a test of another module sets up.

#[cfg(test)]
pub(crate) use another_writer::{AnotherWriter, may_change};
#[cfg(test)]
pub(crate) use grants::EnforcedScope;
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
