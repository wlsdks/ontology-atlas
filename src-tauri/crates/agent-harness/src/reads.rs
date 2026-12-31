use std::sync::Arc;

use crate::work_year::so_far::YearsUnderWay;

/// Who answers this crate's operations. Each reads Git and Improve's store again; only the days met
/// so far are kept, while their year is read.
#[derive(Clone, Default)]
pub struct Reads {
    pub(crate) years_under_way: Arc<YearsUnderWay>,
}
