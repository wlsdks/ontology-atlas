//! What a person told Atlas once of how new tasks start, for each repository and for no other: one
//! file in the app's data folder, and nothing in memory, so what it says is what holds.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{
    StoredError, StoredRecord, read_stored_within, real_path, replace_stored, set_aside_stored,
};
use serde::Serialize;
use serde::de::Error as _;
use serde_json::value::{RawValue, to_raw_value};

use crate::branch_name::prefix;
use crate::project::is_branch_reference;
use crate::tasks::SettingName;

const FILE: &str = "project-settings.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
const REPOSITORIES: &str = "repositories";
/// Room for thousands of repositories.
const MOST_BYTES: u64 = 1024 * 1024;

const STARTING_POINT: &str = "startingPoint";
const PREFIX: &str = "branchPrefix";
const PLACE: &str = "worktreeLocation";

/// What is kept for one repository. `None` is Atlas's own way.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Kept {
    /// The full name of a branch, as `refs/heads/develop`.
    pub(crate) starting_point: Option<String>,
    pub(crate) prefix: Option<String>,
    /// The real path the folder had when the person picked it.
    pub(crate) place: Option<PathBuf>,
}

/// One of the three. `None` puts Atlas's own way back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Setting {
    StartingPoint(Option<String>),
    Prefix(Option<String>),
    Place(Option<PathBuf>),
}

/// How the file was found.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Found {
    /// Also where there is none yet.
    #[default]
    Whole,
    Damaged,
    WrittenByNewerAtlas,
    /// The system did not hand it over.
    Unreadable,
}

#[derive(Debug)]
pub(crate) enum NotKept {
    /// The file is damaged, a newer Atlas's or out of reach, and is left as it is.
    FileUnread,
    NotSaved,
}

/// What the file says for one repository.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Told {
    pub(crate) kept: Kept,
    pub(crate) found: Found,
    /// The settings that stand there as nothing a person could have kept, and so count as not kept.
    pub(crate) unreadable: Vec<SettingName>,
}

impl Told {
    fn nothing(found: Found) -> Self {
        Self {
            found,
            ..Self::default()
        }
    }

    fn of(entry: &Entry) -> Self {
        let Entry::Settings(stored) = entry else {
            return Self {
                unreadable: vec![
                    SettingName::StartingPoint,
                    SettingName::Prefix,
                    SettingName::Place,
                ],
                ..Self::default()
            };
        };
        let mut unreadable = Vec::new();
        let mut text = |field: &str, name, is_one: fn(&str) -> bool| {
            let text = serde_json::from_str::<String>(stored.get(field)?.get()).ok();
            let text = text.filter(|text| is_one(text));
            if text.is_none() {
                unreadable.push(name);
            }
            text
        };
        let kept = Kept {
            starting_point: text(
                STARTING_POINT,
                SettingName::StartingPoint,
                is_branch_reference,
            ),
            prefix: text(PREFIX, SettingName::Prefix, |text| {
                prefix(text).as_deref() == Some(text)
            }),
            place: text(PLACE, SettingName::Place, |text| {
                Path::new(text).is_absolute()
            })
            .map(PathBuf::from),
        };
        Self {
            kept,
            found: Found::Whole,
            unreadable,
        }
    }
}

impl Setting {
    pub(crate) fn is_own_way(&self) -> bool {
        matches!(
            self,
            Self::StartingPoint(None) | Self::Prefix(None) | Self::Place(None)
        )
    }

    /// What `kept` has where this would stand.
    fn before(&self, kept: Kept) -> Self {
        match self {
            Self::StartingPoint(_) => Self::StartingPoint(kept.starting_point),
            Self::Prefix(_) => Self::Prefix(kept.prefix),
            Self::Place(_) => Self::Place(kept.place),
        }
    }

