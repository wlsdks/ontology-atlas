//! How much of its plan the account of Codex has used. Its own server is asked, which asks OpenAI; no model
//! answers, so asking uses nothing of the plan.

use serde_json::{Value, json};

use super::told_lines::{ToldLines, greeted};

const PLAN_USE: u64 = 2;
/// How it answers where nobody is signed in with a plan. Any other error is one of the way to OpenAI.
const NO_PLAN: i64 = -32_600;

/// One limit of the plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanWindow {
    pub used_percent: i64,
    /// How long it lasts. Which ones there are differs by plan.
    pub lasts_minutes: Option<i64>,
    /// When it starts anew, in milliseconds since 1970.
    pub resets_at_ms: Option<i64>,
}

/// What is written to it.
pub fn questions() -> Vec<u8> {
    greeted(&[json!({ "id": PLAN_USE, "method": "account/rateLimits/read" })])
}

/// What it printed so far.
#[derive(Default)]
pub struct Answers {
    lines: ToldLines,
    answer: Option<Value>,
}

impl Answers {
    /// Whether more is waited for.
    pub fn take(&mut self, printed: &[u8]) -> bool {
        let answer = &mut self.answer;
        let may_go_on = self.lines.take(printed, |number, told| {
            if number == PLAN_USE {
                *answer = Some(told);
            }
        });
        may_go_on && self.answer.is_none()
    }

    /// `None` where it could not say. Empty where nobody is signed in, or the sign-in has no plan, as a key.
    pub fn windows(self) -> Option<Vec<PlanWindow>> {
        let answer = self.answer?;
        if answer.pointer("/error/code").and_then(Value::as_i64) == Some(NO_PLAN) {
            return Some(vec![]);
        }
        let limits = answer.pointer("/result/rateLimits")?;
        let window = |name: &str| window(limits.get(name)?);
        Some(
            ["primary", "secondary"]
                .into_iter()
                .filter_map(window)
                .collect(),
        )
    }
}

fn window(told: &Value) -> Option<PlanWindow> {
    let number = |name: &str| told.get(name).and_then(Value::as_i64);
    Some(PlanWindow {
        used_percent: number("usedPercent")?,
        lasts_minutes: number("windowDurationMins"),
        resets_at_ms: number("resetsAt").and_then(|seconds| seconds.checked_mul(1_000)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As a free account of 2026-12-28 was answered, without the fields that are not read.
    const OF_A_FREE_ACCOUNT: &str = r#"{"id":2,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":18,"windowDurationMins":43200,"resetsAt":1800755923},"secondary":null,"planType":"free"}}}"#;

    fn told(lines: &[&str]) -> (bool, Option<Vec<PlanWindow>>) {
        let mut answers = Answers::default();
        let printed = lines.iter().map(|line| format!("{line}\n"));
        let printed = printed.collect::<String>();
        // It comes in pieces that end anywhere.
        let mut wants_more = true;
        for piece in printed.as_bytes().chunks(7) {
            wants_more = answers.take(piece);
        }
        (wants_more, answers.windows())
    }

    #[test]
    fn the_windows_of_the_plan_are_read_past_what_nobody_asked_for() {
        let greeting = r#"{"id":1,"result":{}}"#;
        let news = r#"{"method":"skills/changed","params":{}}"#;
        let month = PlanWindow {
            used_percent: 18,
            lasts_minutes: Some(43_200),
            resets_at_ms: Some(1_800_755_923_000),
        };
        assert_eq!(
            told(&[greeting, news, "no JSON", OF_A_FREE_ACCOUNT]),
            (false, Some(vec![month]))
        );
        let two = r#"{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":7,"windowDurationMins":300,"resetsAt":1},"secondary":{"usedPercent":100,"windowDurationMins":null,"resetsAt":null}}}}"#;
        let (_, windows) = told(&[two]);
        let windows = windows.unwrap();
        assert_eq!(windows.len(), 2);
        assert_eq!(windows[1].used_percent, 100);
        assert_eq!(
            (windows[1].lasts_minutes, windows[1].resets_at_ms),
            (None, None)
        );
    }

    #[test]
    fn a_way_that_is_cut_is_told_apart_from_an_account_without_a_plan() {
        let signed_out = r#"{"id":2,"error":{"code":-32600,"message":"codex account authentication required to read rate limits"}}"#;
        assert_eq!(told(&[signed_out]), (false, Some(vec![])));
        let no_network =
            r#"{"id":2,"error":{"code":-32603,"message":"failed to fetch codex rate limits"}}"#;
        assert_eq!(told(&[no_network]), (false, None));
        assert_eq!(told(&[r#"{"id":1,"result":{}}"#]), (true, None));
    }
}
