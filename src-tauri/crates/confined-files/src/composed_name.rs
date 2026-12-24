//! One name for a file, however its characters are composed. A disk keeps the spelling a file was
//! made with (macOS tools often write Hangul and accents decomposed, NFD) while people and agents
//! type the composed form (NFC), so two spellings of one name are compared composed on both sides,
//! and the file is opened by the spelling the disk has.

use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use icu_normalizer::{ComposingNormalizerBorrowed, DecomposingNormalizerBorrowed};

use crate::vault_root::VaultRoot;

/// A name or a path in the form every list, page and comparison holds it in (NFC).
pub fn composed_name(name: &str) -> Cow<'_, str> {
    ComposingNormalizerBorrowed::new_nfc().normalize(name)
}

/// The other form a name is commonly stored in (NFD).
pub fn decomposed_name(name: &str) -> Cow<'_, str> {
    DecomposingNormalizerBorrowed::new_nfd().normalize(name)
}

/// Two files of the folder have the name that was asked for, and none is picked. Only a disk that
/// tells the two forms apart (Linux, NTFS) can hold them.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error(
    "more than one file is named `{name}`: their names differ only in how the characters are composed (NFC or NFD). Rename one of them"
)]
pub struct SameNameTwice {
    pub name: String,
}

/// The names of one folder by their composed form; a form with two spellings lists both.
type Spellings = HashMap<String, Vec<String>>;

/// The disk's spelling of paths below a vault. Each folder is listed once however many files are
/// asked for, so it lives as long as one request and no longer.
#[derive(Debug)]
pub struct NamesOnDisk {
    root: VaultRoot,
    folders: Mutex<HashMap<String, Arc<Spellings>>>,
}

impl NamesOnDisk {
    pub fn of(root: &VaultRoot) -> Self {
        Self {
            root: root.clone(),
            folders: Mutex::default(),
        }
    }

    /// `relative` (`/` separated, below the vault) as the disk spells it; as it was asked when
    /// nothing has that name, so the caller's own open says so. A path of ASCII has one spelling
    /// and lists nothing.
    pub fn find(&self, relative: &str) -> Result<String, SameNameTwice> {
        if relative.is_ascii() {
            return Ok(relative.to_string());
        }
        let mut found = vec![String::new()];
        for part in relative.split('/') {
            // Under two folders of one name an ASCII part has to be looked for too.
            let is_one_name = found.len() == 1 && part.is_ascii();
            found = found
                .iter()
                .flat_map(|folder| self.spellings_of(folder, part, is_one_name))
                .collect();
        }
        match found.as_slice() {
            [] => Ok(relative.to_string()),
            [only] => Ok(only.clone()),
            _ => Err(SameNameTwice {
                name: composed_name(relative).into_owned(),
            }),
        }
    }

    /// The entries of `folder` named `part`, each as a path below the vault.
    fn spellings_of(&self, folder: &str, part: &str, is_one_name: bool) -> Vec<String> {
        let below = |name: &str| {
            if folder.is_empty() {
                name.to_string()
            } else {
                format!("{folder}/{name}")
            }
        };
        if is_one_name || matches!(part, "" | "." | "..") {
            return vec![below(part)];
        }
        self.names_in(folder)
            .get(&*composed_name(part))
            .into_iter()
            .flatten()
            .map(|name| below(name))
            .collect()
    }

    /// A folder that cannot be listed names nothing.
    fn names_in(&self, folder: &str) -> Arc<Spellings> {
        let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(names) = folders.get(folder) {
            return Arc::clone(names);
        }
        let mut names = Spellings::new();
        for entry in self.root.list_names(folder, usize::MAX).unwrap_or_default() {
            names
                .entry(composed_name(&entry.name).into_owned())
                .or_default()
                .push(entry.name);
        }
        let names = Arc::new(names);
        folders.insert(folder.to_string(), Arc::clone(&names));
        names
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::memory_folder::{MemoryFileIn, MemoryFolder};

    const COMPOSED: &str = "sources/\u{d68c}\u{c758}/\u{d68c}\u{c758}\u{b85d}.docx";

    fn folder(paths: &[&str]) -> Arc<MemoryFolder> {
        let files = paths
            .iter()
            .map(|path| MemoryFileIn {
                relative: (*path).to_string(),
                modified_ms: 0,
                bytes: Some(Vec::new()),
            })
            .collect();
        MemoryFolder::new(files).expect("held folder")
    }

    /// Either spelling on the disk is found by either spelling asked for.
    #[test]
    fn a_name_is_found_in_the_spelling_the_disk_has() {
        let decomposed = decomposed_name(COMPOSED).into_owned();
        // A folder made by one program and a file by another.
        let mixed = COMPOSED.replacen("\u{d68c}\u{c758}", &decomposed_name("\u{d68c}\u{c758}"), 1);
        for on_disk in [COMPOSED, &decomposed, &mixed] {
            let held = folder(&[on_disk, "sources/notes.md"]);
            let names = NamesOnDisk::of(&held.root());
            for asked in [COMPOSED, &decomposed, &mixed] {
                assert_eq!(names.find(asked).as_deref(), Ok(on_disk), "{asked:?}");
            }
            assert_eq!(
                names.find("sources/notes.md").as_deref(),
                Ok("sources/notes.md")
            );
            assert_eq!(
                names.find("sources/\u{c5c6}.md").as_deref(),
                Ok("sources/\u{c5c6}.md")
            );
        }
    }

    #[test]
    fn two_files_of_one_name_are_told_and_neither_is_picked() {
        let decomposed = decomposed_name(COMPOSED).into_owned();
        let held = folder(&[COMPOSED, &decomposed]);
        let names = NamesOnDisk::of(&held.root());
        for asked in [COMPOSED, &decomposed] {
            assert_eq!(
                names.find(asked),
                Err(SameNameTwice {
                    name: COMPOSED.to_string()
                })
            );
        }
        // Two folders of one name hold two files that are not each other's.
        let held = folder(&[
            "sources/\u{d68c}/a.md",
            &format!("{}/b.md", decomposed_name("sources/\u{d68c}")),
        ]);
        let names = NamesOnDisk::of(&held.root());
        assert_eq!(
            names.find("sources/\u{d68c}/a.md").as_deref(),
            Ok("sources/\u{d68c}/a.md")
        );
    }
}
