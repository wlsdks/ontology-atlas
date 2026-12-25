//! The names both sides call things by.

use atlas_contract::{Definite, PageType, WireOutput};
use serde::{Deserialize, Serialize};

use super::json::Json;

macro_rules! text_ids {
    ($($(#[$said:meta])* $name:ident;)*) => {$(
        $(#[$said])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, PageType)]
        #[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
        pub struct $name(String);

        impl WireOutput for $name {}
        impl Definite for $name {}

        impl $name {
            pub fn new(id: impl Into<String>) -> Self {
                Self(id.into())
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    )*};
}

text_ids! {
    /// The agent's name for a conversation.
    SessionId;
    ToolCallId;
    /// One answer a permission request offers.
    OptionId;
    ModelId;
    ModeId;
    /// A setting an agent offers of its own, such as `mode` or `model`.
    ConfigId;
    ConfigValue;
    /// The message a chunk of text belongs to.
    MessageId;
}

/// The number Atlas gives a request it sends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct CallId(pub u64);

/// The id an agent gave a message, sent back exactly as it came: `7` and `"7"` are two ids.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct RequestId(pub(super) Json);

impl RequestId {
    /// As the agent wrote it.
    pub fn text(&self) -> &str {
        self.0.text()
    }

    /// The request of Atlas an answer is to; `None` when Atlas numbers none like it.
    pub fn call(&self) -> Option<CallId> {
        self.0.parse().ok()
    }
}
