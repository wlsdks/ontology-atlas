use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

/// The name of the server an agent is handed.
pub const SERVER: &str = "atlas-hand";
/// A person, the front and macOS's switch are all waited for this long, then the call answers.
pub const HOLD: Duration = Duration::from_secs(100);

const LONGEST_ID: usize = 255;

/// Lower case, 1..=255 of `[a-z0-9.-]`; made by `BundleId::parse` alone, also as it is read back.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct BundleId(String);

impl BundleId {
    pub fn parse(text: &str) -> Option<Self> {
        let is_one = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-');
        ((1..=LONGEST_ID).contains(&text.len()) && text.bytes().all(is_one))
            .then(|| Self(text.to_ascii_lowercase()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for BundleId {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Self::parse(&text).ok_or("no bundle identifier")
    }
}

/// One copy of one app. Both have to fit; a picked copy that is no longer at its path is not picked.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct AppCopy {
    pub id: BundleId,
    pub path: PathBuf,
}

/// Kept in one item of the login Keychain, never in a file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppPicked {
    pub app: AppCopy,
    pub name: String,
    /// What the signature of this copy says it is, in macOS's own language. An empty one fits no app.
    #[serde(default)]
    pub requirement: String,
    pub at_ms: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bundle_id_is_read_in_lower_case_whatever_way_it_comes() {
        let id = BundleId::parse("com.apple.Notes").expect("an identifier");
        assert_eq!(id.as_str(), "com.apple.notes");
        assert_eq!(
            serde_json::from_str::<BundleId>("\"com.apple.Notes\"").expect("reads"),
            id
        );
        assert_eq!(
            serde_json::to_string(&id).expect("writes"),
            "\"com.apple.notes\""
        );
    }

    #[test]
    fn what_is_no_bundle_id_is_refused() {
        let long = "a".repeat(256);
        for text in [
            "",
            "com.apple.notes\n",
            "../notes",
            "com apple",
            "메모",
            &long,
        ] {
            assert_eq!(BundleId::parse(text), None, "{text}");
            let quoted = serde_json::to_string(text).expect("writes");
            assert!(serde_json::from_str::<BundleId>(&quoted).is_err(), "{text}");
        }
        assert!(BundleId::parse(&"a".repeat(255)).is_some());
    }
}
