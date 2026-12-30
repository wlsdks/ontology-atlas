//! How much of its plan an agent has used, in the same words for each agent.

use std::sync::Arc;

use atlas_contract::Moment;

const DAY_MIN: i64 = 24 * 60;

/// The agent that is asked, as [`Plan::agent`] has it.
pub const CODEX: &str = "Codex";

/// What one account of an agent has used of its plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    /// As a person calls it in a line.
    pub agent: &'static str,
    /// The name the person gave the account, where the agent has more than its own.
    pub account: Option<String>,
    /// `None` before the agent told any figure.
    pub used: Option<Used>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Used {
    pub windows: Vec<PlanWindow>,
    pub read_at: Moment,
}

/// One limit of a plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanWindow {
    pub percent: u32,
    pub lasts: Lasts,
    pub resets_at: Option<Moment>,
}

/// By this a person tells the limits of a plan apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lasts {
    Hours(i64),
    Week,
    Days(i64),
    /// The agent did not say.
    Untold,
}

impl Lasts {
    pub fn of_minutes(minutes: Option<i64>) -> Self {
        let Some(minutes) = minutes.filter(|minutes| *minutes > 0) else {
            return Self::Untold;
        };
        // A maker may tell a minute more or less than it means.
        let days = (minutes + DAY_MIN / 2) / DAY_MIN;
        let is_whole_days = (minutes - days * DAY_MIN).abs() < 30;
        match days {
            7 if is_whole_days => Self::Week,
            2.. if is_whole_days => Self::Days(days),
            _ => Self::Hours(((minutes + 30) / 60).max(1)),
        }
    }
}

type Knows = dyn Fn() -> Vec<Plan> + Send + Sync;
type Asks = dyn Fn() + Send + Sync;

/// Who knows what the agents told, which the app names.
#[derive(Clone)]
pub struct Plans {
    /// What is known by now. It waits for no agent, and looks at files.
    pub known: Arc<Knows>,
    /// Asks the agents that answer when they are asked, unless one did lately, and waits for them.
    pub asks: Arc<Asks>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_limit_is_called_by_how_long_it_lasts() {
        for (minutes, lasts) in [
            (Some(300), Lasts::Hours(5)),
            (Some(299), Lasts::Hours(5)),
            (Some(10_079), Lasts::Week),
            (Some(2_160), Lasts::Hours(36)),
            (Some(1_440), Lasts::Hours(24)),
            (Some(10_080), Lasts::Week),
            (Some(43_200), Lasts::Days(30)),
            (Some(0), Lasts::Untold),
            (None, Lasts::Untold),
        ] {
            assert_eq!(Lasts::of_minutes(minutes), lasts, "{minutes:?}");
        }
    }
}
