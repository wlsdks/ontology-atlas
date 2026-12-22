//! Which files on disk Git holds: those its index names. A file it does not hold, ignored or new,
//! has no copy in Git, so what replaces or records one by mistake cannot be taken back.

use std::cell::{OnceCell, RefCell};
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use super::runner::file_names;

/// The files of the repository at `top`, by their names from there. The index and each folder are
/// read once, when first asked for.
pub(super) struct HeldFiles<'a> {
    top: &'a Path,
    /// The names the index holds, each as [`HeldFiles::compared`] gives it.
    index: OnceCell<BTreeSet<Vec<u8>>>,
    /// Whether this disk finds a file by another letter case, as it finds `.git`.
    folds_case: bool,
    listed: RefCell<HashMap<PathBuf, Vec<Vec<u8>>>>,
}

impl<'a> HeldFiles<'a> {
    pub(super) fn of(top: &'a Path) -> Self {
        Self {
            top,
            index: OnceCell::new(),
            folds_case: fs::symlink_metadata(top.join(".GIT")).is_ok(),
            listed: RefCell::default(),
        }
    }

    /// `name` in the one form of every name that finds the same file: a Mac's disk takes an accent
    /// or a syllable composed and apart for one, and most fold letter case.
    fn compared(&self, name: &[u8]) -> Vec<u8> {
        let Ok(text) = std::str::from_utf8(name) else {
            return name.to_vec();
        };
        #[cfg(target_os = "macos")]
        let text = &*icu_normalizer::ComposingNormalizerBorrowed::new_nfc().normalize(text);
        if self.folds_case {
            text.to_lowercase().into_bytes()
        } else {
            text.as_bytes().to_vec()
        }
    }

    fn index(&self) -> Result<&BTreeSet<Vec<u8>>, String> {
        if let Some(index) = self.index.get() {
            return Ok(index);
        }
        let names = file_names(self.top, &["ls-files", "-z"])?;
        let names = names.iter().map(|name| self.compared(name)).collect();
        Ok(self.index.get_or_init(|| names))
    }

    /// Whether Git holds the file that `name` finds on disk.
    pub(super) fn holds(&self, name: &[u8]) -> Result<bool, String> {
        Ok(self.index()?.contains(&self.compared(name)))
    }

    /// Whether Git holds any file below the folder `name`.
    pub(super) fn holds_below(&self, name: &[u8]) -> Result<bool, String> {
        let below = [self.compared(name).as_slice(), b"/"].concat();
        let next = self.index()?.range(below.clone()..).next();
        Ok(next.is_some_and(|held| held.starts_with(&below)))
    }

    pub(super) fn path(&self, name: &[u8]) -> PathBuf {
        self.top.join(path_of(name))
    }

    /// `name` as the disk spells it, which is how the person sees it.
    pub(super) fn on_disk(&self, name: &[u8]) -> Vec<u8> {
        let mut folder = self.top.to_path_buf();
        let mut spelled = Vec::new();
        for part in name.split(|byte| *byte == b'/') {
            let entries = self.entries(&folder);
            let real = if entries.iter().any(|entry| entry == part) {
                part
            } else {
                let sought = self.compared(part);
                let mut same = entries.iter();
                same.find(|entry| self.compared(entry) == sought)
                    .map_or(part, Vec::as_slice)
            };
            if !spelled.is_empty() {
                spelled.push(b'/');
            }
            spelled.extend_from_slice(real);
            folder.push(path_of(real));
        }
        spelled
    }

    /// The names in `folder`; none when it cannot be read.
    fn entries(&self, folder: &Path) -> Vec<Vec<u8>> {
        let mut listed = self.listed.borrow_mut();
        let names = listed.entry(folder.to_path_buf()).or_insert_with(|| {
            let entries = fs::read_dir(folder).into_iter().flatten().flatten();
            entries.map(|entry| bytes_of(entry.file_name())).collect()
        });
        names.clone()
    }
}

/// The path Git means by `name`.
pub(super) fn path_of(name: &[u8]) -> PathBuf {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        PathBuf::from(std::ffi::OsStr::from_bytes(name))
    }
    #[cfg(not(unix))]
    PathBuf::from(String::from_utf8_lossy(name).into_owned())
}

/// The name of one entry of a folder, as Git would write it.
pub(super) fn bytes_of(name: OsString) -> Vec<u8> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        name.into_vec()
    }
    #[cfg(not(unix))]
    name.to_string_lossy().into_owned().into_bytes()
}

pub(super) fn readable(name: &[u8]) -> String {
    String::from_utf8_lossy(name).into_owned()
}
