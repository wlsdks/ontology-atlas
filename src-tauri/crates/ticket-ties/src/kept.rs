//! The file one repository's tickets are kept in. It holds the repository's folder and, of each ticket, its
//! number, places, commits, times, the left lines it came from and the names of files: no other word of the
//! ticket, and no text of any file.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use confined_files::{Kept, StoredRecord};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use work_tickets::{Landed, LeftLine, TicketNumber};

use crate::place::{kept_places, places};
use crate::read::{Changed, FileId, Tie, Wider};

const FOLDER: &str = "ticket-ties";
/// Also the name of this build's folder, so a build of another format keeps its own files.
const FORMAT: u32 = 4;
/// Some twenty-five times what 30,000 tickets take.
const MOST_BYTES: u64 = 512 * 1024 * 1024;

/// When a ticket's file was written, and how long it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stamp {
    pub modified_ms: i64,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Entry {
    pub stamp: Stamp,
    /// `None` of a file that is no ticket this build reads.
    pub tie: Option<Tie>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Book {
    pub paths: Vec<String>,
    pub tickets: BTreeMap<TicketNumber, Entry>,
    /// The ticket Git was asked of last, where it could not compare too many to be asked of all.
    pub asked_up_to: Option<TicketNumber>,
}

/// A place on the disk for one repository's book, and the version of it that was read.
#[derive(Debug)]
pub(crate) struct Shelf {
    file: PathBuf,
    repository: String,
    /// Emptied: the reader has the book.
    version: Kept<Book>,
}

impl Shelf {
    /// The book of the repository whose Git folder is `shared`, empty where none is kept or it is no good.
    pub(crate) fn open(cache: &Path, shared: &Path) -> io::Result<(Self, Book)> {
        let repository = named(shared)?;
        let folder = cache.join(FOLDER).join(FORMAT.to_string());
        let file = folder.join(file_name(&repository));
        let read = || {
            confined_files::read_stored_within(&file, "format", FORMAT, MOST_BYTES, |bytes| {
                book_in(bytes, &repository)
            })
        };
        let mut found = read()?;
        if let StoredRecord::Damaged(_) = found {
            confined_files::remove_stored(&file, found)?;
            found = StoredRecord::Absent;
        }
        let mut version = found.or_first(Book::default)?;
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
    pub(crate) fn keep(&mut self, book: &Book) -> io::Result<()> {
        let row = File {
            format: FORMAT,
            repository: self.repository.clone(),
            paths: book.paths.clone(),
            tickets: book.tickets.iter().map(row_of).collect(),
            asked_up_to: book.asked_up_to.map(TicketNumber::get),
        };
        let text = serde_json::to_vec(&row)?;
        if text.len() as u64 > MOST_BYTES {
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

#[derive(Serialize, Deserialize)]
struct File {
    format: u32,
    /// Two repositories never share a file; this says so of the one that is read.
    repository: String,
    paths: Vec<String>,
    tickets: Vec<Row>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    asked_up_to: Option<u32>,
}

#[derive(Serialize, Deserialize)]
struct Row {
    n: u32,
    at: i64,
    size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tie: Option<TieRow>,
}

#[derive(Serialize, Deserialize)]
struct TieRow {
    may: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    wider: Vec<(i64, Vec<String>)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    from: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mends: Option<Vec<String>>,
    began: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<String>,
    landed: Option<(String, Option<i64>)>,
    base: Option<String>,
    commit: Option<String>,
    files: FilesRow,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum FilesRow {
    NotKnown,
    Are(Vec<u32>),
}

fn row_of((number, entry): (&TicketNumber, &Entry)) -> Row {
    let wider = |more: &Wider| (more.at.epoch_ms(), kept_places(&more.places));
    let landed = |landed: &Landed| (landed.commit.clone(), landed.at.map(Moment::epoch_ms));
    let tie = |tie: &Tie| TieRow {
        may: kept_places(&tie.first_scope),
        wider: tie.wider.iter().map(wider).collect(),
        from: tie.from.iter().map(ToString::to_string).collect(),
        mends: tie.mends.as_ref().map(|ends| kept_places(ends)),
        began: tie.began.map(Moment::epoch_ms),
        landed: tie.landed.as_ref().map(landed),
        start: tie.start.clone(),
        base: tie.base.clone(),
        commit: tie.commit.clone(),
        files: match &tie.changed {
            // A fetch may bring a commit, so Git is asked again.
            Changed::NotKnown | Changed::NotInGit => FilesRow::NotKnown,
            Changed::Files(files) => FilesRow::Are(files.iter().map(|file| file.0).collect()),
        },
    };
    Row {
        n: number.get(),
        at: entry.stamp.modified_ms,
        size: entry.stamp.size,
        tie: entry.tie.as_ref().map(tie),
    }
}

fn book_in(bytes: &[u8], repository: &str) -> serde_json::Result<Book> {
    let file: File = serde_json::from_slice(bytes)?;
    if file.repository != repository {
        return Err(serde_json::Error::custom("of another repository"));
    }
    let known = file.paths.len();
    let tickets: Option<BTreeMap<_, _>> = file
        .tickets
        .into_iter()
        .map(|row| entry_of(row, known))
        .collect();
    Ok(Book {
        paths: file.paths,
        asked_up_to: file.asked_up_to.and_then(TicketNumber::new),
        tickets: tickets.ok_or_else(|| serde_json::Error::custom("a value no ticket has"))?,
    })
}

fn entry_of(row: Row, known: usize) -> Option<(TicketNumber, Entry)> {
    let number = TicketNumber::new(row.n)?;
    let tie = match row.tie {
        Some(tie) => Some(tie_of(number, tie, known)?),
        None => None,
    };
    let stamp = Stamp {
        modified_ms: row.at,
        size: row.size,
    };
    Some((number, Entry { stamp, tie }))
}

fn tie_of(number: TicketNumber, row: TieRow, known: usize) -> Option<Tie> {
    let is_known = |id: &u32| usize::try_from(*id).is_ok_and(|id| id < known);
    let changed = match row.files {
        FilesRow::NotKnown => Changed::NotKnown,
        FilesRow::Are(ids) if ids.iter().all(is_known) => {
            Changed::Files(ids.into_iter().map(FileId).collect())
        }
        FilesRow::Are(_) => return None,
    };
    let wider = |(at, kept): (i64, Vec<String>)| {
        Some(Wider {
            at: Moment::at_epoch_ms(at)?,
            places: places(&kept)?,
        })
    };
    let mends = match row.mends {
        Some(ends) => Some(places(&ends)?.try_into().ok()?),
        None => None,
    };
    let landed = |(commit, at): (String, Option<i64>)| Landed {
        commit,
        at: at.and_then(Moment::at_epoch_ms),
    };
    Some(Tie {
        number,
        first_scope: places(&row.may)?,
        wider: row.wider.into_iter().map(wider).collect::<Option<_>>()?,
        from: row
            .from
            .iter()
            .map(|line| LeftLine::parse(line))
            .collect::<Option<_>>()?,
        mends,
        began: row.began.and_then(Moment::at_epoch_ms),
        landed: row.landed.map(landed),
        start: row.start,
        base: row.base,
        commit: row.commit,
        changed,
    })
}
