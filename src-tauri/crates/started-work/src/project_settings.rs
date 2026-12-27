//! What a person told Atlas once of how new tasks start, for each repository and for no other: one
//! file in the app's data folder, and nothing in memory, so what it says is what holds.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{StoredError, StoredRecord, read_stored, real_path, replace_stored};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::branch_name::prefix;
use crate::project::is_branch_reference;

const FILE: &str = "project-settings.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";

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

impl Kept {
    /// A value nobody could have kept is damage.
    fn read(stored: &Map<String, Value>) -> Result<Self, &'static str> {
        let text = |name: &str| match stored.get(name) {
            None => Ok(None),
            Some(Value::String(text)) => Ok(Some(text.clone())),
            Some(_) => Err("a setting that is no text"),
        };
        let kept = Self {
            starting_point: text(STARTING_POINT)?,
            prefix: text(PREFIX)?,
            place: text(PLACE)?.map(PathBuf::from),
        };
        let is_a_branch = |name: &String| is_branch_reference(name);
        let is_a_prefix = |text: &String| prefix(text).as_ref() == Some(text);
        let is_whole = kept.starting_point.as_ref().is_none_or(is_a_branch)
            && kept.prefix.as_ref().is_none_or(is_a_prefix)
            && kept.place.as_ref().is_none_or(|place| place.is_absolute());
        is_whole
            .then_some(kept)
            .ok_or("a setting nobody could have kept")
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

    fn stored(&self) -> io::Result<(&'static str, Option<Value>)> {
        let (name, text) = match self {
            Self::StartingPoint(branch) => (STARTING_POINT, branch.as_deref()),
            Self::Prefix(prefix) => (PREFIX, prefix.as_deref()),
            Self::Place(None) => (PLACE, None),
            Self::Place(Some(place)) => {
                let text = place.to_str().ok_or(io::ErrorKind::InvalidData)?;
                (PLACE, Some(text))
            }
        };
        Ok((name, text.map(Value::from)))
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct SettingsFile {
    format: u32,
    /// By the real path of what all worktrees of a repository share, each with the names a newer Atlas
    /// added, written back as found.
    #[serde(default)]
    repositories: BTreeMap<PathBuf, Map<String, Value>>,
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl SettingsFile {
    fn of(&self, repository: &Path) -> Kept {
        let stored = self.repositories.get(repository);
        // The file was read whole, so each of them is one.
        stored
            .and_then(|stored| Kept::read(stored).ok())
            .unwrap_or_default()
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
    pub(crate) fn of(&self, shared: &Path) -> (Kept, Found) {
        let _one = self.one();
        match self.read() {
            Ok(StoredRecord::Own(file)) => (file.of(&key(shared)), Found::Whole),
            Ok(StoredRecord::Absent) => (Kept::default(), Found::Whole),
            Ok(StoredRecord::Damaged(_)) => (Kept::default(), Found::Damaged),
            Ok(StoredRecord::Newer) => (Kept::default(), Found::WrittenByNewerAtlas),
            Err(_) => (Kept::default(), Found::Unreadable),
        }
    }

    /// Keeps `setting` and answers with what stood in its place. A damaged file is replaced only by a
    /// press that puts something back, and then stands beside the new one.
    pub(crate) fn keep(&self, shared: &Path, setting: &Setting) -> Result<Setting, NotKept> {
        const TRIES: usize = 3;
        let _one = self.one();
        let repository = key(shared);
        for _ in 0..TRIES {
            match self.replace(&repository, setting) {
                // Another Atlas wrote it since it was read.
                Err(StoredError::Changed) => {}
                Ok(Some(before)) => return Ok(before),
                Ok(None) | Err(StoredError::WrittenByNewerAtlas) => {
                    return Err(NotKept::FileUnread);
                }
                Err(StoredError::Io(_)) => break,
            }
        }
        Err(NotKept::NotSaved)
    }

    /// `None` where the file is damaged and stays.
    fn replace(
        &self,
        repository: &Path,
        setting: &Setting,
    ) -> Result<Option<Setting>, StoredError> {
        let record = self.read()?;
        let is_there = matches!(record, StoredRecord::Own(_));
        if matches!(record, StoredRecord::Damaged(_)) && !setting.is_own_way() {
            return Ok(None);
        }
        let has_nothing = matches!(record, StoredRecord::Absent) && setting.is_own_way();
        let mut file = record.or_first(SettingsFile::default)?;
        let was = file.clone();
        file.format = FORMAT;
        let before = setting.before(file.of(repository));
        let (name, value) = setting.stored()?;
        let own = file.repositories.entry(repository.to_path_buf());
        let own = own.or_default();
        match value {
            Some(value) => own.insert(name.to_string(), value),
            None => own.remove(name),
        };
        if own.is_empty() {
            file.repositories.remove(repository);
        }
        if has_nothing || (is_there && *file == was) {
            return Ok(Some(before));
        }
        let bytes = serde_json::to_vec_pretty(&*file).map_err(io::Error::from)?;
        let _ = replace_stored(&self.path, &mut file, &bytes)?;
        Ok(Some(before))
    }

    fn read(&self) -> io::Result<StoredRecord<SettingsFile>> {
        read_stored(&self.path, FORMAT_FIELD, FORMAT, |bytes| {
            let file: SettingsFile = serde_json::from_slice(bytes)?;
            for stored in file.repositories.values() {
                Kept::read(stored).map_err(serde_json::Error::custom)?;
            }
            Ok(file)
        })
    }

    fn one(&self) -> MutexGuard<'_, ()> {
        self.one.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn key(shared: &Path) -> PathBuf {
    real_path(shared).unwrap_or_else(|_| shared.to_path_buf())
}

#[cfg(test)]
mod tests;
