//! What the person chose in each folder they picked, kept on the disk so that the folder opens as it
//! was left. It names every project that was there at the choice too, so that a later one is known to
//! be new. The grants of the chosen ones are not here: they are the app's.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};

use confined_files::{StoredError, StoredRecord, read_stored, replace_stored};
use serde::de::Error as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::git_files::Sign;

const FORMAT: u32 = 1;
/// Folders whose choice is kept; one left out is looked through again.
const MOST_FOLDERS: usize = 64;
const FORMAT_FIELD: &str = "format";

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
            later: Map::new(),
        }
    }

    pub(crate) fn stands_at(&mut self, seen: &Sighting) {
        self.path.clone_from(&seen.path);
        self.mark = seen.mark.or(self.mark);
        self.is_by_hand = seen.is_by_hand;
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
            later: Map::new(),
        }
    }

    /// Opens `chosen` and closes every other project of `seen`; one the person was not shown stays as it
    /// was. `is_whole` says that the look saw every project there is. O(n).
    pub(crate) fn choose(&mut self, chosen: &HashSet<PathBuf>, seen: &[Sighting], is_whole: bool) {
        self.learn(seen);
        self.is_whole |= is_whole;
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

    /// Follows the projects that moved since, and says which are new. A project moved when none stands at
    /// its place and one other place, not listed, holds the same repository; two such places are no
    /// answer, and then it is gone until the person says where. One that still stands is never followed,
    /// as the other place is then a copy. O(n).
    pub(crate) fn follow(
        &mut self,
        seen: &[Sighting],
        is_whole: bool,
        is_there: impl Fn(&Path) -> bool,
    ) -> Followed {
        let listed: HashSet<&Path> = self.projects.iter().map(|one| &*one.path).collect();
        let known: HashSet<&Path> = seen
            .iter()
            .map(|one| &*one.path)
            .filter(|path| listed.contains(path))
            .collect();
        let mut with_mark: HashMap<Sign, Vec<&Path>> = HashMap::new();
        for one in seen.iter().filter(|one| !known.contains(&*one.path)) {
            if let Some(mark) = one.mark {
                with_mark.entry(mark).or_default().push(&one.path);
            }
        }
        let mut moved = Vec::new();
        // The open ones first: of two copies that are gone, the one in use follows.
        let (open, closed): (Vec<_>, Vec<_>) =
            self.projects.iter_mut().partition(|one| one.is_open);
        for project in open.into_iter().chain(closed) {
            if known.contains(&*project.path) || is_there(&project.path) {
                continue;
            }
            let Some(mark) = project.mark else { continue };
            // Taken out, so two copies cannot follow to one place.
            if let Some([to]) = with_mark.get(&mark).map(Vec::as_slice) {
                let to = to.to_path_buf();
                with_mark.remove(&mark);
                project.path.clone_from(&to);
                moved.push(to);
            }
        }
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
        self.is_whole |= is_whole;
        // Git clears old lines of a log, so the mark a move would be found by is taken anew each time.
        self.learn(&known);
        Followed { moved, new }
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
    /// As [`KeptProject`]'s.
    #[serde(flatten)]
    later: Map<String, Value>,
}

impl Default for Choices {
    fn default() -> Self {
        Self {
            format: FORMAT,
            folders: Vec::new(),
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

/// Every choice of the record, for whoever drops one: a record that cannot be read is an error.
pub(crate) fn kept_folders(file: &Path) -> io::Result<Vec<KeptFolder>> {
    let choices = read(file)?.own();
    Ok(choices.map_or_else(Vec::new, |choices| choices.into_inner().folders))
}

/// Changes the choice in `folder` as it stands on the disk, where another Atlas may have written
/// meanwhile; then `change` is asked again.
pub(crate) fn change(
    file: &Path,
    folder: &Path,
    mut change: impl FnMut(&mut KeptFolder),
) -> Result<(), StoredError> {
    write(file, |folders| {
        let at = folders.iter().position(|one| one.folder == folder);
        let mut kept = at.map_or_else(|| KeptFolder::of(folder), |at| folders.remove(at));
        change(&mut kept);
        folders.push(kept);
        // The one changed longest ago stands first.
        let too_many = folders.len().saturating_sub(MOST_FOLDERS);
        folders.drain(..too_many);
    })
}

/// Drops the choice in `folder`, or every choice.
pub(crate) fn forget(file: &Path, folder: Option<&Path>) -> Result<(), StoredError> {
    if matches!(read(file)?, StoredRecord::Absent) {
        return Ok(());
    }
    write(file, |folders| {
        folders.retain(|one| folder.is_some_and(|folder| one.folder != folder));
    })
}

fn write(file: &Path, mut change: impl FnMut(&mut Vec<KeptFolder>)) -> Result<(), StoredError> {
    const TRIES: usize = 3;
    let mut left = TRIES;
    loop {
        left -= 1;
        let mut choices = read(file)?.or_first(Choices::default)?;
        change(&mut choices.folders);
        let text = serde_json::to_vec(&*choices).map_err(io::Error::from)?;
        match replace_stored(file, &mut choices, &text) {
            Ok(_) => return Ok(()),
            Err(StoredError::Changed) if left > 0 => {}
            Err(error) => return Err(error),
        }
    }
}
