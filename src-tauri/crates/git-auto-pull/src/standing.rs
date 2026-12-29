//! What Atlas remembers of each repository until it quits, and the one state it comes to.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use atlas_contract::Moment;

use crate::rules::{InWay, WaitsFor};
use crate::state::{AutoPullNeed, AutoPullNewsNow, AutoPullState, AutoPullStopped};

/// This many looks in a row that Git did not answer are told; one alone is a busy computer.
const UNREAD_TOLD_FROM: u8 = 3;

/// How the last look found `main`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Standing {
    NoOrigin,
    NoBranch,
    Current,
    Waits(WaitsFor, u32),
    Stopped(AutoPullStopped, u32),
}

#[derive(Debug, Clone, Default)]
pub(crate) struct OfRepository {
    pub(crate) folder: String,
    pub(crate) branch: Option<String>,
    pub(crate) standing: Option<Standing>,
    pub(crate) is_asking: bool,
    /// When Atlas last tried to ask origin, whatever came of it.
    pub(crate) tried_at: Option<Moment>,
    /// When origin last answered Atlas or another program.
    pub(crate) asked_at: Option<Moment>,
    pub(crate) no_answer_since: Option<Moment>,
    pub(crate) sign_in_since: Option<Moment>,
    /// The newest move and its commits, until it was seen.
    pub(crate) brought: Option<(Moment, u32)>,
    /// A move Git refused, by where it was to begin and to end: the same one is not tried again.
    pub(crate) refused: Option<(String, String, AutoPullStopped)>,
    unread: u8,
}

#[derive(Default)]
pub(crate) struct Standings {
    of: HashMap<PathBuf, OfRepository>,
    /// By which folder a page asked for each repository last.
    pub(crate) opened: HashMap<PathBuf, PathBuf>,
    /// The repository of each folder as a page spelled it.
    pub(crate) named: HashMap<String, PathBuf>,
    /// How often each was switched: a check that began before ends.
    switched: HashMap<PathBuf, u64>,
    told: HashMap<PathBuf, AutoPullState>,
    changes: u32,
    /// What Git wrote as it refused a move, for the check that began it.
    said: HashMap<PathBuf, String>,
}

impl Standings {
    pub(crate) fn git_said(&mut self, repository: &Path, line: String) {
        self.said.insert(repository.to_path_buf(), line);
    }

    pub(crate) fn take_said(&mut self, repository: &Path) -> Option<String> {
        self.said.remove(repository)
    }

    pub(crate) fn of(&self, repository: &Path) -> OfRepository {
        self.of.get(repository).cloned().unwrap_or_default()
    }

    /// Nothing for a repository that was switched since `switched`.
    pub(crate) fn change(
        &mut self,
        repository: &Path,
        switched: u64,
        change: impl FnOnce(&mut OfRepository),
    ) {
        if self.switched(repository) == switched {
            change(self.of.entry(repository.to_path_buf()).or_default());
        }
    }

    pub(crate) fn switched(&self, repository: &Path) -> u64 {
        self.switched.get(repository).copied().unwrap_or_default()
    }

    pub(crate) fn begins_anew(&mut self, repository: &Path) {
        self.of.remove(repository);
        *self.switched.entry(repository.to_path_buf()).or_default() += 1;
    }

    pub(crate) fn was_seen(&mut self, folder: &str) {
        let repository = self.named.get(folder);
        if let Some(of) = repository.and_then(|repository| self.of.get_mut(repository)) {
            of.brought = None;
        }
    }

    pub(crate) fn asks_anew(&mut self, folder: &str) {
        let repository = self.named.get(folder);
        if let Some(of) = repository.and_then(|repository| self.of.get_mut(repository)) {
            (of.sign_in_since, of.tried_at) = (None, None);
        }
    }

    pub(crate) fn keep_only(&mut self, is_checked: impl Fn(&Path) -> bool) {
        self.of.retain(|repository, _| is_checked(repository));
    }

    /// The news where a state is another one than was told last.
    pub(crate) fn news(&mut self) -> Option<AutoPullNewsNow> {
        let states = self.of.iter().map(|(at, of)| (at.clone(), of.state()));
        let states: HashMap<_, _> = states.collect();
        if states == self.told {
            return None;
        }
        self.told = states;
        self.changes = self.changes.wrapping_add(1);
        let mut needs_person: Vec<_> = self.of.values().filter_map(OfRepository::need).collect();
        needs_person.sort_by(|one, other| one.folders.cmp(&other.folders));
        Some(AutoPullNewsNow {
            changes: self.changes,
            needs_person,
        })
    }
}

impl OfRepository {
    /// Git did not answer. What was known stays, but not for ever.
    pub(crate) fn was_unread(&mut self) {
        self.unread = self.unread.saturating_add(1);
        if self.unread >= UNREAD_TOLD_FROM {
            self.standing = Some(Standing::Stopped(AutoPullStopped::Unread, 0));
        }
    }

    pub(crate) fn stands(&mut self, standing: Standing) {
        self.unread = 0;
        self.standing = Some(standing);
    }

    pub(crate) fn state(&self) -> AutoPullState {
        let before = self.at_rest();
        if self.is_asking || before.is_none() {
            let before = before.map(Box::new);
            return AutoPullState::Checking { before };
        }
        before.unwrap_or(AutoPullState::Off)
    }

    /// Without the ask under way. What only a person can end is told before a rule that ends by itself.
    fn at_rest(&self) -> Option<AutoPullState> {
        let standing = self.standing.as_ref()?;
        Some(match standing {
            Standing::NoOrigin => AutoPullState::NoOrigin,
            Standing::NoBranch => AutoPullState::NoBranch,
            _ if let Some(since) = self.sign_in_since => AutoPullState::SignIn { since_at: since },
            Standing::Stopped(because, commits) => AutoPullState::Stopped {
                because: because.clone(),
                commits: *commits,
            },
            Standing::Waits(what, commits) => waiting(what, *commits),
            Standing::Current => self.with_nothing_to_bring(),
        })
    }

    fn with_nothing_to_bring(&self) -> AutoPullState {
        if let Some(since) = self.no_answer_since {
            AutoPullState::NoAnswer { since_at: since }
        } else if let Some((at, commits)) = self.brought {
            AutoPullState::Brought { at, commits }
        } else {
            AutoPullState::Current
        }
    }

    fn need(&self) -> Option<AutoPullNeed> {
        let state = self.at_rest()?;
        let needs = matches!(
            state,
            AutoPullState::SignIn { .. } | AutoPullState::Stopped { .. }
        );
        needs.then(|| AutoPullNeed {
            folders: vec![self.folder.clone()],
            waits_since_at: None,
            branch: self.branch.clone().unwrap_or_default(),
            state,
        })
    }
}

fn waiting(what: &WaitsFor, commits: u32) -> AutoPullState {
    match what {
        WaitsFor::Unfinished(act) => AutoPullState::Unfinished { act: *act, commits },
        WaitsFor::Unsent(own) => AutoPullState::Unsent { own: *own, commits },
        WaitsFor::Files(files) => AutoPullState::Files {
            files: *files,
            commits,
        },
        WaitsFor::InWay(in_way) => AutoPullState::InWay {
            file: match in_way {
                InWay::File(file) => Some(file.clone()),
                InWay::NotForeseen => None,
            },
            commits,
        },
        WaitsFor::Agent => AutoPullState::Agent {
            is_waiting: false,
            commits,
        },
        WaitsFor::Quiet => AutoPullState::Moment { commits },
    }
}
