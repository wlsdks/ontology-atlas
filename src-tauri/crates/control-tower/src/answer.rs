use atlas_contract::{Count, Moment, wire};

use crate::tower::Doing;

/// What the menu bar shows. It changes only when something in it does: the order in which a reading
/// lists its agents is not in it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub icon: IconState,
    pub sentence: Sentence,
    /// Every source that is not known right now, whatever the sentence says.
    pub gaps: Vec<Gap>,
    /// A project with an agent that waits first, the longest wait on top, then by name.
    pub projects: Vec<Project>,
}

/// The strongest that holds, in this order.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IconState {
    NeedsYou {
        waits: Count,
    },
    /// An agent failed, its state is not known, or a source is lost.
    Trouble,
    Working,
    /// A source was not read yet, so it cannot be called quiet.
    NotReadYet,
    Quiet,
}

/// The one thing to say first, in this order. The last three say that nothing waits, so none of them
/// is said while something is not known.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sentence {
    Waits {
        count: Count,
    },
    /// A source is lost since this moment, the last at which it was read; none if it never was. Of
    /// several, the one lost for longest.
    Lost {
        last_read_at: Option<Moment>,
    },
    /// So many agents are in a state that could not be told.
    Unclear {
        count: Count,
    },
    NotReadYet,
    Failed {
        count: Count,
    },
    Works {
        count: Count,
    },
    Quiet,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Gap {
    pub kind: Kind,
    pub missing: Missing,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Missing {
    NotReadYet,
    /// Its last reading, or none if it never had one.
    Lost {
        last_read_at: Option<Moment>,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Session,
    Chat,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    /// Tells two projects of one name apart.
    pub key: String,
    pub name: String,
    /// Those that wait now, the longest wait on top; those last seen waiting; then the last to
    /// change first.
    pub rows: Vec<Row>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    pub kind: Kind,
    /// Names the agent among those of its kind.
    pub agent: String,
    pub title: Option<String>,
    /// The name of the worktree or folder of its project where it runs.
    pub place: String,
    pub doing: Doing,
    /// It runs in no window or terminal, so a screen that finds sessions by theirs does not show it.
    pub is_in_background: bool,
    /// When it was first seen doing this, late by at most the time between two looks. None where it did
    /// so at the first look that is held, since it may have begun long before.
    pub since_at: Option<Moment>,
    pub standing: Standing,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    Now,
    /// Its source is lost: this is how it was at that moment.
    LastSeen {
        at: Moment,
    },
}
