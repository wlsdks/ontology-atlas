use atlas_contract::{Count, Moment, wire};

use crate::tower::Doing;

/// What the menu bar shows. It changes only when something in it does.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub icon: IconState,
    pub sentence: Sentence,
    /// The project with an agent that waits first, then by name.
    pub projects: Vec<Project>,
}

/// The strongest that holds, in this order.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IconState {
    NeedsYou {
        waits: Count,
    },
    /// An agent failed, or a reading is lost.
    Trouble,
    Working,
    Quiet,
}

/// The one thing to say first. The last three say that nothing waits, so none of them is said while a
/// reading is lost or has not come yet.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sentence {
    Waits {
        count: Count,
    },
    /// A reading is lost since this moment, the last at which it was read; none if it never was.
    Lost {
        last_read_at: Option<Moment>,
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
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    pub name: String,
    /// Those that wait first, the longest wait on top; then the last to change first.
    pub rows: Vec<Row>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    pub agent: String,
    pub title: Option<String>,
    pub doing: Doing,
    /// When it was first seen doing this. It may have begun before Atlas looked.
    pub since_at: Moment,
    pub standing: Standing,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    Now,
    /// Its reading is lost: this is how it was at that moment.
    LastSeen {
        at: Moment,
    },
}
