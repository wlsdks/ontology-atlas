//! One check of a repository: origin is asked where that is due, and `main` moves where nothing holds it
//! back.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, MutexGuard};

use act_door::{OnStep, RuleHalt};
use atlas_contract::{Act, Budget, Moment, Operation};
use confined_files::{is_within, real_path, repository_folder};
use git_calls::repo::find_repo_root;
use git_calls::runner::run_git;
use git_calls::running::Part;
use git_calls::turn::{claims_of, lands_beside_the_persons_own};
use git_calls::worktree_places::{admin_ids_by_worktree, main_folder};
use granted_vault::{GrantedVault, chosen_folders};

use crate::AutoPull;
use crate::half_move::{Left, left_by};
use crate::kept::Agreed;
use crate::looking::{Found, Lack, Main, Place, Seen, as_shown, find_main, lock_at, look};
use crate::operations::{MainForward, MainForwardInput};
use crate::origin::{Asked, LONGEST, ask_origin, fetched_by_another, held_lock, was_reached_after};
use crate::rules::{WaitsFor, waits_for};
use crate::schedule::{is_due, newer};
use crate::standing::{OfRepository, RefusedMove, Standing, UNREAD_TOLD_FROM};
use crate::state::AutoPullStopped;
use masked_words::masked;

/// One check, for as long as its switch stays as it is.
pub(crate) struct Check {
    of: AutoPull,
    pub(crate) repository: PathBuf,
    switched: u64,
    agreed: Agreed,
    /// The folder on Atlas's list, and the worktree around it.
    folder: PathBuf,
    top: PathBuf,
}

/// How the repository stands before a move is thought of.
enum Now {
    Main(Main),
    /// Origin's branch is not here. Only origin can say whether it is anywhere.
    WithoutOrigins {
        origin_url: String,
        branch: String,
    },
    CannotAct(Standing),
}

impl AutoPull {
    /// One check of every repository that is on, one after another.
    #[cfg(test)]
    pub(crate) fn check_all(&self) {
        for check in self.checks() {
            check.run();
        }
    }

    /// A check for each repository that is on. Those off Atlas's list are left out.
    pub(crate) fn checks(&self) -> Vec<Check> {
        let on = match self.0.switches.all() {
            Ok(on) => on,
            Err(error) => {
                log::warn!("auto-pull: its switches were not read: {}", error.kind());
                BTreeMap::default()
            }
        };
        let checks = on.into_iter().filter_map(|(repository, agreed)| {
            let listed = listed_folders(&repository);
            let (folder, top) = self.granted_folder(&repository, &agreed.folder, &listed)?;
            let switched = self.standings().switched(&repository);
            self.standings().listed.insert(repository.clone(), listed);
            // Switched off since the file was read.
            let is_on = self.agreed(&repository).as_ref() == Some(&agreed);
            is_on.then(|| Check {
                of: self.clone(),
                repository,
                switched,
                agreed,
                folder,
                top,
            })
        });
        let checks: Vec<_> = checks.collect();
        self.standings()
            .keep_only(|repository| checks.iter().any(|check| check.repository == repository));
        self.tell();
        checks
    }

    /// A folder of `repository` that the person grants now, with the worktree around it: the one a page
    /// opened last, the one that was open when the switch was pressed, or any other on Atlas's list, as a
    /// worktree goes once its work is done.
    fn granted_folder(
        &self,
        repository: &Path,
        kept: &Path,
        listed: &[PathBuf],
    ) -> Option<(PathBuf, PathBuf)> {
        let opened = self.standings().opened.get(repository).cloned();
        let known = opened.iter().map(PathBuf::as_path).chain([kept]);
        let mut folders = known.chain(listed.iter().map(PathBuf::as_path));
        folders.find_map(|folder| {
            let granted = GrantedVault::named_or_code(&folder.to_string_lossy()).ok()?;
            let top = find_repo_root(&granted).ok()??;
            // Another repository may stand there now, for which nobody pressed the switch.
            let is_it = repository_folder(&top) == repository;
            let plain = || real_path(&granted).unwrap_or_else(|_| granted.to_path_buf());
            is_it.then(|| (plain(), top))
        })
    }

    /// Publishes what changed since the last time.
    pub(crate) fn tell(&self) {
        let now = self.clock();
        // Held until it is published, so that no older news comes after.
        let mut standings = self.standings();
        if let Some(news) = standings.news(now)
            && let Err(error) = self.0.news.publish(news)
        {
            log::warn!("auto-pull: its news were not told: {error}");
        }
    }
}

