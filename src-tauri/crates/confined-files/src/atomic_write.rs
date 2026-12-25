//! Writing one file without a torn state: a new file beside it, flushed, then renamed over it. A
//! rename is atomic within one file system, so a crash leaves either the old contents or the new,
//! never a truncated user file. A write may state what it expects to find, and a file that is
//! something else at the moment of the rename is a conflict, not an overwrite.

use std::io;
use std::path::{Path, PathBuf};

use crate::fault_points::{Operation, flush, perform, write_whole};
use crate::free_name::rename_to_free_name;
use crate::literal_path::literal_path;
use crate::modified_time::{ModifiedTime, reading_text};
use crate::os_error::{IoFailure, OsErrorCode};
use crate::temporary_name::next_atomic_temporary_name;
use crate::vault_root::WritablePath;

/// What a write expects the file to be when it commits.
///
/// There is no "unchecked": a write that says nothing of the file would replace what somebody wrote
/// since, so [`write_atomically`] cannot be asked for one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Expectation<'a> {
    /// The file must not exist: a create.
    Absent,
    /// The file must hold exactly this text, as read when the change was planned.
    Text(&'a str),
}

/// A write found the file changed since it was read: by an editor, a sync client, the app or
/// another agent. Re-reading the document gives the current reading to retry with; which tool
/// reads it is the server's sentence to add.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
#[error(
    "Vault conflict: \"{slug}\" was modified externally (changed on disk) between read and write. \
expectedMtime={} currentMtime={}.",
    reading_text(*expected_modified),
    reading_text(*current_modified)
)]
pub struct VaultConflict {
    pub slug: String,
    pub expected_modified: Option<ModifiedTime>,
    pub current_modified: Option<ModifiedTime>,
}

/// Which public `errorCode` a failed write answers with, one per meaning. A code may be added; a
/// situation moves to another code only in a minor release whose `mcp/CHANGELOG.md` entry lists it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WriteErrorClass {
    /// The file changed since it was read (a stale expectation): `vault_conflict`.
    VaultConflict,
    /// A name this write would create is taken: `already_exists`.
    AlreadyExists,
    /// Anything else: `tool_error`.
    ToolError,
}

impl WriteErrorClass {
    /// The code as the answer prints it.
    pub fn public_code(self) -> &'static str {
        match self {
            Self::VaultConflict => "vault_conflict",
            Self::AlreadyExists => "already_exists",
            Self::ToolError => "tool_error",
        }
    }
}

/// Why a write or a plan did not happen.
#[derive(Debug, thiserror::Error)]
pub enum WriteError {
    #[error(transparent)]
    Conflict(VaultConflict),
    /// A target is reserved for a person; nothing was written.
    #[error(transparent)]
    Reserved(crate::write_plan::ReservedForPerson),
    /// These files changed or were deleted since they were read; nothing was written.
    #[error(
        "Refused before writing anything: {} file(s) changed on disk or were deleted since they \
were read, so this operation would overwrite someone else's edit:\n  {}\n\
The vault is unchanged. Re-read those documents and run this again.",
        .0.len(),
        listed(.0)
    )]
    ChangedOnDisk(Vec<PathBuf>),
    /// These files were to be created and something has their name since the plan was made;
    /// nothing was written.
    #[error(
        "Refused before writing anything: {} file(s) to be created already exist, made since this \
operation was planned:\n  {}\n\
The vault is unchanged. Read what is there now, then change it or choose another name.",
        .0.len(),
        listed(.0)
    )]
    Appeared(Vec<PathBuf>),
    /// These files cannot be written (with the code the check found for each); nothing was
    /// written.
    #[error(
        "Refused before writing anything: {} file(s) are not writable, \
so this operation could not finish as one unit:\n  {}\n\
The vault is unchanged. Fix permissions (or close the editor or sync client holding them) \
and run it again.",
        .0.len(),
        not_writable_lines(.0)
    )]
    NotWritable(Vec<(PathBuf, OsErrorCode)>),
    /// A step failed and every earlier one was put back.
    #[error("Write failed ({cause}). Every change was rolled back: the vault is unchanged.")]
    RolledBack { cause: Box<Self> },
    /// A step failed and these files still hold rewritten content or folders remain.
    #[error(
        "Write failed ({cause}) and the rollback could not finish. \
The vault is INCONSISTENT: these files still hold rewritten content:\n  {}\n\
If the vault is a git repository, `git diff` shows exactly what changed \
and `git checkout -- <path>` restores it.",
        listed(unrecovered)
    )]
    Inconsistent {
        cause: Box<Self>,
        unrecovered: Vec<PathBuf>,
    },
    #[error(transparent)]
    Io(#[from] IoFailure),
}

