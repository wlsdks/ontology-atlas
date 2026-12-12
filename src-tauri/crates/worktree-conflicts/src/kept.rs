//! Answers kept between two reads of one repository, in memory only. What two commits decide
//! holds until one of them moves, so a read after no commit moved tries no merge again.

use std::collections::{HashMap, HashSet};

use hardened_git::CommitId;

use crate::branches::BranchChanges;
use crate::trial::Verdict;

pub(crate) type CommitPair = (CommitId, CommitId);

/// One entry per two commits the last read still met.
#[derive(Debug, Default)]
pub struct Kept {
    pub(crate) branches: HashMap<CommitPair, BranchChanges>,
    pub(crate) verdicts: HashMap<CommitPair, Verdict>,
    /// The rows last seen to collide, by id. They are tried first when a commit of theirs moves.
    pub(crate) colliding: HashSet<String>,
}

impl Kept {
    /// Lets the next read try the pairs again that Git gave no verdict on.
    pub fn retry_failed(&mut self) {
        self.verdicts
            .retain(|_, verdict| *verdict != Verdict::Failed);
    }

    /// How many pairs of commits have a kept trial merge.
    pub fn verdicts(&self) -> usize {
        self.verdicts.len()
    }
}