/// The folders on Atlas's list that lie in a worktree of `repository`. Its own record names the worktrees, so
/// no folder of another project is read.
fn listed_folders(repository: &Path) -> Vec<PathBuf> {
    let linked = admin_ids_by_worktree(repository).into_keys();
    let tops: Vec<_> = main_folder(repository).into_iter().chain(linked).collect();
    let mut folders = chosen_folders();
    folders.retain(|folder| {
        tops.iter().any(|top| is_within(top, folder)) && repository_folder(folder) == repository
    });
    folders
}

impl Check {
    pub(crate) fn run(&self) {
        let checked = self.check();
        self.change(|of| match checked {
            Ok(standing) => of.stands(standing),
            Err(error) => {
                log::warn!("auto-pull: a repository was not read: {error}");
                of.was_unread();
            }
        });
        self.of.tell();
    }

    fn change(&self, change: impl FnOnce(&mut OfRepository)) {
        let now = self.of.clock();
        let mut standings = self.of.standings();
        standings.change(&self.repository, self.switched, now, change);
    }

    fn known(&self) -> OfRepository {
        self.of.standings().of(&self.repository)
    }

    fn check(&self) -> Result<Standing, String> {
        let mut looks = Some(self.of.looks_alone());
        let is_beside = lands_beside_the_persons_own(&self.top);
        let now = self.now()?;
        if is_beside {
            self.ask_if_due(&now, &mut looks);
        }
        let standing = match self.now()? {
            Now::Main(main) => self.bring_in(main)?,
            Now::WithoutOrigins { .. } => {
                // Origin may have it, and something here keeps it from being stored.
                let is_kept_out = |because: &AutoPullStopped| {
                    matches!(
                        because,
                        AutoPullStopped::OriginRefused { .. } | AutoPullStopped::LockLeft { .. }
                    )
                };
                let known = self.known().ask_stopped.map(|(because, _)| because);
                let because = known.filter(is_kept_out);
                Standing::Stopped(because.unwrap_or(AutoPullStopped::BranchGone), 0)
            }
            Now::CannotAct(standing) => standing,
        };
        Ok(match standing {
            Standing::Current if !is_beside => {
                Standing::Stopped(AutoPullStopped::WritesOverBranches, 0)
            }
            standing => standing,
        })
    }

    /// `main` as it is now, or why the switch cannot act on what the person agreed to.
    fn now(&self) -> Result<Now, String> {
        let found = find_main(&self.top)?;
        let (url, branch) = match &found {
            Found::NoOrigin => (None, None),
            Found::Lacks {
                origin_url, branch, ..
            } => (Some(origin_url), branch.clone()),
            Found::Main(main) => (Some(&main.origin_url), Some(main.branch.clone())),
        };
        let differs = if url.is_some_and(|url| !self.agreed.is_from(url)) {
            Some(AutoPullStopped::OtherAddress)
        } else {
            let other = branch.filter(|now| *now != self.agreed.branch);
            other.map(|branch| AutoPullStopped::OtherBranch { branch })
        };
        self.change(|of| {
            of.folder = self.folder.to_string_lossy().into_owned();
            of.branch = Some(self.agreed.branch.clone());
        });
        if let Some(differs) = differs {
            return Ok(Now::CannotAct(Standing::Stopped(differs, 0)));
        }
        Ok(match found {
            Found::Main(main) => Now::Main(main),
            Found::NoOrigin => Now::CannotAct(Standing::NoOrigin),
            Found::Lacks {
                origin_url,
                what: Lack::Origins,
                ..
            } => Now::WithoutOrigins {
                origin_url,
                branch: self.agreed.branch.clone(),
            },
            Found::Lacks {
                what: Lack::Following,
                ..
            } => Now::CannotAct(Standing::NotFollowing),
            Found::Lacks { .. } => Now::CannotAct(Standing::NoBranch),
        })
    }

