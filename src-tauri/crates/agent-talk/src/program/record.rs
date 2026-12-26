use super::Places;
use crate::SessionName;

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
