//! What the person chose in each folder they picked, kept on the disk so that the folder opens as it
//! was left. It names every project that was there at the choice too, so that a later one is known to
//! be new. Atlas may open a project of it because it is here: no other record holds that, so what
//! leaves this one is granted no more at the next launch.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};

use confined_files::{ProbeFolder, StoredError, StoredRecord, read_stored, replace_stored};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::git_files::Sign;
use crate::opened::NotOpened;

const FORMAT: u32 = 1;
const FORMAT_FIELD: &str = "format";
/// Of a newer record, which is not read as one: cut there, it is an error.
const NEWER_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptProject {
    pub(crate) path: PathBuf,
    /// Of its Git log's first line, which a move keeps.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) mark: Option<Sign>,
    pub(crate) is_open: bool,
    /// Opened from this folder at some time, so taking the folder off the list takes its grant too.
    #[serde(default)]
    pub(crate) was_opened: bool,
    #[serde(default)]
    pub(crate) is_by_hand: bool,
    /// Where it stood before, for what Atlas keeps by a place: never granted, only deleted with the rest.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) former: Vec<PathBuf>,
    /// Fields of a later build, written back as they were found.
    #[serde(flatten)]
    later: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptFolder {
    pub(crate) folder: PathBuf,
    pub(crate) projects: Vec<KeptProject>,
    /// Every project of the folder was known at a choice, so one that is not listed is new.
    is_whole: bool,
    /// Told as new and not answered.
    #[serde(default)]
    offered: Vec<PathBuf>,
    /// The last look that was kept saw every place there is, so a place that is neither listed nor
    /// offered was not there.
    #[serde(default)]
    is_all_seen: bool,
    /// As [`KeptProject`]'s.
    #[serde(flatten)]
    later: Map<String, Value>,
}

/// A project as a look found it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Sighting {
    pub(crate) path: PathBuf,
    pub(crate) mark: Option<Sign>,
    pub(crate) is_by_hand: bool,
}

/// How much a look saw.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Sight {
    /// Every folder that let itself be looked at.
    pub(crate) is_whole: bool,
    /// Those too, and none refused, lay too deep or is only in the cloud.
    pub(crate) is_all_seen: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Followed {
    /// Where each stands now.
    pub(crate) moved: Vec<PathBuf>,
    /// Not listed, so they are told again until the person answers.
    pub(crate) new: Vec<Sighting>,
}

impl KeptProject {
    fn of(seen: &Sighting) -> Self {
        Self {
            path: seen.path.clone(),
            mark: seen.mark,
            is_open: false,
            was_opened: false,
            is_by_hand: seen.is_by_hand,
            former: Vec::new(),
            later: Map::new(),
        }
    }

    pub(crate) fn stands_at(&mut self, seen: &Sighting) {
        self.move_to(seen.path.clone());
        self.mark = seen.mark.or(self.mark);
        self.is_by_hand = seen.is_by_hand;
    }

    fn move_to(&mut self, to: PathBuf) {
        let before = std::mem::replace(&mut self.path, to);
        if !self.former.contains(&before) {
            self.former.push(before);
        }
    }

    pub(crate) fn set_open(&mut self, is_open: bool) {
        self.is_open = is_open;
        self.was_opened |= is_open;
    }
}

impl KeptFolder {
    pub(crate) fn of(folder: &Path) -> Self {
        Self {
            folder: folder.to_path_buf(),
            projects: Vec::new(),
            is_whole: false,
            offered: Vec::new(),
            is_all_seen: false,
            later: Map::new(),
        }
    }

    /// Opens `chosen` and closes every other project of `seen`; one the person was not shown stays as it
    /// was. O(n).
    pub(crate) fn choose(&mut self, chosen: &HashSet<PathBuf>, seen: &[Sighting], sight: Sight) {
        self.learn(seen);
        self.is_whole |= sight.is_whole;
        self.is_all_seen = sight.is_all_seen;
        self.offered.clear();
        let shown: HashSet<&Path> = seen.iter().map(|one| one.path.as_path()).collect();
        for project in &mut self.projects {
            if chosen.contains(&project.path) {
                project.set_open(true);
            } else if shown.contains(&*project.path) {
                project.set_open(false);
            }
        }
    }

    /// Adds what is not listed yet, and takes the marks anew.
    pub(crate) fn learn(&mut self, seen: &[Sighting]) {
        let mut at: HashMap<PathBuf, usize> = (self.projects.iter().enumerate())
            .map(|(index, project)| (project.path.clone(), index))
            .collect();
        for one in seen {
            if let Some(project) = at.get(&one.path).and_then(|at| self.projects.get_mut(*at)) {
                project.mark = one.mark.or(project.mark);
            } else {
                at.insert(one.path.clone(), self.projects.len());
                self.projects.push(KeptProject::of(one));
            }
        }
    }

