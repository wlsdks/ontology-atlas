//! Tool uses counted per 20 s for the last hour: what an agent's activity lane draws.

use std::collections::BTreeMap;

use serde::Serialize;

pub(crate) const STEP_MS: i64 = 20_000;
/// Sixty minutes of steps.
const STEPS_KEPT: i64 = 180;
pub(crate) const STEP_COUNT_CAP: u16 = 999;

/// Counts by step, at most `STEPS_KEPT + 1` of them: one hour, and the step now begun.
#[derive(Default)]
pub(crate) struct ToolUseSteps(BTreeMap<i64, u16>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolUseStep {
    /// Milliseconds since the epoch: the step's start.
    at_ms: i64,
    count: u16,
}

impl ToolUseSteps {
    /// Counts one tool use at `at_ms`; one older than the hour before `now_ms`, or later than its
    /// step, is not counted. O(log steps).
    pub(crate) fn add(&mut self, at_ms: i64, now_ms: i64) {
        let step = at_ms.div_euclid(STEP_MS);
        let now_step = now_ms.div_euclid(STEP_MS);
        if step <= now_step - STEPS_KEPT || step > now_step {
            return;
        }
        let count = self.0.entry(step).or_default();
        *count = count.saturating_add(1).min(STEP_COUNT_CAP);
        self.forget_before(now_step);
    }

    /// The steps of the hour before `now_ms` that had a tool use, oldest first. O(steps).
    pub(crate) fn read(&self, now_ms: i64) -> Vec<ToolUseStep> {
        let first = now_ms.div_euclid(STEP_MS) - STEPS_KEPT;
        self.0
            .range(first + 1..)
            .map(|(step, count)| ToolUseStep {
                at_ms: step * STEP_MS,
                count: *count,
            })
            .collect()
    }

    fn forget_before(&mut self, now_step: i64) {
        let first_kept = now_step - STEPS_KEPT + 1;
        if self
            .0
            .first_key_value()
            .is_some_and(|(step, _)| *step < first_kept)
        {
            self.0 = self.0.split_off(&first_kept);
        }
    }
}
