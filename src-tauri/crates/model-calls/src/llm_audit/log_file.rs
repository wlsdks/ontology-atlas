// Opens the audit log inside the vault and re-checks it before every write. The
// log is never reached through a link, never shared with another path, and is held
// under an exclusive lock while one line is added; a platform that cannot verify
// that fails closed rather than sending without a record.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
#[cfg(any(unix, windows))]
use std::time::Instant;

use atlas_contract::coded_error::coded;

/// NUL-terminated twins for `openat`/`mkdirat`, so no `CString::new(..).expect(..)`
/// exists: a panic unwinding through an Objective-C frame aborts the process. `names_stay_in_step`
/// pins each literal to its `&str` twin.
#[cfg(any(unix, test))]
pub(super) const SIDECAR_DIR_C: &std::ffi::CStr = c".ontology-atlas";
#[cfg(any(unix, test))]
pub(super) const AUDIT_FILE_C: &std::ffi::CStr = c"llm-audit.jsonl";

/// The pause between two tries for a held log doubles from the first to the second of these. A child
/// of ours between `fork` and `exec` never holds it: a writer unlocks before it closes (`LockedLog`).
const FIRST_PAUSE: Duration = Duration::from_micros(250);
const LONGEST_PAUSE: Duration = Duration::from_millis(16);
#[cfg(unix)]
const OPEN_RETRIES: u32 = 8;

/// Asks until there is an answer or `wait` is up; at least once. A `flock` that could wait by itself
/// has no time limit.
#[cfg(any(unix, windows))]
pub(super) fn within<T>(
    wait: Duration,
    mut ask: impl FnMut() -> Result<Option<T>, String>,
) -> Result<T, String> {
    let started = Instant::now();
    let mut pause = FIRST_PAUSE;
    loop {
        if let Some(answer) = ask()? {
            return Ok(answer);
        }
        let left = wait.saturating_sub(started.elapsed());
        if left.is_zero() {
            return Err(coded("audit-log-busy", ""));
        }
        std::thread::sleep(pause.min(left));
        pause = (pause * 2).min(LONGEST_PAUSE);
    }
}

/// The open log of one line. A child spawned while it is open shares its open file
/// description until the child execs, and a `flock` belongs to that description, so closing our
/// descriptor alone would leave the lock with the child. Unlocking first releases it from every
/// copy, and the next line never waits on a child.
#[derive(Debug)]
pub(super) struct LockedLog(pub(super) fs::File);

impl std::ops::Deref for LockedLog {
    type Target = fs::File;

    fn deref(&self) -> &fs::File {
        &self.0
    }
}

impl std::ops::DerefMut for LockedLog {
    fn deref_mut(&mut self) -> &mut fs::File {
        &mut self.0
    }
}

impl Drop for LockedLog {
    fn drop(&mut self) {
        // A failed unlock leaves what closing leaves: the lock goes with the last copy.
        #[cfg(unix)]
        let _ = rustix::fs::flock(&self.0, rustix::fs::FlockOperation::Unlock);
    }
}

/// The identity both the registry and the `openat` walk key on.
pub(super) fn canonical_vault_dir(vault_dir: &Path) -> Result<PathBuf, String> {
    let canonical_vault = confined_files::verbatim::canonicalize(vault_dir)
        .map_err(|err| coded("audit-vault-unreadable", err))?;
    if !canonical_vault.is_dir() {
        return Err(coded("audit-vault-unreadable", "not a directory"));
    }
    Ok(canonical_vault)
}

/// The folder and its `.gitignore`, made by the one owner of `.ontology-atlas/`. A link or a file
/// where the folder belongs is tampering; the log is then opened below without following links.
#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
#[cfg(any(unix, windows))]
pub(super) fn create_sidecar_folder(canonical_vault: &Path) -> Result<(), String> {
    use ::confined_files::{SidecarError, VaultSidecar};
    match VaultSidecar::of_real_path(canonical_vault.to_path_buf()).create_folder() {
        Ok(_) => Ok(()),
        Err(SidecarError::Unsafe(reason)) => Err(coded("audit-log-tampered", reason)),
        Err(error) => Err(coded("audit-log-write-failed", error)),
    }
}

