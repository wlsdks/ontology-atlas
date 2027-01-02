//! Opening, listing, reading and writing files under a vault or a source root, and nothing
//! outside it. Every file operation of the server's families goes through this crate: a family
//! crate names neither `std::fs` nor `std::process` (the `family_boundary` test fails when one
//! does).
//!
//! The guarantees are types. A [`ConfinedPath`] can only be built by [`VaultRoot`]; a
//! [`WritablePath`] is one a write tool may change; a [`SourceRoot`] only comes from
//! [`ScanRoots::allow`]. A function that takes one needs no check of its own.

// Lints that catch a wasted copy, a needless allocation or a value built when it is not used;
// kept on here for good.
#![warn(
    clippy::redundant_clone,
    clippy::assigning_clones,
    clippy::needless_collect,
    clippy::format_push_string,
    clippy::format_collect,
    clippy::or_fun_call,
    clippy::large_stack_arrays,
    clippy::implicit_clone,
    clippy::option_option,
    clippy::needless_pass_by_ref_mut
)]
mod absorbed_file;
mod atomic_write;
mod background_workers;
mod change_times;
mod cloud_only;
mod composed_name;
mod confined_file_read;
#[cfg(unix)]
pub mod directory_handles;
mod durable_write;
pub mod fault_points;
#[cfg(unix)]
pub mod folder_entries;
mod format_folders;
mod free_name;
#[cfg(windows)]
mod held_folder;
mod held_profile;
// Public only because `mcp-server` imports `confined_files::confined_root::...` by this path;
// the same names are re-exported at the root below, and the module closes once it moves there.
pub mod confined_root;
mod copy_hashing;
#[cfg(target_os = "macos")]
mod kept_choice;
#[cfg(unix)]
mod laid_folder;
#[cfg(not(unix))]
#[path = "laid_folder_elsewhere.rs"]
mod laid_folder;
mod literal_path;
mod markdown_walk;
mod memory_folder;
mod modified_time;
mod os_error;
mod own_log;
mod place;
mod plain_file;
mod plain_parts;
mod private_names;
mod probe_folder;
mod raw_source_read;
mod real_paths;
#[cfg(windows)]
mod relative_open;
mod repository_file_read;
mod resolved_places;
mod scan_root;
mod set_aside;
mod settle_rule;
mod slug_rules;
mod source_access;
mod source_disk;
mod source_probes;
mod source_snapshot;
mod stable_read;
mod stored_format;
mod stored_record;
mod temporary_name;
mod vault_root;
mod vault_sidecar;
mod vault_walk;
pub mod verbatim;
#[cfg(windows)]
mod walked_folder;
mod write_plan;

