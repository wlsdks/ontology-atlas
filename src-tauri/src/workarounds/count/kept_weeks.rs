//! Each file's count in the commits a folder's weeks were read from, kept across starts of the app.
//! A commit never changes, so one build of the app counts it once: twelve weeks of a repository of
//! four thousand source files are 14,000 texts to read again otherwise.
//!
//! One file for each folder of the list, in the cache folder: paths and counts, no text of any
//! file. It goes with the folder's row, or two weeks after its last new week. Lost or damaged, it
//! is counted again.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};

const FOLDER: &str = "workaround-weeks";
/// Also the name of this build's folder, so a build of another format keeps its own files.
const FORMAT: u32 = 1;
const UNUSED_AFTER: Duration = Duration::from_hours(336);

/// The program that counted. The classifier is part of it, and two builds of one version may differ.
static THIS_BUILD: LazyLock<String> = LazyLock::new(|| {
    let program = std::env::current_exe().and_then(std::fs::metadata).ok();
    let built = program.and_then(|program| {
        let since = program
            .modified()
            .ok()?
            .duration_since(SystemTime::UNIX_EPOCH)
            .ok()?;
        Some((program.len(), since.as_nanos()))
    });
    format!("{} {built:?}", env!("CARGO_PKG_VERSION"))
});

/// Each counted file with at least one workaround, and how many.
pub(in crate::workarounds) type PerFile = BTreeMap<String, u32>;
type ByCommit = BTreeMap<String, PerFile>;

#[derive(Serialize, Deserialize)]
struct Kept {
    format: u32,
    counted_by: String,
    commits: ByCommit,
}

/// One folder's weeks as an earlier count left them; the default keeps nothing.
#[derive(Debug, Default)]
pub(in crate::workarounds) struct KeptWeeks {
    file: Option<PathBuf>,
    commits: ByCommit,
}

impl KeptWeeks {
    /// Of the listed folder `root`, in the app's cache folder.
    pub fn of_folder(cache: &Path, root: &Path) -> Self {
        let real = vault_index::canonical_vault_root(root).unwrap_or_else(|_| root.to_path_buf());
        let file = cache
            .join(FOLDER)
            .join(FORMAT.to_string())
            .join(file_name(&real));
        Self {
            commits: read(&file).unwrap_or_default(),
            file: Some(file),
        }
    }

    pub fn of(&self, commit: &str) -> Option<&PerFile> {
        self.commits.get(commit)
    }

    /// Leaves `weeks` in place of what was kept.
    pub fn replace_with(self, weeks: ByCommit) {
        let Some(file) = self.file.filter(|_| self.commits != weeks) else {
            return;
        };
        if let Err(error) = write(&file, weeks) {
            log::warn!("the weeks' counts were not kept: {error}");
        }
    }
}

/// Deletes what every build kept of the folder `root`.
pub(in crate::workarounds) fn forget(cache: &Path, root: &Path) {
    let name = file_name(root);
    for format in entries(&cache.join(FOLDER)) {
        let _ = std::fs::remove_file(format.join(&name));
    }
}

fn file_name(root: &Path) -> String {
    format!("{}.json", vault_index::vault_key(root))
}

fn read(file: &Path) -> Option<ByCommit> {
    let kept: Kept = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    (kept.format == FORMAT && kept.counted_by == *THIS_BUILD).then_some(kept.commits)
}

fn write(file: &Path, commits: ByCommit) -> io::Result<()> {
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
        delete_unused(folder);
    }
    let kept = Kept {
        format: FORMAT,
        counted_by: THIS_BUILD.clone(),
        commits,
    };
    // Counted again if a power cut loses it, so whether the folder reached the disk is no matter.
    let _ = confined_files::write_file_durably(file, &serde_json::to_vec(&kept)?)?;
    Ok(())
}

fn delete_unused(folder: &Path) {
    for file in entries(folder) {
        let written = std::fs::metadata(&file).and_then(|file| file.modified());
        if written.is_ok_and(|at| at.elapsed().is_ok_and(|age| age > UNUSED_AFTER)) {
            let _ = std::fs::remove_file(file);
        }
    }
}

fn entries(folder: &Path) -> Vec<PathBuf> {
    let found = std::fs::read_dir(folder).into_iter().flatten();
    found.flatten().map(|entry| entry.path()).collect()
}
