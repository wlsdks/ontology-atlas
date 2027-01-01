//! Where the kept files of a repository lie: one in the folder of each build, so a build of another format keeps
//! its own.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{Kept, StoredRecord};

const FOLDER: &str = "ticket-ties";

/// What one file holds of one repository.
pub(crate) trait Shelved: Default {
    /// The name of its folder.
    const BUILD: &str;
    const FORMAT: u32;
    const MOST_BYTES: u64;

    /// Fails where the file is damaged, or of another repository than `repository`.
    fn read(bytes: &[u8], repository: &str) -> serde_json::Result<Self>;

    fn text(&self, repository: &str) -> serde_json::Result<Vec<u8>>;
}

/// A place on the disk for one repository's book, and the version of it that was read.
#[derive(Debug)]
pub(crate) struct Shelf<B> {
    file: PathBuf,
    repository: String,
    /// Emptied: the reader has the book.
    version: Kept<B>,
}

impl<B: Shelved> Shelf<B> {
    /// The book of the repository whose Git folder is `shared`, empty where none is kept or it is no good.
    pub(crate) fn open(cache: &Path, shared: &Path) -> io::Result<(Self, B)> {
        let repository = named(shared)?;
        let folder = cache.join(FOLDER).join(B::BUILD);
        let file = folder.join(file_name(&repository));
        let read = || {
            confined_files::read_stored_within(&file, "format", B::FORMAT, B::MOST_BYTES, |bytes| {
                B::read(bytes, &repository)
            })
        };
        let mut found = read()?;
        if let StoredRecord::Damaged(_) = found {
            confined_files::remove_stored(&file, found)?;
            found = StoredRecord::Absent;
        }
        let mut version = found.or_first(B::default)?;
        let book = std::mem::take(&mut *version);
        let shelf = Self {
            file,
            repository,
            version,
        };
        Ok((shelf, book))
    }

    /// Leaves `book` in place of the one that was read. Where another window of Atlas was first, its book
    /// stays: it was made from the same tickets.
    pub(crate) fn keep(&mut self, book: &B) -> io::Result<()> {
        let text = book.text(&self.repository)?;
        if text.len() as u64 > B::MOST_BYTES {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        match confined_files::replace_stored(&self.file, &mut self.version, &text) {
            Ok(_) | Err(confined_files::StoredError::Changed) => Ok(()),
            Err(error) => Err(error.into()),
        }
    }
}

/// Whether some build keeps anything of the repository whose Git folder is `shared`. True where nobody can tell.
#[expect(
    clippy::disallowed_methods,
    reason = "Atlas's own cache, and the files of every build in it"
)]
pub fn is_kept(cache: &Path, shared: &Path) -> bool {
    match kept_of(cache, shared) {
        Err(_) => true,
        Ok(files) => files.iter().any(|file| file.symlink_metadata().is_ok()),
    }
}

/// Deletes what every build kept of the repository whose Git folder is `shared`, which may be gone.
#[expect(
    clippy::disallowed_methods,
    reason = "Atlas's own cache, and the files of every build in it"
)]
pub fn forget(cache: &Path, shared: &Path) -> io::Result<()> {
    let mut is_deleted = Ok(());
    for file in kept_of(cache, shared)? {
        match std::fs::remove_file(file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => is_deleted = Err(error),
            _ => {}
        }
    }
    is_deleted
}

/// The file each build that kept anything would have of it.
#[expect(
    clippy::disallowed_methods,
    reason = "Atlas's own cache, and the files of every build in it"
)]
fn kept_of(cache: &Path, shared: &Path) -> io::Result<Vec<PathBuf>> {
    let repository = named(shared).unwrap_or_else(|_| shared.to_string_lossy().into_owned());
    let name = file_name(&repository);
    let formats = match std::fs::read_dir(cache.join(FOLDER)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        formats => formats?,
    };
    let mut files = Vec::new();
    for format in formats {
        let format = format?;
        // What else lies there is no build's.
        if format.file_type()?.is_dir() {
            files.push(format.path().join(&name));
        }
    }
    Ok(files)
}

/// Deletes what every build kept of every repository.
#[expect(
    clippy::disallowed_methods,
    reason = "Atlas's own cache, and the files of every build in it"
)]
pub fn forget_all(cache: &Path) -> io::Result<()> {
    match std::fs::remove_dir_all(cache.join(FOLDER)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        deleted => deleted,
    }
}

fn named(shared: &Path) -> io::Result<String> {
    let real = confined_files::real_path(shared)?;
    Ok(real.to_string_lossy().into_owned())
}

fn file_name(repository: &str) -> String {
    let mut name = confined_files::sha256_hex(repository.as_bytes());
    name.truncate(32);
    format!("{name}.json")
}
