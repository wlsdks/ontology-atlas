//! Writes one imported file into the vault under the first free name, or for a note-vault copy at
//! its one path, replacing only an earlier copy there; never leaving the destination folder.
//!
//! A copy that fails says where: a source it could not read (`source-unreadable`) or that was
//! saved while it was copied (`source-changed-since-offered`), a copy someone edited
//! (`copy-changed-here`), a full disk (`disk-full`), a folder that refused the write
//! (`permission-denied`), or else a vault file it could not write
//! (`import-destination-unwritable`).

#[cfg(windows)]
use std::fs;
use std::io::{ErrorKind, Read, Seek, Write};

#[cfg(unix)]
use granted_vault::GrantedVault;

use confined_files::copy_hashing;

/// Writes the copy under the first of `names` still free in `folder_relative`, never replacing
/// a file: `(sha256, length, name used)`, or `None` when every name was taken. Nothing is
/// published unless the source still holds `source_hash`.
#[cfg(unix)]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source_hash: &str,
    source: &mut impl Read,
) -> Result<Option<(String, u64, String)>, String> {
    let root = GrantedVault::named(root_path)?;
    let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(&root)?;
    let (parent, _) = confined_files::folder_entries::open_entry_parent(
        &root_handle,
        &format!("{folder_relative}/name"),
    )
    .map_err(|_| "import-destination-not-a-folder".to_string())?;
    let names = names.filter_map(|name| std::ffi::CString::new(name).ok());
    let mut source = Watched::new(source, source_hash);
    let mut written = None;
    let published = confined_files::folder_entries::create_first_free_entry_with(
        &parent,
        names,
        0o666,
        |file| source.copy_into(file, &mut written),
    )
    .map_err(|_| source.failure(written))?;
    Ok(published.map(|((hash, length), name)| (hash, length, name.to_string_lossy().into_owned())))
}

/// Windows lacks `openat`/`O_NOFOLLOW`: the folder is resolved as `write_vault_text_file`
/// resolves it, then held open and checked on its handle (`HeldFolder`), and the copy is made
/// through that handle, so a junction swapped in after the check carries nothing out of the vault.
/// A name taken, even by a link, is passed over; a copy that fails leaves nothing behind.
#[cfg(windows)]
pub(super) fn copy_source_into(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source_hash: &str,
    source: &mut impl Read,
) -> Result<Option<(String, u64, String)>, String> {
    let mut source = Watched::new(source, source_hash);
    copy_source_into_after_check(root_path, folder_relative, names, &mut source, || {})
}

#[cfg(windows)]
fn copy_source_into_after_check(
    root_path: &str,
    folder_relative: &str,
    names: impl Iterator<Item = String>,
    source: &mut Watched<'_, impl Read>,
    after_check: impl FnOnce(),
) -> Result<Option<(String, u64, String)>, String> {
    let (folder, _) =
        granted_vault::GrantedVault::named(root_path)?.hold_folder(folder_relative, after_check)?;
    create_copy(&folder, names, source)
}

/// The copy written whole under the first of `names` still free in `folder`, or `None` when every
/// one was taken. A copy cut short, by a crash too, never holds a note's name.
#[cfg(windows)]
fn create_copy(
    folder: &confined_files::HeldFolder,
    names: impl Iterator<Item = String>,
    source: &mut Watched<'_, impl Read>,
) -> Result<Option<(String, u64, String)>, String> {
    let (mut copied, mut failed) = (None, None);
    let placed = folder
        .create_first_free_with(names.map(std::ffi::OsString::from), |file| {
            copied = Some(source.copy_into(file, &mut failed)?);
            Ok(())
        })
        .map_err(|error| source.failure(failed.or_else(|| Some(error.kind()))))?;
    Ok(copied
        .zip(placed)
        .map(|((hash, length), name)| (hash, length, name.to_string_lossy().into_owned())))
}

/// What a note-vault copy found at its path and did there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Placed {
    Created,
    Replaced,
    /// The path already held these bytes; nothing was written.
    Same,
}

