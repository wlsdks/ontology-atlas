//! One check of a repository: origin is asked where that is due, and `main` moves where nothing holds it
//! back.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use act_door::{OnStep, RuleHalt};
use atlas_contract::{Act, Budget};
use confined_files::repository_folder;
use git_calls::repo::find_repo_root;
use git_calls::running::Part;
use git_calls::turn::{claims_of, lands_beside_the_persons_own};
use granted_vault::GrantedVault;

use crate::AutoPull;
use crate::looking::{Found, Main, Place, Seen, find_main, look};
use crate::operations::{MainForward, MainForwardInput};
use crate::origin::{Asked, ask_origin, fetched_by_another, was_reached_after};
use crate::rules::{WaitsFor, waits_for};
use crate::schedule::{is_due, newer};
use crate::standing::{OfRepository, Standing};
use crate::state::AutoPullStopped;

/// One check, for as long as its switch stays as it is.
struct Check<'a> {
    of: &'a AutoPull,
    repository: &'a Path,
    switched: u64,
    /// The folder on Atlas's list, and the worktree around it.
    folder: PathBuf,
    top: PathBuf,
}

impl AutoPull {
    /// One check of every repository that is on. Those off Atlas's list are left out.
    pub(crate) fn check_all(&self) {
        let on = match self.0.switches.all() {
            Ok(on) => on,
            Err(error) => {
                log::warn!("auto-pull: its switches were not read: {}", error.kind());
                BTreeMap::default()
            }
        };
        let granted = on.iter().filter_map(|(repository, folder)| {
            let found = self.granted_folder(repository, folder)?;
            Some((repository, found))
        });
        let granted: Vec<_> = granted.collect();
        self.standings()
            .keep_only(|repository| granted.iter().any(|(on, _)| *on == repository));
        for (repository, (folder, top)) in granted {
            let switched = self.standings().switched(repository);
            // Switched off since the file was read.
            if !self.is_on(repository) {
                continue;
            }
            Check {
                of: self,
                repository,
                switched,
                folder,
                top,
            }
            .run();
        }
        self.tell();
    }

    /// A folder of `repository` that the person grants now, with the worktree around it: the one a page
    /// opened last, or the one that was open when the switch was pressed.
    fn granted_folder(&self, repository: &Path, kept: &Path) -> Option<(PathBuf, PathBuf)> {
        let opened = self.standings().opened.get(repository).cloned();
        let mut folders = opened.iter().map(PathBuf::as_path).chain([kept]);
        folders.find_map(|folder| {
            let granted = GrantedVault::named_or_code(&folder.to_string_lossy()).ok()?;
            let top = find_repo_root(&granted).ok()??;
            // Another repository may stand there now, for which nobody pressed the switch.
            let is_it = repository_folder(&top) == repository;
            is_it.then(|| (granted.to_path_buf(), top))
        })
    }

    /// Publishes what changed since the last time.
    pub(crate) fn tell(&self) {
        // Held until it is published, so that no older news comes after.
        let mut standings = self.standings();
        if let Some(news) = standings.news()
            && let Err(error) = self.0.news.publish(news)
        {
            log::warn!("auto-pull: its news were not told: {error}");
        }
    }
}

