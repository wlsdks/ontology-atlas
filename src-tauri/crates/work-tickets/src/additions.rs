//! What is added to a ticket after it was written.

use std::path::PathBuf;

use crate::follow::{ConceptUid, Mention};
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

/// Which mentions of a slug a uid is written for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mentions {
    /// Those of the call that brings the uids, which has just written them.
    Just(Mention),
    /// Every one without a uid: as the concept changes its slug, each still means it.
    WithoutUid,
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
    /// Which concept a slug of the ticket means. One it does not name is left out.
    ConceptUids {
        uids: Vec<ConceptUid>,
        of: Mentions,
    },
}
