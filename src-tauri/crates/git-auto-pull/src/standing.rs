//! What Atlas remembers of each repository until it quits, and the one state it comes to.

use std::collections::{HashMap, HashSet};
use std::mem::{Discriminant, discriminant};
use std::path::{Path, PathBuf};

use atlas_contract::Moment;

use crate::rules::{AgentThere, InWay, WaitsFor};
use crate::state::{AutoPullNeed, AutoPullNewsNow, AutoPullState, AutoPullStopped};

/// This many looks in a row that Git did not answer are told; one alone is a busy computer.
pub(crate) const UNREAD_TOLD_FROM: u8 = 3;
/// A wait that only a person ends is told once it held for this long,
const LONG_WAIT_MS: i64 = 60 * 60_000;
/// and the oldest commit that waits is older than this. A file edited a minute ago is nobody's task.
const OLD_COMMIT_SECONDS: i64 = 24 * 60 * 60;

/// How the last look found `main`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Standing {
    NoOrigin,
    NoBranch,
    NotFollowing,
    Current,
    Waits(WaitsFor, u32),
    Stopped(AutoPullStopped, u32),
}

/// A move Git refused or did not end.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RefusedMove {
    pub(crate) from: String,
    pub(crate) to: String,
    /// The first line Git wrote.
    pub(crate) said: Option<String>,
}

/// One wait or stop. The number of files or commits in it may change on the way.
type WaitKind = (
    Discriminant<AutoPullState>,
    Option<Discriminant<AutoPullStopped>>,
    bool,
);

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
    /// The same one is not tried again, unless a person asks.
    pub(crate) refused: Option<RefusedMove>,
    /// The next check asks origin, however lately somebody did.
    pub(crate) is_ask_due: bool,
    /// A person asked, so a move Git refused is tried once more.
    pub(crate) is_move_due: bool,
    /// Since when a check of origin is due that did not reach it, for a reason that ends by itself.
    pub(crate) unasked_since: Option<Moment>,
    /// How many times in a row Git did not say whether a fetch is safe.
    pub(crate) unread_asks: u8,
    /// How many tries in a row ran out of time.
    pub(crate) too_long: u8,
    /// Why the last ask got nothing, where neither the network nor the sign-in is the reason.
    pub(crate) ask_stopped: Option<(AutoPullStopped, Moment)>,
    waits: Option<(WaitKind, Moment)>,
    /// The commits a wait holds back, from and to, and when the oldest was made, in seconds.
    pub(crate) oldest: Option<(String, String, i64)>,
    unread: u8,
}

#[derive(Default)]
pub(crate) struct Standings {
    of: HashMap<PathBuf, OfRepository>,
    /// By which folder a page asked for each repository last.
    pub(crate) opened: HashMap<PathBuf, PathBuf>,
    /// The folders of each on Atlas's list, whether or not a page asked for them since the start.
    pub(crate) listed: HashMap<PathBuf, Vec<PathBuf>>,
    /// The repository of each folder as a page spelled it.
    pub(crate) named: HashMap<String, PathBuf>,
    /// How often each was switched: a check that began before ends.
    switched: HashMap<PathBuf, u64>,
    told: (HashMap<PathBuf, AutoPullState>, Vec<AutoPullNeed>),
    changes: u32,
    /// What Git wrote as it refused a move, for the check that began it.
    said: HashMap<PathBuf, String>,
    /// Those to look at before their minute is over, and those a check is at.
    pub(crate) wanted: HashSet<PathBuf>,
    under_way: HashSet<PathBuf>,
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
        now: Moment,
        change: impl FnOnce(&mut OfRepository),
    ) {
        if self.switched(repository) == switched {
            let of = self.of.entry(repository.to_path_buf()).or_default();
            change(of);
            of.dates_its_wait(now);
        }
    }

    /// Whether a check of `repository` begins: one at a time, and only a wanted one unless `each` is due.
    pub(crate) fn begins(&mut self, repository: &Path, each: bool) -> bool {
        if self.under_way.contains(repository) || !(each || self.wanted.contains(repository)) {
            return false;
        }
        self.wanted.remove(repository);
        self.under_way.insert(repository.to_path_buf())
    }

    /// Whether it is wanted again.
    pub(crate) fn ends(&mut self, repository: &Path) -> bool {
        self.under_way.remove(repository);
        self.wanted.contains(repository)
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

    /// By a folder as a page spelled it, or as a need did.
    fn repository_of(&self, folder: &str) -> Option<PathBuf> {
        let is_it = |(at, of): &(&PathBuf, &OfRepository)| {
            let listed = self.listed.get(*at).into_iter().flatten();
            of.folder == folder
                || listed
                    .map(PathBuf::as_path)
                    .any(|it| it == Path::new(folder))
        };
        let kept = || self.of.iter().find(is_it).map(|(at, _)| at);
        self.named.get(folder).or_else(kept).cloned()
    }

    /// The next look at it is due at once.
    pub(crate) fn wants(&mut self, folder: &str) -> Option<PathBuf> {
        let repository = self.repository_of(folder)?;
        self.wanted.insert(repository.clone());
        Some(repository)
    }

    pub(crate) fn asks_anew(&mut self, folder: &str) {
        let Some(repository) = self.wants(folder) else {
            return;
        };
        if let Some(of) = self.of.get_mut(&repository) {
            of.sign_in_since = None;
            (of.is_ask_due, of.is_move_due) = (true, true);
        }
    }

    pub(crate) fn keep_only(&mut self, is_checked: impl Fn(&Path) -> bool) {
        self.of.retain(|repository, _| is_checked(repository));
    }

    /// The news where a state is another one than was told last.
    pub(crate) fn news(&mut self, now: Moment) -> Option<AutoPullNewsNow> {
        let states = self.of.iter().map(|(at, of)| (at.clone(), of.state()));
        let states: HashMap<_, _> = states.collect();
        let needs = (self.of.iter()).filter_map(|(at, of)| of.need(self.folders_of(at, of), now));
        let mut needs_person: Vec<_> = needs.collect();
        needs_person.sort_by(|one, other| one.folders.cmp(&other.folders));
        let tells = (states, needs_person.clone());
        if tells == self.told {
            return None;
        }
        self.told = tells;
        self.changes = self.changes.wrapping_add(1);
        Some(AutoPullNewsNow {
            changes: self.changes,
            needs_person,
        })
    }
}

