//! What is added to a ticket after it was written.

use std::path::PathBuf;

use crate::follow::ConceptUid;
use crate::scope::Scope;
use crate::ticket::{Landed, LineId, Met, SettledAs, SettledBy};

/// A worktree of the repository as Git lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkPlace {
    pub folder: PathBuf,
    pub branch: Option<String>,
    /// The commit it stands at now; none before the first one.
    pub start: Option<String>,
}

/// What Git was seen to say. What is `None` stays as it is written.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GitFacts {
    pub base: Option<String>,
    pub commit: Option<String>,
    pub landed: Option<Landed>,
}

/// One word for one point of `done_when`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    pub met: Met,
    pub how: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewLeft {
    pub text: String,
    pub about: String,
    pub settled_by: Option<SettledBy>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Close {
    /// One for each point, in their order.
    pub done_when: Vec<Checked>,
    pub did: Vec<String>,
    pub decided: Vec<String>,
    pub left_out: Vec<NewLeft>,
    pub not_checked: Vec<NewLeft>,
}

/// When the ticket named the concepts whose uids are written beside.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Named {
    /// A slug that has a uid keeps it: another concept may have taken that name since.
    Before,
    /// By the call that brings the uids, so a slug that meant another concept before means this one now.
    JustNow,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Addition {
    Found(Vec<String>),
    Widen {
        may_change: Vec<Scope>,
        why: String,
    },
    /// One point of `done_when`, looked at while the work goes on. The first is 1.
    Check {
        point: usize,
        checked: Checked,
    },
    /// The work goes on in another worktree.
    Place(WorkPlace),
    Git(GitFacts),
    Close(Close),
    Settle {
        line: LineId,
        how: SettledAs,
    },
    /// Which concept each slug the ticket names means. One it does not name is left out.
    ConceptUids {
        uids: Vec<ConceptUid>,
        named: Named,
    },
}
