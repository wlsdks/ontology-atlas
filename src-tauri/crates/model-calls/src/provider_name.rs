//! Who answers: the one name of a connection that the page, the log and the key store share.

use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// The four connections the panel offers: three named vendors and a local model by address.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum ProviderName {
    Anthropic,
    Openai,
    Gemini,
    Local,
}

impl ProviderName {
    /// The provider as the audit line, the key store and the tool server's client name spell it.
    pub fn word(self) -> &'static str {
        match self {
            Self::Anthropic => "anthropic",
            Self::Openai => "openai",
            Self::Gemini => "gemini",
            Self::Local => crate::local_endpoint::LOCAL_PROVIDER,
        }
    }
}
