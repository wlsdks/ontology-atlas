use std::fmt;

use serde::{Serialize, Serializer};
use uuid::Uuid;

/// Names one offer, its one press and the answer of that press.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct OfferId(Uuid);

impl OfferId {
    pub(crate) fn new() -> Self {
        Self(Uuid::new_v4())
    }

    pub(crate) fn uuid(self) -> Uuid {
        self.0
    }

    /// Reads what a caller sends back, as an act that puts back what another one did.
    pub fn parse(text: &str) -> Option<Self> {
        Uuid::parse_str(text).ok().map(Self)
    }
}

impl fmt::Display for OfferId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl Serialize for OfferId {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}
