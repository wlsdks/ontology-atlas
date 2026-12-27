use serde_json::{Map, Value};

use crate::{Leave, Wanted};

/// A path the agent names, as the person reads it: from the folder of the work, or whole.
pub type Places<'a> = &'a dyn Fn(&str) -> String;

/// A tool and what it was given.
pub struct ToolGiven<'a> {
    pub tool: &'a str,
    pub input: &'a Map<String, Value>,
    pub places: Places<'a>,
}

/// A question that is answered.
pub struct Answering<'a> {
    pub what: &'a Wanted,
    /// All that was given. Empty for what is neither a choice nor a plan.
    pub input: &'a Map<String, Value>,
    /// What the program offered beside it, as it wrote each.
    pub offered: &'a [Value],
}

pub enum Decision<'a> {
    /// `reason` is what the person wrote, for the agent.
    Refuse {
        reason: Option<&'a str>,
    },
    LetGo(&'a Leave),
}
