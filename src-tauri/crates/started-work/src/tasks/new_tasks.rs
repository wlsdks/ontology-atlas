//! What new tasks of a project start with: what the person kept, what they picked for one task alone,
//! and what there is to choose from.

use std::path::{Path, PathBuf};

use agent_talk::program::ModelName;
use atlas_contract::{Text, wire};
use confined_files::{is_same_folder, real_path};
use uuid::Uuid;

use super::rules::ChosenRules;
use super::{Held, StartedWork};
use crate::answers::{PickedPlace, Refusal};
use crate::branch_name::prefix;
use crate::chosen_place::{Stands, stands};
use crate::git::Git;
use crate::place::is_the_worktree_named;
use crate::project::{
    Checkout, absolute, is_of_a_remote, is_something_at, main_checkout, newest_branches, own_place,
    short_name, starting_point,
};
use crate::project_settings::{Found, Kept, NotKept, ProjectSettings, Setting, Told, key};
use crate::terminals;

/// A list a person can still look through; a kept branch past it is told by itself.
const MOST_BRANCHES: usize = 1_000;
/// Presses whose Undo still stands somewhere are fewer.
const MOST_UNDONE: usize = 64;

/// Where one task starts.
#[wire(input)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChosenStart {
    /// Atlas's own choice, also where the project has another.
    Automatic {},
    /// One of the branches [`NewTaskChoices`] lists, by its `reference`.
    Branch { reference: Text<1024> },
}

/// Where the folder of one task goes.
#[wire(input)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChosenPlace {
    /// Beside the repository, also where the project has another place.
    Beside {},
    /// A folder the person picked in the system's own panel, by the id Rust gave it.
    Picked { id: Text<64> },
}

/// What a person changed in the box for one task alone. `None` is what the project keeps.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ForThisTask {
    pub starts_from: Option<ChosenStart>,
    pub place: Option<ChosenPlace>,
    /// The full name of a branch that is there, here or of a remote, to go on with in place of a new one.
    pub goes_on_with: Option<Text<1024>>,
    pub opens: Opens,
    /// `None` leaves it to the person's own settings.
    pub model: Option<ModelName>,
    /// `None` is the usual one of the model.
    pub rules: Option<ChosenRules>,
}

/// A worktree beside the main checkout, with a branch checked out.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LinkedWorktree {
    /// The checkout of its project that the person opened, the main one where that is.
    pub repository: PathBuf,
    pub top: PathBuf,
    /// By its full name.
    pub branch: String,
}

/// What stands in the task's first terminal.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Opens {
    #[default]
    Agent,
    /// The person's own shell. What they typed goes to no agent.
    Shell,
}

/// One setting of a project to keep, or to put back to Atlas's own way.
#[wire(input)]
#[derive(Clone, Debug)]
pub enum NewTaskSetting {
    StartingPoint {
        to: ChosenStart,
    },
    /// Stands before every name Atlas makes. `None`, and an empty one, takes it away.
    Prefix {
        to: Option<Text<1024>>,
    },
    Place {
        to: ChosenPlace,
    },
    /// As it was before the press that answered with this id.
    Undo {
        id: Text<64>,
    },
}

/// What one press changes, and in which repository.
pub struct SettingChange {
    top: PathBuf,
    shared: PathBuf,
    setting: Setting,
    /// It brings back what stood before, which may be gone by now.
    is_undo: bool,
}

/// Takes the change back, once or more, until Atlas is closed.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SettingUndo(pub String);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingNotKept {
    /// The folder is in no repository the person opened.
    NoProject,
    /// Git takes no branch behind it, or it is too long.
    PrefixRefused,
    BranchGone,
    PlaceUnusable,
    /// No folder was picked and no change made under this id for this project.
    NoSuchChoice,
    /// The file is damaged, a newer Atlas's or out of reach, and stays as it is.
    FileUnread,
    /// The disk did not take it, and nothing changed.
    NotSaved,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingName {
    StartingPoint,
    Prefix,
    Place,
}

