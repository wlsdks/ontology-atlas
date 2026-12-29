//! The saved copies on the disk: one list, and one file a copy that is written once.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{
    StoredError, StoredRecord, read_stored_within, real_path, remove_stored, replace_stored,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::rules::{LONGEST_ALL, Rules};

const FOLDER: &str = "rule-versions";
const LIST: &str = "versions.json";
const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
const LONGEST_LIST: u64 = 4 * 1024 * 1024;
/// A letter of a text takes at most six in JSON.
const LONGEST_COPY: u64 = 6 * LONGEST_ALL as u64 + 1024 * 1024;

/// Counted from 1 in one project, and never given again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(transparent)]
pub struct VersionNumber(u32);

impl VersionNumber {
    pub const fn new(number: u32) -> Self {
        Self(number)
    }

    pub const fn get(self) -> u32 {
        self.0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedVersion {
    pub number: VersionNumber,
    pub saved_at_ms: i64,
    copy: Uuid,
    fingerprint: String,
    #[serde(flatten)]
    later: Map<String, Value>,
}

/// What a person said when they were asked whether a model takes a version from now on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UsualAnswer {
    FromNowOn,
    JustThisOnce,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OfAProject {
    last_number: u32,
    /// In the order they were saved.
    versions: Vec<SavedVersion>,
    /// By the name of the model. One that is not named reads the folder's own.
    usual: BTreeMap<String, VersionNumber>,
    /// The versions the person was asked about, by the name of the model.
    answered: BTreeMap<String, Vec<VersionNumber>>,
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl OfAProject {
    pub fn versions(&self) -> &[SavedVersion] {
        &self.versions
    }

    pub fn usual_of(&self, model: &str) -> Option<VersionNumber> {
        self.usual.get(model).copied()
    }

    pub fn models_on(&self, number: VersionNumber) -> impl Iterator<Item = &str> {
        let on_it = self
            .usual
            .iter()
            .filter(move |(_, usual)| **usual == number);
        on_it.map(|(model, _)| model.as_str())
    }

    /// The models of which a person said whether they take it from now on.
    pub fn models_answered(&self, number: VersionNumber) -> impl Iterator<Item = &str> {
        let about_it = self.answered.iter();
        let about_it = about_it.filter(move |(_, answered)| answered.contains(&number));
        about_it.map(|(model, _)| model.as_str())
    }

    pub fn next_number(&self) -> VersionNumber {
        VersionNumber(self.last_number + 1)
    }

    fn find(&self, number: VersionNumber) -> Option<&SavedVersion> {
        self.versions
            .iter()
            .find(|version| version.number == number)
    }
}

/// Why a saved version gives no rules.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unusable {
    Gone,
    Damaged,
    WrittenByNewerAtlas,
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotKept {
    /// The list or the copy could not be read, so it stays as it is.
    FileUnread,
    NotSaved,
    NoSuchVersion,
    NothingToSave,
    /// A model takes it from now on.
    UsualOf(String),
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct List {
    format: u32,
    /// By the real path of what all worktrees of a repository share.
    #[serde(default)]
    projects: BTreeMap<String, OfAProject>,
    #[serde(flatten)]
    later: Map<String, Value>,
}

#[derive(Debug, Serialize, Deserialize)]
struct Copy {
    format: u32,
    files: Rules,
}

pub struct RuleVersions {
    folder: PathBuf,
    /// Held from a read to the save that rests on it.
    one: Mutex<()>,
}

impl RuleVersions {
    pub fn in_folder(app_data: &Path) -> Self {
        Self {
            folder: app_data.join(FOLDER),
            one: Mutex::default(),
        }
    }

    /// What is saved for the project whose worktrees share `shared`.
    pub fn of(&self, shared: &Path) -> Result<OfAProject, Unusable> {
        let _one = self.one();
        let list = match self.list() {
            Ok(StoredRecord::Own(list)) => list.into_inner(),
            Ok(StoredRecord::Absent) => return Ok(OfAProject::default()),
            Ok(StoredRecord::Damaged(_)) => return Err(Unusable::Damaged),
            Ok(StoredRecord::Newer) => return Err(Unusable::WrittenByNewerAtlas),
            Err(_) => return Err(Unusable::Unreadable),
        };
        let key = key(shared).map_err(|_| Unusable::Unreadable)?;
        Ok(list.projects.get(&key).cloned().unwrap_or_default())
    }

    /// The newest version of `project` that says the same as `rules`, and can be read.
    pub fn same_as(&self, project: &OfAProject, rules: &Rules) -> Option<VersionNumber> {
        let fingerprint = rules.fingerprint();
        let mut newest_first = project.versions.iter().rev();
        newest_first
            .find(|version| version.fingerprint == fingerprint && self.rules_in(version).is_ok())
            .map(|version| version.number)
    }

    /// The version that says so already, or the next one.
    pub fn save(
        &self,
        shared: &Path,
        rules: &Rules,
        now_ms: i64,
    ) -> Result<VersionNumber, NotKept> {
        if rules.is_empty() {
            return Err(NotKept::NothingToSave);
        }
        let _one = self.one();
        let copy = Uuid::new_v4();
        let path = self.copy_at(copy);
        let mut is_written = false;
        let saved = self.change(shared, |project| {
            if let Some(same) = self.same_as(project, rules) {
                return Ok(same);
            }
            if !is_written {
                write_copy(&path, rules)?;
                is_written = true;
            }
            let number = project.next_number();
            project.last_number = number.0;
            project.versions.push(SavedVersion {
                number,
                saved_at_ms: now_ms,
                copy,
                fingerprint: rules.fingerprint(),
                later: Map::new(),
            });
            Ok(number)
        });
        if is_written && self.names_no(copy) {
            remove_copy(&path);
        }
        saved
    }

    pub fn rules(&self, shared: &Path, number: VersionNumber) -> Result<Rules, Unusable> {
        let project = self.of(shared)?;
        self.rules_in(project.find(number).ok_or(Unusable::Gone)?)
    }

    fn rules_in(&self, version: &SavedVersion) -> Result<Rules, Unusable> {
        match read_copy(&self.copy_at(version.copy)) {
            Ok(StoredRecord::Own(copy)) => {
                let files = copy.into_inner().files;
                let is_as_saved = files.fingerprint() == version.fingerprint;
                is_as_saved.then_some(files).ok_or(Unusable::Damaged)
            }
            Ok(StoredRecord::Absent) => Err(Unusable::Gone),
            Ok(StoredRecord::Damaged(_)) => Err(Unusable::Damaged),
            Ok(StoredRecord::Newer) => Err(Unusable::WrittenByNewerAtlas),
            Err(_) => Err(Unusable::Unreadable),
        }
    }

    /// Answers with what `model` took before. `None` is the folder's own.
    pub fn set_usual(
        &self,
        shared: &Path,
        model: &str,
        number: Option<VersionNumber>,
    ) -> Result<Option<VersionNumber>, NotKept> {
        let _one = self.one();
        self.change(shared, |project| project.put_usual(model, number))
    }

    /// Answers with what `model` took before.
    pub fn answer(
        &self,
        shared: &Path,
        model: &str,
        number: VersionNumber,
        answer: UsualAnswer,
    ) -> Result<Option<VersionNumber>, NotKept> {
        let _one = self.one();
        self.change(shared, |project| {
            let before = match answer {
                UsualAnswer::FromNowOn => project.put_usual(model, Some(number))?,
                UsualAnswer::JustThisOnce => project.usual_of(model),
            };
            let answered = project.answered.entry(model.to_owned()).or_default();
            if !answered.contains(&number) {
                answered.push(number);
            }
            Ok(before)
        })
    }

    /// Whoever calls knows that no task works with it.
    pub fn delete(&self, shared: &Path, number: VersionNumber) -> Result<(), NotKept> {
        let _one = self.one();
        let copy = self.change(shared, |project| {
            if let Some(model) = project.models_on(number).next() {
                return Err(NotKept::UsualOf(model.to_owned()));
            }
            let at = project.versions.iter().position(|one| one.number == number);
            let at = at.ok_or(NotKept::NoSuchVersion)?;
            for answered in project.answered.values_mut() {
                answered.retain(|one| *one != number);
            }
            Ok(project.versions.remove(at).copy)
        })?;
        remove_copy(&self.copy_at(copy));
        Ok(())
    }

    /// Again where another Atlas wrote the list since it was read.
    fn change<T>(
        &self,
        shared: &Path,
        mut act: impl FnMut(&mut OfAProject) -> Result<T, NotKept>,
    ) -> Result<T, NotKept> {
        const TRIES: usize = 3;
        let key = key(shared).map_err(|_| NotKept::NotSaved)?;
        for _ in 0..TRIES {
            let record = match self.list() {
                Ok(StoredRecord::Damaged(_) | StoredRecord::Newer) | Err(_) => {
                    return Err(NotKept::FileUnread);
                }
                Ok(record) => record,
            };
            let mut list = record
                .or_first(List::default)
                .map_err(|_| NotKept::FileUnread)?;
            list.format = FORMAT;
            let mut project = list.projects.get(&key).cloned().unwrap_or_default();
            let before = project.clone();
            let done = act(&mut project)?;
            if project == before {
                return Ok(done);
            }
            list.projects.insert(key.clone(), project);
            let bytes = serde_json::to_vec_pretty(&*list).map_err(|_| NotKept::NotSaved)?;
            if bytes.len() as u64 > LONGEST_LIST {
                return Err(NotKept::NotSaved);
            }
            match replace_stored(&self.folder.join(LIST), &mut list, &bytes) {
                Ok(_) => return Ok(done),
                Err(StoredError::Changed) => {}
                Err(StoredError::WrittenByNewerAtlas) => return Err(NotKept::FileUnread),
                Err(StoredError::Io(_)) => return Err(NotKept::NotSaved),
            }
        }
        Err(NotKept::NotSaved)
    }

    /// Whether the list was read and `copy` is in it nowhere.
    fn names_no(&self, copy: Uuid) -> bool {
        match self.list() {
            Ok(StoredRecord::Absent) => true,
            Ok(StoredRecord::Own(list)) => {
                let mut versions = list.projects.values().flat_map(OfAProject::versions);
                versions.all(|version| version.copy != copy)
            }
            Ok(StoredRecord::Damaged(_) | StoredRecord::Newer) | Err(_) => false,
        }
    }

    fn list(&self) -> io::Result<StoredRecord<List>> {
        let path = self.folder.join(LIST);
        read_stored_within(&path, FORMAT_FIELD, FORMAT, LONGEST_LIST, |bytes| {
            serde_json::from_slice(bytes)
        })
    }

    fn copy_at(&self, copy: Uuid) -> PathBuf {
        self.folder.join(format!("{copy}.json"))
    }

    fn one(&self) -> MutexGuard<'_, ()> {
        self.one.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl OfAProject {
    fn put_usual(
        &mut self,
        model: &str,
        number: Option<VersionNumber>,
    ) -> Result<Option<VersionNumber>, NotKept> {
        let Some(number) = number else {
            return Ok(self.usual.remove(model));
        };
        if self.find(number).is_none() {
            return Err(NotKept::NoSuchVersion);
        }
        Ok(self.usual.insert(model.to_owned(), number))
    }
}

/// Of a copy the list names nowhere, whether or not it goes.
fn remove_copy(path: &Path) {
    if let Ok(record) = read_copy(path) {
        let _ = remove_stored(path, record);
    }
}

fn read_copy(path: &Path) -> io::Result<StoredRecord<Copy>> {
    read_stored_within(path, FORMAT_FIELD, FORMAT, LONGEST_COPY, |bytes| {
        serde_json::from_slice(bytes)
    })
}

fn write_copy(path: &Path, rules: &Rules) -> Result<(), NotKept> {
    let copy = || Copy {
        format: FORMAT,
        files: rules.clone(),
    };
    let record = read_copy(path).map_err(|_| NotKept::NotSaved)?;
    let mut copy = record.or_first(copy).map_err(|_| NotKept::NotSaved)?;
    let bytes = serde_json::to_vec(&*copy).map_err(|_| NotKept::NotSaved)?;
    let written = replace_stored(path, &mut copy, &bytes);
    written.map(|_| ()).map_err(|_| NotKept::NotSaved)
}

fn key(shared: &Path) -> io::Result<String> {
    let real = real_path(shared).unwrap_or_else(|_| shared.to_path_buf());
    let text = real.into_os_string().into_string();
    text.map_err(|_| io::ErrorKind::InvalidData.into())
}

#[cfg(test)]
mod tests;