    /// Follows the projects that moved since, and says which are new. A project moved when it is gone
    /// from its place, no other listed one holds its repository, and exactly one place does, which was
    /// not there before. That takes two looks that saw everything: else a copy may be where nobody
    /// could look. In every other case it is gone until the person says where. O(n).
    pub(crate) fn follow(
        &mut self,
        seen: &[Sighting],
        sight: Sight,
        is_gone: impl Fn(&Path) -> bool,
    ) -> Followed {
        let moved = if self.is_all_seen && sight.is_all_seen {
            self.follow_moved(seen, is_gone)
        } else {
            Vec::new()
        };
        let listed: HashSet<&Path> = self.projects.iter().map(|one| &*one.path).collect();
        let (known, others): (Vec<Sighting>, Vec<Sighting>) = seen
            .iter()
            .cloned()
            .partition(|one| listed.contains(&*one.path));
        let (known, new) = if self.is_whole {
            (known, others)
        } else {
            (seen.to_vec(), Vec::new())
        };
        self.is_whole |= sight.is_whole;
        self.is_all_seen = sight.is_all_seen;
        self.offered = new.iter().map(|one| one.path.clone()).collect();
        // Git clears old lines of a log, so the mark a move would be found by is taken anew each time.
        self.learn(&known);
        Followed { moved, new }
    }

    fn follow_moved(&mut self, seen: &[Sighting], is_gone: impl Fn(&Path) -> bool) -> Vec<PathBuf> {
        let mut with_mark: HashMap<Sign, Vec<&Path>> = HashMap::new();
        for one in seen {
            if let Some(mark) = one.mark {
                with_mark.entry(mark).or_default().push(&one.path);
            }
        }
        let mut known: HashSet<PathBuf> = self.offered.iter().cloned().collect();
        let mut listed: HashMap<Sign, u32> = HashMap::new();
        for project in &self.projects {
            known.insert(project.path.clone());
            if let Some(mark) = project.mark {
                *listed.entry(mark).or_default() += 1;
            }
        }
        let mut moved = Vec::new();
        for project in &mut self.projects {
            let Some(mark) = project.mark else { continue };
            let Some([to]) = with_mark.get(&mark).map(Vec::as_slice) else {
                continue;
            };
            if listed.get(&mark) == Some(&1) && !known.contains(*to) && is_gone(&project.path) {
                project.move_to(to.to_path_buf());
                moved.push(project.path.clone());
            }
        }
        moved
    }

    pub(crate) fn find(&mut self, path: &Path) -> Option<&mut KeptProject> {
        self.projects.iter_mut().find(|one| one.path == path)
    }

    pub(crate) fn open(&self) -> impl Iterator<Item = &Path> {
        let open = self.projects.iter().filter(|one| one.is_open);
        open.map(|one| &*one.path)
    }

    pub(crate) fn ever_opened(&self) -> impl Iterator<Item = &Path> {
        let opened = self.projects.iter().filter(|one| one.was_opened);
        opened.map(|one| &*one.path)
    }

    pub(crate) fn lists(&self, path: &Path) -> bool {
        self.projects.iter().any(|one| one.path == path)
    }

    pub(crate) fn is_open(&self, path: &Path) -> bool {
        self.open().any(|open| open == path)
    }

    /// The places the person added themselves, which no look finds.
    pub(crate) fn added_by_hand(&self) -> impl Iterator<Item = &Path> {
        let added = self.projects.iter().filter(|one| one.is_by_hand);
        added.map(|one| &*one.path)
    }
}

/// Every folder with a choice.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Choices {
    format: u32,
    folders: Vec<KeptFolder>,
    /// It took the place of a damaged one, so a folder may have had a choice that is not here.
    #[serde(default)]
    has_lost_some: bool,
    /// As [`KeptProject`]'s.
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl Default for Choices {
    fn default() -> Self {
        Self {
            format: FORMAT,
            folders: Vec::new(),
            has_lost_some: false,
            later: Map::new(),
        }
    }
}

fn read(file: &Path) -> io::Result<StoredRecord<Choices>> {
    read_stored(file, FORMAT_FIELD, FORMAT, |bytes| {
        let choices: Choices = serde_json::from_slice(bytes)?;
        let is_sound = choices.folders.iter().all(|one| {
            one.folder.is_absolute() && one.projects.iter().all(|one| one.path.is_absolute())
        });
        is_sound
            .then_some(choices)
            .ok_or_else(|| serde_json::Error::custom("a place that is no whole path"))
    })
}

