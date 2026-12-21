//! Writes one imported file into the vault under the first free name, or for a note-vault copy at
//! its one path, replacing only an earlier copy there; never leaving the destination folder.
//!
//! A copy that fails says where: a source it could not read (`source-unreadable`), a full disk
//! (`disk-full`), a folder that refused the write (`permission-denied`), or else a vault file it
//! could not write (`import-destination-unwritable`).

#[cfg(not(unix))]
use std::fs;
use std::io::{ErrorKind, Read, Seek, Write};

#[cfg(unix)]
use crate::canonical_root;

use super::file_hashing::copy_hashing;

/// Writes the copy under the first of `names` still free in `folder_relative`, never replacing
/// a file: `(sha256, length, name used)`, or `None` when every name was taken.
#[cfg(unix)]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source: &mut impl Read,
) -> Result<Option<(String, u64, String)>, String> {
    let root = canonical_root(root_path)?;
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
    let (parent, _) =
        crate::confined_files::open_entry_parent(&root_handle, &format!("{folder_relative}/name"))
            .map_err(|_| "import-destination-not-a-folder".to_string())?;
    let names = names.filter_map(|name| std::ffi::CString::new(name).ok());
    let mut source = Watched::new(source);
    let mut written = None;
    let published =
        crate::confined_files::create_first_free_entry_with(&parent, names, 0o666, |file| {
            source.copy_into(file, &mut written)
        })
        .map_err(|_| source.failure(written))?;
    Ok(published.map(|((hash, length), name)| (hash, length, name.to_string_lossy().into_owned())))
}

/// Windows lacks `openat`/`O_NOFOLLOW`, so `resolve_write_target_inside` checks the
/// path instead, the same rule `write_vault_text_file` uses, or bytes could escape.
/// `create_new` never replaces; a copy that fails removes only the file it created.
#[cfg(not(unix))]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source: &mut impl Read,
) -> Result<Option<(String, u64, String)>, String> {
    let mut source = Watched::new(source);
    for name in names {
        let target =
            crate::resolve_write_target_inside(root_path, &format!("{folder_relative}/{name}"))?;
        let mut file = match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
        {
            Ok(file) => file,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(write_failure(error.kind())),
        };
        let mut written = None;
        return match source.copy_into(&mut file, &mut written) {
            Ok((hash, length)) => Ok(Some((hash, length, name))),
            Err(_) => {
                drop(file);
                let _ = fs::remove_file(&target);
                Err(source.failure(written))
            }
        };
    }
    Ok(None)
}

/// What a note-vault copy found at its path and did there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Placed {
    Created,
    Replaced,
    /// The path already held these bytes; nothing was written.
    Same,
}

