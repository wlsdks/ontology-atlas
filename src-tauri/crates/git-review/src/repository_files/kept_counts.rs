//! The line counts of the files nobody wrote since they were counted. Counting is the longest part
//! of a read, and the screen reads again every few seconds.
//!
//! A count is kept with all it was made of: what Git listed of the file, the attributes and the
//! settings Git counts by, and times that prove the file on disk is the same. A file whose times
//! prove nothing is counted every time.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, PoisonError};
use std::{fs, io};

use confined_files::{now_nanoseconds, sha256_hex};

use super::attributes::Attributes;
use super::differences::Difference;
use super::listing::{ChangedFile, Mode};
use super::on_disk::ExactTimes;
use super::{printed, side_by_side};

/// Past this many counts, of all repositories together, they are all taken anew.
const KEPT: usize = 12_000;

/// `None` for a file that does not differ.
pub(super) type Count = Option<Difference>;

static COUNTS: LazyLock<Mutex<HashMap<PathBuf, (Basis, Count)>>> = LazyLock::new(Mutex::default);

/// All that a count depends on.
#[derive(Debug, PartialEq, Eq)]
struct Basis {
    file: ChangedFile,
    attributes: Option<Attributes>,
    settings: String,
    /// `None` for a file that is gone.
    times: Option<ExactTimes>,
}

/// The moment before a run of counts.
pub(super) struct Moment<'a> {
    repo_root: &'a Path,
    attributes: &'a HashMap<String, Attributes>,
    settings: String,
    started_ns: i128,
}

impl<'a> Moment<'a> {
    pub(super) fn before_counting(
        repo_root: &'a Path,
        attributes: &'a HashMap<String, Attributes>,
    ) -> Result<Self, String> {
        let settings = printed(repo_root, &["config", "--list", "-z"], b"")?;
        Ok(Self {
            repo_root,
            attributes,
            settings: sha256_hex(&settings),
            started_ns: now_nanoseconds(),
        })
    }

    /// The count of each of `files` that is still known, in their order.
    pub(super) fn known(&self, files: &[&ChangedFile]) -> Result<Vec<Option<Count>>, String> {
        let bases = side_by_side(files, |file| self.basis(file))?;
        let counts = COUNTS.lock().unwrap_or_else(PoisonError::into_inner);
        let known = |(file, basis): (&&ChangedFile, Option<Basis>)| {
            let (kept, count) = counts.get(&self.repo_root.join(&file.path))?;
            (basis.as_ref() == Some(kept)).then_some(*count)
        };
        Ok(files.iter().zip(bases).map(known).collect())
    }

    /// Keeps what was counted since this moment of `files`, but for one written after it, whose
    /// count may be of either content.
    pub(super) fn keep(
        &self,
        files: &[&ChangedFile],
        counted: &HashMap<String, Difference>,
    ) -> Result<(), String> {
        let bases = side_by_side(files, |file| self.basis(file))?;
        let mut counts = COUNTS.lock().unwrap_or_else(PoisonError::into_inner);
        if counts.len() + files.len() > KEPT {
            counts.clear();
        }
        for (file, basis) in files.iter().zip(bases) {
            if let Some(basis) = basis {
                let count = counted.get(&file.path).copied();
                counts.insert(self.repo_root.join(&file.path), (basis, count));
            }
        }
        Ok(())
    }

    /// `None` when nothing proves that the file stands since before this moment as it does now.
    fn basis(&self, file: &ChangedFile) -> Option<Basis> {
        let times = match fs::symlink_metadata(self.repo_root.join(&file.path)) {
            Ok(found) => Some(ExactTimes::of(&found, self.started_ns)?),
            Err(error) => {
                let is_gone = error.kind() == io::ErrorKind::NotFound;
                (is_gone && file.disk_mode == Mode::Nothing).then_some(None)?
            }
        };
        Some(Basis {
            file: file.clone(),
            attributes: self.attributes.get(&file.path).cloned(),
            settings: self.settings.clone(),
            times,
        })
    }
}
