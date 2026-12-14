//! Where a reader puts the units it cuts: a window of them (`unit_window`) or all (`whole_source`).

use crate::citable_unit::Unit;

pub(crate) trait UnitSink {
    /// Counts one unit. `make` runs only when the unit is kept, so a unit nobody reads is never
    /// built.
    fn offer(&mut self, make: impl FnOnce() -> Unit);
}
