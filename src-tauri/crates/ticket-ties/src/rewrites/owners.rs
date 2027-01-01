//! Whose a commit is, and which of two tickets is the later one.

use atlas_contract::Moment;
use work_tickets::TicketNumber;

use crate::read::Tie;

use super::kept::{CameToMain, CommitNumber, Reach};

/// How close a commit is to a ticket, the closest first. A branch that took in the work of others has their
/// commits too, but not on its own line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Nearness {
    OnItsLine { commits_on_it: usize },
    Within { commits: usize },
}

/// By the number of the commit.
pub(super) struct Owners(Vec<Option<(Nearness, TicketNumber)>>);

impl Owners {
    /// Of `commits` commits. Of two tickets as near, the one with the lower number has it.
    pub(super) fn of<'r>(
        commits: usize,
        reaches: impl Iterator<Item = (TicketNumber, &'r Reach)>,
    ) -> Self {
        let mut nearest = vec![None; commits];
        let mut offer = |commit: CommitNumber, nearness: Nearness, number: TicketNumber| {
            if let Some(nearest) = nearest.get_mut(commit.index()) {
                let offered = (nearness, number);
                if nearest.is_none_or(|known| offered < known) {
                    *nearest = Some(offered);
                }
            }
        };
        for (number, reach) in reaches {
            let on_its_line = Nearness::OnItsLine {
                commits_on_it: reach.chain.len(),
            };
            for written in &reach.chain {
                offer(written.0, on_its_line, number);
            }
            let within = Nearness::Within {
                commits: reach.chain.len() + reach.beside.len(),
            };
            for written in &reach.beside {
                offer(written.0, within, number);
            }
            match (reach.came, reach.ends.landed) {
                (CameToMain::Squashed(written) | CameToMain::InPart(written), _) => {
                    offer(written.0, Nearness::OnItsLine { commits_on_it: 1 }, number);
                }
                // Main has the ticket's own commit, which no other ticket that names it can be nearer to.
                (_, Some(landed)) if reach.chain.iter().any(|one| one.0 == landed) => {
                    offer(landed, Nearness::OnItsLine { commits_on_it: 0 }, number);
                }
                _ => {}
            }
        }
        Self(nearest)
    }

    pub(super) fn owner(&self, commit: CommitNumber) -> Option<TicketNumber> {
        let nearest = self.0.get(commit.index()).copied().flatten();
        nearest.map(|(_, number)| number)
    }
}

/// When a ticket's work came to main, the earliest first. One merge may bring several at once: then the one that
/// began later is the later one. What has not come yet will come after all that has.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Turn {
    Landed {
        at: Option<i64>,
        began: Option<i64>,
        number: TicketNumber,
    },
    Open {
        began: Option<i64>,
        number: TicketNumber,
    },
}

impl Turn {
    pub(super) fn of(tie: &Tie) -> Self {
        let number = tie.number;
        let began = tie.began.map(Moment::epoch_ms);
        match &tie.landed {
            Some(landed) => Self::Landed {
                at: landed.at.map(Moment::epoch_ms).or(began),
                began,
                number,
            },
            None => Self::Open { began, number },
        }
    }
}
