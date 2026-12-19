//! An open branch's layout, or that of a map without a domain: the part of a request that is its own, and its reply. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/branch-layout-wire.ts`.

use std::time::Instant;

use map_layout::Stopped;
use map_layout::wire::WireError;

use super::request::Asked;

pub(super) fn answer(
    asked: Asked<'_>,
    _started: Instant,
    _stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    Err(asked.read.refuse("a view this build does not lay out"))
}
