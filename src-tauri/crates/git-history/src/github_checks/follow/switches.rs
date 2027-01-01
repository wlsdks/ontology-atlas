//! For which repositories a person switched on that Atlas asks GitHub by itself. What the file says holds.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const FILE: &str = "github-follow.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
const REPOSITORY: &str = "repository";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct SwitchFile {
    format: u32,
    /// By the real path of what all worktrees of a repository share. One that is not here is off.
    #[serde(default)]
    repositories: BTreeMap<PathBuf, Value>,
    /// What a newer Atlas added, written back as found.
    #[serde(flatten)]
    kept: Map<String, Value>,
}

#[derive(Default)]
pub(crate) struct Switches {
    /// `None` where the app has no data folder: nothing is ever on.
    path: Option<PathBuf>,
    /// Held from a read to the save that rests on it.
    one: Mutex<()>,
}

impl Switches {
    pub(crate) fn in_folder(folder: Option<&Path>) -> Self {
        Self {
            path: folder.map(|folder| folder.join(FILE)),
            one: Mutex::default(),
        }
    }

    /// Whether it was switched on for this folder while its origin was `repository`. Another origin was
    /// not agreed to, and a file that cannot be read agrees to nothing.
    pub(crate) fn is_on(&self, key: &Path, repository: &str) -> bool {
        let _one = self.one();
        let file = self.path.as_deref().and_then(|path| read(path).ok()?.own());
        file.is_some_and(|file| {
            let agreed = file.repositories.get(key);
            agreed.and_then(|agreed| agreed[REPOSITORY].as_str()) == Some(repository)
        })
    }

    /// `None` switches it off.
    pub(crate) fn set(&self, key: &Path, repository: Option<&str>) -> Result<(), StoredError> {
        let _one = self.one();
        let path = self.path.as_ref();
        let path = path.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))?;
        let mut file = read(path)?.or_first(SwitchFile::default)?;
        file.format = FORMAT;
        match repository {
            Some(repository) => file
                .repositories
                .insert(key.to_path_buf(), json!({ REPOSITORY: repository })),
            None => file.repositories.remove(key),
        };
        let bytes = serde_json::to_vec_pretty(&*file).map_err(io::Error::from)?;
        replace_stored(path, &mut file, &bytes).map(drop)
    }

    fn one(&self) -> MutexGuard<'_, ()> {
        self.one.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn read(path: &Path) -> io::Result<StoredRecord<SwitchFile>> {
    read_stored(path, FORMAT_FIELD, FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    })
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn it_is_off_until_it_is_set_for_this_origin_and_again_once_it_is_off() {
        let folder = tempfile::tempdir().unwrap();
        let next_start = || Switches::in_folder(Some(folder.path()));
        let shop = Path::new("/work/shop/.git");
        assert!(!next_start().is_on(shop, "me/shop"));
        next_start().set(shop, Some("me/shop")).unwrap();
        assert!(next_start().is_on(shop, "me/shop"));
        assert!(!next_start().is_on(shop, "other/shop"), "another origin");
        assert!(!next_start().is_on(Path::new("/work/b/.git"), "me/shop"));
        next_start().set(shop, None).unwrap();
        assert!(!next_start().is_on(shop, "me/shop"));
        assert!(!Switches::default().is_on(shop, "me/shop"));
    }

    #[test]
    fn a_damaged_file_switches_nothing_on() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join(FILE), "{ \"format\": 1, \"repo").unwrap();
        let switches = Switches::in_folder(Some(folder.path()));
        assert!(!switches.is_on(Path::new("/work/shop/.git"), "me/shop"));
    }

    #[test]
    fn a_newer_follow_file_is_kept_as_it_is() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let shop = Path::new("/work/shop/.git");
        let newer = json!({ "format": 2, "repositories": { "/work/shop/.git": { "repository": "me/shop" } } });
        fs::write(&path, newer.to_string()).unwrap();
        let switches = Switches::in_folder(Some(folder.path()));
        assert!(!switches.is_on(shop, "me/shop"));
        assert!(switches.set(shop, None).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), newer.to_string());
    }
}