/// Refused because the file at the copy's path holds bytes Atlas did not write there.
const COPY_CHANGED_HERE: &str = "copy-changed-here";

/// Writes the copy at exactly `folder_relative/name`: creates it when free, leaves one that holds
/// `source_hash`, and replaces only a regular file that holds `replaces`, the bytes Atlas last
/// wrote there. A file holding anything else is somebody's words and is kept; any other entry
/// there (a folder, a link) is refused, never followed. Returns what was placed and the
/// `(sha256, length)` of the bytes now at the path.
#[cfg(unix)]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    replaces: Option<&str>,
    source: &mut (impl Read + Seek),
) -> Result<(Placed, String, u64), String> {
    use confined_files::directory_handles::{entry_facts_at, open_file_at, open_file_facts};
    use rustix::fs::FileType;

    let root = GrantedVault::named(root_path)?;
    let root_handle = confined_files::folder_entries::open_absolute_directory_no_follow(&root)?;
    let (parent, file_name) = confined_files::folder_entries::open_entry_parent(
        &root_handle,
        &format!("{folder_relative}/{name}"),
    )
    .map_err(|_| "import-destination-not-a-folder".to_string())?;
    let mut source = Watched::new(source, source_hash);
    // A name another writer takes between the look and the create is looked at again, once.
    for _ in 0..2 {
        let facts = match entry_facts_at(&parent, file_name.as_c_str()) {
            Ok(facts) => facts,
            Err(error) if error.kind() == ErrorKind::NotFound => {
                rewind(&mut source)?;
                let mut written = None;
                let created = confined_files::folder_entries::create_first_free_entry_with(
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
        if replaces != Some(earlier_hash.as_str()) {
            return Err(COPY_CHANGED_HERE.into());
        }
        rewind(&mut source)?;
        // The name must still hold the copy judged above, unwritten since: a file put there or an
        // edit saved meanwhile is kept.
        let untouched = std::cell::Cell::new(true);
        let still_the_earlier_copy = || {
            let now = entry_facts_at(&parent, file_name.as_c_str());
            untouched.set(now.is_ok_and(|now| now == opened));
            untouched
                .get()
                .then_some(())
                .ok_or_else(|| std::io::Error::other(COPY_CHANGED_HERE))
        };
        let mut written = None;
        let (hash, length) = confined_files::folder_entries::write_entry_atomically_with_guard(
            &parent,
            file_name.as_c_str(),
            0o666,
            |file| source.copy_into(file, &mut written),
            still_the_earlier_copy,
        )
        .map_err(|_| {
            if untouched.get() {
                source.failure(written)
            } else {
                COPY_CHANGED_HERE.into()
            }
        })?;
        return Ok((Placed::Replaced, hash, length));
    }
    Err("import-destination-unwritable".into())
}

/// Windows lacks `openat`: the folder is resolved as `write_vault_text_file` resolves it, then
/// held open and checked on its handle (`HeldFolder`). A new copy is created through that handle;
/// a replacing one is written into a private temporary there and renamed over the name by handle.
/// A reparse point at the name is refused, never followed.
#[cfg(windows)]
pub(super) fn place_source_at(
    root_path: &str,
    folder_relative: &str,
    name: &str,
    source_hash: &str,
    replaces: Option<&str>,
    source: &mut (impl Read + Seek),
) -> Result<(Placed, String, u64), String> {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let vault = granted_vault::GrantedVault::named(root_path)?;
    if !vault
        .existing(folder_relative)
        .is_ok_and(|folder| folder.is_dir())
    {
        return Err("import-destination-not-a-folder".into());
    }
    let (folder, folder_path) = vault.hold_folder(folder_relative, || {})?;
    let target = folder_path.join(name);
    match fs::symlink_metadata(&target) {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            rewind(source)?;
            let names = std::iter::once(name.to_string());
            match create_copy(&folder, names, &mut Watched::new(source, source_hash))? {
                Some((hash, length, _)) => Ok((Placed::Created, hash, length)),
                None => Err("import-destination-unwritable".into()),
            }
        }
        Err(_) => Err("import-destination-unwritable".into()),
        Ok(metadata)
            if !metadata.is_file()
                || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 =>
        {
            Err("import-destination-unwritable".into())
        }
        Ok(judged) => {
            let mut earlier = fs::File::open(&target).map_err(unwritable)?;
            let (earlier_hash, earlier_length) =
                copy_hashing(&mut earlier, &mut std::io::sink()).map_err(unwritable)?;
            drop(earlier);
            if earlier_hash == source_hash {
                return Ok((Placed::Same, earlier_hash, earlier_length));
            }
            if replaces != Some(earlier_hash.as_str()) {
                return Err(COPY_CHANGED_HERE.into());
            }
            rewind(source)?;
            let mut source = Watched::new(source, source_hash);
            // An edit saved since the copy was judged above is kept.
            let untouched = std::cell::Cell::new(true);
            let still_the_earlier_copy = || {
                untouched.set(fs::symlink_metadata(&target).is_ok_and(|now| {
                    now.file_size() == judged.file_size()
                        && now.last_write_time() == judged.last_write_time()
                }));
                untouched
                    .get()
                    .then_some(())
                    .ok_or_else(|| std::io::Error::other(COPY_CHANGED_HERE))
            };
            let mut copied = None;
            let mut placed = None;
            let written = folder.write_file_with(
                std::ffi::OsStr::new(name),
                |file| {
                    placed = Some(source.copy_into(file, &mut copied)?);
                    Ok(())
                },
                still_the_earlier_copy,
            );
            if !untouched.get() {
                return Err(COPY_CHANGED_HERE.into());
            }
            if let Err(error) = written {
                return Err(source.failure(copied.or_else(|| Some(error.kind()))));
            }
            let (hash, length) = placed.ok_or_else(|| unwritable(()))?;
            Ok((Placed::Replaced, hash, length))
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
/// vault file it could not write. So are bytes other than the ones hashed before the copy: an
/// editor that saves by emptying the file and writing it again was at work, and the copy would
/// hold part of a note.
struct Watched<'a, R: ?Sized> {
    source: &'a mut R,
    expected_hash: &'a str,
    failed: bool,
    changed: bool,
}

impl<'a, R: Read + ?Sized> Watched<'a, R> {
    fn new(source: &'a mut R, expected_hash: &'a str) -> Self {
        Self {
            source,
            expected_hash,
            failed: false,
            changed: false,
        }
    }

    /// Copies the source into `file`, keeping in `written` how a failed copy failed. A copy of
    /// other bytes than the expected ones fails too, so its caller publishes nothing.
    fn copy_into(
        &mut self,
        file: &mut impl Write,
        written: &mut Option<ErrorKind>,
    ) -> std::io::Result<(String, u64)> {
        let (hash, length) =
            copy_hashing(self, file).inspect_err(|error| *written = Some(error.kind()))?;
        if hash != self.expected_hash {
            self.changed = true;
            return Err(std::io::Error::other(
                "the source changed while it was copied",
            ));
        }
        Ok((hash, length))
    }

    /// The code a failed copy reports: the source's read first, else the vault file's write.
    fn failure(&self, written: Option<ErrorKind>) -> String {
        if self.failed {
            return "source-unreadable".into();
        }
        if self.changed {
            return "source-changed-since-offered".into();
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
        let root = confined_files::verbatim::canonicalize(folder.path())
            .unwrap()
            .to_string_lossy()
            .to_string();
        let failed = copy_source_into(
            &root,
            "sources",
            std::iter::once("plan.pdf".to_string()),
            "",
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
            let mut source = Watched::new(&mut source, "");
            let mut written = None;
            assert!(source.copy_into(&mut Refuses(kind), &mut written).is_err());
            assert_eq!(source.failure(written), code, "{kind:?}");
        }
    }
}
