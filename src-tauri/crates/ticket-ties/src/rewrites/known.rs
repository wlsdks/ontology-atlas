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
            let landed = named.landed.as_ref().map(CommitId::as_str);
            let ends = (named.base.as_str(), named.commit.as_str(), landed);
            match by_ends.get(&ends) {
                Some(reach) => Ok(*reach),
                None if lost.contains(&tie.number) => Err(Work::NotInGit),
                None => Err(Work::NotReadYet),
            }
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
        }
    }

    pub(super) fn tie(&self, number: TicketNumber) -> Option<&'k Tie> {
        let tickets = &self.ties.tickets;
        let at = tickets.binary_search_by_key(&number, |tie| tie.number);
        tickets.get(at.ok()?)
    }

    pub(super) fn reach_of(&self, number: TicketNumber) -> Result<&'k Reach, Work> {
        let reach = self.reaches.get(&number).copied();
        reach.unwrap_or(Err(Work::NoCommits))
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
            CameToMain::Squashed(written) => {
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
        let ties = asked.iter().filter_map(|number| self.tie(*number));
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
        let is_earlier = |of: TicketNumber| self.tie(of).is_some_and(|one| Turn::of(one) < turn);
        for (of, lines) in of_each.into_iter().filter(|(of, _)| is_earlier(*of)) {
            let by = tie.number;
            rewrites.push(Rewrite { of, by, lines });
        }
        Ok(Work::Added(added.saturating_sub(its_own)))
    }
}
