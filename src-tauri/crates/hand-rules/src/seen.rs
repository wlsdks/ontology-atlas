use serde::{Deserialize, Serialize};

/// `name` and `value` are cut to 80 letters; `whole` says that nothing was cut off.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PartSeen {
    pub id: u32,
    pub depth: u16,
    pub role: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    pub whole: bool,
}

/// One look, whole: what the headline and the list of drawing 5 are made of. It stays in memory.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct LookSeen {
    pub parts: Vec<PartSeen>,
    pub cut_short: bool,
    /// Other windows hide a page that is then no longer drawn: it may be old.
    pub covered: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Changed,
    NothingChanged,
    Unknown,
}

/// The crate's `Asked`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "snake_case")]
pub enum AsAsked {
    NoEnd,
    So,
    NotSo { now: String },
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActSeen {
    pub outcome: Outcome,
    pub as_asked: AsAsked,
    /// The part that was meant, by its number in `after`.
    pub part: Option<u32>,
    /// 20 at the most.
    pub new: Vec<PartSeen>,
    /// The look the act ended with; `None` when the app stopped answering.
    pub after: Option<LookSeen>,
    pub still_changing: bool,
    pub came_forward: bool,
    pub took_ms: u64,
}
