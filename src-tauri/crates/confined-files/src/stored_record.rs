//! A record Atlas keeps for itself in its data folder: read, changed and written back over the
//! version that was read. What may be written over a file comes only from a read of it that
//! succeeded, so a file another program holds is never replaced by an empty copy of itself
//! (`docs/architecture/detail/persistence.md` 2.1). A vault's own records go through
//! [`crate::VaultSidecar`], which checks the folder too.

use std::io::{self, Read};
use std::ops::{Deref, DerefMut};
use std::path::Path;

use serde::de::Error as _;
use thiserror::Error;

use crate::durable_write::{FolderFlush, flush_folder, write_file_durably_with};
use crate::fault_points::{Operation, perform, perform_read, write_whole};
use crate::literal_path::literal_path;
use crate::plain_file;
use crate::set_aside::set_aside;
use crate::stored_format::reads_as_newer;
use crate::vault_sidecar::{Replaces, Revision};

/// What a read of a record found. A read the system refused is an error and never one of these.
#[derive(Debug)]
pub enum StoredRecord<T> {
    Absent,
    Own(Kept<T>),
    /// Of a larger format: replaced and deleted by no build but a newer one.
    Newer,
    /// Not a record this build reads, and of no larger format. The save that follows sets it aside.
    Damaged(Damage),
}

/// Why a file is no record, and the version that was found so.
#[derive(Debug)]
pub struct Damage {
    pub why: serde_json::Error,
    found: Replaces,
}

/// A record in memory and what its next save replaces, which only a read or a save answers.
#[derive(Debug)]
pub struct Kept<T> {
    value: T,
    replaces: Replaces,
    is_damaged: bool,
}

#[derive(Debug, Error)]
pub enum StoredError {
    #[error("a newer Atlas wrote it, and it is kept as it is")]
    WrittenByNewerAtlas,
    #[error("it changed since it was read")]
    Changed,
    #[error(transparent)]
    Io(#[from] io::Error),
}

impl From<StoredError> for io::Error {
    fn from(error: StoredError) -> Self {
        match error {
            StoredError::Io(error) => error,
            StoredError::WrittenByNewerAtlas | StoredError::Changed => Self::other(error),
        }
    }
}

impl<T> Kept<T> {
    pub fn into_inner(self) -> T {
        self.value
    }
}

impl<T> Deref for Kept<T> {
    type Target = T;

    fn deref(&self) -> &T {
        &self.value
    }
}

impl<T> DerefMut for Kept<T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.value
    }
}

impl<T> StoredRecord<T> {
    /// The record as this build may use it: none when it is absent, damaged or a newer Atlas's.
    pub fn own(self) -> Option<Kept<T>> {
        match self {
            Self::Own(kept) => Some(kept),
            Self::Absent | Self::Newer | Self::Damaged(_) => None,
        }
    }

    /// The record to change, `first` where there is none this build reads.
    pub fn or_first(self, first: impl FnOnce() -> T) -> Result<Kept<T>, StoredError> {
        match self {
            Self::Own(kept) => Ok(kept),
            other => other.with(first()),
        }
    }

    /// `value` in place of whatever this build may write over here.
    pub fn with(self, value: T) -> Result<Kept<T>, StoredError> {
        let (replaces, is_damaged) = match self {
            Self::Own(kept) => (kept.replaces, kept.is_damaged),
            Self::Newer => return Err(StoredError::WrittenByNewerAtlas),
            Self::Absent => (Replaces::NoFile, false),
            Self::Damaged(damage) => (damage.found, true),
        };
        Ok(Kept {
            value,
            replaces,
            is_damaged,
        })
    }
}