    fn stored(&self) -> io::Result<(&'static str, Option<&str>)> {
        Ok(match self {
            Self::StartingPoint(branch) => (STARTING_POINT, branch.as_deref()),
            Self::Prefix(prefix) => (PREFIX, prefix.as_deref()),
            Self::Place(place) => {
                let text = place.as_ref().map(|place| {
                    let text = place.to_str();
                    text.ok_or(io::ErrorKind::InvalidData)
                });
                (PLACE, text.transpose()?)
            }
        })
    }
}

/// By name, each value in the very letters it was found in.
type Names = BTreeMap<String, Box<RawValue>>;

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum Entry {
    Settings(Names),
    /// No settings at all, kept until one is put there.
    Other(Box<RawValue>),
}

#[derive(Debug, Default, Serialize)]
struct SettingsFile {
    format: u32,
    /// By the real path of what all worktrees of a repository share. What this build does not know, a
    /// name of a newer Atlas or a value nobody could have kept, is written back as found.
    repositories: BTreeMap<String, Entry>,
    #[serde(flatten)]
    later: Names,
}

impl SettingsFile {
    fn read(bytes: &[u8]) -> serde_json::Result<Self> {
        let mut later: Names = serde_json::from_slice(bytes)?;
        let format = later.remove(FORMAT_FIELD);
        let format = format.ok_or_else(|| serde_json::Error::custom("no format"))?;
        let repositories = later.remove(REPOSITORIES);
        let repositories = repositories.map_or_else(
            || Ok(Names::default()),
            |all| serde_json::from_str::<Names>(all.get()),
        )?;
        let entry = |raw: Box<RawValue>| {
            serde_json::from_str(raw.get()).map_or(Entry::Other(raw), Entry::Settings)
        };
        Ok(Self {
            format: serde_json::from_str(format.get())?,
            repositories: repositories
                .into_iter()
                .map(|(repository, raw)| (repository, entry(raw)))
                .collect(),
            later,
        })
    }

    fn of(&self, repository: &str) -> Told {
        let entry = self.repositories.get(repository);
        entry.map_or_default(Told::of)
    }

    /// Whether it says anything else now.
    fn put(
        &mut self,
        repository: &str,
        name: &str,
        value: Option<&str>,
    ) -> serde_json::Result<bool> {
        let stands = |raw: &RawValue| {
            value.is_some() && serde_json::from_str::<String>(raw.get()).ok().as_deref() == value
        };
        let is_so_already = match self.repositories.get(repository) {
            None => value.is_none(),
            Some(Entry::Settings(own)) => own
                .get(name)
                .map_or_else(|| value.is_none(), |raw| stands(raw)),
            Some(Entry::Other(_)) => false,
        };
        if is_so_already {
            return Ok(false);
        }
        let mut own = match self.repositories.remove(repository) {
            Some(Entry::Settings(own)) => own,
            Some(Entry::Other(_)) | None => Names::default(),
        };
        match value {
            Some(value) => own.insert(name.to_string(), to_raw_value(value)?),
            None => own.remove(name),
        };
        if !own.is_empty() {
            let own = Entry::Settings(own);
            self.repositories.insert(repository.to_string(), own);
        }
        Ok(true)
    }
}

pub(crate) struct ProjectSettings {
    path: PathBuf,
    /// Held from a read to the save that rests on it.
    one: Mutex<()>,
}

impl ProjectSettings {
    pub(crate) fn in_folder(folder: &Path) -> Self {
        Self {
            path: folder.join(FILE),
            one: Mutex::default(),
        }
    }

    pub(crate) fn file(&self) -> &Path {
        &self.path
    }

    /// What holds for the repository whose worktrees share `shared`, and how the file was found: one
    /// that cannot be read says nothing of any repository.
    pub(crate) fn of(&self, shared: &Path) -> Told {
        let _one = self.one();
        match self.read() {
            Ok(StoredRecord::Own(file)) => {
                key(shared).map_or_else(|_| Told::default(), |repository| file.of(&repository))
            }
            Ok(StoredRecord::Absent) => Told::default(),
            Ok(StoredRecord::Damaged(_)) => Told::nothing(Found::Damaged),
            Ok(StoredRecord::Newer) => Told::nothing(Found::WrittenByNewerAtlas),
            Err(_) => Told::nothing(Found::Unreadable),
        }
    }

