//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

use std::time::Duration;

/// Asks this close together share one listing.
pub(crate) const SHARED_FOR: Duration = Duration::from_secs(1); // Q3
pub(crate) const FIRST_REST: Duration = Duration::from_secs(2); // Q40
pub(crate) const LONGEST_REST: Duration = Duration::from_mins(1); // Q40
/// A listing takes about 2 ms, so one that takes this long hangs.
pub(crate) const READ_DEADLINE: Duration = Duration::from_secs(2); // Q57
/// A table or a reading of load older than this is not told, and one nobody asks for is dropped.
pub const TABLE_KEPT_FOR: Duration = Duration::from_secs(10); // Q57
/// Asks for load this close together share one reading of it.
pub(crate) const LOAD_SHARED_FOR: Duration = Duration::from_secs(4); // Q58
/// A reading with no rates is shared only this long: the next makes them.
pub(crate) const UNRATED_SHARED_FOR: Duration = Duration::from_secs(1); // Q58
/// It waits for a table as long as that may take, and then reads for a few milliseconds.
pub(crate) const LOAD_READ_DEADLINE: Duration = Duration::from_secs(4); // Q58
/// Two readings further apart than this make no rate: nobody looked in between.
pub(crate) const RATE_LAPSE: Duration = Duration::from_secs(15); // Q58
/// A longer chain of parents is not an agent's command tree.
pub(crate) const MAX_ANCESTORS: usize = 64; // not a budget: it ends a walk over parents that loop