fn listed(paths: &[PathBuf]) -> String {
    paths
        .iter()
        .map(|path| path.display().to_string())
        .collect::<Vec<_>>()
        .join("\n  ")
}

fn not_writable_lines(blocked: &[(PathBuf, OsErrorCode)]) -> String {
    blocked
        .iter()
        .map(|(path, code)| format!("{} ({})", path.display(), access_error_name(*code)))
        .collect::<Vec<_>>()
        .join("\n  ")
}

/// The name JavaScript's `accessSync` shows for a permission check that failed: the code when
/// the set names one, else what the platform answers for a refused write (Windows `EPERM`).
fn access_error_name(code: OsErrorCode) -> &'static str {
    code.name()
        .unwrap_or(if cfg!(windows) { "EPERM" } else { "EACCES" })
}

impl WriteError {
    /// The class the server reports for this error, from the variant and not from its text.
    /// [`WriteErrorClass::public_code`] is the `errorCode` an agent sees.
    pub fn class(&self) -> WriteErrorClass {
        match self {
            Self::Conflict(_) | Self::ChangedOnDisk(_) => WriteErrorClass::VaultConflict,
            Self::Appeared(_) => WriteErrorClass::AlreadyExists,
            Self::Io(failure) if failure.code() == OsErrorCode::AlreadyExists => {
                WriteErrorClass::AlreadyExists
            }
            // Rolling back changes nothing about why the write failed: a stale write that was
            // rolled back is still a `vault_conflict`.
            Self::RolledBack { cause } | Self::Inconsistent { cause, .. } => cause.class(),
            _ => WriteErrorClass::ToolError,
        }
    }

    pub(crate) fn io<'a>(
        syscall: &'static str,
        path: &'a Path,
    ) -> impl FnOnce(io::Error) -> Self + 'a {
        move |source| Self::Io(IoFailure::new(syscall, path, source))
    }
}

/// Names the slug and the reading a conflict reports.
#[derive(Debug, Clone, Copy)]
pub struct ConflictReport<'a> {
    pub slug: &'a str,
    pub expected_modified: Option<ModifiedTime>,
}

/// What an atomic write may say besides its text and what it is written over.
#[derive(Default)]
pub struct AtomicWrite<'a> {
    /// The permission bits of the file this write copies (see `permission_bits_of`). A file that
    /// is already there is given the bits both have, so a write never widens either.
    pub new_file_bits: Option<u32>,
    /// The bits a file put back must have exactly: those the write being undone found, which it
    /// may have narrowed.
    pub restored_bits: Option<u32>,
    /// With a report, a changed file is a [`WriteError::Conflict`]; without one it is
    /// [`WriteError::ChangedOnDisk`].
    pub conflict: Option<ConflictReport<'a>>,
    /// Runs after the new file is flushed and before the check and the rename; a test parks a
    /// racing edit here.
    #[cfg(feature = "test-hooks")]
    pub before_commit: Option<&'a dyn Fn()>,
}

/// Whether the file at `path` holds `expected` as Node's `readFileSync(path, 'utf-8')` decodes
/// it. A file that cannot be read does not.
pub(crate) fn file_holds_text(path: &Path, expected: &str) -> bool {
    std::fs::read(literal_path(path)).is_ok_and(|bytes| String::from_utf8_lossy(&bytes) == expected)
}

/// Whether the file is not what `expectation` says it should be.
pub(crate) fn changed_on_disk(path: &Path, expectation: Expectation<'_>) -> bool {
    match expectation {
        Expectation::Absent => literal_path(path).exists(),
        Expectation::Text(expected) => !file_holds_text(path, expected),
    }
}

