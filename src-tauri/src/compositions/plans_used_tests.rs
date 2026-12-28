use std::path::PathBuf;

use agent_accounts::{AccountId, Limit};
use agent_programs::codex_plan_use::PlanWindow as OfCodex;

use super::*;

const HOUR_MS: i64 = 60 * 60 * 1_000;

fn row(name: Option<&str>, usage: Usage) -> AccountRow {
    AccountRow {
        id: AccountId::Terminal,
        name: name.map(Into::into),
        folder: None,
        address: Some("one@example.com".into()),
        shell_decides: false,
        folder_is_there: true,
        opens_new_tasks: true,
        used_in: Vec::<PathBuf>::new(),
        usage,
    }
}

#[test]
fn only_the_accounts_that_told_their_figures_have_a_line_each() {
    let limit = |percent| {
        Some(Limit {
            percent,
            resets_at: 9 * HOUR_MS,
        })
    };
    let told = Usage::Figures(Figures {
        five_hour: limit(61.6),
        weekly: limit(41.2),
        read_at: HOUR_MS,
    });
    let plans = of_claude(&[
        row(None, Usage::AfterAnswer),
        row(Some("Work"), told),
        row(Some("Home"), Usage::NotGiven),
    ]);
    assert_eq!(plans.len(), 1);
    assert_eq!(plans[0].account.as_deref(), Some("Work"));
    let windows = &plans[0].used.as_ref().unwrap().windows;
    let shares: Vec<_> = windows.iter().map(|one| (one.lasts, one.percent)).collect();
    assert_eq!(shares, [(Lasts::Hours(5), 62), (Lasts::Week, 41)]);

    let none = of_claude(&[
        row(None, Usage::AfterAnswer),
        row(Some("Home"), Usage::NotGiven),
    ]);
    assert_eq!(none.len(), 1, "one line for them all");
    assert_eq!((&none[0].account, &none[0].used), (&None, &None));
}

/// A stand-in for Codex that prints `answers`, one a run, and counts its runs in `asked`.
#[cfg(unix)]
fn codex(folder: &Path, answers: &[&str]) -> OfCodexPlan {
    for (number, answer) in answers.iter().enumerate() {
        std::fs::write(folder.join(number.to_string()), format!("{answer}\n")).unwrap();
    }
    let folder = folder.display().to_string();
    let line = format!(
        "cd '{folder}'; run=$(ls runs* 2>/dev/null | wc -l | tr -d ' '); : > \"runs$run\"; /bin/cat \"$run\"; /bin/cat > /dev/null"
    );
    OfCodexPlan::by(Box::new(move |_, _| {
        let mut shell = Command::new("/bin/sh");
        shell.args(["-c", &line]);
        Some(shell)
    }))
}

#[cfg(unix)]
fn runs(folder: &Path) -> usize {
    let names = std::fs::read_dir(folder).unwrap();
    let names = names.map(|entry| entry.unwrap().file_name());
    names
        .filter(|name| name.to_string_lossy().starts_with("runs"))
        .count()
}

#[cfg(unix)]
fn asks_again(codex: &OfCodexPlan) {
    *codex.asked_at.lock().unwrap() = None;
    codex.asks();
}

#[cfg(unix)]
#[test]
fn codex_is_asked_once_a_minute_and_what_it_said_outlives_a_cut_network() {
    let folder = tempfile::tempdir().unwrap();
    let in_an_hour = (now().epoch_ms() + HOUR_MS) / 1_000;
    let told = format!(
        r#"{{"id":2,"result":{{"rateLimits":{{"primary":{{"usedPercent":18,"windowDurationMins":43200,"resetsAt":{in_an_hour}}},"secondary":null}}}}}}"#
    );
    let no_network = r#"{"id":2,"error":{"code":-32603,"message":"no"}}"#;
    let signed_out = r#"{"id":2,"error":{"code":-32600,"message":"no"}}"#;
    let codex = codex(folder.path(), &[&told, no_network, signed_out]);
    assert_eq!(codex.known(now()), None, "nobody asked it yet");

    codex.asks();
    codex.asks();
    assert_eq!(runs(folder.path()), 1);
    let first = codex.known(now()).unwrap();
    let used = first.used.as_ref().unwrap();
    assert_eq!(
        (used.windows[0].percent, used.windows[0].lasts),
        (18, Lasts::Days(30))
    );

    asks_again(&codex);
    assert_eq!(codex.known(now()), Some(first), "with the time it was read");
    asks_again(&codex);
    assert_eq!(codex.known(now()), None);
    assert_eq!(runs(folder.path()), 3);
}

#[test]
fn a_limit_that_started_anew_is_not_shown_as_it_was_before() {
    let codex = OfCodexPlan::by(Box::new(|_, _| None));
    let window = |hours: i64| OfCodex {
        used_percent: 90,
        lasts_minutes: Some(300),
        resets_at_ms: Some(hours * HOUR_MS),
    };
    let at = |hours: i64| Moment::at_epoch_ms(hours * HOUR_MS).unwrap();
    *codex.told.lock().unwrap() = Some((vec![window(5), window(9)], at(1)));
    let shown = |hours| {
        codex
            .known(at(hours))
            .map(|plan| plan.used.unwrap().windows.len())
    };
    assert_eq!([shown(4), shown(5), shown(9)], [Some(2), Some(1), None]);
}
