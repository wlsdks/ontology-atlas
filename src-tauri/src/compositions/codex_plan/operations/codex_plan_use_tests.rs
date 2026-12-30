use agent_programs::plan_use::{Lasts, PlanWindow, Used};
use atlas_contract::Moment;

use super::*;
use crate::compositions::codex_plan::reads::LimitLasts;

fn answered(
    asks: bool,
    told: impl Fn(bool) -> Option<Used> + Send + Sync + 'static,
) -> Option<CodexUse> {
    let budget = Budget::of(CodexPlanUse::DEADLINE);
    Reads::of(told)
        .fetch(CodexPlanUseInput { asks }, &budget)
        .expect("nothing refuses it")
}

#[test]
fn codex_is_asked_only_where_the_page_says_so_and_silence_is_no_figure() {
    let read_at = Moment::at_epoch_ms(1_000).unwrap();
    let told = move |asks: bool| {
        asks.then(|| Used {
            windows: vec![PlanWindow {
                percent: 12,
                lasts: Lasts::Days(30),
                resets_at: None,
            }],
            read_at,
        })
    };
    assert_eq!(answered(false, told), None);
    let asked = answered(true, told).unwrap();
    assert_eq!(asked.read_at, read_at);
    assert_eq!(asked.limits[0].percent, 12);
    assert_eq!(asked.limits[0].lasts, LimitLasts::Days { count: 30 });
}
