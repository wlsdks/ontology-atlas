//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

use std::time::Duration;

/// Asks this close together share one listing.
pub(crate) const SHARED_FOR: Duration = Duration::from_secs(1); // Q3
pub(crate) const FIRST_REST: Duration = Duration::from_secs(2); // Q40
pub(crate) const LONGEST_REST: Duration = Duration::from_mins(1); // Q40
/// A listing takes about 2 ms, so one that takes this long hangs.
pub(crate) const READ_DEADLINE: Duration = Duration::from_secs(2); // Q57
/// A table older than this is not told, and one nobody asks for is dropped.
pub(crate) const KEPT_FOR: Duration = Duration::from_secs(10); // Q57
/// A longer chain of parents is not an agent's command tree.
pub(crate) const MAX_ANCESTORS: usize = 64; // not a budget: it ends a walk over parents that loop