/// How the file with the settings was found. While it is not `Read`, new tasks start Atlas's own way.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingsFile {
    /// Also where nothing was ever kept.
    Read,
    /// It stays as it is, and nothing can be kept or put back, until the person starts over.
    Damaged,
    WrittenByNewerAtlas,
    /// The system did not hand it over.
    Unreadable,
}

/// What the new tasks of one project start with.
#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewTaskChoices {
    pub file: SettingsFile,
    /// The settings of this project that are damaged alone. Each counts as not kept until it is kept or put
    /// back, which replaces it and nothing else.
    pub unreadable: Vec<SettingName>,
    pub starting_point: KeptStart,
    pub prefix: Option<String>,
    pub place: KeptPlace,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptStart {
    pub kept: Option<KeptBranch>,
    /// The branch Atlas starts from by itself. `None` in a repository without a commit.
    pub automatic: Option<String>,
    /// What can be kept, the newest commit first, 1,000 at most.
    pub branches: Vec<BranchToStartFrom>,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptBranch {
    pub branch: BranchToStartFrom,
    /// Without it a task starts from `automatic`.
    pub is_there: bool,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BranchToStartFrom {
    /// Its full name, which tells a branch here from one of a remote.
    pub reference: String,
    /// As a person reads it: `develop`, `origin/develop`.
    pub name: String,
    pub is_remote: bool,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptPlace {
    pub kept: Option<KeptFolder>,
    /// Atlas's own. `None` where it would lie inside another repository.
    pub beside: Option<String>,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptFolder {
    pub folder: String,
    pub stands: PlaceStands,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlaceStands {
    Usable,
    /// Gone, on a disk that is not there, replaced by a link, or not to be written in. Nothing starts.
    Gone,
    /// It lies in a repository that does not ignore it. Nothing starts.
    InsideAnother,
}

/// A folder the person picked for one project.
#[derive(Clone)]
pub(super) struct Picked {
    id: Uuid,
    shared: PathBuf,
    folder: PathBuf,
}

/// What stood before a press.
pub(super) struct Undone {
    id: Uuid,
    shared: PathBuf,
    setting: Setting,
}

impl From<Found> for SettingsFile {
    fn from(found: Found) -> Self {
        match found {
            Found::Whole => Self::Read,
            Found::Damaged => Self::Damaged,
            Found::WrittenByNewerAtlas => Self::WrittenByNewerAtlas,
            Found::Unreadable => Self::Unreadable,
        }
    }
}

impl From<NotKept> for SettingNotKept {
    fn from(why: NotKept) -> Self {
        match why {
            NotKept::FileUnread => Self::FileUnread,
            NotKept::NotSaved => Self::NotSaved,
        }
    }
}

impl SettingChange {
    /// The checkout the person asked in.
    pub fn repository(&self) -> &Path {
        &self.top
    }

    /// Which of the three, in a word for the log.
    pub fn name(&self) -> &'static str {
        match self.setting {
            Setting::StartingPoint(_) => "starting-point",
            Setting::Prefix(_) => "prefix",
            Setting::Place(_) => "place",
        }
    }

    pub fn is_own_way(&self) -> bool {
        self.setting.is_own_way()
    }
}

impl BranchToStartFrom {
    fn of(reference: String) -> Self {
        Self {
            name: short_name(&reference).to_string(),
            is_remote: is_of_a_remote(&reference),
            reference,
        }
    }
}

impl Held {
    fn picked(&self, id: &Text<64>, shared: &Path) -> Option<PathBuf> {
        let mut picked = self.picked.iter();
        let own = picked.find(|one| one.id.to_string() == id.as_str() && one.shared == shared)?;
        Some(own.folder.clone())
    }
}

impl StartedWork {
    /// The linked worktree of the project `asked` that `folder` lies in, for a task that goes on in it. It may
    /// lie outside every folder the person opened, so Git is asked in the project alone.
    pub fn worktree_of(&self, asked: &Path, folder: &Path) -> Result<LinkedWorktree, Refusal> {
        let checkout = Checkout::granted(asked, &self.settings)?;
        let folder = real_path(folder).map_err(|_| Refusal::FolderGone)?;
        // Another repository below the worktree is not the worktree.
        let mut above = folder.ancestors();
        let top = above.find(|above| is_something_at(&above.join(".git")));
        let top = top.ok_or(Refusal::FolderGone)?;
        let mut listed = checkout.folders.iter();
        let listed = listed.find(|one| is_same_folder(&one.path, top));
        let listed = listed.ok_or(Refusal::FolderGone)?;
        let first = checkout.folders.first();
        if first.is_some_and(|main| is_same_folder(&main.path, top)) {
            let folder = top.to_path_buf();
            return Err(Refusal::BranchOpenHere { folder });
        }
        if !is_the_worktree_named(top, checkout.shared()) {
            return Err(Refusal::FolderReplaced);
        }
        let branch = listed.branch.as_ref().ok_or(Refusal::BranchGone)?;
        // The task's project has to stay one the person opened, and no task works in its own checkout.
        let main = checkout.main(&self.settings);
        let is_open = (self.settings.is_granted)(&main);
        let repository = if is_open { main } else { checkout.top };
        if is_same_folder(&repository, top) {
            return Err(Refusal::NotGranted);
        }
        Ok(LinkedWorktree {
            repository,
            branch: format!("refs/heads/{branch}"),
            top: top.to_path_buf(),
        })
    }

    /// Keeps what a person told of new tasks in `folder` from here on. Without this call every
    /// project starts Atlas's own way.
    pub fn keep_settings_in(&self, folder: &Path) {
        let _ = self.held.settings.set(ProjectSettings::in_folder(folder));
    }

    /// The file that holds the settings, where there is one.
    pub fn settings_file(&self) -> Option<PathBuf> {
        let file = self.held.settings.get()?.file();
        crate::project::is_something_at(file).then(|| file.to_path_buf())
    }

    /// Moves a damaged file with the settings of every project beside itself, and nothing else. Whether
    /// there was one.
    pub fn start_settings_over(&self) -> Result<bool, SettingNotKept> {
        let settings = self.held.settings.get();
        Ok(settings.map_or(Ok(false), ProjectSettings::start_over)?)
    }

    /// Which of `asked` hold a value of their own for new tasks, as they were asked. None where the file is
    /// damaged. `goes_on` is asked before each. A project without one costs a single Git process.
    pub fn with_new_task_settings<'a>(
        &self,
        asked: &[&'a str],
        goes_on: impl Fn() -> bool,
    ) -> Option<Vec<&'a str>> {
        let settings = self.held.settings.get();
        let kept = settings.map(ProjectSettings::with_a_value);
        let kept = kept.filter(|kept| !kept.is_empty());
        let Some(kept) = kept.filter(|_| terminals::all(&self.host).is_some()) else {
            return Some(Vec::new());
        };
        let has_one = |folder: &Path| {
            if !(self.settings.is_granted)(folder) {
                return false;
            }
            let git = Git::at(folder, (self.settings.environment)());
            let is_kept = |shared: &Path| key(shared).is_ok_and(|key| kept.contains(&key));
            absolute(&git, "--git-common-dir").is_some_and(|shared| is_kept(&shared))
                // Only now whether the folder is a checkout of that repository, as for its settings.
                && Checkout::granted(folder, &self.settings)
                    .is_ok_and(|checkout| is_kept(checkout.shared()))
        };
        let mut with = Vec::new();
        for folder in asked {
            if !goes_on() {
                return None;
            }
            if has_one(Path::new(folder)) {
                with.push(*folder);
            }
        }
        Some(with)
    }

    /// How the file is found now, whatever project is asked about.
    pub fn how_settings_stand(&self) -> SettingsFile {
        self.kept_for(Path::new("")).found.into()
    }

    pub(super) fn kept_for(&self, shared: &Path) -> Told {
        let settings = self.held.settings.get();
        settings.map_or_else(Default::default, |settings| settings.of(shared))
    }

    /// What the project keeps, but for what the person picked for this task.
    pub(super) fn wanted(&self, shared: &Path, own: &ForThisTask) -> Result<Kept, Refusal> {
        let mut wanted = self.kept_for(shared).kept;
        match &own.starts_from {
            None => {}
            Some(ChosenStart::Automatic {}) => wanted.starting_point = None,
            Some(ChosenStart::Branch { reference }) => {
                wanted.starting_point = Some(reference.as_str().to_string());
            }
        }
        match &own.place {
            None => {}
            Some(ChosenPlace::Beside {}) => wanted.place = None,
            Some(ChosenPlace::Picked { id }) => {
                let picked = self.held().picked(id, shared);
                wanted.place = Some(picked.ok_or(Refusal::PlaceNotPicked)?);
            }
        }
        Ok(wanted)
    }

    /// Takes a folder the person picked in the system's own panel for tasks of this project, for one
    /// or to keep. Refused where no new folder can be made there.
    pub fn pick_place(&self, asked: &Path, folder: &Path) -> Result<PickedPlace, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let checkout = Checkout::granted(asked, &self.settings)?;
        let unusable = |folder: &Path, inside| Refusal::PlaceUnusable {
            folder: folder.to_path_buf(),
            inside,
        };
        let folder = real_path(folder).map_err(|_| unusable(folder, None))?;
        match stands(&folder, &self.settings) {
            Stands::Usable => {}
            Stands::Gone => return Err(unusable(&folder, None)),
            Stands::InsideAnother(inside) => return Err(unusable(&folder, Some(inside))),
        }
        let shared = checkout.shared();
        let mut held = self.held();
        let mut before = held.picked.iter();
        let is_it = |one: &&Picked| one.folder == folder && one.shared == shared;
        let id = before.find(is_it).map(|one| one.id);
        let id = id.unwrap_or_else(|| {
            let id = Uuid::new_v4();
            held.picked.push(Picked {
                id,
                shared: shared.to_path_buf(),
                folder: folder.clone(),
            });
            id
        });
        Ok(PickedPlace { id, folder })
    }

    /// What new tasks of the project start with now, and what they could start with.
    pub fn new_task_settings(&self, asked: &Path) -> Result<NewTaskChoices, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let checkout = Checkout::granted(asked, &self.settings)?;
        let Told {
            kept,
            found,
            unreadable,
        } = self.kept_for(checkout.shared());
        let branches = newest_branches(&checkout.git, MOST_BRANCHES);
        let branches = branches.ok_or(Refusal::NoRepository)?;
        let start = kept.starting_point.map(|reference| KeptBranch {
            is_there: branches.contains(&reference) || checkout.has_branch(&reference),
            branch: BranchToStartFrom::of(reference),
        });
        let automatic = starting_point(&checkout.git, checkout.shared(), self.settings.base_line);
        let place = kept.place.map(|folder| KeptFolder {
            stands: match stands(&folder, &self.settings) {
                Stands::Usable => PlaceStands::Usable,
                Stands::Gone => PlaceStands::Gone,
                Stands::InsideAnother(_) => PlaceStands::InsideAnother,
            },
            folder: folder.to_string_lossy().into_owned(),
        });
        let main = checkout.main(&self.settings);
        let beside = own_place(&main, &self.settings).ok();
        Ok(NewTaskChoices {
            file: found.into(),
            unreadable,
            starting_point: KeptStart {
                kept: start,
                automatic: automatic.map(|point| point.name),
                branches: branches.into_iter().map(BranchToStartFrom::of).collect(),
            },
            prefix: kept.prefix,
            place: KeptPlace {
                kept: place,
                beside: beside.map(|beside| beside.to_string_lossy().into_owned()),
            },
        })
    }

    /// What a press on `setting` would change. It writes nothing.
    pub fn setting_change(
        &self,
        asked: &Path,
        setting: &NewTaskSetting,
    ) -> Result<(SettingChange, SettingsFile), SettingNotKept> {
        terminals::all(&self.host).ok_or(SettingNotKept::NoProject)?;
        let checkout = Checkout::granted(asked, &self.settings);
        let checkout = checkout.map_err(|_| SettingNotKept::NoProject)?;
        let shared = checkout.shared().to_path_buf();
        let no_such = SettingNotKept::NoSuchChoice;
        let to = match setting {
            NewTaskSetting::StartingPoint { to } => Setting::StartingPoint(match to {
                ChosenStart::Automatic {} => None,
                ChosenStart::Branch { reference } => Some(reference.as_str().to_string()),
            }),
            NewTaskSetting::Prefix { to } => {
                let typed = to.as_ref().map(|text| text.as_str().trim());
                let typed = typed.filter(|text| !text.is_empty());
                let own = typed.map(|text| prefix(text).ok_or(SettingNotKept::PrefixRefused));
                Setting::Prefix(own.transpose()?)
            }
            NewTaskSetting::Place { to } => Setting::Place(match to {
                ChosenPlace::Beside {} => None,
                ChosenPlace::Picked { id } => Some(self.held().picked(id, &shared).ok_or(no_such)?),
            }),
            NewTaskSetting::Undo { id } => {
                let held = self.held();
                let mut undone = held.undone.iter();
                let is_it =
                    |one: &&Undone| one.id.to_string() == id.as_str() && one.shared == shared;
                undone.find(is_it).ok_or(no_such)?.setting.clone()
            }
        };
        let change = SettingChange {
            top: checkout.top,
            shared,
            setting: to,
            is_undo: matches!(setting, NewTaskSetting::Undo { .. }),
        };
        let file = self.check_setting(&change)?;
        Ok((change, file))
    }

    /// Whether what is to be kept is still there, and how the file is found: a
    /// damaged one takes nothing. What an undo brings back is looked at again as a task starts.
    pub fn check_setting(&self, change: &SettingChange) -> Result<SettingsFile, SettingNotKept> {
        if !change.is_undo {
            self.check_is_there(change)?;
        }
        Ok(self.how_settings_stand())
    }

    fn check_is_there(&self, change: &SettingChange) -> Result<(), SettingNotKept> {
        match &change.setting {
            Setting::StartingPoint(Some(reference)) => {
                let checkout = Checkout::granted(&change.top, &self.settings);
                let checkout = checkout.map_err(|_| SettingNotKept::NoProject)?;
                let is_there = checkout.has_branch(reference);
                is_there.then_some(()).ok_or(SettingNotKept::BranchGone)
            }
            Setting::Place(Some(place)) => match stands(place, &self.settings) {
                Stands::Usable => Ok(()),
                Stands::Gone | Stands::InsideAnother(_) => Err(SettingNotKept::PlaceUnusable),
            },
            Setting::StartingPoint(None) | Setting::Prefix(_) | Setting::Place(None) => Ok(()),
        }
    }

    /// Keeps it for the tasks that start from now on. Those made already stay as they are.
    pub fn keep_setting(&self, change: &SettingChange) -> Result<SettingUndo, SettingNotKept> {
        let settings = self.held.settings.get();
        let settings = settings.ok_or(SettingNotKept::NotSaved)?;
        let before = settings.keep(&change.shared, &change.setting)?;
        let id = Uuid::new_v4();
        let mut held = self.held();
        if held.undone.len() == MOST_UNDONE {
            held.undone.remove(0);
        }
        held.undone.push(Undone {
            id,
            shared: change.shared.clone(),
            setting: before,
        });
        Ok(SettingUndo(id.to_string()))
    }
}

impl Checkout {
    /// By its full name, exactly: nothing Git would read as another way to name a commit.
    fn has_branch(&self, reference: &str) -> bool {
        crate::project::is_branch_reference(reference)
            && self
                .git
                .run(&["show-ref", "--verify", "--quiet", "--", reference])
                .is_some_and(|answer| answer.success())
    }

    fn main(&self, settings: &super::Settings) -> PathBuf {
        let main = self
            .is_linked
            .then(|| main_checkout(&self.folders, settings));
        main.flatten().unwrap_or_else(|| self.top.clone())
    }
}