/// The modification time of the file at `path`, or `None` when it is absent.
pub(crate) fn modified_time_of(path: &Path) -> Option<ModifiedTime> {
    std::fs::metadata(literal_path(path))
        .ok()
        .and_then(|metadata| ModifiedTime::of(&metadata))
}

/// The permission bits of the regular file at `path`, for a file made to be no more open than it:
/// a copy, a backup, a file put back. `None` where the system has no such bits (Windows keeps access
/// lists, which a new file in a folder inherits) or when no regular file is there.
pub(crate) fn permission_bits_of(path: &Path) -> Option<u32> {
    #[cfg(unix)]
    {
        existing_entry(path)
            .ok()
            .flatten()
            .as_ref()
            .and_then(regular_file_mode)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

/// What `path` names now, following links, or `None` when nothing is there. Any other failure is
/// the caller's: a name that is a link loop, on every system, is not replaced by a write that
/// could not see what it would replace.
fn existing_entry(path: &Path) -> Result<Option<std::fs::Metadata>, WriteError> {
    match std::fs::metadata(literal_path(path)) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(WriteError::io("stat", path)(error)),
    }
}

/// The permission bits of a regular file, or `None` for anything else.
#[cfg(unix)]
fn regular_file_mode(metadata: &std::fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    metadata
        .is_file()
        .then(|| metadata.permissions().mode() & 0o777)
}

/// A file's next contents, written whole and flushed beside it under a name of its own, which has not
/// taken the file's place yet. Dropped before it has, it removes what it wrote; a file that was already
/// there under that name (a tie `create_new` refused) is never this one's, so it is never removed.
pub(crate) struct StagedFile {
    temporary: PathBuf,
    target: PathBuf,
    placed: bool,
}

impl Drop for StagedFile {
    fn drop(&mut self) {
        if !self.placed {
            let _ = perform(Operation::Remove, &self.temporary, || {
                std::fs::remove_file(literal_path(&self.temporary))
            });
        }
    }
}

impl StagedFile {
    /// Writes `text` beside `target`: everything a write needs space for, done before the target
    /// changes. A private original's mode is given to the new file before any text is written; over a
    /// file that is already there the new file gets the bits both have.
    pub(crate) fn beside(
        target: &WritablePath,
        text: &str,
        #[cfg_attr(
            not(unix),
            allow(unused_variables, reason = "only Unix has bits to give")
        )]
        options: &AtomicWrite<'_>,
    ) -> Result<Self, WriteError> {
        let path = target.as_path();
        let temporary = temporary_beside(path);
        // A name that cannot be looked at, such as a link loop, is refused before anything is written.
        #[cfg_attr(
            not(unix),
            allow(unused_variables, reason = "only Unix keeps a mode to copy")
        )]
        let existing = existing_entry(path)?;
        #[cfg(unix)]
        let mode = match (
            options.restored_bits,
            existing.as_ref().and_then(regular_file_mode),
            options.new_file_bits,
        ) {
            (Some(restored), _, _) => Some(restored),
            (None, Some(existing), Some(copied)) => Some(existing & copied),
            (None, existing, copied) => existing.or(copied),
        };
        let mut file = perform(Operation::Create, &temporary, || {
            std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(literal_path(&temporary))
        })
        .map_err(WriteError::io("open", &temporary))?;
        let staged = Self {
            temporary,
            target: path.to_path_buf(),
            placed: false,
        };
        let temporary = &staged.temporary;
        // Before the contents, so the new file never widens a private original's mode, nor the mode of
        // the file it is a copy of.
        #[cfg(unix)]
        if let Some(mode) = mode {
            use std::os::unix::fs::PermissionsExt;
            perform(Operation::SetMode, temporary, || {
                file.set_permissions(std::fs::Permissions::from_mode(mode))
            })
            .map_err(WriteError::io("chmod", temporary))?;
        }
        write_whole(&mut file, text.as_bytes(), temporary)
            .map_err(WriteError::io("write", temporary))?;
        // Flush before the rename, or a power loss can leave the new name with the contents still
        // in the cache.
        flush(temporary, || file.sync_all()).map_err(WriteError::io("fsync", temporary))?;
        Ok(staged)
    }

    /// Renames the new file over its target, unless the target is not what `expectation` says.
    pub(crate) fn take_place(
        mut self,
        expectation: Expectation<'_>,
        conflict: Option<ConflictReport<'_>>,
    ) -> Result<(), WriteError> {
        let path = &self.target;
        let is_create = matches!(expectation, Expectation::Absent);
        let refusal = || match conflict {
            Some(report) => WriteError::Conflict(VaultConflict {
                slug: report.slug.to_string(),
                expected_modified: report.expected_modified,
                current_modified: modified_time_of(path),
            }),
            None if is_create => WriteError::Appeared(vec![path.clone()]),
            None => WriteError::ChangedOnDisk(vec![path.clone()]),
        };
        if changed_on_disk(path, expectation) {
            return Err(refusal());
        }
        perform(Operation::Rename, path, || {
            let (from, to) = (literal_path(&self.temporary), literal_path(path));
            if !is_create {
                return std::fs::rename(from, to);
            }
            match rename_to_free_name(&from, &to) {
                // A link that leads nowhere holds no file to lose: the new one takes its place.
                Err(error) if is_taken(&error) && to.is_symlink() && !to.exists() => {
                    std::fs::rename(from, to)
                }
                renamed => renamed,
            }
        })
        .map_err(|error| {
            if is_create && is_taken(&error) {
                refusal()
            } else {
                WriteError::io("rename", path)(error)
            }
        })?;
        self.placed = true;
        Ok(())
    }
}

