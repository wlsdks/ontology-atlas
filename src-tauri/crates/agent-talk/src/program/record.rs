use super::{Places, Report};
use crate::{SaidAt, SessionName};

/// Reads the file a program keeps of one conversation, line by line as it grows.
pub trait FollowsRecord: Send {
    /// What a line tells that a hook does not, and when it was written.
    fn told_by(&mut self, line: &[u8]) -> Option<(SaidAt, Report)>;
}

/// What a program's own file holds of a conversation.
pub struct Record<'a> {
    pub bytes: &'a [u8],
    /// Whether `bytes` are only its end.
    pub begins_later: bool,
    pub session: &'a SessionName,
    /// The name Atlas's server had in it.
    pub atlas_server: &'a str,
    pub places: Places<'a>,
}
