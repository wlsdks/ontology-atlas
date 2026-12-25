//! The rule a person set: under which amount of free space Atlas clears build output by itself, for
//! each repository in which it was switched on, and for no other.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::Amount;

const FILE: &str = "build-output-rule.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";

/// A disk of this many bytes or more is offered the larger amounts.
const LARGE_DISK: u64 = 500_000_000_000;
const ON_A_LARGE_DISK: [Amount; 3] = [Amount::Gb100, Amount::Gb200, Amount::Gb300];
const ON_A_SMALL_DISK: [Amount; 3] = [Amount::Gb25, Amount::Gb50, Amount::Gb100];

/// The amounts to choose from.
pub(super) fn choices(disk_bytes: u64) -> [Amount; 3] {
    if disk_bytes < LARGE_DISK {
        ON_A_SMALL_DISK
    } else {
        ON_A_LARGE_DISK
    }
}

impl Amount {
    const ALL: [Self; 5] = [
        Self::Gb25,
        Self::Gb50,
        Self::Gb100,
        Self::Gb200,
        Self::Gb300,
    ];

    pub(crate) const fn gigabytes(self) -> u32 {
        match self {
            Self::Gb25 => 25,
            Self::Gb50 => 50,
            Self::Gb100 => 100,
            Self::Gb200 => 200,
            Self::Gb300 => 300,
        }
    }
}

/// What a person chose for one repository.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Rule {
    pub(super) amount: Amount,
    /// The worktree that was open then: the repository is reached only through a folder the person chose.
    pub(super) folder: PathBuf,
}

impl Rule {
    fn stored(&self) -> Value {
        json!({ "keepFreeGb": self.amount.gigabytes(), "folder": self.folder })
    }