    /// `looks` is given back while origin is asked, so that a slow one holds up no other repository.
    fn ask_if_due<'a>(&'a self, now: &Now, looks: &mut Option<MutexGuard<'a, ()>>) {
        let (origin_url, branch, of_another) = match now {
            Now::Main(main) => {
                let of_another = fetched_by_another(&self.repository, main);
                (&main.origin_url, &main.branch, of_another)
            }
            Now::WithoutOrigins { origin_url, branch } => (origin_url, branch, None),
            Now::CannotAct(_) => return,
        };
        self.change(|of| of.was_fetched(of_another));
        if let Some(since) = self.known().sign_in_since {
            if !was_reached_after(&self.repository, origin_url, since) {
                return;
            }
            // A push says that they are signed in, and nothing of what origin has.
            let is_fetched = of_another.is_some_and(|at| at.epoch_ms() >= since.epoch_ms());
            self.change(|of| {
                of.sign_in_since = None;
                of.is_ask_due |= !is_fetched;
            });
        }
        let known = self.known();
        let is_too_slow = matches!(known.ask_stopped, Some((AutoPullStopped::TooSlow, _)));
        let is_due = is_due(self.of.clock(), known.tried_at, of_another) && !is_too_slow;
        if !(is_due || known.is_ask_due) {
            return;
        }
        // A press is at the remote now: the next minute sees what came of it.
        let Ok(turn) = self.of.0.door.turn_now(claims_of(&self.top, Part::Remote)) else {
            let now = self.of.clock();
            self.change(|of| of.was_not_asked(now));
            return;
        };
        self.change(|of| of.is_asking = true);
        self.of.tell();
        *looks = None;
        let is_switched = || self.of.standings().switched(&self.repository) != self.switched;
        let stop = || turn.is_awaited() || is_switched();
        let [first, second, last] = self.of.0.longest;
        let longest = match known.too_long {
            0 => first,
            1 => second,
            _ => last,
        };
        let asked = ask_origin(&turn, &self.top, branch, longest, &stop);
        drop(turn);
        *looks = Some(self.of.looks_alone());
        let ended = self.of.clock();
        self.change(|of| of.was_asked(asked, ended));
    }

    fn look(&self, main: Main) -> Result<Seen, String> {
        look(&self.top, main, self.of.clock(), &*self.of.0.agent_in)
    }

    fn bring_in(&self, main: Main) -> Result<Standing, String> {
        let seen = self.look(main)?;
        if let Some(standing) = self.held_back(&seen)? {
            return Ok(standing);
        }
        let known = self.known();
        if let Some(refused) = &known.refused
            && (&refused.from, &refused.to) == (&seen.main.commit, &seen.main.origins)
            && !known.is_move_due
        {
            return Ok(refused.stops(seen.behind));
        }
        let halted = self.move_forward();
        let Now::Main(now) = self.now()? else {
            return Ok(Standing::Waits(WaitsFor::Quiet, seen.behind));
        };
        if now.commit == seen.main.origins {
            let at = self.of.clock();
            self.change(|of| {
                of.brought = Some((at, seen.behind));
                of.refused = None;
            });
            return Ok(Standing::Current);
        }
        let again = self.look(now)?;
        let halted = match halted {
            Halted::ByGit(said) => self.after_git_refused(&seen, &again, said)?,
            halted => halted,
        };
        // Whatever changed between the looks is told as the rule it is.
        if let Some(standing) = self.held_back(&again)? {
            return Ok(standing);
        }
        Ok(match halted {
            Halted::ByNobody => Standing::Waits(WaitsFor::Quiet, again.behind),
            Halted::ByLock(file) => {
                Standing::Stopped(AutoPullStopped::LockLeft { file }, again.behind)
            }
            Halted::NotRecorded => Standing::Stopped(AutoPullStopped::NotRecorded, again.behind),
            Halted::ByGit(said) => {
                let said = Some(said).filter(|said| !said.is_empty());
                Standing::Stopped(AutoPullStopped::GitRefused { said }, again.behind)
            }
        })
    }

    /// Whether the refusal stays, which is then remembered, or comes from what somebody did meanwhile.
    fn after_git_refused(&self, seen: &Seen, now: &Seen, said: String) -> Result<Halted, String> {
        let (from, to) = (&seen.main.commit, &seen.main.origins);
        let left = match &now.main.place {
            Place::In(folder) if now.main.commit == *from => left_by(folder, from, to)?,
            _ => Left::default(),
        };
        let is_the_persons = left.by_the_move.is_empty() && left.has_others;
        let lock = held_lock(&said).filter(|_| left.by_the_move.is_empty());
        let held = lock.as_deref().and_then(lock_at);
        if let Some(lock) = held.filter(|lock| lock.was_left(self.of.clock())) {
            return Ok(Halted::ByLock(lock.file));
        }
        // Somebody opened the branch since it was looked at.
        let is_open_now = said.contains("refusing to fetch into");
        if is_the_persons || lock.is_some() || is_open_now {
            return Ok(Halted::ByNobody);
        }
        // A person reads it from here on.
        let said = masked(&said);
        let refused = RefusedMove {
            from: from.clone(),
            to: to.clone(),
            said: Some(said.clone()).filter(|said| !said.is_empty()),
        };
        self.change(|of| of.refused = Some(refused));
        Ok(Halted::ByGit(said))
    }

    /// `None` lets `main` move.
    fn held_back(&self, seen: &Seen) -> Result<Option<Standing>, String> {
        let commits = seen.behind;
        if commits == 0 {
            return Ok(Some(Standing::Current));
        }
        if let Some(rule) = waits_for(&seen.facts, self.of.clock()) {
            if matches!(rule, WaitsFor::Files(_))
                && let Some(half) = self.half_written(&seen.main)?
            {
                return Ok(Some(Standing::Stopped(half, commits)));
            }
            self.dates_oldest(&seen.main);
            return Ok(Some(Standing::Waits(rule, commits)));
        }
        let shown = |folder: &PathBuf| as_shown(folder);
        let because = match &seen.main.place {
            Place::In(_) | Place::Nowhere => return Ok(None),
            Place::Several(folders) => AutoPullStopped::OpenTwice {
                folders: folders.iter().map(shown).collect(),
            },
            Place::Gone(folder) => AutoPullStopped::FolderGone {
                folder: shown(folder),
            },
            Place::OtherCase { folder, branch } => AutoPullStopped::OtherCase {
                folder: shown(folder),
                branch: branch.clone(),
            },
        };
        Ok(Some(Standing::Stopped(because, commits)))
    }

    /// Where a move that did not end left each changed file. After a quit the log alone knows of it.
    fn half_written(&self, main: &Main) -> Result<Option<AutoPullStopped>, String> {
        let Place::In(folder) = &main.place else {
            return Ok(None);
        };
        let known = self.known().refused;
        let known = known.or_else(|| self.cut_off_by_a_quit(&main.commit));
        let Some(refused) = known.filter(|refused| refused.from == main.commit) else {
            return Ok(None);
        };
        let left = left_by(folder, &refused.from, &refused.to)?;
        let is_all = !left.has_others && !left.by_the_move.is_empty();
        Ok(is_all.then_some(AutoPullStopped::HalfWritten {
            files: left.by_the_move,
            said: refused.said,
        }))
    }

    fn cut_off_by_a_quit(&self, from: &str) -> Option<RefusedMove> {
        let unended = self.of.0.door.unended().ok()?;
        unended.iter().rev().find_map(|line| {
            let word = |key: &str| line.will.get(key)?.as_str();
            let is_it = line.act == MainForward::NAME
                && line.is_in_repository_of(&self.top) == Some(true)
                && word("before") == Some(from);
            is_it.then_some(RefusedMove {
                from: from.to_string(),
                to: word("after")?.to_string(),
                said: None,
            })
        })
    }

    /// When the oldest commit that waits was made: a wait of days is told also after a start of Atlas.
    fn dates_oldest(&self, main: &Main) {
        let is_known =
            |(from, to, _): &(String, String, i64)| (from, to) == (&main.commit, &main.origins);
        if self.known().oldest.as_ref().is_some_and(is_known) {
            return;
        }
        let range = format!("{}..{}", main.commit, main.origins);
        let out = run_git(&self.top, &["log", "--format=%ct", &range, "--"]).ok();
        let times = out.iter().flat_map(|out| out.stdout.lines());
        if let Some(oldest) = times.filter_map(|at| at.parse().ok()).min() {
            let of = (main.commit.clone(), main.origins.clone(), oldest);
            self.change(|it| it.oldest = Some(of));
        }
    }

    fn move_forward(&self) -> Halted {
        self.change(|of| (of.refused, of.is_move_due) = (None, false));
        let Some(input) = MainForwardInput::of(&self.folder) else {
            return Halted::ByNobody;
        };
        let budget = Budget::of(MainForward::DEADLINE);
        let is_unwritten = Arc::new(AtomicBool::new(false));
        let heard = Arc::clone(&is_unwritten);
        let on_step: OnStep = Box::new(move |step| {
            heard.fetch_or(step.disk_error().is_some(), Ordering::Relaxed);
        });
        let performer = Arc::new(self.of.clone());
        let door = &self.of.0.door;
        match door.by_rule::<MainForward, _>(&performer, input, &budget, &on_step) {
            Ok(()) if is_unwritten.load(Ordering::Relaxed) => Halted::NotRecorded,
            Ok(()) => match self.of.standings().take_said(&self.repository) {
                Some(said) => Halted::ByGit(said),
                None => Halted::ByNobody,
            },
            Err(RuleHalt::Refused(refused)) => {
                log::warn!("auto-pull: main was not moved: {}", refused.code());
                match refused.code() {
                    "cannot-record" | "cannot-lock-record" | "another-atlas" => Halted::NotRecorded,
                    _ => Halted::ByNobody,
                }
            }
            Err(RuleHalt::NotOffered(_)) => Halted::ByNobody,
        }
    }
}

