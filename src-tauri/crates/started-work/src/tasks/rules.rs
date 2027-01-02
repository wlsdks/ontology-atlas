//! The rules a task reads: its folder's own, or a version the person saved.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use agent_talk::program::ModelName;
use atlas_contract::{Millis, wire};
use confined_files::epoch_milliseconds;
use rule_versions::{
    IS_SUPPORTED_HERE, NotKept, NotLaid, NotRead, OfAProject, PLACE, ReadLocks, RuleVersions,
    Rules, SavedVersion, Unusable, UsualAnswer, VersionNumber, WhyNotRead, clear_in_turn,
    clear_left, files_of_the_copy, files_to_leave_out, has_copy, lay,
};
use terminal_host::OtherRules;

use super::{ForThisTask, Opens, StartedWork, Task, Uuid};
use crate::answers::{Phase, Place, Refusal, RulesUnusable, TaskTerminal, UnopenedAgent};
use crate::destination::Makes;
use crate::git::Git;
use crate::kept_lines::KeptRules;
use crate::project::Checkout;
use crate::terminals;

/// Which rules one task reads. A person who picks none has the usual ones of the model.
#[wire(input)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChosenRules {
    /// Those of the folder, also where the model has a usual version.
    Folder {},
    Version {
        number: u32,
    },
}

/// What a task is started with beside its account, each time again.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct RunsWith {
    pub(super) model: Option<ModelName>,
    /// None for the folder's own.
    pub(super) rules: Option<KeptRules>,
}

