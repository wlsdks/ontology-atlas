use serde::Serialize;

use crate::WireOutput;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum Why {
    /// This system has nothing to read it from.
    NoSource,
}

/// Whether a fact could be read, or why Atlas cannot tell it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Reading {
    Known,
    Unknown { why: Why },
}

/// By hand, because `#[wire(output)]` would make it `Definite`: `Option<Reading>` is refused.
impl WireOutput for Reading {}

impl Reading {
    pub const NO_SOURCE: Self = Self::Unknown { why: Why::NoSource };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reading_speaks_the_contract_shape() {
        assert_eq!(
            serde_json::to_value(Reading::Known).expect("serializes"),
            serde_json::json!({ "kind": "known" })
        );
        assert_eq!(
            serde_json::to_value(Reading::NO_SOURCE).expect("serializes"),
            serde_json::json!({ "kind": "unknown", "why": "no-source" })
        );
    }
}
