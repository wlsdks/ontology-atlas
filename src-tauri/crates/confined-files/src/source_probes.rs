//! Every path a set of source questions touched, with what was there when it was asked, so a result
//! built from those answers can be kept until one of the paths changes.
//!
//! [`ProbedSource`] answers as the source it wraps and notes, before each answer, the entry the
//! path names and every folder between it and the root: the entry itself (a link being a link) and
//! what it leads to, each by kind, size, times and identity. A folder's times move when a name in
//! it comes, goes or is renamed, so a listing is covered by its folder; an ancestor that became a
//! link, or was moved away, changes too, so an answer that a confinement check would now refuse is
//! not kept either.
//!
//! [`SourceProbes::still_hold`] looks at every noted path again and holds only when each is what
//! it was. A look taken while an entry was inside the racy window (`SETTLE_NANOSECONDS`), or one the
//! system would not answer, makes the whole set never hold: an equal stamp of an entry written in
//! that window proves nothing. Off Unix the identity of a folder is not read, so nothing is kept.

#![cfg_attr(
    not(unix),
    allow(
        dead_code,
        reason = "off Unix no look is taken, so the looks are never made and nothing is kept"
    )
)]

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use crate::settle_rule::{is_settled_at, now_nanoseconds};
use crate::source_access::{DirectoryListing, EntryKind, SourceFiles, SourceReadError};

/// What one entry was: its type, size, both times and identity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct EntryLook {
    /// The file type bits of the mode: file, folder, link or other.
    file_type: u32,
    size: u64,
    modified_ns: i128,
    changed_ns: i128,
    identity: (u64, u64),
}

/// A path as two looks saw it, `None` where nothing was there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct PathLook {
    /// The entry itself (`lstat`).
    own: Option<EntryLook>,
    /// What it leads to (`stat`).
    followed: Option<EntryLook>,
}

/// Why a path cannot vouch for a kept answer.
struct Unvouched;

#[cfg(unix)]
fn entry_look(metadata: &std::fs::Metadata) -> EntryLook {
    use std::os::unix::fs::MetadataExt;
    EntryLook {
        file_type: metadata.mode() & 0o170_000,
        size: metadata.size(),
        modified_ns: i128::from(metadata.mtime()) * 1_000_000_000
            + i128::from(metadata.mtime_nsec()),
        changed_ns: i128::from(metadata.ctime()) * 1_000_000_000
            + i128::from(metadata.ctime_nsec()),
        identity: (metadata.dev(), metadata.ino()),
    }
}

#[cfg(unix)]
fn one_look(look: std::io::Result<std::fs::Metadata>) -> Result<Option<EntryLook>, Unvouched> {
    match look {
        Ok(metadata) => Ok(Some(entry_look(&metadata))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        // A name below a file (`a.ts/b`) is not there either.
        Err(error) if error.kind() == std::io::ErrorKind::NotADirectory => Ok(None),
        Err(_) => Err(Unvouched),
    }
}

#[cfg(unix)]
fn look_at(path: &Path) -> Result<PathLook, Unvouched> {
    Ok(PathLook {
        own: one_look(std::fs::symlink_metadata(path))?,
        followed: one_look(std::fs::metadata(path))?,
    })
}

#[cfg(not(unix))]
fn look_at(_path: &Path) -> Result<PathLook, Unvouched> {
    Err(Unvouched)
}

impl PathLook {
    /// Whether neither entry had changed within the racy window at `looked_at_ns`.
    fn is_settled_at(&self, looked_at_ns: i128) -> bool {
        [self.own, self.followed]
            .iter()
            .flatten()
            .all(|entry| is_settled_at(entry.modified_ns.max(entry.changed_ns), looked_at_ns))
    }
}

#[derive(Default)]
struct Noted {
    looks: HashMap<PathBuf, PathLook>,
    /// A look that cannot vouch was taken: the set never holds.
    unvouched: bool,
}

/// What a run of source questions touched, as it was when asked.
pub struct SourceProbes {
    looks: Vec<(PathBuf, PathLook)>,
    vouches: bool,
}

impl SourceProbes {
    /// The probes of a run that asked nothing of a source: they always hold.
    pub fn none() -> Self {
        Self {
            looks: Vec::new(),
            vouches: true,
        }
    }

    /// Whether every path noted is still what it was. A set noted with an unsettled or unreadable
    /// look never holds.
    pub fn still_hold(&self) -> bool {
        self.vouches
            && self
                .looks
                .iter()
                .all(|(path, was)| look_at(path).is_ok_and(|now| now == *was))
    }

    /// How many paths a [`Self::still_hold`] looks at.
    pub fn len(&self) -> usize {
        self.looks.len()
    }

    pub fn is_empty(&self) -> bool {
        self.looks.is_empty()
    }
}

/// Looks noted one at a time by a walk, each before what it vouches for is read.
pub(crate) struct WalkNotes {
    looks: Vec<(PathBuf, PathLook)>,
    vouches: bool,
}

impl WalkNotes {
    pub(crate) fn new() -> Self {
        Self {
            looks: Vec::new(),
            vouches: true,
        }
    }

    pub(crate) fn note(&mut self, path: &Path) {
        if !self.vouches {
            return;
        }
        let looked_at = now_nanoseconds();
        match look_at(path) {
            Ok(look) if look.is_settled_at(looked_at) => {
                self.looks.push((path.to_path_buf(), look))
            }
            _ => {
                self.vouches = false;
                self.looks.clear();
            }
        }
    }

    pub(crate) fn into_probes(self) -> SourceProbes {
        SourceProbes {
            looks: self.looks,
            vouches: self.vouches,
        }
    }
}

/// A source that answers as `inner` does and notes every path it was asked about.
pub struct ProbedSource<'a> {
    inner: &'a dyn SourceFiles,
    noted: Mutex<Noted>,
}

