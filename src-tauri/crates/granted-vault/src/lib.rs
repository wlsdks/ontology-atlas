//! The folders a person opened to Atlas, and every read and write of a file in one. What other
//! crates may ask stands here, and the compiler refuses them everything below but `commands`,
//! `launch`, `operations` and `reads`, which the structure rules leave to the app's `lib.rs` (T24).
//!
//! A read starts from a [`GrantedVault`] or a [`GrantedSource`], which only the check of the person's
//! grants makes. A write takes the path the page named and asks the grant itself, at each call.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test runs this binary again and stands a server beside it"
    )
)]

#[cfg(test)]
use ::test_folder;

#[cfg(any(test, feature = "test-hooks"))]
mod another_writer;
pub mod asked_vault;
pub mod blocking;
mod chosen_projects;
pub mod commands;
mod connectors_change;
mod create;
mod file_browser;
#[cfg(test)]
mod grant_doors_tests;
mod granted;
mod grants;
mod last_place;
pub mod launch;
mod library_collections;
mod location;
mod merged_looks;
mod newer_sidecars;
mod note_texts;
mod opened_project;
pub mod operations;
mod project_binding;
mod read;
pub mod reads;
mod recent_projects;
mod record_reads;
mod recorded_folder;
mod removal;
mod remove_entry;
mod save_over;
mod scope;
mod taking_off;
mod temporary_files;
mod undo_store;
mod walk;
mod watch;
mod write;

// May Atlas touch this folder?

/// All that a feature gets of an [`AskedVault`]: names below it, and never a path.
pub use asked_vault::VaultFiles;
/// The vault an operation's caller names, opened once its grant is asked, and why it was not.
pub use asked_vault::{AskedVault, VaultRefused};
/// A folder that passed the check, and what is read in it.
pub use granted::{GrantedSource, GrantedVault};
/// The folders the person chose, for whoever asks which project a session belongs to.
pub use grants::chosen_folders;
/// For a project Atlas makes on a press: its grant, and the repositories one can lie beside.
pub use grants::grant_made_project;
/// Whether a vault lies in this folder, or is it.
pub use grants::holds_a_vault_root;
/// Whether a folder that something works in left the list since it began.
pub use grants::left_the_list::{FoldersInUse, ListMoment, OffTheList};
/// Why a code folder was refused, with the newer Atlas that keeps its grant when one does.
pub use grants::{SourceRefusal, explain_refusal};
/// Whether a path the caller already resolved lies in a granted folder. It opens nothing.
pub use grants::{is_source_granted, is_vault_granted};
/// The real place of a folder picked to be looked through, which grants nothing.
pub use location::{
    allow_as_one, allow_chosen_projects, folder_to_look_through, may_open_project, open_granted,
};
pub use recent_projects::recent_projects as recent_repositories;
pub use removal::{code_read_by, is_listed};
/// Whether the disk may be asked about a path that a file or the page names.
pub use scope::may_look_at;
/// Why a folder is never a vault nor code: home, a system folder, an app.
pub use scope::vault_root_rejection;

// Shown to a person.

/// Opens what a caller's own check passed as text, and never runs it.
pub use file_browser::open_as_text;
/// Shows what a caller's own check passed, selected in the folder that holds it.
pub use file_browser::select as select_in_file_manager;

// Which path does this name in a vault?

/// The parts below the vault, or a refusal of a path that climbs out.
pub use scope::normalize_relative_path;

// Which code belongs to a vault?

/// The folder the app makes its own vaults in.
pub use location::just_start_container;
/// The project whose `atlas` folder the vault is, by its real path or as the page spells it.
pub use opened_project::{
    bound_inside_a_hidden_folder, opened_code, opened_project, own_folder, project_root,
};
/// The code folder the vault's own record connects to a project, with its grant asked or not yet.
pub use project_binding::{BoundSource, resolve_binding, resolve_binding_metadata};

// Where did a person stop reading?

/// The merged changes last seen on one branch, and where this visit's list starts.
pub use merged_looks::{Look, Looks, looks_at};

// Changes a person makes. An agent's open turn is told, so its undo leaves them.

/// Creates a text file, and never replaces one.
pub use create::create_vault_text_file;
/// What the change was made from: anything else in the file by then is a conflict.
pub use save_over::{EditOf, SaveOver};
/// Saves and removals that tell a conflict from a failure.
pub use write::{
    CheckedWriteError, changed_on_disk, ensure_vault_directory, remove_as_person,
    remove_vault_entry_checked, write_moved_vault_text_file, write_vault_text_file_checked,
};

// Changes Atlas makes by itself, as an undo does. The caller stands off the main thread.

pub use save_over::Over;
pub use write::{
    ensure_vault_directory_blocking, remove_vault_entry_blocking, vault_path_exists_blocking,
    write_vault_bytes_blocking,
};

/// Where the copies of a vault's agent turns are, and a path as they name it.
pub use undo_store::{begin_turn, copied_files, copies_of, store_of, stores_root};

// A folder opens, and changes on the disk.

/// The person opened this folder: its pick is kept.
pub use location::opened;
/// What changed at one path of a folder, as the watcher and a listing of the folder say it.
pub use watch::{VaultChangeBatch, VaultPathChange, VaultPathKind};
pub use watch::{VaultWatcherState, WatchListeners, watch_folder};

// What a test of another module sets up.

#[cfg(any(test, feature = "test-hooks"))]
pub use another_writer::{AnotherWriter, may_change};
#[cfg(any(test, feature = "test-hooks"))]
pub use connectors_change::vault_connectors_change;
#[cfg(any(test, feature = "test-hooks"))]
pub use grants::{
    EnforcedScope, find_repositories_with, grant_launch_vault_root, grant_source_root,
    is_recorded_missing,
};
#[cfg(any(test, feature = "test-hooks"))]
pub use library_collections::write_library_collections;
/// A command of the app for the handler a test of the page's door builds.
#[cfg(any(test, feature = "test-hooks"))]
pub use read::read_vault_binary_file;
#[cfg(any(test, feature = "test-hooks"))]
pub use taking_off::take_row_off;
#[cfg(any(test, feature = "test-hooks"))]
pub use temporary_files::sweep::{STALE_AFTER, sweep_stale_temporaries};
#[cfg(any(test, feature = "test-hooks"))]
pub use undo_store::initialize as initialize_undo_store;
