use std::sync::Arc;

use agent_programs::plan_use::{Lasts, PlanWindow, Used};
use atlas_contract::{Moment, wire};

/// One limit of Codex's plan.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct CodexLimit {
    pub percent: u32,
    pub lasts: LimitLasts,
    pub resets_at: Option<Moment>,
}

/// By this a person tells the limits apart.
#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum LimitLasts {
    Hours {
        count: u32,
    },
    Week,
    Days {
        count: u32,
    },
    /// Codex did not say.
    Untold,
}

#[wire(output)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CodexUse {
    pub limits: Vec<CodexLimit>,
    pub read_at: Moment,
}

impl From<Used> for CodexUse {
    fn from(used: Used) -> Self {
        let limit = |window: PlanWindow| CodexLimit {
            percent: window.percent,
            lasts: match window.lasts {
                Lasts::Hours(hours) => LimitLasts::Hours {
                    count: whole(hours),
                },
                Lasts::Week => LimitLasts::Week,
                Lasts::Days(days) => LimitLasts::Days { count: whole(days) },
                Lasts::Untold => LimitLasts::Untold,
            },
            resets_at: window.resets_at,
        };
        Self {
            limits: used.windows.into_iter().map(limit).collect(),
            read_at: used.read_at,
        }
    }
}

fn whole(count: i64) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}

/// Whether Codex is asked first, and what it said last.
type Told = dyn Fn(bool) -> Option<Used> + Send + Sync;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) told: Arc<Told>,
}

impl Reads {
    pub(crate) fn of(told: impl Fn(bool) -> Option<Used> + Send + Sync + 'static) -> Self {
        Self {
            told: Arc::new(told),
        }
    }
}