    /// The repositories with a value that is kept or damaged alone, by [`key`].
    pub(crate) fn with_a_value(&self) -> BTreeSet<String> {
        let _one = self.one();
        let Ok(StoredRecord::Own(file)) = self.read() else {
            return BTreeSet::new();
        };
        let all = file.into_inner().repositories.into_iter();
        let with = all.filter(|(_, entry)| Told::of(entry) != Told::default());
        with.map(|(repository, _)| repository).collect()
    }

    /// Keeps `setting` and answers with what stood in its place. Every other value stays as it is, and so
    /// does a file that is damaged.
    pub(crate) fn keep(&self, shared: &Path, setting: &Setting) -> Result<Setting, NotKept> {
        let _one = self.one();
        tried(|| self.replace(shared, setting))
    }

    /// Moves a damaged file beside itself, so that nothing is kept for any repository. Whether there was
    /// one: any other stays.
    pub(crate) fn start_over(&self) -> Result<bool, NotKept> {
        let _one = self.one();
        tried(|| match self.read() {
            Ok(StoredRecord::Damaged(damage)) => {
                set_aside_stored(&self.path, &damage)?;
                Ok(Some(true))
            }
            Ok(StoredRecord::Own(_) | StoredRecord::Absent) => Ok(Some(false)),
            Ok(StoredRecord::Newer) | Err(_) => Ok(None),
        })
    }

    /// `None` where the file is no record of this build and stays.
    fn replace(&self, shared: &Path, setting: &Setting) -> Result<Option<Setting>, StoredError> {
        let record = match self.read() {
            Ok(StoredRecord::Damaged(_) | StoredRecord::Newer) | Err(_) => return Ok(None),
            Ok(record) => record,
        };
        let repository = key(shared)?;
        let mut file = record.or_first(SettingsFile::default)?;
        file.format = FORMAT;
        let before = setting.before(file.of(&repository).kept);
        let (name, value) = setting.stored()?;
        if !file
            .put(&repository, name, value)
            .map_err(io::Error::from)?
        {
            return Ok(Some(before));
        }
        let bytes = serde_json::to_vec_pretty(&*file).map_err(io::Error::from)?;
        if u64::try_from(bytes.len()).is_ok_and(|long| long > MOST_BYTES) {
            return Err(io::Error::from(io::ErrorKind::FileTooLarge).into());
        }
        let _ = replace_stored(&self.path, &mut file, &bytes)?;
        Ok(Some(before))
    }

    fn read(&self) -> io::Result<StoredRecord<SettingsFile>> {
        let parse = SettingsFile::read;
        read_stored_within(&self.path, FORMAT_FIELD, FORMAT, MOST_BYTES, parse)
    }

    fn one(&self) -> MutexGuard<'_, ()> {
        self.one.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Again where another Atlas wrote the file since it was read. `None` is a file that stays.
fn tried<T>(act: impl Fn() -> Result<Option<T>, StoredError>) -> Result<T, NotKept> {
    const TRIES: usize = 3;
    for _ in 0..TRIES {
        match act() {
            Err(StoredError::Changed) => {}
            Ok(Some(done)) => return Ok(done),
            Ok(None) | Err(StoredError::WrittenByNewerAtlas) => return Err(NotKept::FileUnread),
            Err(StoredError::Io(_)) => break,
        }
    }
    Err(NotKept::NotSaved)
}

pub(crate) fn key(shared: &Path) -> io::Result<String> {
    let real = real_path(shared).unwrap_or_else(|_| shared.to_path_buf());
    let text = real.into_os_string().into_string();
    text.map_err(|_| io::ErrorKind::InvalidData.into())
}

#[cfg(test)]
mod tests;