fn is_taken(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::AlreadyExists
}

/// Flushes the folder that holds `path` where the platform allows, best effort: a failure there
/// cannot undo the rename it makes last.
pub(crate) fn flush_folder_of(path: &Path) {
    #[cfg(unix)]
    if let Some(folder) = path
        .parent()
        .and_then(|parent| std::fs::File::open(parent).ok())
    {
        let _ = flush(path, || folder.sync_all());
    }
    #[cfg(not(unix))]
    let _ = path;
}

/// Writes `text` over `target` without a torn state: a new file in the same folder opened with
/// `create_new`, the text written, flushed to the disk, then renamed over the target. A failed
/// write leaves the target as it was and removes the new file.
pub fn write_atomically(
    target: &WritablePath,
    text: &str,
    expectation: Expectation<'_>,
    options: &AtomicWrite<'_>,
) -> Result<(), WriteError> {
    let staged = StagedFile::beside(target, text, options)?;
    #[cfg(feature = "test-hooks")]
    if let Some(before_commit) = options.before_commit {
        before_commit();
    }
    staged.take_place(expectation, options.conflict)?;
    flush_folder_of(target.as_path());
    Ok(())
}

fn temporary_beside(path: &Path) -> PathBuf {
    let name = path
        .file_name()
        .map_or_default(|name| name.to_string_lossy().into_owned());
    path.with_file_name(next_atomic_temporary_name(&name))
}

/// A conflict unless `expected` is absent or within a millisecond of `current`. A file that is
/// now absent is a conflict whenever a reading was expected.
pub fn check_modified_time(
    slug: &str,
    expected: Option<ModifiedTime>,
    current: Option<ModifiedTime>,
) -> Result<(), VaultConflict> {
    let Some(expected_reading) = expected else {
        return Ok(());
    };
    match current {
        Some(reading) if !expected_reading.differs_from(reading) => Ok(()),
        _ => Err(VaultConflict {
            slug: slug.to_string(),
            expected_modified: expected,
            current_modified: current,
        }),
    }
}

/// A conflict unless the file still holds the text a plan was made from.
pub fn check_current_text(
    slug: &str,
    path: &crate::vault_root::ConfinedPath,
    expected_text: &str,
    expected_modified: Option<ModifiedTime>,
) -> Result<(), VaultConflict> {
    if file_holds_text(path.as_path(), expected_text) {
        return Ok(());
    }
    Err(VaultConflict {
        slug: slug.to_string(),
        expected_modified,
        current_modified: path.modified_time(),
    })
}
