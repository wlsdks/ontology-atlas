use std::path::Path;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};
use git_calls::changed::{Changed, changed_and_said};
use git_calls::repo::checked_out_ref;
use git_calls::running::Part;
use git_calls::turn::claims_of;
use granted_vault::AskedVault;

use crate::AutoPull;
use crate::act_failure::AutoPullFailure;
use crate::looking::{Found, Main, Place, Seen, find_main, is_written_elsewhere, look, says_yes};
use crate::origin::NO_OTHER_ADDRESS;
use crate::reading::Asked;
use crate::rules::waits_for;

/// `main` moved forward to the commit origin's was last fetched at. A rule begins it (`checking`), and it
/// is refused where the switch is off, whoever asks.
pub(crate) struct MainForward;

#[wire(input)]
pub(crate) struct MainForwardInput {
    pub(crate) vault_path: AskedVault,
}

impl MainForwardInput {
    /// The rule asks as the page does: a folder is granted at each look.
    pub(crate) fn of(folder: &Path) -> Option<Self> {
        let vault_path = serde_json::from_value(folder.to_string_lossy().into()).ok()?;
        Some(Self { vault_path })
    }
}

impl Operation for MainForward {
    const NAME: &'static str = "main_forward";
    const SUMMARY: &'static str = "Moves main forward to origin's main, where Auto-pull is on and no rule of it holds main back.";
}

impl Act for MainForward {
    type Input = MainForwardInput;
    type Shown = ();
    type Did = ();
    type Failure = AutoPullFailure;
}

pub(crate) struct Move {
    asked: Asked,
    to: Main,
}

impl AutoPull {
    fn look_for_move(&self, asked: &Asked) -> Result<Seen, AutoPullFailure> {
        let agreed = self.agreed(&asked.repository);
        let agreed = agreed.ok_or(AutoPullFailure::NothingToMove)?;
        let stopped = |_| AutoPullFailure::GitStopped;
        let Found::Main(main) = find_main(&asked.top).map_err(stopped)? else {
            return Err(AutoPullFailure::NothingToMove);
        };
        if main.branch != agreed.branch || !agreed.is_from(&main.origin_url) {
            return Err(AutoPullFailure::NothingToMove);
        }
        let now = self.clock();
        let seen = look(&asked.top, main, now, &*self.0.agent_in).map_err(stopped)?;
        let has_a_place = matches!(seen.main.place, Place::In(_) | Place::Nowhere);
        if seen.behind > 0 && has_a_place && waits_for(&seen.facts, now).is_none() {
            Ok(seen)
        } else {
            Err(AutoPullFailure::NothingToMove)
        }
    }
}

/// The line of Git that names the error, where it warned of something else before. As Git wrote it: a lock
/// is read from it, and `after_git_refused` masks what a person is told.
fn why(said: &str) -> Option<String> {
    let is_error = |line: &&str| line.starts_with("fatal: ") || line.starts_with("error: ");
    let error = said.lines().map(str::trim).find(is_error);
    let first = || said.lines().map(str::trim).find(|line| !line.is_empty());
    error.or_else(first).map(str::to_owned)
}

/// Whether the branch `name` holds `commit`, also where somebody added to it since.
fn has(top: &Path, name: &str, commit: &str) -> Result<bool, String> {
    says_yes(top, &["merge-base", "--is-ancestor", commit, name])
}

impl Performs<MainForward> for AutoPull {
    type Target = Move;
    type Seen = Seen;
    const ONLY_MOVES_A_BRANCH_FORWARD: bool = true;

    fn offer(&self, input: MainForwardInput, _: &Budget) -> OfferOf<MainForward, Self> {
        let asked = Asked::of(&input.vault_path).map_err(Halt::Refused)?;
        let seen = self.look_for_move(&asked).map_err(Halt::Refused)?;
        let to = seen.main.clone();
        Ok(Offered {
            shown: (),
            targets: vec![(Move { asked, to }, seen)],
        })
    }

    fn look(&self, target: &Move) -> Result<Seen, AutoPullFailure> {
        self.look_for_move(&target.asked)
    }

    fn recorded(target: &Move, seen: &Seen) -> Record {
        Record::default()
            .in_repository(&target.asked.top)
            .name("branch", &target.to.branch)
            .name("before", &target.to.commit)
            .name("after", &target.to.origins)
            .number("commits", seen.behind.into())
    }

    fn perform(&self, cleared: Cleared<'_, Move, Seen>) -> Became<(), AutoPullFailure> {
        let Move { asked, to } = cleared.target();
        let name = format!("refs/heads/{}", to.branch);
        let tip = || {
            let found = find_main(&asked.top).ok();
            found.is_some_and(|found| matches!(found, Found::Main(now) if now.commit == to.origins))
        };
        if is_written_elsewhere(&asked.top, &name) != Ok(false) {
            return Became::NotDone(AutoPullFailure::NothingToMove);
        }
        let (ended, said) = if let Place::In(folder) = &to.place {
            // Read last: a merge moves whichever branch the folder is on.
            if !checked_out_ref(folder).is_ok_and(|on| on.as_ref() == Some(&name)) {
                return Became::NotDone(AutoPullFailure::NothingToMove);
            }
            // With no commit of its own nothing is merged, so what the person's settings say of a merge
            // must not turn it into one.
            let options = format!("branch.{}.mergeOptions=", to.branch);
            let merge = [
                "-c",
                &options,
                "-c",
                "pull.twohead=ort",
                "-c",
                "submodule.recurse=false",
                "merge",
                "--quiet",
                "--ff-only",
                "--no-squash",
                "--no-autostash",
                "--no-overwrite-ignore",
                &to.origins,
            ];
            changed_and_said(cleared.turn(), folder, &merge, tip)
        } else {
            // Unlike `update-ref`, Git refuses this where a folder opened the branch meanwhile, and where
            // the branch got a commit of its own.
            let refspec = format!("{}:{name}", to.origins);
            let fetch = [
                "-c",
                NO_OTHER_ADDRESS,
                "fetch",
                "--quiet",
                "--no-write-fetch-head",
                "--no-tags",
                "--no-prune",
                "--no-recurse-submodules",
                "--upload-pack=git-upload-pack",
                ".",
                &refspec,
            ];
            changed_and_said(cleared.turn(), &asked.top, &fetch, tip)
        };
        match ended {
            // A folder that left `main` since the last look had its new branch moved.
            Changed::Done => match has(&asked.top, &name, &to.origins) {
                Ok(true) => Became::Done(()),
                Ok(false) => Became::NotDone(AutoPullFailure::NothingToMove),
                Err(_) => Became::Unknown,
            },
            Changed::CannotTell(true) => Became::Done(()),
            Changed::CannotTell(false) => {
                self.standings().git_said(&asked.repository, String::new());
                Became::Unknown
            }
            Changed::NotDone => {
                let line = why(&said).unwrap_or_default();
                self.standings().git_said(&asked.repository, line);
                Became::NotDone(AutoPullFailure::GitStopped)
            }
        }
    }

    fn claims(targets: &[(Move, Seen)]) -> Vec<Claim> {
        let folder = |(target, _): &(Move, Seen)| match &target.to.place {
            Place::In(folder) => claims_of(folder, Part::Work),
            _ => claims_of(&target.asked.top, Part::Work),
        };
        targets.iter().flat_map(folder).collect()
    }
}
