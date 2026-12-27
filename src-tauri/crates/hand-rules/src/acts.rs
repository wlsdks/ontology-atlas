use serde::{Deserialize, Serialize};

/// Always the name the agent read. The number only tells two of one name apart, and one that stands
/// for another name in the last look is refused as `gone`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PartRef {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "act", rename_all = "snake_case")]
pub enum HandAct {
    Press { part: PartRef },
    Write { part: PartRef, text: String },
    Set { part: PartRef, to: String },
    Menu { path: Vec<String> },
    Key { key: String },
}

/// What an agent is lent, by the names it calls. Whoever offers, judges or reads a call goes by this list.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HandTool {
    Look,
    Press,
    Write,
    Set,
    Menu,
    Key,
}

impl HandTool {
    pub const ALL: [Self; 6] = [
        Self::Look,
        Self::Press,
        Self::Write,
        Self::Set,
        Self::Menu,
        Self::Key,
    ];

    pub const fn name(self) -> &'static str {
        match self {
            Self::Look => "look",
            Self::Press => "press",
            Self::Write => "write",
            Self::Set => "set",
            Self::Menu => "menu",
            Self::Key => "key",
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|tool| tool.name() == name)
    }

    /// A look alone changes nothing.
    pub const fn acts(self) -> bool {
        !matches!(self, Self::Look)
    }
}

/// The keys an agent may press.
pub const KEYS: [&str; 9] = [
    "enter", "escape", "tab", "space", "delete", "up", "down", "left", "right",
];