/// The versions of one project, and how its folder stands beside them.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedRules {
    /// Newest first.
    pub versions: Vec<SavedRulesVersion>,
    /// The number the next one gets.
    pub next: u32,
    pub folder: FolderRules,
    /// Whether a task can be started with one on this system.
    pub can_be_used_here: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedRulesVersion {
    pub number: u32,
    pub saved_at_ms: Millis,
    pub can_be_read: bool,
    /// The models whose next tasks start with it.
    pub usual_of: Vec<String>,
    /// The models of which the person said whether they take it from now on.
    pub answered_for: Vec<String>,
    /// A task on the list that has it, by its name. It cannot be deleted meanwhile.
    pub in_use_by: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FolderRules {
    /// It has none that Claude Code reads.
    Nothing {},
    /// As no version has them.
    New {},
    SameAs {
        number: u32,
    },
    /// They cannot be saved: this file keeps them from it.
    NotReadable {
        file: String,
        line: Option<u32>,
        why: WhyRulesNotRead,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyRulesNotRead {
    LeadsOutside,
    NamesASecret,
    TooLarge,
    Unreadable,
}

/// Why the list of saved versions says nothing.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RulesListUnread {
    Damaged,
    WrittenByNewerAtlas,
    Unreadable,
}

impl From<RulesUnusable> for RulesListUnread {
    fn from(why: RulesUnusable) -> Self {
        match why {
            RulesUnusable::Damaged => Self::Damaged,
            RulesUnusable::WrittenByNewerAtlas => Self::WrittenByNewerAtlas,
            _ => Self::Unreadable,
        }
    }
}

/// What `model` reads from now on.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UsualRules {
    Folder {},
    Version {
        number: u32,
    },
    /// The person was asked about this version and leaves the usual one as it is.
    NotThisOne {
        number: u32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RulesNotKept {
    /// The folder is in no repository the person opened.
    NoProject,
    NothingToSave,
    /// The pane names the file.
    NotReadable,
    NoSuchVersion,
    NoSuchModel,
    /// A model takes it, or a task on the list has it.
    InUse,
    FileUnread,
    NotSaved,
}

impl From<NotKept> for RulesNotKept {
    fn from(why: NotKept) -> Self {
        match why {
            NotKept::FileUnread => Self::FileUnread,
            NotKept::NotSaved => Self::NotSaved,
            NotKept::NoSuchVersion => Self::NoSuchVersion,
            NotKept::NothingToSave => Self::NothingToSave,
            NotKept::UsualOf(_) => Self::InUse,
        }
    }
}

impl From<NotRead> for FolderRules {
    fn from(found: NotRead) -> Self {
        Self::NotReadable {
            file: found.file,
            line: found.line.and_then(|line| line.try_into().ok()),
            why: match found.why {
                WhyNotRead::LeadsOutside => WhyRulesNotRead::LeadsOutside,
                WhyNotRead::NamesASecret => WhyRulesNotRead::NamesASecret,
                WhyNotRead::TooLarge => WhyRulesNotRead::TooLarge,
                WhyNotRead::Unreadable => WhyRulesNotRead::Unreadable,
            },
        }
    }
}

impl From<Unusable> for RulesUnusable {
    fn from(why: Unusable) -> Self {
        match why {
            Unusable::Gone => Self::Gone,
            Unusable::Damaged => Self::Damaged,
            Unusable::WrittenByNewerAtlas => Self::WrittenByNewerAtlas,
            Unusable::Unreadable => Self::Unreadable,
        }
    }
}

impl From<NotLaid> for RulesUnusable {
    fn from(why: NotLaid) -> Self {
        match why {
            NotLaid::ThroughLink => Self::ThroughLink,
            NotLaid::NoRoom => Self::NoRoom,
            NotLaid::InUse => Self::PlaceInUse,
            NotLaid::NotOurs => Self::PlaceTaken,
            NotLaid::WrittenIn => Self::CopyChanged,
            NotLaid::Refused => Self::NotWritten,
        }
    }
}

fn refused(version: VersionNumber, why: impl Into<RulesUnusable>) -> Refusal {
    Refusal::Rules {
        version: version.get(),
        why: why.into(),
    }
}

fn when(saved: &SavedVersion) -> Millis {
    Millis::of(u64::try_from(saved.saved_at_ms).unwrap_or_default())
}

impl StartedWork {
    /// Keeps the versions a person saves in `folder` from here on. Without this call there are none.
    pub fn keep_rules_in(&self, folder: &Path) {
        let _ = self.held.rules.set(RuleVersions::in_folder(folder));
    }

    /// The model and the rules of a task that starts now. A folder that is there already and a terminal alone
    /// have neither.
    pub(super) fn runs_with(
        &self,
        shared: &Path,
        own: &ForThisTask,
        makes: Makes,
    ) -> Result<RunsWith, Refusal> {
        if own.opens == Opens::Shell || makes == Makes::Nothing {
            return Ok(RunsWith::default());
        }
        let model = own.model.clone();
        // A program that cannot be kept from its folder's own rules reads those.
        let can_take_others = self.settings.of(own).leaves_out_since().is_some();
        let versions = self.held.rules.get();
        let versions = versions.filter(|_| IS_SUPPORTED_HERE && can_take_others);
        let version = match (own.rules, &model, versions) {
            (Some(ChosenRules::Version { number }), ..) => Some(VersionNumber::new(number)),
            (Some(ChosenRules::Folder {}), ..) | (None, None, _) | (None, _, None) => None,
            (None, Some(model), Some(versions)) => {
                let project = versions.of(shared);
                let project = project.map_err(|why| Refusal::Rules {
                    version: 0,
                    why: why.into(),
                })?;
                project.usual_of(model.as_str())
            }
        };
        let rules = version.map(|version| KeptRules {
            project: shared.to_path_buf(),
            version,
        });
        Ok(RunsWith { model, rules })
    }

    /// Lays the task's version into its folder, where it has one. Its caller is opening the agent.
    pub(super) fn lays_rules(&self, id: Uuid) -> Result<Option<OtherRules>, UnopenedAgent> {
        let (folder, account, rules) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
            task.rules_refused = None;
            task.is_cleared_of_rules = false;
            let account = task.account.as_ref();
            let account = account.map(|one| PathBuf::from(&one.folder));
            (task.folder.clone(), account, task.runs_with.rules.clone())
        };
        let Some(KeptRules { project, version }) = rules else {
            self.clears_the_way(&folder)?;
            return Ok(None);
        };
        let laid = self.laid_in(&folder, account.as_deref(), &project, version);
        if let Err(why) = laid
            && let Some(task) = self.held().find(id)
        {
            task.rules_refused = Some(why);
        }
        laid.map(Some)
            .map_err(|why| UnopenedAgent::Folder(refused(version, why)))
    }

    fn laid_in(
        &self,
        folder: &Path,
        account: Option<&Path>,
        project: &Path,
        version: VersionNumber,
    ) -> Result<OtherRules, RulesUnusable> {
        let versions = self.held.rules.get().ok_or(RulesUnusable::Unreadable)?;
        let rules = versions.rules(project, version)?;
        if self
            .tracks_the_place(folder)
            .ok_or(RulesUnusable::NotWritten)?
        {
            return Err(RulesUnusable::PlaceTaken);
        }
        let leaves_out = files_to_leave_out(folder).ok_or(RulesUnusable::NotWritten)?;
        let unwritten = files_of_the_copy(folder).ok_or(RulesUnusable::NotWritten)?;
        let locks = self.read_locks(folder, account);
        let locks = locks.map_err(|_| RulesUnusable::SettingsUnread)?;
        let rules = rules.that_may_be_read(folder, &locks);
        Ok(OtherRules {
            leaves_out,
            unwritten,
            laid: Arc::new(lay(folder, &rules)?),
        })
    }

    /// `Err` names the settings that could not be read.
    fn read_locks(&self, folder: &Path, account: Option<&Path>) -> Result<ReadLocks, String> {
        let denied = (self.settings.denied_reads)(folder, account)?;
        Ok(ReadLocks::of(denied.iter().map(String::as_str)))
    }

    /// What stands in the folder of the project now.
    fn rules_in(&self, checkout: &Checkout) -> Result<Rules, NotRead> {
        let locks = self.read_locks(&checkout.top, None);
        let locks = locks.map_err(|file| NotRead {
            file,
            line: None,
            why: WhyNotRead::Unreadable,
        })?;
        Rules::read(&checkout.top, &locks)
    }

    /// None where Git does not answer.
    fn tracks_the_place(&self, folder: &Path) -> Option<bool> {
        let git = Git::at(folder, (self.settings.environment)());
        let tracked = git.text(&["ls-files", "--cached", "-z", "--", &PLACE.join("/")]);
        tracked.map(|files| !files.is_empty())
    }

    /// An agent on its folder's own rules would read a copy that lies there as well.
    fn clears_the_way(&self, folder: &Path) -> Result<(), UnopenedAgent> {
        if !has_copy(folder) {
            return Ok(());
        }
        let cleared = match self.tracks_the_place(folder) {
            Some(true) => return Ok(()),
            Some(false) => clear_in_turn(folder).map_err(RulesUnusable::from),
            None => Err(RulesUnusable::NotWritten),
        };
        cleared.map_err(|why| UnopenedAgent::Folder(refused(VersionNumber::new(0), why)))
    }

    /// Has the task read its folder's own rules at every later start, where one can begin now.
    pub fn reads_the_folders_rules(&self, id: Uuid) -> Result<(), Refusal> {
        self.check_folder(id)?;
        self.check_account(id)?;
        {
            let mut held = self.held();
            let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            if task.is_opening {
                return Err(Refusal::Busy);
            }
            if !task.row(&terminals).can_continue {
                return Err(Refusal::AgentRuns);
            }
            task.runs_with.rules = None;
            task.rules_refused = None;
        }
        self.keep_on(id);
        Ok(())
    }

    /// Takes away what a run or a crash left of a task's copy, before the task is shown. Where somebody wrote in
    /// it, the task tells.
    pub(super) fn clear_left_rules(&self) {
        let Some(terminals) = terminals::all(&self.host) else {
            return;
        };
        let left: Vec<(Uuid, PathBuf)> = {
            let held = self.held();
            let tasks = held.tasks.iter();
            let may_have_left = tasks.filter(|task| task.may_have_left_rules(&terminals));
            may_have_left
                .map(|task| (task.id, task.folder.clone()))
                .collect()
        };
        for (id, folder) in left {
            // One that another Atlas uses, or that Git does not answer of, is looked at again.
            let left = if has_copy(&folder) {
                match self.tracks_the_place(&folder) {
                    Some(true) => Ok(()),
                    Some(false) => match self.clear_unless_taken(id, &folder) {
                        Some(cleared) => cleared,
                        None => continue,
                    },
                    None => continue,
                }
            } else {
                Ok(())
            };
            let is_changed = left == Err(NotLaid::WrittenIn);
            if !is_changed && left.is_err() {
                continue;
            }
            if let Some(task) = self.held().find(id)
                && !task.is_opening
            {
                task.is_cleared_of_rules = true;
                if is_changed && task.runs_with.rules.is_some() {
                    task.rules_refused = Some(RulesUnusable::CopyChanged);
                }
            }
        }
    }

    /// Clears the copy while nobody can claim the folder or open an agent in it; `None` where one did since
    /// the tasks were gathered.
    pub(super) fn clear_unless_taken(
        &self,
        id: Uuid,
        folder: &Path,
    ) -> Option<Result<(), NotLaid>> {
        let terminals = terminals::all(&self.host)?;
        let mut held = self.held();
        let is_free = held.find(id)?.may_have_left_rules(&terminals);
        is_free.then(|| clear_left(folder))
    }

    /// What is saved for the project `asked` is in, and how that folder stands beside it.
    pub fn saved_rules(&self, asked: &Path) -> Result<SavedRules, Refusal> {
        self.bring_back();
        let checkout = Checkout::granted(asked, &self.settings)?;
        let shared = checkout.shared();
        let versions = self.held.rules.get();
        let project = versions.map_or_else(|| Ok(OfAProject::default()), |all| all.of(shared));
        let project = project.map_err(|why| Refusal::Rules {
            version: 0,
            why: why.into(),
        })?;
        let folder = match self.rules_in(&checkout) {
            Err(found) => found.into(),
            Ok(rules) if rules.is_empty() => FolderRules::Nothing {},
            Ok(rules) => match versions.and_then(|all| all.same_as(&project, &rules)) {
                Some(number) => FolderRules::SameAs {
                    number: number.get(),
                },
                None => FolderRules::New {},
            },
        };
        let told = project.versions().iter().rev().map(|saved| {
            let number = saved.number;
            let names =
                |models: &mut dyn Iterator<Item = &str>| models.map(str::to_owned).collect();
            SavedRulesVersion {
                number: number.get(),
                saved_at_ms: when(saved),
                can_be_read: versions.is_some_and(|all| all.rules(shared, number).is_ok()),
                usual_of: names(&mut project.models_on(number)),
                answered_for: names(&mut project.models_answered(number)),
                in_use_by: self.task_with(shared, number),
            }
        });
        Ok(SavedRules {
            versions: told.collect(),
            next: project.next_number().get(),
            folder,
            can_be_used_here: IS_SUPPORTED_HERE,
        })
    }

    fn task_with(&self, project: &Path, version: VersionNumber) -> Option<String> {
        let held = self.held();
        let mut tasks = held.tasks.iter();
        let task = tasks.find(|task| {
            let rules = task.runs_with.rules.as_ref();
            rules.is_some_and(|rules| rules.version == version && rules.project == project)
        })?;
        Some(task.name.clone().unwrap_or_else(|| task.title.clone()))
    }

    /// Where the rules of `asked` are saved.
    fn rules_of(&self, asked: &Path) -> Result<(Checkout, &RuleVersions), RulesNotKept> {
        let checkout = Checkout::granted(asked, &self.settings);
        let checkout = checkout.map_err(|_| RulesNotKept::NoProject)?;
        let versions = self.held.rules.get().ok_or(RulesNotKept::NotSaved)?;
        Ok((checkout, versions))
    }

    /// The number a save of the folder's rules would answer with.
    pub fn next_rules(&self, asked: &Path) -> Result<u32, RulesNotKept> {
        let (checkout, versions) = self.rules_of(asked)?;
        let rules = self
            .rules_in(&checkout)
            .map_err(|_| RulesNotKept::NotReadable)?;
        if rules.is_empty() {
            return Err(RulesNotKept::NothingToSave);
        }
        let project = versions.of(checkout.shared());
        let project = project.map_err(|_| RulesNotKept::FileUnread)?;
        let same = versions.same_as(&project, &rules);
        Ok(same.unwrap_or_else(|| project.next_number()).get())
    }

    /// What `model` reads now, where `usual` can be said of it.
    pub fn check_rules(
        &self,
        asked: &Path,
        model: &str,
        usual: UsualRules,
    ) -> Result<Option<u32>, RulesNotKept> {
        let model = ModelName::read(model).ok_or(RulesNotKept::NoSuchModel)?;
        let (checkout, versions) = self.rules_of(asked)?;
        let project = versions.of(checkout.shared());
        let project = project.map_err(|_| RulesNotKept::FileUnread)?;
        let named = match usual {
            UsualRules::Folder {} => None,
            UsualRules::Version { number } | UsualRules::NotThisOne { number } => Some(number),
        };
        let is_saved = |number| {
            project
                .versions()
                .iter()
                .any(|one| one.number.get() == number)
        };
        if named.is_some_and(|number| !is_saved(number)) {
            return Err(RulesNotKept::NoSuchVersion);
        }
        Ok(project.usual_of(model.as_str()).map(VersionNumber::get))
    }

    /// When the version was saved, where it is there and nobody uses it.
    pub fn check_unused(&self, asked: &Path, number: u32) -> Result<Millis, RulesNotKept> {
        self.bring_back();
        let (checkout, versions) = self.rules_of(asked)?;
        let project = versions.of(checkout.shared());
        let project = project.map_err(|_| RulesNotKept::FileUnread)?;
        let number = VersionNumber::new(number);
        let saved = project.versions().iter().find(|one| one.number == number);
        let saved = saved.ok_or(RulesNotKept::NoSuchVersion)?;
        let is_used = project.models_on(number).next().is_some()
            || self.task_with(checkout.shared(), number).is_some();
        (!is_used).then(|| when(saved)).ok_or(RulesNotKept::InUse)
    }

    /// Saves the rules that stand in the folder now, and answers with their number.
    pub fn save_rules(&self, asked: &Path) -> Result<u32, RulesNotKept> {
        let (checkout, versions) = self.rules_of(asked)?;
        let rules = self
            .rules_in(&checkout)
            .map_err(|_| RulesNotKept::NotReadable)?;
        let now = epoch_milliseconds(SystemTime::now());
        Ok(versions.save(checkout.shared(), &rules, now)?.get())
    }

    /// For the tasks of `model` that start from now on. Those that are there keep their own.
    pub fn use_rules(
        &self,
        asked: &Path,
        model: &str,
        usual: UsualRules,
    ) -> Result<(), RulesNotKept> {
        let model = ModelName::read(model).ok_or(RulesNotKept::NoSuchModel)?;
        let (checkout, versions) = self.rules_of(asked)?;
        let (shared, model) = (checkout.shared(), model.as_str());
        let answer =
            |number, answer| versions.answer(shared, model, VersionNumber::new(number), answer);
        match usual {
            UsualRules::Folder {} => versions.set_usual(shared, model, None),
            UsualRules::Version { number } => answer(number, UsualAnswer::FromNowOn),
            UsualRules::NotThisOne { number } => answer(number, UsualAnswer::JustThisOnce),
        }?;
        Ok(())
    }

    pub fn delete_rules(&self, asked: &Path, number: u32) -> Result<(), RulesNotKept> {
        self.check_unused(asked, number)?;
        let (checkout, versions) = self.rules_of(asked)?;
        Ok(versions.delete(checkout.shared(), VersionNumber::new(number))?)
    }
}

impl Task {
    fn may_have_left_rules(&self, all: &[TaskTerminal]) -> bool {
        let mut own = all.iter().filter(|one| self.terminals.contains(&one.id));
        !self.is_cleared_of_rules
            && !self.may_be_held()
            && !self.is_opening
            && !self.is_folder_claimed
            && !own.any(terminals::holds_agent)
            && self.phase == Phase::Ready
            && matches!(&self.looked, Some(looked) if looked.place == Place::There)
    }
}