impl RefusedMove {
    fn stops(&self, commits: u32) -> Standing {
        let said = self.said.clone();
        Standing::Stopped(AutoPullStopped::GitRefused { said }, commits)
    }
}

impl OfRepository {
    /// Another program fetched at `at`: origin can be reached, and what is new is here.
    fn was_fetched(&mut self, at: Option<Moment>) {
        self.asked_at = newer(self.asked_at, at);
        let is_after = |since: Moment| at.is_some_and(|at| at.epoch_ms() >= since.epoch_ms());
        if self.no_answer_since.is_some_and(is_after) {
            self.no_answer_since = None;
        }
        if self.tried_at.is_some_and(is_after) {
            self.too_long = 0;
        }
        if self.unasked_since.is_some_and(is_after) {
            (self.unasked_since, self.unread_asks) = (None, 0);
        }
        // The repository's settings keep Atlas from asking all the same.
        let ends = |(because, since): &(AutoPullStopped, Moment)| {
            *because != AutoPullStopped::CannotAsk && is_after(*since)
        };
        if self.ask_stopped.as_ref().is_some_and(ends) {
            self.ask_stopped = None;
        }
    }

    /// A check was due and origin did not hear of it. The next minute tries again.
    fn was_not_asked(&mut self, now: Moment) {
        self.unasked_since.get_or_insert(now);
    }

