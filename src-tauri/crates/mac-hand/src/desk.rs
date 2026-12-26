use std::sync::Arc;

use act_door::{Attached, StreamOwner};

use crate::IS_OFFERED;
use crate::asks::Asks;
use crate::at_work::AtWork;
use crate::operations::{HandState, HandStateSnapshot};
use crate::picks::Picks;
use crate::records::Records;

/// The one desk of the app. Every clone is the same desk.
#[derive(Clone)]
pub struct Desk(Arc<Held>);

struct Held {
    picks: Picks,
    asks: Asks,
    at_work: AtWork,
    told: StreamOwner<HandState>,
}

impl Default for Desk {
    fn default() -> Self {
        Self::with(AtWork::default())
    }
}

impl Desk {
    pub(crate) fn with(at_work: AtWork) -> Self {
        let (picks, asks) = (Picks::default(), Asks::default());
        let present = HandStateSnapshot {
            is_offered: IS_OFFERED,
            trouble: None,
            picks: picks.rows(),
            asks: asks.open(),
            at_work: at_work.now(),
            records: Records::default().kept(),
        };
        Self(Arc::new(Held {
            picks,
            asks,
            at_work,
            told: StreamOwner::new(present),
        }))
    }

    pub(crate) fn picks(&self) -> &Picks {
        &self.0.picks
    }

    pub(crate) fn asks(&self) -> &Asks {
        &self.0.asks
    }

    pub(crate) fn at_work(&self) -> &AtWork {
        &self.0.at_work
    }

    pub(crate) fn attach(&self) -> Attached<HandState> {
        self.0.told.attach()
    }
}
