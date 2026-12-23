use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum Why {
    /// This system has nothing to read it from.
    NoSource,
    /// The system was asked and did not answer this time; a later read may.
    Refused,
    /// The read did not end in time; a later one may.
    Late,
    /// Atlas's own read broke off; a later one may not.
    Failed,
    /// What reads it has ended, and nothing reads it until Atlas starts again.
    Stopped,
}

/// Whether a fact could be read, or why Atlas cannot tell it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Reading {
    Known,
    Unknown { why: Why },
}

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