impl<'a> ProbedSource<'a> {
    pub fn new(inner: &'a dyn SourceFiles) -> Self {
        let probed = Self {
            inner,
            noted: Mutex::new(Noted::default()),
        };
        probed.note(inner.root());
        probed
    }

    /// The paths noted so far, each with its look.
    pub fn into_probes(self) -> SourceProbes {
        let noted = self
            .noted
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        SourceProbes {
            looks: noted.looks.into_iter().collect(),
            vouches: !noted.unvouched,
        }
    }

    /// Notes `path` and every folder between it and the root, each looked at once.
    fn note(&self, path: &Path) {
        let root = self.inner.root();
        let absolute = root.join(path);
        let mut noted = self.noted.lock().unwrap_or_else(PoisonError::into_inner);
        if noted.unvouched {
            return;
        }
        let looked_at = now_nanoseconds();
        let mut at: Option<&Path> = Some(absolute.as_path());
        while let Some(place) = at {
            if noted.looks.contains_key(place) {
                break;
            }
            match look_at(place) {
                Ok(look) if look.is_settled_at(looked_at) => {
                    noted.looks.insert(place.to_path_buf(), look);
                }
                _ => {
                    noted.unvouched = true;
                    noted.looks.clear();
                    return;
                }
            }
            if place == root {
                break;
            }
            at = place.parent().filter(|parent| parent.starts_with(root));
        }
    }
}

impl SourceFiles for ProbedSource<'_> {
    fn root(&self) -> &Path {
        self.inner.root()
    }

    fn kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        self.note(path);
        self.inner.kind(path)
    }

    fn link_kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        self.note(path);
        self.inner.link_kind(path)
    }

    fn regular_file_exists(&self, path: &Path) -> Result<bool, SourceReadError> {
        self.note(path);
        self.inner.regular_file_exists(path)
    }

    fn read_text(&self, path: &Path) -> Result<Cow<'_, str>, SourceReadError> {
        self.note(path);
        self.inner.read_text(path)
    }

    fn list_directory(&self, path: &Path) -> Result<DirectoryListing, SourceReadError> {
        self.note(path);
        self.inner.list_directory(path)
    }

    fn answers_from_census(&self) -> bool {
        self.inner.answers_from_census()
    }

    fn refused_a_read(&self) -> bool {
        self.inner.refused_a_read()
    }
}

#[cfg(all(test, unix))]
mod tests {
    #![allow(
        clippy::disallowed_methods,
        reason = "a test plants the files the probes look at"
    )]

    use super::*;
    use crate::DiskSource;

    fn settled_tree() -> (tempfile::TempDir, PathBuf) {
        let base = tempfile::tempdir().expect("temp dir");
        let root = std::fs::canonicalize(base.path()).expect("real");
        std::fs::create_dir_all(root.join("src")).expect("src");
        std::fs::write(root.join("src/a.ts"), "export const a = 1;\n").expect("a");
        (base, root)
    }

    /// The racy window is measured against the times of the entries; the ctime of a fresh entry
    /// cannot be dated back, so these tests wait it out once.
    fn wait_out_the_window() {
        std::thread::sleep(std::time::Duration::from_nanos(
            u64::try_from(crate::SETTLE_NANOSECONDS).expect("positive") + 50_000_000,
        ));
    }

    #[test]
    fn probes_hold_until_a_read_file_changes_a_listed_folder_gains_a_name_or_a_missing_path_appears(
    ) {
        let (_base, root) = settled_tree();
        let fresh = DiskSource::new(&crate::SourceRoot::new(root.clone()), 1 << 20);
        let noted_fresh = ProbedSource::new(&fresh);
        let _ = noted_fresh.read_text(Path::new("src/a.ts"));
        let noted_fresh = noted_fresh.into_probes();
        assert!(
            !noted_fresh.still_hold(),
            "a file written inside the racy window vouches for nothing"
        );
        wait_out_the_window();
        let disk = DiskSource::new(&crate::SourceRoot::new(root.clone()), 1 << 20);
        let probe = |ask: &dyn Fn(&ProbedSource<'_>)| {
            let probed = ProbedSource::new(&disk);
            ask(&probed);
            probed.into_probes()
        };

        let read = probe(&|source| {
            let _ = source.read_text(Path::new("src/a.ts"));
        });
        let listed = probe(&|source| {
            let _ = source.list_directory(Path::new("src"));
        });
        let missing = probe(&|source| {
            let _ = source.kind(Path::new("src/b.ts"));
        });
        assert!(read.still_hold() && listed.still_hold() && missing.still_hold());

        std::fs::write(root.join("src/a.ts"), "export const a = 2;\n").expect("edit");
        assert!(!read.still_hold(), "the file that was read changed");
        assert!(
            listed.still_hold() && missing.still_hold(),
            "an edit in place changes no name in the folder"
        );

        std::fs::write(root.join("src/b.ts"), "export const b = 1;\n").expect("add");
        assert!(
            !listed.still_hold(),
            "the folder that was listed gained a name"
        );
        assert!(
            !missing.still_hold(),
            "the path that was missing is there now"
        );
    }
}
