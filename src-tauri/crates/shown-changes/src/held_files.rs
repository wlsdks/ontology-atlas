//! Which files on disk Git holds: those its index names. A file it does not hold, ignored or new,
//! has no copy in Git, so what replaces or records one by mistake cannot be taken back.

use std::cell::{OnceCell, RefCell};
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use super::runner::file_names;

#[cfg(test)]
mod tests;

/// `file` as a person reads it: on Windows without the `\\?\` that a real path begins with there, and
/// with one kind of separator. A link is named itself, not what it leads to.
pub fn shown_path(file: &Path) -> String {
    let plain = file.parent().and_then(|folder| {
        let folder = confined_files::real_path(folder).ok()?;
        Some(folder.join(file.file_name()?))
    });
    let plain = plain.as_deref().unwrap_or(file);
    plain.display().to_string()
}

/// The files of the repository at `top`, by their names from there. The index and each folder are
/// read once, when first asked for.
pub struct HeldFiles<'a> {
    top: &'a Path,
    /// The names the index holds, each as [`HeldFiles::compared`] gives it.
    index: OnceCell<BTreeSet<Vec<u8>>>,
    /// Whether this disk finds a file by another letter case, as it finds `.git`.
    folds_case: bool,
    listed: RefCell<HashMap<PathBuf, Rc<BTreeSet<Vec<u8>>>>>,
}

impl<'a> HeldFiles<'a> {
    pub fn of(top: &'a Path) -> Self {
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
        let text = &*vault_document::nfc(text);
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
    pub fn holds(&self, name: &[u8]) -> Result<bool, String> {
        Ok(self.index()?.contains(&self.compared(name)))
    }

    /// Whether Git holds any file below the folder `name`.
    pub fn holds_below(&self, name: &[u8]) -> Result<bool, String> {
        let below = [self.compared(name).as_slice(), b"/"].concat();
        let next = self.index()?.range(below.clone()..).next();
        Ok(next.is_some_and(|held| held.starts_with(&below)))
    }

    pub fn path(&self, name: &[u8]) -> PathBuf {
        self.top.join(path_of(name))
    }

    /// `name` as the disk spells it, which is how the person sees it.
    pub fn on_disk(&self, name: &[u8]) -> Vec<u8> {
        let mut folder = self.top.to_path_buf();
        let mut spelled = Vec::new();
        for part in name.split(|byte| *byte == b'/') {
            let entries = self.entries(&folder);
            let real = if entries.contains(part) {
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

    /// Whether one of `others` is another name of the file that `name` finds here: Git has two
    /// names then, and this disk one file. Of two files the disk has both names, though they be
    /// links to one text.
    pub fn has_another_name<'n>(
        &self,
        name: &[u8],
        others: impl Iterator<Item = &'n [u8]>,
    ) -> bool {
        let mut others = others.filter(|other| *other != name).peekable();
        if others.peek().is_none() {
            return false; // The disk is asked nothing.
        }
        let Some(found) = self.identity(name) else {
            return false;
        };
        others.any(|other| {
            self.identity(other).as_ref() == Some(&found)
                && !(self.is_spelled(name) && self.is_spelled(other))
        })
    }

    /// Whether the disk has exactly this name, and each folder on the way to it.
    fn is_spelled(&self, name: &[u8]) -> bool {
        let mut folder = self.top.to_path_buf();
        name.split(|byte| *byte == b'/').all(|part| {
            let is_there = self.entries(&folder).contains(part);
            folder.push(path_of(part));
            is_there
        })
    }

    /// Which file `name` finds; a link is itself.
    #[cfg(unix)]
    fn identity(&self, name: &[u8]) -> Option<(u64, u64)> {
        use std::os::unix::fs::MetadataExt;
        let found = fs::symlink_metadata(self.path(name)).ok()?;
        Some((found.dev(), found.ino()))
    }

    /// Which file `name` finds, by the name the disk has for it: the standard library tells no
    /// other sign of a file here.
    #[cfg(not(unix))]
    fn identity(&self, name: &[u8]) -> Option<Vec<u8>> {
        fs::symlink_metadata(self.path(name)).ok()?;
        Some(self.on_disk(name))
    }

    /// The names in `folder`; none when it cannot be read.
    fn entries(&self, folder: &Path) -> Rc<BTreeSet<Vec<u8>>> {
        let mut listed = self.listed.borrow_mut();
        let names = listed.entry(folder.to_path_buf()).or_insert_with(|| {
            let entries = fs::read_dir(folder).into_iter().flatten().flatten();
            Rc::new(entries.map(|entry| bytes_of(&entry.file_name())).collect())
        });
        Rc::clone(names)
    }
}

/// One form for all the names that some disk may take for one: a Mac's own disk takes `ß` for
/// `SS`, too. Names that share it need not be one file, which only the disk can say
/// ([`HeldFiles::has_another_name`]).
pub fn alike(name: &[u8]) -> Vec<u8> {
    match std::str::from_utf8(name) {
        Ok(text) if !text.is_ascii() => {
            let text = text.to_lowercase().to_uppercase();
            let text = vault_document::nfc(&text);
            text.into_owned().into_bytes()
        }
        _ => name.to_ascii_uppercase(),
    }
}

/// How names of branches compare in a repository: Git keeps each in a file, and a disk that looks past
/// letter case finds `feature` under `Feature`, which `HEAD` then holds as it was typed.
#[derive(Debug, Clone, Copy)]
pub struct RefNames {
    folds_case: bool,
}

impl RefNames {
    /// `top` is a checkout of it.
    pub fn of(top: &Path) -> Self {
        let folds_case = fs::symlink_metadata(top.join(".GIT")).is_ok();
        Self { folds_case }
    }

    /// Equal for two names that mean one branch here.
    pub fn form(self, name: &str) -> String {
        if self.folds_case {
            String::from_utf8_lossy(&alike(name.as_bytes())).into_owned()
        } else {
            name.to_string()
        }
    }
}

/// The path Git means by `name`.
pub(super) fn path_of(name: &[u8]) -> PathBuf {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        PathBuf::from(OsStr::from_bytes(name))
    }
    #[cfg(not(unix))]
    PathBuf::from(String::from_utf8_lossy(name).into_owned())
}

/// The folders `name` lies in, the outermost first.
pub fn folders_of(name: &[u8]) -> impl Iterator<Item = &[u8]> {
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    ends.filter_map(|(end, _)| name.get(..end))
}

/// The name of one entry of a folder, as Git would write it.
pub fn bytes_of(name: &OsStr) -> Vec<u8> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        name.as_bytes().to_vec()
    }
    #[cfg(not(unix))]
    name.to_string_lossy().into_owned().into_bytes()
}

pub fn readable(name: &[u8]) -> String {
    String::from_utf8_lossy(name).into_owned()
}
