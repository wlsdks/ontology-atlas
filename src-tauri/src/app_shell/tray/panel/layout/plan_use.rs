//! The sunken ground above that of this Mac: a row for each account of an agent, with a bar for each limit
//! of its plan. Numbers are points from the left edge of a row.

use super::super::words::Said;
use super::super::words::plan_use::OfPlan;
use super::this_mac::{ALARM_LEFT, VALUE_LEFT, alarm_beside, right_of};
use super::{
    Bar, Ink, LABEL_LEFT, LINE, Length, Name, ONE_LINE, PADDING, Part, Press, ROW_WIDTH, Shape,
    Style, TEXT_RIGHT, Text, Writer, read_aloud, rect,
};
use crate::app_shell::plan_use::{Plan, PlanWindow, Used};

const ABOVE_ROWS: f64 = 6.0;
const BELOW_ROWS: f64 = 4.0;
const ROW: f64 = 42.0;
const LINE_TOP: f64 = 5.0;
const AGE_TOP: f64 = 19.0;
const BAR_TOP: f64 = LINE_TOP + LINE + 5.0;
const BAR_HEIGHT: f64 = 6.0;
const BETWEEN_WINDOWS: f64 = 16.0;
const BESIDE_NAME: f64 = 6.0;
const BESIDE_PERCENT: f64 = 8.0;
const BESIDE_LABEL: f64 = 4.0;
/// From here on a limit is amber, as in Agents.
const RUNS_OUT_PERCENT: u32 = 85;
/// A figure this old says how old it is.
const TELLS_ITS_AGE_MS: i64 = 5 * 60_000;

pub(super) struct Plans {
    pub(super) parts: Vec<Part>,
    pub(super) height: f64,
}

/// Where one window stands, and what it says beside its share.
struct Stands<'a> {
    window: &'a PlanWindow,
    left: f64,
    right: f64,
    name: Text,
    percent: Text,
    resets: Option<String>,
}

