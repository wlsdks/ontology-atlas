//! A record of granted folders on the disk: a JSON list of paths, format 1. A later format must be
//! an object whose `format` is its number: that alone reads here as a newer Atlas's, which keeps its
//! name and its bytes, grants nothing and is written over by no grant
//! (`docs/architecture/detail/persistence.md` 2.1).

use std::fmt;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// A record of granted folders is a few kilobytes; one past this is no list this build wrote.
pub(super) const GRANT_RECORD_MAX_BYTES: u64 = 1024 * 1024;
/// The list's own format, which names no number.
const GRANT_RECORD_FORMAT: u32 = 1;

pub(super) enum GrantRecord {
    Listed(Vec<String>),
    /// An object whose `format` is above [`GRANT_RECORD_FORMAT`].
    Newer,
    /// Anything else: cut short by a crash, or edited by hand.
    Damaged(Damage),
    /// The disk did not give the bytes, so what they hold is not known.
    Unread(io::Error),
}

pub(super) enum Damage {
    NotAList(serde_json::Error),
    PastTheCap,
}

impl fmt::Display for Damage {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotAList(error) => write!(formatter, "{error}"),
            Self::PastTheCap => write!(formatter, "larger than {GRANT_RECORD_MAX_BYTES} bytes"),
        }
    }
}

/// Why the record on the disk does not hold what was to be saved.
#[derive(Debug)]
pub(super) enum NotSaved {
    WrittenByNewerAtlas,
    Unread(io::Error),
    Unwritten(io::Error),
}

impl fmt::Display for NotSaved {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::WrittenByNewerAtlas => formatter.write_str("a newer Atlas wrote the record"),
            Self::Unread(error) => write!(formatter, "the record could not be read: {error}"),
            Self::Unwritten(error) => write!(formatter, "the record could not be written: {error}"),
        }
    }
}

impl GrantRecord {
    pub(super) fn read(store: &Path) -> Self {
        // The next save replaces a link's or a folder's name, never what it leads to.
        if std::fs::symlink_metadata(store).is_ok_and(|meta| !meta.is_file()) {
            return Self::Listed(Vec::new());
        }
        match File::open(store).and_then(Self::parse) {
            Ok(record) => record,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Self::Listed(Vec::new()),
            Err(error) => Self::Unread(error),
        }
    }

    fn parse(mut file: File) -> io::Result<Self> {
        let damage = if file.metadata()?.len() > GRANT_RECORD_MAX_BYTES {
            Damage::PastTheCap
        } else {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes)?;
            match serde_json::from_slice(&bytes) {
                Ok(roots) => return Ok(Self::Listed(roots)),
                Err(error) => Damage::NotAList(error),
            }
        };
        file.seek(SeekFrom::Start(0))?;
        let is_newer = ::confined_files::reads_as_newer(
            io::BufReader::new(file),
            "format",
            GRANT_RECORD_FORMAT,
        )?;
        Ok(if is_newer {
            Self::Newer
        } else {
            Self::Damaged(damage)
        })
    }
}

/// The roots a prior launch persisted. A record written only by a genuine grant is the Rust-owned
/// proof of the person's earlier choice that restore re-grants from.
///
/// A damaged record is set aside (`confined_files::set_aside`) and kept, as it is evidence of the
/// person's consent, and the launch goes on with no restored roots: the person picks the folder
/// again.
pub(super) fn read_persisted(store: &Path) -> Vec<String> {
    match GrantRecord::read(store) {
        GrantRecord::Listed(roots) => return roots,
        GrantRecord::Damaged(damage) => {
            // A failure is logged there, and the record stays where the next save looks again.
            let _ = set_aside_damaged(store, &damage);
        }
        GrantRecord::Newer => log::warn!(
            "the granted folders in {} were written by a newer Atlas; kept, and none restored",
            store.display()
        ),
        GrantRecord::Unread(error) => log::error!(
            "could not read the granted folders from {}: {error}",
            store.display()
        ),
    }
    Vec::new()
}

fn set_aside_damaged(store: &Path, damage: &Damage) -> io::Result<()> {
    match ::confined_files::set_aside(store) {
        Ok(aside) => {
            log::error!(
                "the granted folders in {} could not be read ({damage}); kept as {}",
                store.display(),
                aside.display()
            );
            Ok(())
        }
        Err(rename_error) => {
            log::error!(
                "the granted folders in {} could not be read ({damage}) nor set aside: {rename_error}",
                store.display()
            );
            Err(rename_error)
        }
    }
}

/// Writes `roots` as a sorted JSON list of paths. A record this build cannot read is never
/// replaced: what was to be saved then holds for this launch only.
pub(super) fn write_record<'a>(
    store: &Path,
    roots: impl Iterator<Item = &'a PathBuf>,
) -> Result<(), NotSaved> {
    match GrantRecord::read(store) {
        GrantRecord::Listed(_) => {}
        GrantRecord::Damaged(damage) => {
            set_aside_damaged(store, &damage).map_err(NotSaved::Unwritten)?;
        }
        GrantRecord::Newer => return Err(NotSaved::WrittenByNewerAtlas),
        GrantRecord::Unread(error) => return Err(NotSaved::Unread(error)),
    }
    let mut roots: Vec<String> = roots.map(|p| p.to_string_lossy().to_string()).collect();
    roots.sort();
    // A plain `fs::write` truncates the record first: a crash in between leaves an empty or
    // half-written list, and the next launch forgets every folder the person chose.
    let flushed = store
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| serde_json::to_vec_pretty(&roots).map_err(io::Error::from))
        .and_then(|json| ::confined_files::write_file_durably(store, &json))
        .map_err(NotSaved::Unwritten)?;
    if let ::confined_files::FolderFlush::Failed(error) = flushed {
        log::warn!(
            "saved the granted folders to {} but could not flush its folder: {error}",
            store.display()
        );
    }
    Ok(())
}
