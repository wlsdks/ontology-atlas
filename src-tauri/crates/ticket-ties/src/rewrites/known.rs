//! What the kept book says of the tickets there are now.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io;

use hardened_git::CommitId;
use work_tickets::TicketNumber;

use crate::git::GitFailed;
use crate::read::{Tie, Ties};

use super::kept::{Book, CameToMain, Ends, Reach, Step, StepLines, Written};
use super::owners::{Owners, Turn};
use super::{Rewrite, Rewrites, Told, Work};

/// The commits a ticket names, as Git spells them.
pub(super) struct Named {
    pub base: CommitId,
    pub commit: CommitId,
    pub landed: Option<CommitId>,
}

impl Named {
    pub(super) fn by(tie: &Tie) -> Result<Self, Work> {
        let (Some(base), Some(commit)) = (&tie.base, &tie.commit) else {
            return Err(Work::NoCommits);
        };
        let id = |text: &str| CommitId::new(text).ok_or(Work::NotInGit);
        let landed = tie.landed.as_ref().map(|landed| id(&landed.commit));
        Ok(Self {
            base: id(base)?,
            commit: id(commit)?,
            landed: landed.transpose()?,
        })
    }
}

pub(super) struct Known<'k> {
    book: &'k Book,
    ties: &'k Ties,
    reaches: BTreeMap<TicketNumber, Result<&'k Reach, Work>>,
    owners: Owners,
    /// What more than one ticket names as the commit it came to main as.
    shared: HashSet<&'k str>,
}

impl<'k> Known<'k> {
    pub(super) fn of(book: &'k Book, ties: &'k Ties, lost: &HashSet<TicketNumber>) -> Self {
        let id = |number| book.commits.id(number);
        let with_ends = |reach: &'k Reach| {
            let Ends {
                base,
                commit,
                landed,
            } = reach.ends;
            ((id(base), id(commit), landed.map(id)), reach)
        };
        let by_ends: HashMap<_, _> = book.reaches.iter().map(with_ends).collect();
        let reach_of = |tie: &Tie| {
            let named = Named::by(tie)?;
            if lost.contains(&tie.number) {
                return Err(Work::NotInGit);
            }
            let landed = named.landed.as_ref().map(CommitId::as_str);
            let ends = (named.base.as_str(), named.commit.as_str(), landed);
            by_ends.get(&ends).copied().ok_or(Work::NotReadYet)
        };
        let tickets = ties.tickets.iter();
        let reaches: BTreeMap<_, _> = tickets.map(|tie| (tie.number, reach_of(tie))).collect();
        let found = reaches.iter();
        let found = found.filter_map(|(number, reach)| Some((*number, reach.ok()?)));
        let owners = Owners::of(book.commits.count(), found);
        Self {
            book,
            ties,
            reaches,
            owners,
            shared: named_twice(ties),
        }
    }

    pub(super) fn reach_of(&self, number: TicketNumber) -> Result<&'k Reach, Work> {
        let reach = self.reaches.get(&number).copied();
        reach.unwrap_or(Err(Work::NoCommits))
    }

    /// Whether the commit it came to main as tells nothing of its lines.
    fn is_untold(&self, reach: &Reach) -> bool {
        match reach.came {
            CameToMain::InPart(_) => true,
            CameToMain::Squashed(landed) => self.shared.contains(self.book.commits.id(landed.0)),
            CameToMain::Whole | CameToMain::OneByOne => false,
        }
    }

    /// The steps that hold the ticket's own work and no other's.
    pub(super) fn steps_of(&self, number: TicketNumber) -> Result<Vec<Step>, Work> {
        let reach = self.reach_of(number)?;
        let is_own = |written: &&Written| self.owners.owner(written.0) == Some(number);
        let step_to = |written: &Written| {
            let after = written.0;
            let before = written.1.ok_or(Work::NotInGit)?;
            Ok(Step { before, after })
        };
        match &reach.came {
            _ if self.is_untold(reach) => Err(Work::Untold),
            CameToMain::Squashed(written) | CameToMain::InPart(written) => {
                let own = Some(written).filter(is_own);
                own.into_iter().map(step_to).collect()
            }
            CameToMain::Whole if reach.written().all(|one| is_own(&one)) => {
                let whole = Step {
                    before: reach.ends.base,
                    after: reach.ends.commit,
                };
                let has_work = reach.written().next().is_some();
                Ok(has_work.then_some(whole).into_iter().collect())
            }
            CameToMain::Whole | CameToMain::OneByOne => {
                reach.written().filter(is_own).map(step_to).collect()
            }
        }
    }

    pub(super) fn in_use(&self) -> (HashSet<Ends>, HashSet<Step>) {
        let ends = self.reaches.values().flatten().map(|reach| reach.ends);
        let steps = self
            .reaches
            .keys()
            .flat_map(|number| self.steps_of(*number));
        (ends.collect(), steps.flatten().collect())
    }

    pub(super) fn told(
        &self,
        asked: &[TicketNumber],
        not_kept: Option<io::Error>,
        git_failed: Option<GitFailed>,
    ) -> Rewrites {
        let mut rewrites = Vec::new();
        let ties = asked.iter().filter_map(|number| self.ties.tie(*number));
        let told = ties.map(|tie| Told {
            number: tie.number,
            work: self.work_of(tie, &mut rewrites).unwrap_or_else(|why| why),
        });
        Rewrites {
            tickets: told.collect(),
            rewrites,
            not_kept,
            git_failed,
        }
    }

    fn work_of(&self, tie: &Tie, rewrites: &mut Vec<Rewrite>) -> Result<Work, Work> {
        let steps = self.steps_of(tie.number)?;
        let lines = steps.iter().map(|step| self.book.steps.get(step));
        let lines: Vec<&StepLines> = lines.collect::<Option<_>>().ok_or(Work::NotReadYet)?;
        let added: u32 = lines.iter().map(|step| step.added).sum();
        let mut of_each: BTreeMap<TicketNumber, u32> = BTreeMap::new();
        for (commit, count) in lines.iter().flat_map(|step| &step.replaced) {
            if let Some(owner) = self.owners.owner(*commit) {
                *of_each.entry(owner).or_default() += count;
            }
        }
        let its_own = of_each.remove(&tie.number).unwrap_or(0);
        let turn = Turn::of(tie);
        let is_earlier =
            |of: TicketNumber| self.ties.tie(of).is_some_and(|one| Turn::of(one) < turn);
        let is_told = |of: TicketNumber| self.reach_of(of).is_ok_and(|one| !self.is_untold(one));
        let of_each = of_each.into_iter();
        for (of, lines) in of_each.filter(|(of, _)| is_earlier(*of) && is_told(*of)) {
            let by = tie.number;
            rewrites.push(Rewrite { of, by, lines });
        }
        Ok(Work::Added(added.saturating_sub(its_own)))
    }
}

fn named_twice(ties: &Ties) -> HashSet<&str> {
    let mut named = HashSet::new();
    let landed = ties.tickets.iter().filter_map(|tie| tie.landed.as_ref());
    let landed = landed.map(|landed| landed.commit.as_str());
    landed.filter(|commit| !named.insert(*commit)).collect()
}