    fn was_asked(&mut self, asked: Asked, ended: Moment) {
        self.is_asking = false;
        if asked == Asked::Stopped {
            self.was_not_asked(ended);
            return;
        }
        if asked == Asked::Unread {
            self.was_not_asked(ended);
            self.unread_asks = self.unread_asks.saturating_add(1);
            if self.unread_asks >= UNREAD_TOLD_FROM {
                self.ask_stopped = Some((AutoPullStopped::Unread, ended));
            }
            return;
        }
        (self.unasked_since, self.unread_asks) = (None, 0);
        self.tried_at = Some(ended);
        self.is_ask_due = false;
        if asked != Asked::TooLong {
            self.too_long = 0;
        }
        let no_answer_since = self.no_answer_since.take();
        let stopped = match asked {
            Asked::Answered => {
                self.asked_at = Some(ended);
                None
            }
            Asked::HasNoSuchBranch => {
                self.asked_at = Some(ended);
                Some(AutoPullStopped::BranchGone)
            }
            Asked::SignInRefused => {
                self.sign_in_since = Some(ended);
                None
            }
            Asked::NoAnswer => {
                self.no_answer_since = no_answer_since.or(Some(ended));
                None
            }
            Asked::BySettings => Some(AutoPullStopped::CannotAsk),
            Asked::Refused(said) => Some(AutoPullStopped::OriginRefused { said }),
            Asked::Locked(Some(lock)) if lock.was_left(ended) => {
                Some(AutoPullStopped::LockLeft { file: lock.file })
            }
            // Its holder is done in a moment.
            Asked::Locked(_) => {
                self.is_ask_due = true;
                self.was_not_asked(ended);
                None
            }
            Asked::TooLong => {
                self.too_long = self.too_long.saturating_add(1);
                self.no_answer_since = no_answer_since.or(Some(ended));
                (usize::from(self.too_long) >= LONGEST.len()).then_some(AutoPullStopped::TooSlow)
            }
            Asked::Stopped | Asked::Unread => None,
        };
        self.ask_stopped = stopped.map(|because| (because, ended));
    }
}

/// Why `main` did not move.
enum Halted {
    /// Something changed since the look, or somebody else is at work there.
    ByNobody,
    NotRecorded,
    /// Its Git died.
    ByLock(String),
    /// With the first line it wrote.
    ByGit(String),
}