/// Writes the copy at exactly `folder_relative/name`: creates it when free, replaces a regular
/// file there that holds other bytes, and leaves one that holds `source_hash`. Any other entry
/// there (a folder, a link) is refused, never followed. Returns what was placed and the
/// `(sha256, length)` of the bytes now at the path.
#[cfg(unix)]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    source: &mut (impl Read + Seek),
) -> Result<(Placed, String, u64), String> {
    use crate::directory_handles::{entry_facts_at, open_file_at, open_file_facts};
    use rustix::fs::FileType;

    let root = canonical_root(root_path)?;
    let root_handle = crate::confined_files::open_absolute_directory_no_follow(&root)?;
    let (parent, file_name) = crate::confined_files::open_entry_parent(
        &root_handle,
        &format!("{folder_relative}/{name}"),
    )
    .map_err(|_| "import-destination-not-a-folder".to_string())?;
    let mut source = Watched::new(source);
    // A name another writer takes between the look and the create is looked at again, once.
    for _ in 0..2 {
        let facts = match entry_facts_at(&parent, file_name.as_c_str()) {
            Ok(facts) => facts,
            Err(error) if error.kind() == ErrorKind::NotFound => {
                rewind(&mut source)?;
                let mut written = None;
                let created = crate::confined_files::create_first_free_entry_with(
                    &parent,
                    std::iter::once(file_name.clone()),
                    0o666,
                    |file| source.copy_into(file, &mut written),
                )
                .map_err(|_| source.failure(written))?;
                if let Some(((hash, length), _)) = created {
                    return Ok((Placed::Created, hash, length));
                }
                continue;
            }
            Err(_) => return Err("import-destination-unwritable".into()),
        };
        if facts.kind != FileType::RegularFile {
            return Err("import-destination-unwritable".into());
        }
        let mut earlier = open_file_at(&parent, file_name.as_c_str())
            .map_err(|_| "import-destination-unwritable".to_string())?;
        let opened = open_file_facts(&earlier).map_err(unwritable)?;
        if (opened.device, opened.inode) != (facts.device, facts.inode) {
            continue;
        }
        let (earlier_hash, earlier_length) =
            copy_hashing(&mut earlier, &mut std::io::sink()).map_err(unwritable)?;
        if earlier_hash == source_hash {
            return Ok((Placed::Same, earlier_hash, earlier_length));
        }
        rewind(&mut source)?;
        // The name must still hold the copy judged above, so a file put there since is kept.
        let still_the_earlier_copy = || match entry_facts_at(&parent, file_name.as_c_str()) {
            Ok(now) if (now.device, now.inode) == (facts.device, facts.inode) => Ok(()),
            _ => Err(std::io::Error::other("the earlier copy changed")),
        };
        let mut written = None;
        let (hash, length) = crate::confined_files::write_entry_atomically_with_guard(
            &parent,
            file_name.as_c_str(),
            0o666,
            |file| source.copy_into(file, &mut written),
            still_the_earlier_copy,
        )
        .map_err(|_| source.failure(written))?;
        return Ok((Placed::Replaced, hash, length));
    }
    Err("import-destination-unwritable".into())
}

/// Windows lacks `openat`, so the folder is checked as a path (`resolve_directory_target_inside`,
/// the rule `write_vault_text_file` uses) and the copy is written beside the name, then renamed
/// on top of it. A reparse point at the name is refused, never followed.
#[cfg(not(unix))]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    source: &mut (impl Read + Seek),
) -> Result<(Placed, String, u64), String> {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let folder = crate::resolve_directory_target_inside(root_path, folder_relative)?;
    if !folder.is_dir() {
        return Err("import-destination-not-a-folder".into());
    }
    let target = folder.join(name);
    match fs::symlink_metadata(&target) {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            rewind(source)?;
            if let Some((hash, length, _)) = copy_source_into(
                root_path,
                folder_relative,
                std::iter::once(name.into()),
                source,
            )? {
                return Ok((Placed::Created, hash, length));
            }
            Err("import-destination-unwritable".into())
        }
        Err(_) => Err("import-destination-unwritable".into()),
        Ok(metadata)
            if !metadata.is_file()
                || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 =>
        {
            Err("import-destination-unwritable".into())
        }
        Ok(_) => {
            let mut earlier = fs::File::open(&target).map_err(unwritable)?;
            let (earlier_hash, earlier_length) =
                copy_hashing(&mut earlier, &mut std::io::sink()).map_err(unwritable)?;
            drop(earlier);
            if earlier_hash == source_hash {
                return Ok((Placed::Same, earlier_hash, earlier_length));
            }
            rewind(source)?;
            let mut source = Watched::new(source);
            let nonce = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|since| since.as_nanos())
                .unwrap_or_default();
            let temporary = folder.join(format!(".atlas-copy-{}-{nonce}.tmp", std::process::id()));
            let mut copied = None;
            let written = (|| -> std::io::Result<(String, u64)> {
                let mut file = fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&temporary)?;
                let written = source.copy_into(&mut file, &mut copied)?;
                file.sync_all()?;
                drop(file);
                fs::rename(&temporary, &target)?;
                Ok(written)
            })();
            match written {
                Ok((hash, length)) => Ok((Placed::Replaced, hash, length)),
                Err(error) => {
                    let _ = fs::remove_file(&temporary);
                    Err(source.failure(copied.or(Some(error.kind()))))
                }
            }
        }
    }
}

fn unwritable<E>(_: E) -> String {
    "import-destination-unwritable".into()
}