#[cfg(unix)]
pub(super) fn open_audit_file(
    canonical_vault: &Path,
    wait: Duration,
) -> Result<(PathBuf, fs::File), String> {
    use std::os::unix::fs::MetadataExt;

    use confined_files::directory_handles::{open_with_at, try_lock_exclusive};
    use rustix::fs::{Mode, OFlags};

    let root = rustix::fs::open(
        canonical_vault,
        OFlags::RDONLY | OFlags::DIRECTORY | OFlags::CLOEXEC | OFlags::NOFOLLOW,
        Mode::empty(),
    )
    .map(fs::File::from)
    .map_err(|error| coded("audit-vault-unreadable", std::io::Error::from(error)))?;

    create_sidecar_folder(canonical_vault)?;

    // O_NOFOLLOW closes the race where the directory is swapped for a link after the check.
    let sidecar = open_with_at(&root, SIDECAR_DIR_C, OFlags::RDONLY | OFlags::DIRECTORY, 0)
        .map_err(|error| {
            coded(
                "audit-log-tampered",
                format!(".ontology-atlas is a link or not a directory: {error}"),
            )
        })?;

    let open = || {
        let flags = OFlags::RDWR | OFlags::CREATE | OFlags::APPEND | OFlags::NONBLOCK;
        open_with_at(&sidecar, AUDIT_FILE_C, flags, 0o600)
    };
    // macOS says so to one of two callers that create the file at once; the next try finds it.
    let made_by_another = |error: &std::io::Error| error.kind() == std::io::ErrorKind::NotFound;
    let mut opened = open();
    for _ in 0..OPEN_RETRIES {
        if !opened.as_ref().is_err_and(made_by_another) {
            break;
        }
        std::thread::sleep(FIRST_PAUSE);
        opened = open();
    }
    let file = opened.map_err(|error| {
        coded(
            "audit-log-tampered",
            format!("llm-audit.jsonl is a link or cannot be opened: {error}"),
        )
    })?;
    let metadata = file
        .metadata()
        .map_err(|err| coded("audit-log-write-failed", err))?;
    if !metadata.is_file() {
        return Err(coded("audit-log-tampered", "not a regular file"));
    }
    if metadata.nlink() != 1 {
        return Err(coded("audit-log-tampered", "hard-linked from another path"));
    }
    if let Err(error) = rustix::fs::fchmod(&file, Mode::from_bits_truncate(0o600)) {
        return Err(coded(
            "audit-log-write-failed",
            format!(
                "cannot restrict the file mode: {}",
                std::io::Error::from(error)
            ),
        ));
    }

    within(wait, || match try_lock_exclusive(&file) {
        Ok(()) => Ok(Some(())),
        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => Ok(None),
        Err(error) => Err(coded("audit-log-write-failed", error)),
    })?;
    Ok((super::audit_log_path(canonical_vault), file))
}

#[cfg(windows)]
mod windows;

#[cfg(windows)]
pub(super) use windows::open_audit_file;

#[cfg(not(any(unix, windows)))]
pub(super) fn open_audit_file(
    _canonical_vault: &Path,
    _wait: Duration,
) -> Result<(PathBuf, fs::File), String> {
    // A platform with neither the `openat` walk nor the Windows handle checks fails
    // closed rather than sending without a record.
    Err(coded("audit-log-unsupported", ""))
}

pub(super) fn ensure_open_log_is_at(path: &Path, file: &fs::File) -> Result<(), String> {
    #[cfg(not(any(unix, windows)))]
    let _ = file;
    let path_metadata =
        fs::symlink_metadata(path).map_err(|err| coded("audit-log-tampered", err))?;
    if path_metadata.file_type().is_symlink() || !path_metadata.is_file() {
        return Err(coded(
            "audit-log-tampered",
            "the log became a link or stopped being a file",
        ));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let opened = file
            .metadata()
            .map_err(|err| coded("audit-log-tampered", err))?;
        if opened.dev() != path_metadata.dev() || opened.ino() != path_metadata.ino() {
            return Err(coded(
                "audit-log-tampered",
                "the log was swapped for another",
            ));
        }
        if opened.nlink() != 1 || path_metadata.nlink() != 1 {
            return Err(coded(
                "audit-log-tampered",
                "the log is hard-linked from another path",
            ));
        }
    }
    #[cfg(windows)]
    windows::verify_handle(path, file)?;
    Ok(())
}
