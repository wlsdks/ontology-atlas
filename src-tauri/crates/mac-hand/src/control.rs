//! What the small window on the screen says of the hand, whatever Atlas itself shows: whether agents may use
//! this Mac's apps, and what they do in one now. The app shell draws it.

use std::path::PathBuf;

pub use hand_rules::ending::ActKind as Act;

/// An app as the window names it, and where its icon is read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct App {
    pub name: String,
    pub place: PathBuf,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    pub act: Act,
    /// What was written, else the part, the key or the app that was opened.
    pub on: String,
}

/// The last thing an agent did in an app, as far as it is known.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Did {
    /// It has only looked.
    Nothing,
    Step(Step),
    /// It went out, and nobody can say what became of it.
    CannotTell,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shows {
    Off {
        /// As the switch says it: `None` until the disk has answered.
        is_kept: Option<bool>,
        /// What acted last as it was turned off.
        stopped: Option<(App, Did)>,
    },
    AtRest,
    /// An agent works in `app`, and in `others` beside it.
    Works {
        app: App,
        others: Vec<App>,
        did: Did,
        last_act_ms: i64,
    },
    /// Everything that is under way waits, since the person is in the app themselves.
    WaitsForFront {
        app: App,
    },
    /// An agent wants to use an app the person has not answered for.
    Asks {
        app: App,
        conversation: String,
    },
    NeedsPermission {
        is_guide_open: bool,
    },
}
