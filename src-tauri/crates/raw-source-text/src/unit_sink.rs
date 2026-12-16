//! Where a reader puts the units it cuts: a window of them (`unit_window`) or all (`whole_source`).

use crate::citable_unit::Unit;

pub(crate) trait UnitSink {
    /// Asked before a large unit is put together: `false` when the sink takes none of `text_bytes`
    /// bytes, nor any after it.
    fn has_room_for(&mut self, _text_bytes: usize) -> bool {
        true
    }

    /// Counts one unit. `make` runs only when the unit is kept, so a unit nobody reads is never
    /// built.
    fn offer(&mut self, make: impl FnOnce() -> Unit);
}