impl Writer<'_> {
    /// `None` where there is nothing to say of any plan.
    pub(super) fn plans(&self, plans: &[Plan], top: f64) -> Option<Plans> {
        let mut parts = vec![];
        let mut below = top + ABOVE_ROWS;
        for (place, plan) in plans.iter().enumerate() {
            let mut row = match &plan.used {
                Some(used) => self.plan(plan, used),
                // Nobody who works with another agent alone has to read of this one.
                None if self.every_session().next().is_none() => continue,
                None => self.plan_not_told(plan),
            };
            // Two accounts may have one name.
            row.name = Name::Plan(place);
            row.frame.origin.y = below;
            below += row.frame.size.height;
            parts.push(row);
        }
        if parts.is_empty() {
            return None;
        }
        let height = below + BELOW_ROWS - top;
        let ground = rect(PADDING, top, ROW_WIDTH, height);
        parts.insert(0, Part::at(Name::PlansWell, ground, Shape::Well));
        Some(Plans { parts, height })
    }

    fn plan(&self, plan: &Plan, used: &Used) -> Part {
        let has_alarm = used.windows.iter().any(runs_out);
        let mut texts = vec![self.plan_label(plan, has_alarm)];
        let age_ms = self.setting.now.epoch_ms() - used.read_at.epoch_ms();
        let age = Length::of_ms(age_ms).filter(|_| age_ms >= TELLS_ITS_AGE_MS);
        let age = age.map(|age| self.say(Said::Ago(Some(age))));
        if let Some(age) = &age {
            texts.push(self.written(age, (LABEL_LEFT, AGE_TOP), Style::Figures, Ink::Third));
        }
        let windows = self.windows(&used.windows);
        let long = |at: &str| self.of_plan(OfPlan::Resets(at));
        let mut spoken = vec![plan.agent.to_string()];
        spoken.extend(plan.account.clone());
        for one in &windows {
            spoken.push(format!("{} {}", one.name.words, one.percent.words));
            spoken.extend(one.resets.as_deref().map(long));
        }
        spoken.extend(age);
        let spoken: Vec<&str> = spoken.iter().map(String::as_str).collect();
        let spoken = read_aloud(&spoken);
        // Both windows say it the same way.
        let is_long = windows.iter().all(|one| self.says_when(one));
        let mut bars = vec![];
        for one in windows {
            let ink = if runs_out(one.window) {
                Ink::Alarm
            } else {
                Ink::Third
            };
            if let Some(at) = &one.resets {
                let said = if is_long {
                    OfPlan::Resets(at)
                } else {
                    OfPlan::Until(at)
                };
                let words = self.cut_end(&self.of_plan(said), Style::Figures, one.room());
                let at = (one.right, LINE_TOP);
                texts.push(self.written_up_to(&words, at, Style::Figures, ink));
            }
            bars.push(Bar {
                frame: rect(one.left, BAR_TOP, one.right - one.left, BAR_HEIGHT),
                cells: 1,
                named: f64::from(one.window.percent.min(100)) / 100.0,
                others: 0.0,
                is_alarm: runs_out(one.window),
            });
            texts.extend([one.name, one.percent]);
        }
        Part {
            texts,
            bars,
            alarm: alarm_beside(has_alarm, LINE_TOP),
            ..self.leads_to_agents(plan, spoken, ROW)
        }
    }

    /// Side by side, all as wide.
    fn windows<'a>(&self, windows: &'a [PlanWindow]) -> Vec<Stands<'a>> {
        let count = f64::from(u32::try_from(windows.len()).unwrap_or(1).max(1));
        let width = (TEXT_RIGHT - VALUE_LEFT - BETWEEN_WINDOWS * (count - 1.0)) / count;
        let mut left = VALUE_LEFT;
        let mut stand = vec![];
        for window in windows {
            let name = self.of_plan(OfPlan::Window(window.lasts));
            let name = self.written(&name, (left, LINE_TOP), Style::Line, Ink::Second);
            let (style, ink) = if runs_out(window) {
                (Style::Button, Ink::Alarm)
            } else {
                (Style::Figures, Ink::First)
            };
            let percent = self.of_plan(OfPlan::Percent(window.percent));
            let at = (right_of(&name) + BESIDE_NAME, LINE_TOP);
            let percent = self.written(&percent, at, style, ink);
            let resets = window.resets_at.map(|at| (self.setting.ahead)(at));
            stand.push(Stands {
                window,
                left,
                right: left + width,
                name,
                percent,
                resets,
            });
            left += width + BETWEEN_WINDOWS;
        }
        stand
    }

    /// Whether there is room to say in whole words when it starts anew.
    fn says_when(&self, one: &Stands<'_>) -> bool {
        let long = |at: &str| self.of_plan(OfPlan::Resets(at));
        let resets = one.resets.as_deref().map(long);
        resets.is_none_or(|resets| self.width(&resets, Style::Figures) <= one.room())
    }

    fn plan_not_told(&self, plan: &Plan) -> Part {
        let said = self.of_plan(OfPlan::NotToldYet);
        let label = self.plan_label(plan, false);
        let value = self.written(&said, (VALUE_LEFT, LINE_TOP), Style::Line, Ink::Third);
        Part {
            texts: vec![label, value],
            ..self.leads_to_agents(plan, read_aloud(&[plan.agent, &said]), ONE_LINE)
        }
    }

    fn plan_label(&self, plan: &Plan, has_alarm: bool) -> Text {
        let right = if has_alarm { ALARM_LEFT } else { VALUE_LEFT };
        let label = plan.account.as_deref().unwrap_or(plan.agent);
        let label = self.cut_end(label, Style::Figures, right - BESIDE_LABEL - LABEL_LEFT);
        self.label(&label, LINE_TOP)
    }

    fn leads_to_agents(&self, plan: &Plan, spoken: String, high: f64) -> Part {
        let account = plan.account.clone().unwrap_or_default();
        let opens = self.of_plan(OfPlan::OpensAgents);
        Part {
            help: Some(read_aloud(&[plan.agent, &account, &opens])),
            spoken,
            press: Some(Press::Agents),
            ..Part::at(
                Name::Plan(0),
                rect(PADDING, 0.0, ROW_WIDTH, high),
                Shape::Sunk,
            )
        }
    }

    fn of_plan(&self, said: OfPlan<'_>) -> String {
        said.in_(self.setting.language)
    }
}

impl Stands<'_> {
    /// For the words at its right end.
    fn room(&self) -> f64 {
        self.right - right_of(&self.percent) - BESIDE_PERCENT
    }
}

const fn runs_out(window: &PlanWindow) -> bool {
    window.percent >= RUNS_OUT_PERCENT
}

#[cfg(test)]
mod tests;
