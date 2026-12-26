use crate::state::HandRecord;

/// What the hand did, one record for each turn on one app.
#[derive(Debug, Default)]
pub(crate) struct Records(Vec<HandRecord>);

impl Records {
    pub(crate) fn kept(&self) -> Vec<HandRecord> {
        self.0.clone()
    }
}
