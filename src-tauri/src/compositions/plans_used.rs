//! How much of their plans the agents have used: Claude Code's as it told in a task's terminal, account by
//! account, and Codex's as it says when it is asked. Another agent that tells it joins here.

use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use agent_accounts::{AccountRow, Accounts, Figures, Usage};
use agent_programs::CODEX_ASKED_BY;
use agent_programs::codex_plan_use::{Answers, PlanWindow as OfCodex, questions};
use atlas_contract::Moment;
use machine_calls::command_output::run_asked;

use crate::app_shell::plan_use::{Lasts, Plan, PlanWindow, Plans, Used};

/// The person's startup files and its own question to OpenAI take a second or three.
const ANSWERS_WITHIN: Duration = Duration::from_secs(8);
/// As often as Codex's own screen asks, until most of a limit is used.
const ASKED_AGAIN_AFTER: Duration = Duration::from_mins(1);

type FindCodex = dyn Fn(&str, &Path) -> Option<Command> + Send + Sync;

/// The agents of the tasks that run tell `accounts` their figures as `hears` asks them to. Codex is run by
/// `codex`, which gives what runs a line in a folder.
pub(crate) fn plans(
    accounts: Accounts,
    hears: impl Fn() + Send + Sync + 'static,
    codex: Box<FindCodex>,
) -> Plans {
    let codex = Arc::new(OfCodexPlan::by(codex));
    let known = Arc::clone(&codex);
    Plans {
        known: Arc::new(move || {
            hears();
            let listed = accounts.list(None).map(|listed| listed.accounts);
            let mut listed = listed.unwrap_or_default();
            listed.retain(|row| row.folder_is_there && !accounts.is_signed_out(row.id));
            let mut plans = of_claude(&listed);
            plans.extend(known.known());
            plans
        }),
        asks: Arc::new(move || codex.asks()),
    }
}

/// Each account that told its figures. Where none did, one line that says so, but for accounts that tell none.
fn of_claude(accounts: &[AccountRow]) -> Vec<Plan> {
    let plan = |account: Option<String>, used| Plan {
        agent: "Claude",
        account,
        used,
    };
    let told = accounts.iter().filter_map(|row| match row.usage {
        Usage::Figures(figures) => Some(plan(row.name.clone(), Some(used(figures)?))),
        Usage::AfterAnswer | Usage::NotGiven => None,
    });
    let told: Vec<_> = told.collect();
    let may_tell = |row: &AccountRow| matches!(row.usage, Usage::AfterAnswer) && !row.shell_decides;
    if told.is_empty() && accounts.iter().any(may_tell) {
        return vec![plan(None, None)];
    }
    told
}

fn used(figures: Figures) -> Option<Used> {
    let windows = [
        (Lasts::Hours(5), figures.five_hour),
        (Lasts::Week, figures.weekly),
    ];
    let windows = windows.into_iter().filter_map(|(lasts, limit)| {
        let limit = limit?;
        Some(PlanWindow {
            percent: whole(limit.percent),
            lasts,
            resets_at: Moment::at_epoch_ms(limit.resets_at),
        })
    });
    Some(Used {
        windows: windows.collect(),
        read_at: Moment::at_epoch_ms(figures.read_at)?,
    })
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a share of a plan, and what is no number becomes 0"
)]
fn whole(percent: f64) -> u32 {
    percent.round() as u32
}

fn now() -> Moment {
    let now = confined_files::epoch_milliseconds(SystemTime::now());
    Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
}

/// What Codex said last. It is kept in memory alone.
struct OfCodexPlan {
    codex: Box<FindCodex>,
    told: Mutex<Option<(Vec<OfCodex>, Moment)>>,
    /// Held while it is asked, so that two panels in a row ask once.
    asked_at: Mutex<Option<Instant>>,
}

impl OfCodexPlan {
    fn by(codex: Box<FindCodex>) -> Self {
        Self {
            codex,
            told: Mutex::default(),
            asked_at: Mutex::default(),
        }
    }

    /// `None` where Codex is not here, or is signed in with no plan.
    fn known(&self) -> Option<Plan> {
        let told = self.told.lock().unwrap_or_else(PoisonError::into_inner);
        let (windows, read_at) = told.as_ref()?;
        let windows = windows.iter().map(|window| PlanWindow {
            percent: u32::try_from(window.used_percent).unwrap_or_default(),
            lasts: Lasts::of_minutes(window.lasts_minutes),
            resets_at: window.resets_at_ms.and_then(Moment::at_epoch_ms),
        });
        let windows: Vec<_> = windows.collect();
        (!windows.is_empty()).then_some(Plan {
            agent: "Codex",
            account: None,
            used: Some(Used {
                windows,
                read_at: *read_at,
            }),
        })
    }

    fn asks(&self) {
        let mut asked_at = self.asked_at.lock().unwrap_or_else(PoisonError::into_inner);
        if asked_at.is_some_and(|at| at.elapsed() < ASKED_AGAIN_AFTER) {
            return;
        }
        // The folder of a project may bring settings and hooks of its own, and the plan is of no project.
        let Some(codex) = (self.codex)(CODEX_ASKED_BY, &std::env::temp_dir()) else {
            return;
        };
        let mut answers = Answers::default();
        let asked = run_asked(codex, ANSWERS_WITHIN, questions(), |printed| {
            answers.take(printed)
        });
        *asked_at = Some(Instant::now());
        // What it said before stands on, with its age, where it could not say now.
        if let Some(windows) = answers.windows() {
            let mut told = self.told.lock().unwrap_or_else(PoisonError::into_inner);
            *told = Some((windows, now()));
        } else if let Err(why) = asked {
            log::info!("Codex did not say how much of its plan is used: {why:?}");
        }
    }
}

#[cfg(test)]
#[path = "plans_used_tests.rs"]
mod tests;
