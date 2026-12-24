//! Each file's count in the commits the weeks were read from, kept across starts of the app. A
//! commit never changes, so its count is made once by each release: twelve weeks of a repository of
//! four thousand source files are 14,000 texts to read again otherwise.
//!
//! The file lies in the cache folder and holds paths and counts, no text of any file. Lost or
//! damaged, it is counted again.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

use serde::{Deserialize, Serialize};

/// Also the name of this build's folder, so a build of another format keeps its own file.
const FORMAT: u32 = 1;
/// The classifier is part of a release, so another release counts again.
const COUNTED_BY: &str = env!("CARGO_PKG_VERSION");
/// Four repositories of twelve weeks.
const MOST_COMMITS: usize = 48;

/// Each counted file with at least one workaround, and how many.
pub(in crate::workarounds) type PerFile = BTreeMap<String, u32>;

#[derive(Debug, Default, Serialize, Deserialize)]
struct Kept {
    format: u32,
    counted_by: String,
    /// The last read first.
    commits: Vec<(String, PerFile)>,
}

/// Nothing outlives the app until [`Self::keep_in`] names a folder.
#[derive(Debug, Default)]
pub(in crate::workarounds) struct KeptWeeks {
    file: OnceLock<PathBuf>,
    kept: Mutex<Kept>,
}

impl KeptWeeks {
    /// Takes up what an earlier start left in the cache folder, once.
    pub fn keep_in(&self, cache: &Path) {
        self.file.get_or_init(|| {
            let file = cache
                .join("workaround-weeks")
                .join(FORMAT.to_string())
                .join("weeks.json");
            if let Some(found) = read(&file) {
                *self.kept() = found;
            }
            file
        });
    }

    pub fn of(&self, commit: &str) -> Option<PerFile> {
        let kept = self.kept();
        let (_, per_file) = kept.commits.iter().find(|(id, _)| id == commit)?;
        Some(per_file.clone())
    }

    /// Keeps the commits of one repository's weeks, writing the file when one of them is new.
    pub fn keep(&self, weeks: Vec<(String, PerFile)>) {
        let mut kept = self.kept();
        let is_known = |id: &String| kept.commits.iter().any(|(known, _)| known == id);
        if weeks.iter().all(|(id, _)| is_known(id)) {
            return;
        }
        let mut commits = weeks;
        let others = std::mem::take(&mut kept.commits).into_iter();
        let others: Vec<_> = others
            .filter(|(id, _)| commits.iter().all(|(week, _)| week != id))
            .collect();
        commits.extend(others);
        commits.truncate(MOST_COMMITS);
        *kept = Kept {
            format: FORMAT,
            counted_by: COUNTED_BY.to_string(),
            commits,
        };
        if let Some(file) = self.file.get()
            && let Err(error) = write(file, &kept)
        {
            log::warn!("the weeks' counts were not kept: {error}");
        }
    }

    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn read(file: &Path) -> Option<Kept> {
    let kept: Kept = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    (kept.format == FORMAT && kept.counted_by == COUNTED_BY).then_some(kept)
}

fn write(file: &Path, kept: &Kept) -> io::Result<()> {
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    // Counted again if a power cut loses it, so whether the folder reached the disk is no matter.
    let _ = confined_files::write_file_durably(file, &serde_json::to_vec(kept)?)?;
    Ok(())
}