impl Standings {
    /// Each one that a page named, the one the check goes through, and the others on Atlas's list.
    fn folders_of(&self, repository: &Path, of: &OfRepository) -> Vec<String> {
        let named = self.named.iter().filter(|(_, at)| *at == repository);
        let named = named.map(|(folder, _)| folder.clone());
        let listed = self.listed.get(repository).into_iter().flatten();
        let listed = listed.map(|folder| folder.to_string_lossy().into_owned());
        let mut folders: Vec<_> = named.chain([of.folder.clone()]).chain(listed).collect();
        folders.sort_unstable();
        folders.dedup();
        folders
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
        let is_unknown = self.unasked_since.is_some() || self.unread > 0;
        // Both say that `main` holds what origin has.
        let says_all_is_here = matches!(
            before,
            Some(AutoPullState::Current | AutoPullState::Brought { .. })
        );
        let is_due = is_unknown && says_all_is_here;
        if self.is_asking || is_due || before.is_none() {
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
            Standing::NotFollowing => AutoPullState::NotFollowing,
            // The sign-in belongs to what was agreed to.
            Standing::Stopped(
                because @ (AutoPullStopped::OtherAddress | AutoPullStopped::OtherBranch { .. }),
                commits,
            ) => stopped(because, *commits),
            _ if let Some(since) = self.sign_in_since => AutoPullState::SignIn { since_at: since },
            Standing::Stopped(because, commits) => stopped(because, *commits),
            Standing::Waits(what, commits) => waiting(what, *commits),
            Standing::Current => return self.with_nothing_to_bring(),
        })
    }

    /// `None` before origin ever answered: that `main` holds all of it is not known then.
    fn with_nothing_to_bring(&self) -> Option<AutoPullState> {
        Some(if let Some((because, _)) = &self.ask_stopped {
            stopped(because, 0)
        } else if let Some(since) = self.no_answer_since {
            AutoPullState::NoAnswer { since_at: since }
        } else if let Some((at, commits)) = self.brought {
            AutoPullState::Brought { at, commits }
        } else {
            self.asked_at?;
            AutoPullState::Current
        })
    }

    /// Since when the present wait or stop holds.
    pub(crate) fn waits_since(&self) -> Option<Moment> {
        self.waits.map(|(_, since)| since)
    }

    fn dates_its_wait(&mut self, now: Moment) {
        let kind = self.at_rest().as_ref().and_then(wait_kind);
        self.waits = kind.map(|kind| match self.waits {
            Some((before, since)) if before == kind => (kind, since),
            _ => (kind, now),
        });
    }

    fn need(&self, folders: Vec<String>, now: Moment) -> Option<AutoPullNeed> {
        let state = self.at_rest()?;
        let is_long = || {
            let waited = now.epoch_ms() - self.waits_since()?.epoch_ms();
            let (_, _, oldest) = self.oldest.as_ref()?;
            let age = now.epoch_ms().div_euclid(1_000) - oldest;
            Some(waited >= LONG_WAIT_MS && age > OLD_COMMIT_SECONDS)
        };
        let needs = match &state {
            AutoPullState::Stopped { because, .. } => *because != AutoPullStopped::CannotAsk,
            AutoPullState::SignIn { .. } => true,
            AutoPullState::Unfinished { .. }
            | AutoPullState::Unsent { .. }
            | AutoPullState::Files { .. }
            | AutoPullState::InWay { .. }
            | AutoPullState::Agent {
                is_waiting: true, ..
            } => is_long() == Some(true),
            _ => false,
        };
        needs.then(|| AutoPullNeed {
            folders,
            waits_since_at: self.waits_since(),
            branch: self.branch.clone().unwrap_or_default(),
            state,
        })
    }
}

/// `None` for a state that is neither a wait nor a stop.
fn wait_kind(state: &AutoPullState) -> Option<WaitKind> {
    let because = match state {
        AutoPullState::Stopped { because, .. } => Some(discriminant(because)),
        AutoPullState::SignIn { .. }
        | AutoPullState::Unfinished { .. }
        | AutoPullState::Unsent { .. }
        | AutoPullState::Files { .. }
        | AutoPullState::InWay { .. }
        | AutoPullState::Agent { .. }
        | AutoPullState::Moment { .. } => None,
        _ => return None,
    };
    let is_waiting = matches!(state, AutoPullState::Agent { is_waiting, .. } if *is_waiting);
    Some((discriminant(state), because, is_waiting))
}

fn stopped(because: &AutoPullStopped, commits: u32) -> AutoPullState {
    AutoPullState::Stopped {
        because: because.clone(),
        commits,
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
        WaitsFor::Agent(there) => AutoPullState::Agent {
            is_waiting: *there == AgentThere::WaitsForAnswer,
            commits,
        },
        WaitsFor::LeftLock(file) => {
            let file = file.clone();
            stopped(&AutoPullStopped::LockLeft { file }, commits)
        }
        WaitsFor::Settings => stopped(&AutoPullStopped::RepositorySettings, commits),
        WaitsFor::Quiet => AutoPullState::Moment { commits },
    }
}
