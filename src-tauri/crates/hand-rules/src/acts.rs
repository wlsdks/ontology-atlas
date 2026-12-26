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