/// A vault file that could not be written, by why: the disk is full, the folder refused, or else.
fn write_failure(kind: ErrorKind) -> String {
    match kind {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "disk-full",
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "permission-denied",
        _ => "import-destination-unwritable",
    }
    .into()
}

/// The source being copied, watched: a read that fails is remembered, so a failed copy can tell
/// a source it could not read (a drive pulled out, a cloud file that would not download) from a
/// vault file it could not write.
struct Watched<'a, R: ?Sized> {
    source: &'a mut R,
    failed: bool,
}

impl<'a, R: Read + ?Sized> Watched<'a, R> {
    fn new(source: &'a mut R) -> Self {
        Self {
            source,
            failed: false,
        }
    }

    /// Copies the source into `file`, keeping in `written` how a failed copy failed.
    fn copy_into(
        &mut self,
        file: &mut impl Write,
        written: &mut Option<ErrorKind>,
    ) -> std::io::Result<(String, u64)> {
        let copied = copy_hashing(self, file);
        if let Err(error) = &copied {
            *written = Some(error.kind());
        }
        copied
    }

    /// The code a failed copy reports: the source's read first, else the vault file's write.
    fn failure(&self, written: Option<ErrorKind>) -> String {
        if self.failed {
            return "source-unreadable".into();
        }
        written.map_or_else(|| unwritable(()), write_failure)
    }
}

impl<R: Read + ?Sized> Read for Watched<'_, R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let read = self.source.read(buffer);
        if read
            .as_ref()
            .is_err_and(|error| error.kind() != ErrorKind::Interrupted)
        {
            self.failed = true;
        }
        read
    }
}

impl<R: Seek + ?Sized> Seek for Watched<'_, R> {
    fn seek(&mut self, to: std::io::SeekFrom) -> std::io::Result<u64> {
        self.source.seek(to)
    }
}

fn rewind(source: &mut impl Seek) -> Result<(), String> {
    source
        .seek(std::io::SeekFrom::Start(0))
        .map(|_| ())
        .map_err(|_| "source-unreadable".to_string())
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod failure_tests {
    use std::io::{ErrorKind, Read, Write};

    use super::{Watched, copy_source_into};

    /// A source that gives some bytes and then fails, as a pulled drive or a cloud file does.
    struct BreaksAfter(usize);

    impl Read for BreaksAfter {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            if self.0 == 0 {
                return Err(std::io::Error::other("input/output error"));
            }
            let read = self.0.min(buffer.len());
            buffer[..read].fill(b'a');
            self.0 -= read;
            Ok(read)
        }
    }

    /// A vault file whose writes fail with `kind`.
    struct Refuses(ErrorKind);

    impl Write for Refuses {
        fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
            Err(self.0.into())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_source_that_cannot_be_read_is_not_called_an_unwritable_folder() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        std::fs::create_dir_all(folder.path().join("sources")).unwrap();
        let root = crate::verbatim::canonicalize(folder.path())
            .unwrap()
            .to_string_lossy()
            .to_string();
        let failed = copy_source_into(
            &root,
            "sources",
            std::iter::once("plan.pdf".to_string()),
            &mut BreaksAfter(100_000),
        );
        assert_eq!(failed, Err("source-unreadable".to_string()));
        assert!(!folder.path().join("sources/plan.pdf").exists());
    }

    #[test]
    fn a_write_that_fails_says_why_by_its_kind() {
        for (kind, code) in [
            (ErrorKind::StorageFull, "disk-full"),
            (ErrorKind::QuotaExceeded, "disk-full"),
            (ErrorKind::PermissionDenied, "permission-denied"),
            (ErrorKind::ReadOnlyFilesystem, "permission-denied"),
            (ErrorKind::BrokenPipe, "import-destination-unwritable"),
        ] {
            let mut source: &[u8] = b"bytes";
            let mut source = Watched::new(&mut source);
            let mut written = None;
            assert!(source.copy_into(&mut Refuses(kind), &mut written).is_err());
            assert_eq!(source.failure(written), code, "{kind:?}");
        }
    }
}
