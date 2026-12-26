use std::sync::Arc;

use started_work::StartedWork;

use super::talks::HeldTalks;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(crate) work: StartedWork,
    pub(crate) talks: Arc<HeldTalks>,
}

impl Reads {
    /// The work tells it what every agent says that is opened from here on.
    pub(crate) fn of(work: StartedWork) -> Self {
        let talks = Arc::new(HeldTalks::new());
        work.tell_talks(Arc::<HeldTalks>::clone(&talks));
        Self { work, talks }
    }
}