/// Reads the record at `path`, whose format number is in `field` and `own` for this build. `parse`
/// sees only what no larger format names. A link reads as damaged and is never followed; a folder is
/// an error, as it is not Atlas's to move.
pub fn read_stored<T>(
    path: &Path,
    field: &str,
    own: u32,
    parse: impl FnOnce(&[u8]) -> serde_json::Result<T>,
) -> io::Result<StoredRecord<T>> {
    let damaged = |why, found| Ok(StoredRecord::Damaged(Damage { why, found }));
    let opened = perform_read(path, || match plain_file::open_read(path) {
        Err(error) if plain_file::is_link_refusal(&error) => Ok(None),
        opened => opened.map(Some),
    });
    let mut file = match opened {
        Ok(Some(file)) => file,
        Ok(None) => return damaged(serde_json::Error::custom("a link"), Replaces::Unreadable),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(StoredRecord::Absent),
        Err(error) => return Err(error),
    };
    // Before the bytes: a change made while they are read then shows at the save.
    let facts = plain_file::facts_of(&file)?;
    if file.metadata()?.is_dir() {
        return Err(io::ErrorKind::IsADirectory.into());
    }
    let found = Replaces::Read(Revision::of(facts));
    if !facts.regular {
        return damaged(serde_json::Error::custom("no file"), found);
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    if reads_as_newer(&*bytes, field, own)? {
        return Ok(StoredRecord::Newer);
    }
    match parse(&bytes) {
        Ok(value) => Ok(StoredRecord::Own(Kept {
            value,
            replaces: found,
            is_damaged: false,
        })),
        Err(why) => damaged(why, found),
    }
}

/// Writes `bytes`, the text of `kept`, over the version `kept` was read from, creating the folder.
/// A file that is no longer that version is left as it is; a damaged one is set aside first.
pub fn replace_stored<T>(
    path: &Path,
    kept: &mut Kept<T>,
    bytes: &[u8],
) -> Result<FolderFlush, StoredError> {
    if let Some(folder) = path.parent() {
        perform(Operation::MakeFolder, folder, || {
            std::fs::create_dir_all(folder)
        })?;
    }
    if kept.is_damaged {
        if version_at(path)? != kept.replaces {
            return Err(StoredError::Changed);
        }
        make_private(&set_aside(path)?);
        kept.replaces = Replaces::NoFile;
        kept.is_damaged = false;
    }
    let mut written = None;
    let mut is_changed = false;
    let flushed = write_file_durably_with(
        path,
        |file| {
            write_whole(file, bytes, path)?;
            written = Some(Revision::of(plain_file::facts_of(file)?));
            Ok(())
        },
        || {
            is_changed = version_at(path)? != kept.replaces;
            if is_changed {
                return Err(io::ErrorKind::AlreadyExists.into());
            }
            Ok(())
        },
    );
    if is_changed {
        return Err(StoredError::Changed);
    }
    let flushed = flushed?;
    if let Some(written) = written {
        // The rename moves the change time, so the version is read again unless another writer
        // has replaced the file since.
        let standing = match version_at(path) {
            Ok(Replaces::Read(standing)) if standing.is_same_file(written) => standing,
            _ => written,
        };
        kept.replaces = Replaces::Read(standing);
    }
    Ok(flushed)
}

/// A damaged file may have come from anywhere, with any permissions; what it says is as private as before.
#[cfg(unix)]
fn make_private(copy: &Path) {
    use std::os::unix::fs::PermissionsExt;
    // A link is not followed. One the owner may not even read stays as it is.
    if let Ok(file) = plain_file::open_read(copy) {
        let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
    }
}

#[cfg(not(unix))]
fn make_private(_copy: &Path) {}

/// Removes the file `record` was read from. One a newer Atlas wrote, and one that is no longer the
/// version that was read, stay.
pub fn remove_stored<T>(path: &Path, record: StoredRecord<T>) -> Result<(), StoredError> {
    let found = match record {
        StoredRecord::Absent => return Ok(()),
        StoredRecord::Newer => return Err(StoredError::WrittenByNewerAtlas),
        StoredRecord::Own(kept) => kept.replaces,
        StoredRecord::Damaged(damage) => damage.found,
    };
    if version_at(path)? != found {
        return Err(StoredError::Changed);
    }
    perform(Operation::Remove, path, || {
        std::fs::remove_file(literal_path(path))
    })?;
    if let Some(folder) = path.parent() {
        // Without the flush a power loss can bring the record back, and it is removed again then.
        let _ = flush_folder(folder);
    }
    Ok(())
}

/// What stands at `path` now, as a save over it would name it.
fn version_at(path: &Path) -> io::Result<Replaces> {
    match plain_file::open_read(path) {
        Ok(file) => Ok(Replaces::Read(Revision::of(plain_file::facts_of(&file)?))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Replaces::NoFile),
        Err(error) if plain_file::is_link_refusal(&error) => Ok(Replaces::Unreadable),
        Err(error) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;
    use crate::fault_points::{Fault, FaultRun};

    fn read(path: &Path) -> io::Result<StoredRecord<Vec<String>>> {
        read_stored(path, "format", 1, |bytes| serde_json::from_slice(bytes))
    }

    fn save(path: &Path, kept: &mut Kept<Vec<String>>) -> Result<(), StoredError> {
        let bytes = serde_json::to_vec(&**kept).map_err(io::Error::from)?;
        replace_stored(path, kept, &bytes).map(drop)
    }

    fn placed(text: &str) -> (tempfile::TempDir, PathBuf) {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("list.json");
        fs::write(&path, text).unwrap();
        (folder, path)
    }

    fn text(path: &Path) -> String {
        fs::read_to_string(path).unwrap()
    }

    #[test]
    fn a_record_is_changed_and_saved_more_than_once_from_one_read() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("new/list.json");
        let mut kept = read(&path).unwrap().or_first(Vec::new).unwrap();
        for name in ["a", "b"] {
            kept.push(name.into());
            save(&path, &mut kept).unwrap();
        }
        assert_eq!(text(&path), r#"["a","b"]"#);
        let mut again = read(&path).unwrap().own().unwrap();
        again.push("c".into());
        save(&path, &mut again).unwrap();
        assert_eq!(text(&path), r#"["a","b","c"]"#);
    }

    #[test]
    fn a_read_the_system_refuses_is_no_record_and_leaves_the_file() {
        let (_folder, path) = placed(r#"["a"]"#);
        let refused = FaultRun::unreadable(&path);
        assert_eq!(
            read(&path).unwrap_err().kind(),
            io::ErrorKind::PermissionDenied
        );
        drop(refused);
        assert_eq!(*read(&path).unwrap().own().unwrap(), ["a"]);
    }

    #[test]
    fn a_newer_record_gives_nothing_to_save() {
        let newer = r#"{"format":2,"roots":["a"]}"#;
        let (_folder, path) = placed(newer);
        assert!(matches!(
            read(&path).unwrap().or_first(Vec::new),
            Err(StoredError::WrittenByNewerAtlas)
        ));
        assert_eq!(text(&path), newer);
    }

    #[test]
    fn a_record_another_program_wrote_since_the_read_is_left_as_it_is() {
        let (_folder, path) = placed(r#"["a"]"#);
        let absent = path.with_file_name("absent.json");
        let mut over = read(&path).unwrap().own().unwrap();
        let mut beside = read(&absent).unwrap().or_first(Vec::new).unwrap();
        for file in [&path, &absent] {
            fs::write(file, r#"["theirs"]"#).unwrap();
        }
        for (file, kept) in [(&path, &mut over), (&absent, &mut beside)] {
            assert!(matches!(save(file, kept), Err(StoredError::Changed)));
            assert_eq!(text(file), r#"["theirs"]"#);
        }
    }

    #[test]
    fn a_record_another_program_writes_during_the_save_is_left_as_it_is() {
        let (folder, path) = placed(r#"["a"]"#);
        for at in 0.. {
            fs::write(&path, r#"["a"]"#).unwrap();
            let mut kept = read(&path).unwrap().own().unwrap();
            let theirs = path.clone();
            let run = FaultRun::under(
                folder.path(),
                at,
                Fault::Meanwhile(Box::new(move || {
                    fs::write(theirs, r#"["theirs"]"#).unwrap();
                })),
            );
            let saved = save(&path, &mut kept);
            let reached = run.reached();
            drop(run);
            match reached {
                None => break,
                // The check comes before the rename: what lands between the two is not seen.
                Some((Operation::Rename | Operation::Flush, _)) => {}
                Some((operation, _)) => {
                    assert!(matches!(saved, Err(StoredError::Changed)), "{operation:?}");
                    assert_eq!(text(&path), r#"["theirs"]"#, "{operation:?}");
                }
            }
        }
    }

    #[test]
    fn a_damaged_record_is_set_aside_by_the_save_and_not_before() {
        let (folder, path) = placed("[");
        let mut kept = read(&path).unwrap().or_first(Vec::new).unwrap();
        assert_eq!(text(&path), "[");
        kept.push("a".into());
        save(&path, &mut kept).unwrap();
        assert_eq!(text(&path), r#"["a"]"#);
        let aside = fs::read_dir(folder.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|other| *other != path)
            .unwrap();
        assert_eq!(text(&aside), "[");
    }

    #[test]
    fn a_damaged_record_another_program_repaired_since_the_read_is_left_as_it_is() {
        let (folder, path) = placed("[");
        let mut kept = read(&path).unwrap().or_first(Vec::new).unwrap();
        fs::write(&path, r#"["theirs"]"#).unwrap();
        assert!(matches!(save(&path, &mut kept), Err(StoredError::Changed)));
        assert_eq!(text(&path), r#"["theirs"]"#);
        assert_eq!(fs::read_dir(folder.path()).unwrap().count(), 1);
    }

    #[test]
    fn only_the_version_that_was_read_is_removed_and_never_a_newer_one() {
        for text_now in [r#"["a"]"#, "["] {
            let (_folder, path) = placed(text_now);
            let found = read(&path).unwrap();
            fs::write(&path, r#"["theirs"]"#).unwrap();
            assert!(matches!(
                remove_stored(&path, found),
                Err(StoredError::Changed)
            ));
            assert_eq!(text(&path), r#"["theirs"]"#);
            fs::write(&path, text_now).unwrap();
            remove_stored(&path, read(&path).unwrap()).unwrap();
            assert!(!path.exists());
            remove_stored(&path, read(&path).unwrap()).unwrap();
        }
        let (_folder, path) = placed(r#"{"format":2}"#);
        assert!(matches!(
            remove_stored(&path, read(&path).unwrap()),
            Err(StoredError::WrittenByNewerAtlas)
        ));
        assert!(path.exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_at_the_name_is_neither_followed_nor_written_through() {
        let (folder, elsewhere) = placed(r#"["not the app's"]"#);
        let path = folder.path().join("link.json");
        std::os::unix::fs::symlink(&elsewhere, &path).unwrap();
        let mut kept = read(&path).unwrap().or_first(Vec::new).unwrap();
        assert!(kept.is_empty());
        save(&path, &mut kept).unwrap();
        assert!(fs::symlink_metadata(&path).unwrap().is_file());
        assert_eq!(text(&elsewhere), r#"["not the app's"]"#);
    }
}