impl Check<'_> {
    fn run(&self) {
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
        let mut standings = self.of.standings();
        standings.change(self.repository, self.switched, change);
    }

    fn known(&self) -> OfRepository {
        self.of.standings().of(self.repository)
    }

    fn check(&self) -> Result<Standing, String> {
        let main = match self.main()? {
            Ok(main) => main,
            Err(standing) => return Ok(standing),
        };
        let is_beside = lands_beside_the_persons_own(&self.top);
        let asked = is_beside.then(|| self.ask_if_due(&main));
        let main = match self.main()? {
            Ok(main) => main,
            Err(standing) => return Ok(standing),
        };
        let standing = self.bring_in(main)?;
        let because = match asked {
            _ if standing != Standing::Current => return Ok(standing),
            None => AutoPullStopped::WritesOverBranches,
            Some(Some(Asked::BySettings)) => AutoPullStopped::RepositorySettings,
            Some(None) if self.is_stopped_by_settings() => AutoPullStopped::RepositorySettings,
            Some(_) => return Ok(standing),
        };
        Ok(Standing::Stopped(because, 0))
    }

    /// Asked for in vain, and not due again yet.
    fn is_stopped_by_settings(&self) -> bool {
        let settings = AutoPullStopped::RepositorySettings;
        self.known().standing == Some(Standing::Stopped(settings, 0))
    }

    /// `main` as it is now, or why the switch cannot act.
    fn main(&self) -> Result<Result<Main, Standing>, String> {
        let (branch, found) = match find_main(&self.top)? {
            Found::NoOrigin => (None, Err(Standing::NoOrigin)),
            Found::NoBranch { branch } => (branch, Err(Standing::NoBranch)),
            Found::Main(main) => (Some(main.branch.clone()), Ok(main)),
        };
        self.change(|of| {
            of.folder = self.folder.to_string_lossy().into_owned();
            of.branch = branch;
        });
        Ok(found)
    }

    /// What came of asking origin; `None` where it was not asked.
    fn ask_if_due(&self, main: &Main) -> Option<Asked> {
        let now = self.of.clock();
        let of_another = fetched_by_another(self.repository, main);
        let known = self.known();
        if let Some(since) = known.sign_in_since {
            if !was_reached_after(self.repository, since) {
                return None;
            }
            self.change(|of| of.sign_in_since = None);
        }
        self.change(|of| {
            of.asked_at = newer(of.asked_at, of_another);
            if newer(of.no_answer_since, of_another) == of_another {
                of.no_answer_since = None;
            }
        });
        if !is_due(now, known.tried_at, of_another) {
            return None;
        }
        let claims = claims_of(&self.top, Part::Remote);
        // A press is at the remote now: the next minute sees what came of it.
        let turn = self.of.0.door.turn_now(claims).ok()?;
        self.change(|of| of.is_asking = true);
        self.of.tell();
        let is_switched = || self.of.standings().switched(self.repository) != self.switched;
        let asked = ask_origin(&turn, &self.top, &|| turn.is_awaited() || is_switched());
        drop(turn);
        let ended = self.of.clock();
        self.change(|of| {
            of.is_asking = false;
            if asked != Asked::Stopped {
                of.tried_at = Some(now);
            }
            match asked {
                Asked::Answered => {
                    of.asked_at = Some(ended);
                    of.no_answer_since = None;
                }
                Asked::SignInRefused => of.sign_in_since = Some(ended),
                Asked::NoAnswer => of.no_answer_since = of.no_answer_since.or(Some(ended)),
                Asked::BySettings | Asked::Stopped => {}
            }
        });
        Some(asked)
    }

    fn look(&self, main: Main) -> Result<Seen, String> {
        look(&self.top, main, self.of.clock(), &*self.of.0.has_agent)
    }

    fn bring_in(&self, main: Main) -> Result<Standing, String> {
        let seen = self.look(main)?;
        if let Some(standing) = self.held_back(&seen) {
            return Ok(standing);
        }
        let known = self.known().refused;
        if let Some((from, to, because)) = known
            && (&from, &to) == (&seen.main.commit, &seen.main.origins)
        {
            return Ok(Standing::Stopped(because, seen.behind));
        }
        let halted = self.move_forward();
        let Ok(now) = self.main()? else {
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
        // Whatever changed between the looks is told as the rule it is.
        let again = self.look(now)?;
        if let Some(standing) = self.held_back(&again) {
            return Ok(standing);
        }
        let because = match halted {
            Halted::ByNobody => return Ok(Standing::Waits(WaitsFor::Quiet, again.behind)),
            Halted::NotRecorded => AutoPullStopped::NotRecorded,
            Halted::ByGit(said) => {
                let because = AutoPullStopped::GitRefused {
                    said: Some(said).filter(|said| !said.is_empty()),
                };
                let (from, to) = (seen.main.commit, seen.main.origins);
                self.change(|of| of.refused = Some((from, to, because.clone())));
                because
            }
        };
        Ok(Standing::Stopped(because, again.behind))
    }

    /// `None` lets `main` move.
    fn held_back(&self, seen: &Seen) -> Option<Standing> {
        let commits = seen.behind;
        if commits == 0 {
            return Some(Standing::Current);
        }
        if let Some(rule) = waits_for(&seen.facts, self.of.clock()) {
            return Some(Standing::Waits(rule, commits));
        }
        let shown = |folder: &PathBuf| folder.to_string_lossy().into_owned();
        let because = match &seen.main.place {
            Place::In(_) | Place::Nowhere => return None,
            Place::Several(folders) => AutoPullStopped::OpenTwice {
                folders: folders.iter().map(shown).collect(),
            },
            Place::Gone(folder) => AutoPullStopped::FolderGone {
                folder: shown(folder),
            },
        };
        Some(Standing::Stopped(because, commits))
    }

    fn move_forward(&self) -> Halted {
        self.change(|of| of.refused = None);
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
            Ok(()) => match self.of.standings().take_said(self.repository) {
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

/// Why `main` did not move.
enum Halted {
    /// Something changed since the look, or somebody else is at work there.
    ByNobody,
    NotRecorded,
    /// With the first line it wrote.
    ByGit(String),
}
