use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Why {
    NoSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub(crate) enum Reading {
    Known,
    Unknown { why: Why },
}

impl Reading {
    pub(crate) const NO_SOURCE: Self = Self::Unknown { why: Why::NoSource };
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