/// The choice in `folder`; none where the record cannot be read, which the log says.
pub(crate) fn kept_of(file: &Path, folder: &Path) -> Option<KeptFolder> {
    match read(file) {
        Ok(record) => {
            let choices = record.own()?.into_inner();
            choices.folders.into_iter().find(|one| one.folder == folder)
        }
        Err(error) => {
            log::error!("the choice of projects could not be read: {error}");
            None
        }
    }
}

/// Every choice of the record, none where it is damaged, as it then lets nothing be opened.
pub(crate) fn kept_folders(file: &Path) -> io::Result<Vec<KeptFolder>> {
    let choices = read(file)?.own();
    Ok(choices.map_or_else(Vec::new, |choices| choices.into_inner().folders))
}

/// Whether every folder with a choice is in [`kept_folders`].
pub(crate) fn is_every_folder_known(file: &Path) -> io::Result<bool> {
    Ok(match read(file)? {
        StoredRecord::Own(choices) => !choices.has_lost_some,
        StoredRecord::Absent => true,
        StoredRecord::Newer | StoredRecord::Damaged(_) => false,
    })
}

/// Whether a newer Atlas's record names `folder`, which this build then cannot take out.
pub(crate) fn is_named_by_newer(file: &Path, folder: Option<&Path>) -> io::Result<bool> {
    if !matches!(read(file)?, StoredRecord::Newer) {
        return Ok(false);
    }
    let Some(folder) = folder else {
        return Ok(true);
    };
    let (Some(records), Some(name)) = (file.parent(), file.file_name()) else {
        return Ok(true);
    };
    let text = ProbeFolder::open(records)?.read_prefix(&name.to_string_lossy(), NEWER_BYTES)?;
    let record: Value = serde_json::from_slice(&text)?;
    Ok(names(&record, &folder.to_string_lossy()))
}

fn names(value: &Value, path: &str) -> bool {
    match value {
        Value::String(text) => text == path,
        Value::Array(items) => items.iter().any(|item| names(item, path)),
        Value::Object(fields) => {
            (fields.iter()).any(|(field, item)| field == path || names(item, path))
        }
        _ => false,
    }
}

/// Why a choice was not written.
#[derive(Debug)]
pub(crate) enum NotWritten {
    Stored(StoredError),
    /// The change itself has no sense for the choice as the record has it.
    Refused(NotOpened),
}

impl From<StoredError> for NotWritten {
    fn from(why: StoredError) -> Self {
        Self::Stored(why)
    }
}

/// Writes what `change` makes of the choice in `folder` as it stands on the disk, where another Atlas
/// may have written meanwhile; then it is asked again.
pub(crate) fn change(
    file: &Path,
    folder: &Path,
    mut change: impl FnMut(Option<KeptFolder>) -> Result<KeptFolder, NotOpened>,
) -> Result<(), NotWritten> {
    write(file, |choices| {
        let folders = &mut choices.folders;
        let at = folders.iter().position(|one| one.folder == folder);
        let changed = change(at.map(|at| folders.remove(at)));
        folders.push(changed.map_err(NotWritten::Refused)?);
        Ok(())
    })
}

/// Drops the choice in `folder`, or every choice.
pub(crate) fn forget(file: &Path, folder: Option<&Path>) -> Result<(), StoredError> {
    if matches!(read(file)?, StoredRecord::Absent | StoredRecord::Newer) {
        return Ok(());
    }
    write(file, |choices| {
        (choices.folders).retain(|one| folder.is_some_and(|folder| one.folder != folder));
        choices.has_lost_some &= folder.is_some();
        Ok::<_, StoredError>(())
    })
}

fn write<E: From<StoredError>>(
    file: &Path,
    mut change: impl FnMut(&mut Choices) -> Result<(), E>,
) -> Result<(), E> {
    const TRIES: usize = 3;
    let mut left = TRIES;
    loop {
        left -= 1;
        let read = read(file).map_err(StoredError::from)?;
        let is_damaged = matches!(read, StoredRecord::Damaged(_));
        let mut choices = read.or_first(Choices::default)?;
        choices.has_lost_some |= is_damaged;
        change(&mut choices)?;
        let text = serde_json::to_vec(&*choices).map_err(io::Error::from);
        match replace_stored(file, &mut choices, &text.map_err(StoredError::from)?) {
            Ok(_) => return Ok(()),
            Err(StoredError::Changed) if left > 0 => {}
            Err(error) => return Err(error.into()),
        }
    }
}
