use super::super::tests::{nothing, said, session, setting};
use super::super::{Cards, Layout, Moment, State, layout};
use super::*;
use crate::app_shell::plan_use::Lasts;

/// Ten thousand minutes on, as `setting` has it.
fn minutes_ago(minutes: i64) -> Moment {
    Moment::at_epoch_ms((10_000 - minutes) * 60_000).expect("a moment")
}

fn window(lasts: Lasts, percent: u32) -> PlanWindow {
    PlanWindow {
        percent,
        lasts,
        resets_at: Some(minutes_ago(-60)),
    }
}

fn claude(account: Option<&str>, five_hours: u32, age_minutes: i64) -> Plan {
    Plan {
        agent: "Claude",
        account: account.map(Into::into),
        used: Some(Used {
            windows: vec![window(Lasts::Hours(5), five_hours), window(Lasts::Week, 41)],
            read_at: minutes_ago(age_minutes),
        }),
    }
}

fn codex() -> Plan {
    Plan {
        agent: "Codex",
        account: None,
        used: Some(Used {
            windows: vec![window(Lasts::Days(30), 18)],
            read_at: minutes_ago(0),
        }),
    }
}

fn laid_out(plans: &[Plan], ahead: &str, has_session: bool) -> Layout {
    let mut shown = nothing();
    if has_session {
        shown.works = vec![session("a", "shop", None, State::Works)];
    }
    let cards = Cards::default();
    let mut setting = setting(&cards, &[], 900.0);
    let ahead = |_| ahead.to_string();
    setting.ahead = &ahead;
    setting.plans = plans;
    layout(&shown, &setting)
}

fn rows(layout: &Layout) -> Vec<&Part> {
    let parts = layout.rows.parts.iter();
    parts
        .filter(|part| matches!(part.name, Name::Plan(..)))
        .collect()
}

fn nothing_overlaps(part: &Part) {
    let mut spans: Vec<(f64, f64, f64)> = vec![];
    for text in &part.texts {
        let (left, top) = (text.frame.origin.x, text.frame.origin.y);
        let right = right_of(text);
        let meets = |(from, to, at): &(f64, f64, f64)| {
            (at - top).abs() < f64::EPSILON && left < *to && right > *from
        };
        assert!(!spans.iter().any(meets), "{:?}", said(part));
        assert!(
            left >= LABEL_LEFT && right <= TEXT_RIGHT,
            "{:?}",
            said(part)
        );
        spans.push((left, right, top));
    }
}

#[test]
fn each_limit_has_its_share_a_bar_and_when_it_starts_anew() {
    let layout = laid_out(&[claude(None, 62, 12), codex()], "9:30", true);
    let [of_claude, of_codex] = rows(&layout)[..] else {
        panic!("two rows");
    };
    assert_eq!(
        of_claude.spoken,
        "Claude, 5 hours 62%, resets 9:30, Weekly 41%, resets 9:30, 12 min ago"
    );
    let bars: Vec<_> = of_claude
        .bars
        .iter()
        .map(|bar| (bar.frame, bar.named))
        .collect();
    assert_eq!(
        bars,
        [
            (rect(78.0, 27.0, 150.0, 6.0), 0.62),
            (rect(244.0, 27.0, 150.0, 6.0), 0.41)
        ]
    );
    assert_eq!(of_codex.bars[0].frame, rect(78.0, 27.0, 316.0, 6.0));
    assert_eq!(said(of_codex), ["Codex", "resets 9:30", "30 days", "18%"]);
    assert_eq!(of_codex.press, Some(Press::Agents));
    let well = &layout.rows.parts[1];
    assert_eq!(
        (&well.name, well.frame.size.height),
        (&Name::PlansWell, 94.0)
    );
    let foot = layout.foot.parts.iter();
    assert_eq!(foot.filter(|part| part.name == Name::Hairline).count(), 0);
    for row in rows(&layout) {
        nothing_overlaps(row);
    }
}

#[test]
fn where_there_is_less_room_both_limits_say_it_shorter() {
    let layout = laid_out(&[claude(None, 100, 0)], "Wednesday", true);
    let row = rows(&layout)[0];
    let resets = said(row)
        .into_iter()
        .filter(|word| word.ends_with("Wednesday"));
    assert_eq!(resets.collect::<Vec<_>>(), ["to Wednesday"; 2]);
    nothing_overlaps(row);
}

#[test]
fn a_limit_that_runs_out_is_amber_and_the_other_is_not() {
    let amber = |percent| {
        let layout = laid_out(
            &[claude(Some("A long account name"), percent, 0)],
            "9:30",
            true,
        );
        let row = rows(&layout)[0];
        nothing_overlaps(row);
        let bars: Vec<_> = row.bars.iter().map(|bar| bar.is_alarm).collect();
        (row.alarm.is_some(), bars)
    };
    assert_eq!(amber(84), (false, vec![false, false]));
    assert_eq!(amber(85), (true, vec![true, false]));
}

#[test]
fn an_agent_that_told_nothing_says_so_only_to_who_works_with_it() {
    let silent = Plan {
        agent: "Claude",
        account: None,
        used: None,
    };
    let plans = [silent, codex()];
    let with = laid_out(&plans, "9:30", true);
    assert_eq!(
        said(rows(&with)[0]),
        ["Claude", "Shows once a task in Atlas answers"]
    );
    assert_eq!(rows(&laid_out(&plans, "9:30", false)).len(), 1);
    let none = laid_out(&plans[..1], "9:30", false);
    assert!(
        none.rows
            .parts
            .iter()
            .all(|part| part.name != Name::PlansWell)
    );
}