    /// A value nobody could have chosen is no rule.
    fn read(stored: &Value) -> Option<Self> {
        let gigabytes = stored.get("keepFreeGb")?.as_u64()?;
        let is_it = |amount: &Amount| u64::from(amount.gigabytes()) == gigabytes;
        Some(Self {
            amount: Amount::ALL.into_iter().find(is_it)?,
            folder: stored.get("folder")?.as_str()?.into(),
        })
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct RuleFile {
    format: u32,
    /// By the real path of what all worktrees of a repository share. One that is not here has no rule.
    #[serde(default)]
    repositories: BTreeMap<PathBuf, Value>,
    /// What a newer Atlas added, written back as found.
    #[serde(flatten)]
    kept: Map<String, Value>,
}

/// The file in the app's data folder, and nothing in memory: what it says is what holds.
pub(super) struct RuleStore {
    /// `None` where the app has no data folder: no rule is ever on.
    path: Option<PathBuf>,
    /// Held from a read to the save that rests on it.
    one: Mutex<()>,
}

impl RuleStore {
    pub(super) fn in_folder(folder: Option<PathBuf>) -> Self {
        Self {
            path: folder.map(|folder| folder.join(FILE)),
            one: Mutex::default(),
        }
    }

    #[cfg(all(target_os = "macos", any(test, feature = "test-hooks")))]
    pub(super) fn file(&self) -> Option<PathBuf> {
        self.path.clone()
    }

    /// Every repository with a rule. A file that is damaged or a newer Atlas's allows nothing.
    pub(super) fn all(&self) -> io::Result<BTreeMap<PathBuf, Rule>> {
        let _one = self.one();
        let Some(path) = &self.path else {
            return Ok(BTreeMap::new());
        };
        let file = read(path)?.own();
        let repositories = file.map(|file| file.into_inner().repositories);
        let rules = repositories.unwrap_or_default().into_iter();
        Ok(rules
            .filter_map(|(of, stored)| Some((of, Rule::read(&stored)?)))
            .collect())
    }

    pub(super) fn of(&self, repository: &Path) -> io::Result<Option<Amount>> {
        Ok(self.all()?.remove(repository).map(|rule| rule.amount))
    }

    /// `None` switches it off.
    pub(super) fn set(&self, repository: &Path, rule: Option<Rule>) -> Result<(), StoredError> {
        let _one = self.one();
        let path = self.path.as_ref();
        let path = path.ok_or_else(|| io::Error::from(io::ErrorKind::NotFound))?;
        let mut file = read(path)?.or_first(RuleFile::default)?;
        file.format = FORMAT;
        match rule {
            Some(rule) => file
                .repositories
                .insert(repository.to_path_buf(), rule.stored()),
            None => file.repositories.remove(repository),
        };
        let bytes = serde_json::to_vec_pretty(&*file).map_err(io::Error::from)?;
        replace_stored(path, &mut file, &bytes).map(drop)
    }

    fn one(&self) -> MutexGuard<'_, ()> {
        self.one.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn read(path: &Path) -> io::Result<StoredRecord<RuleFile>> {
    read_stored(path, FORMAT_FIELD, FORMAT, |bytes| {
        serde_json::from_slice(bytes)
    })
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    const SHOP: &str = "/work/shop";

    fn keeping(amount: Amount) -> Rule {
        let folder = SHOP.into();
        Rule { amount, folder }
    }

    fn store(folder: &tempfile::TempDir) -> RuleStore {
        RuleStore::in_folder(Some(folder.path().to_path_buf()))
    }

    #[test]
    fn it_is_off_until_it_is_set_and_holds_for_its_repository_alone() {
        let folder = tempfile::tempdir().unwrap();
        let shop = Path::new(SHOP);
        assert_eq!(store(&folder).of(shop).unwrap(), None);
        store(&folder)
            .set(shop, Some(keeping(Amount::Gb200)))
            .unwrap();
        let next_start = store(&folder);
        assert_eq!(next_start.of(shop).unwrap(), Some(Amount::Gb200));
        assert_eq!(next_start.of(Path::new("/work/other")).unwrap(), None);
        next_start.set(shop, None).unwrap();
        assert!(store(&folder).all().unwrap().is_empty());
    }

    #[test]
    fn what_nobody_could_have_chosen_is_no_rule() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let of = |gigabytes: Value| json!({ "keepFreeGb": gigabytes, "folder": SHOP });
        let mut rules =
            json!({ "/a": of(65535.into()), "/b": of("200".into()), "/c": of(200.into()) });
        rules["/d"] = of((-1).into());
        rules["/e"] = json!({ "keepFreeGb": 200 });
        rules["/f"] = 200.into();
        let file = json!({ "format": 1, "repositories": rules });
        fs::write(&path, file.to_string()).unwrap();
        let all = store(&folder).all().unwrap();
        let chosen = keeping(Amount::Gb200);
        assert_eq!(all, BTreeMap::from([(PathBuf::from("/c"), chosen)]));
        for damaged in ["", "[]", "{\"format\":1,\"repositories\":[200]}"] {
            fs::write(&path, damaged).unwrap();
            assert!(store(&folder).all().unwrap().is_empty(), "{damaged}");
        }
    }

    #[test]
    fn a_newer_rule_file_is_kept_as_it_is() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let newer =
            json!({ "format": 2, "repositories": { SHOP: { "keepFreeGb": 200, "folder": SHOP } } })
                .to_string();
        fs::write(&path, &newer).unwrap();
        assert!(store(&folder).all().unwrap().is_empty());
        let refused = store(&folder).set(Path::new(SHOP), Some(keeping(Amount::Gb100)));
        assert!(matches!(refused, Err(StoredError::WrittenByNewerAtlas)));
        assert_eq!(fs::read_to_string(&path).unwrap(), newer);
    }

    #[test]
    fn a_change_keeps_what_a_newer_build_added() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join(FILE);
        let file = json!({ "format": 1, "repositories": {}, "tools": ["gradle"] });
        fs::write(&path, file.to_string()).unwrap();
        store(&folder)
            .set(Path::new(SHOP), Some(keeping(Amount::Gb100)))
            .unwrap();
        let now: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(now["tools"], json!(["gradle"]));
    }

    #[test]
    fn the_amounts_fit_the_disk() {
        assert_eq!(choices(994_000_000_000), ON_A_LARGE_DISK);
        assert_eq!(choices(494_000_000_000), ON_A_SMALL_DISK);
    }
}