pub use absorbed_file::{
    ABSORB_BACKUP_SUFFIX, ABSORBED_FILE_MAX_BYTES, AbsorbRepository, AbsorbedFile,
    AbsorbedFileRefusal, AbsorbedPlace, writable_at_top,
};
pub use atomic_write::{
    AtomicWrite, ConflictReport, Expectation, VaultConflict, WriteError, WriteErrorClass,
    check_current_text, check_modified_time, write_atomically,
};
pub use background_workers::background_worker_count;
pub use change_times::moves_change_time;
pub use cloud_only::is_only_in_the_cloud;
pub use composed_name::{NamesOnDisk, SameNameTwice, composed_name, decomposed_name};
pub use confined_root::{VaultRootError, ensure_vault_root, resolve_path};
pub use copy_hashing::copy_hashing;
pub use durable_write::{FolderFlush, write_file_durably, write_file_durably_with};
pub use format_folders::{
    is_another_format, mark_opened, prune_other_formats, prune_unopened_folder,
};
pub use free_name::rename_to_free_name;
#[cfg(windows)]
pub use held_folder::{Created, HeldFolder, HeldFolderError};
pub use held_profile::{ClearEnd, ClearStep, HeldProfile, HeldProfileError};
#[cfg(target_os = "macos")]
pub use kept_choice::{KeptChoice, ReadChoice};
pub use laid_folder::{LaidFolder, NotLaid, clear_laid, is_laid, lay_folder};
pub use literal_path::verbatim_path;
pub use markdown_walk::{RawSourceListing, utf16_order};
pub use memory_folder::{MEMORY_ROOT, MemoryFileIn, MemoryFolder, MemoryFolderError};
pub use modified_time::ModifiedTime;
pub use os_error::{IoFailure, OsErrorCode};
pub use own_log::{Durable, InTurn, OwnLog, OwnLogRefused, lock_in_turn};
pub use place::{Place, is_one_repository, repository_folder};
#[cfg(windows)]
pub use plain_file::open_at_real_path;
pub use plain_file::{
    FileIdentity, has_another_name, identity_at, leads_to_file, open_the_only_name,
};
pub use plain_parts::{PlainParts, PlainPartsRefusal};
pub use private_names::{
    folded_name, is_credential_name, is_hidden_name, names_hidden_or_credential_file,
};
pub use probe_folder::{ProbeEntry, ProbeFacts, ProbeFolder, ProbedEnds};
pub use raw_source_read::{
    RAW_SOURCE_PATH_MAX_BYTES, RawSourcePath, RawSourcePathRefusal, RawSourceReadRefusal,
};
pub use real_paths::{
    has_no_git_entry, is_checkout_of, is_repository_top_of, is_same_folder, is_within,
    is_within_folding_case, real_path, recorded_home_folder, remove_empty_folder, segments_below,
    where_it_leads,
};
pub use repository_file_read::{RepositoryFile, RepositoryFileRefusal};
pub use scan_root::{ScanRootRefused, ScanRoots, SourceRoot};
pub use set_aside::{
    SET_ASIDE_KEPT, prune_set_aside, remove_copies_of, remove_left_temporaries, set_aside,
};
pub use settle_rule::{SETTLE_NANOSECONDS, epoch_milliseconds, is_settled_at, now_nanoseconds};
pub use slug_rules::{
    AGENT_INSTRUCTION_FILE_STEMS, UnwritableReason, VAULT_SOURCES_DIR, has_invisible_characters,
    is_vault_source_path, names_agent_instructions, raw_source_file_for_slug,
    unwritable_slug_reason, without_invisible_characters,
};
pub use source_access::{
    DirectoryEntry, DirectoryListing, EntryKind, Refusal, SourceFiles, SourceReadError,
};
pub use source_disk::{
    DiskSource, MAX_EVIDENCE_READ_BYTES, MAX_EVIDENCE_TEXT_BYTES, ReadBudget, evidence_text,
};
pub use source_probes::{ProbedSource, SourceProbes};
pub use source_snapshot::{
    ListedDirectory, Lookup, MAX_ENTRIES, MAX_FILE_TEXT_BYTES, MAX_TEXT_BYTES, MAX_TRANSPORT_BYTES,
    ReadBoundary, ReadFile, SNAPSHOT_CONTRACT, SNAPSHOT_DESCRIPTOR, SnapshotError, SnapshotSource,
    SourceSnapshot, confined_source_reads_enabled, hex_digest, sha256_digest, sha256_hex,
    sha256_hex_of_stream,
};
pub use stable_read::{
    FileEnds, FileHash, FileSnapshot, FileStamp, HashedIf, MAX_ATTEMPTS, StableReadError,
};
pub use stored_format::{
    FormatStanding, format_standing, frontmatter_tag_is_newer, json_tag_is_newer, number_standing,
    reads_as_newer, reads_as_newer_tag, tag_standing, written_by_newer_atlas,
};
pub use stored_record::{
    Kept, StoredError, StoredRecord, read_stored, read_stored_within, remove_stored,
    replace_stored, set_aside_stored,
};
pub use temporary_name::{
    atomic_temporary_name, create_temporary_name, is_atlas_temporary, next_atomic_temporary_name,
    next_unguessable_temporary_name,
};
pub use vault_root::{
    ConfinedPath, MarkdownListing, SlugError, TOP_FILE_MAX_BYTES, VaultRoot, WritablePath,
};
pub use vault_sidecar::{
    FileNames, Replaces, Revision, Rewritten, SIDECAR_IGNORE_TEXT, SidecarError, StoodThere,
    Stored, StoredTail, Unsafe, VaultSidecar,
};
pub use vault_walk::{
    ListedName, VAULT_BUILD_OUTPUT_FOLDERS, VAULT_CACHE_DIR_TAG, VAULT_IMAGE_EXTENSIONS,
    VAULT_NOTE_MAX_BYTES, VAULT_SKIPPED_FOLDERS, VAULT_SKIPPED_PROBE_MAX_ENTRIES,
    VAULT_WALK_MAX_DEPTH, VAULT_WALK_MAX_ENTRIES, WalkNotice, WalkOutcome, WalkPartial,
    WalkedEntry, WalkedFile, WalkedKind, vault_walk_lists, vault_walk_skips_folder,
    vault_walk_skips_name, walk_vault, walk_vault_files, walked_kind,
};
#[cfg(windows)]
pub use walked_folder::{NameKind, WalkRefusal, Walked, WalkedFolder, WalkedFor};
pub use write_plan::{
    Applied, ApplyOptions, PlanEntry, PlannedChange, PlannedOperation, Reservations,
    ReservedForPerson, apply_all_or_nothing, may_be_written_in,
};
