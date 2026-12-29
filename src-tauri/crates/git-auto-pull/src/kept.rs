//! In which repositories a person switched Auto-pull on. What the file says is what holds.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored, sha256_hex};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::origin::without_sign_in;

const FILE: &str = "git-auto-pull.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";

/// What a person switched on: this branch from this address, and no other.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Agreed {
    /// The folder that was open then: a repository is reached only through one the person chose.
    pub(crate) folder: PathBuf,
    pub(crate) branch: String,
    /// Its hash without the sign-in: this file holds no address.
    address: String,
}

impl Agreed {
    pub(crate) fn on(folder: &Path, branch: &str, origin_url: &str) -> Self {
        Self {
            folder: folder.to_path_buf(),
            branch: branch.to_string(),
            address: sha256_hex(without_sign_in(origin_url).as_bytes()),
        }
    }

    pub(crate) fn is_from(&self, origin_url: &str) -> bool {
        self.address == sha256_hex(without_sign_in(origin_url).as_bytes())
    }
}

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

    /// Each repository that is on. A file that is damaged or a newer Atlas's switches nothing on, and
    /// neither does an entry that does not say what was agreed to.
    pub(crate) fn all(&self) -> io::Result<BTreeMap<PathBuf, Agreed>> {
        let _one = self.one();
        let Some(path) = &self.path else {
            return Ok(BTreeMap::new());
        };
        let file = read(path)?.own();
        let repositories = file.map(|file| file.into_inner().repositories);
        let on = repositories.unwrap_or_default().into_iter();
        Ok(on
            .filter_map(|(of, stored)| Some((of, serde_json::from_value(stored).ok()?)))
            .collect())
    }

    pub(crate) fn agreed(&self, repository: &Path) -> io::Result<Option<Agreed>> {
        Ok(self.all()?.remove(repository))
    }

    /// `None` switches it off.
    pub(crate) fn set(
        &self,
        repository: &Path,
        agreed: Option<&Agreed>,
    ) -> Result<(), StoredError> {
        let _one = self.one();
        let path = self.path.as_ref();
        let path = path.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))?;
        let mut file = read(path)?.or_first(SwitchFile::default)?;
        file.format = FORMAT;
        match agreed {
            Some(agreed) => {
                let agreed = serde_json::to_value(agreed).map_err(io::Error::from)?;
                file.repositories.insert(repository.to_path_buf(), agreed)
            }
            None => file.repositories.remove(repository),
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

    use serde_json::json;

    use super::*;

    const SHOP: &str = "/work/shop/.git";

    #[test]
    fn it_is_off_until_it_is_set_and_leaves_no_entry_once_it_is_off_again() {
        let folder = tempfile::tempdir().unwrap();
        let next_start = || Switches::in_folder(Some(folder.path()));
        let shop = Path::new(SHOP);
        assert_eq!(next_start().agreed(shop).unwrap(), None);
        let address = "https://me:secret@host.example/a/b.git";
        let agreed = Agreed::on(Path::new("/work/shop/docs"), "main", address);
        next_start().set(shop, Some(&agreed)).unwrap();
        let kept = next_start().agreed(shop).unwrap().unwrap();
        assert_eq!(kept, agreed);
        assert!(kept.is_from("https://host.example/a/b") && !kept.is_from("https://other/a/b"));
        let other = Path::new("/work/other/.git");
        assert_eq!(next_start().agreed(other).unwrap(), None);
        let held = fs::read_to_string(folder.path().join(FILE)).unwrap();
        assert!(
            !held.contains("secret") && !held.contains("example"),
            "{held}"
        );
        next_start().set(shop, None).unwrap();
        let held = fs::read_to_string(folder.path().join(FILE)).unwrap();
        assert!(!held.contains("shop"), "{held}");
    }

    #[test]
    fn a_damaged_file_switches_nothing_on() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join(FILE), "{ \"format\": 1, \"repo").unwrap();
        let switches = Switches::in_folder(Some(folder.path()));
        assert!(switches.all().unwrap().is_empty());
    }

    #[test]
    fn an_entry_that_names_no_branch_and_no_address_is_off() {
        let folder = tempfile::tempdir().unwrap();
        let old = json!({ "format": 1, "repositories": { SHOP: { "folder": "/work/shop" } } });
        fs::write(folder.path().join(FILE), old.to_string()).unwrap();
        let switches = Switches::in_folder(Some(folder.path()));
        assert!(switches.all().unwrap().is_empty());
    }

    #[test]
    fn a_newer_switch_file_is_kept_as_it_is() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let newer = json!({ "format": 2, "repositories": { SHOP: { "folder": "/work/shop" } } });
        fs::write(&path, newer.to_string()).unwrap();
        let switches = Switches::in_folder(Some(folder.path()));
        assert!(switches.all().unwrap().is_empty());
        assert!(switches.set(Path::new(SHOP), None).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), newer.to_string());
    }
}
