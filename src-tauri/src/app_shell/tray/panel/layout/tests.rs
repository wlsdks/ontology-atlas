use tower_watch::Whereabouts;

use super::super::asked::tests::wide;
use super::*;
use crate::app_shell::outside_window::sessions::Wish;

const NOW_MIN: i64 = 10_000;

fn ago(minutes: i64) -> Option<Moment> {
    Moment::at_epoch_ms((NOW_MIN - minutes) * 60_000)
}

pub(super) fn session(agent: &str, project: &str, worktree: Option<&str>, state: State) -> Session {
    Session {
        agent: agent.into(),
        project: project.into(),
        worktree: worktree.map(str::to_string),
        state,
        since_at: ago(12),
        is_in_background: false,
        lives: Some(Whereabouts {
            repository: format!("/code/{project}").into(),
            folders: vec![format!("/code/{project}").into()],
            process: 7,
            started_at_ms: 1,
        }),
        task: None,
    }
}

pub(super) fn nothing() -> Shown {
    Shown {
        waits: vec![],
        statement: None,
        others: vec![],
        works: vec![],
        idle: vec![],
        sessions: std::collections::BTreeMap::new(),
        leaves: false,
    }
}

fn waits(agent: &str) -> Session {
    session(agent, "shop", None, State::Waits(Wish::Answer))
}

fn laid_out(shown: &Shown, unfolded: &[Group], room: f64) -> Layout {
    lay_out(shown, &Cards::default(), unfolded, room)
}

/// With the cards of a panel that opened at 190 seconds, three minutes after the first request.
pub(in super::super) fn laid_out_with(shown: &Shown, cards: &Cards, room: f64) -> Layout {
    let mut setting = setting(cards, &[], room);
    setting.now = Moment::at_epoch_ms(190_000).expect("a moment");
    layout(shown, &setting)
}

/// With the figures of this Mac below the sessions.
pub(super) fn laid_out_on(
    shown: &Shown,
    figures: &Figures,
    unfolded: &[Group],
    room: f64,
) -> Layout {
    let cards = Cards::default();
    let mut setting = setting(&cards, unfolded, room);
    setting.figures = Some(figures);
    layout(shown, &setting)
}

fn lay_out(shown: &Shown, cards: &Cards, unfolded: &[Group], room: f64) -> Layout {
    layout(shown, &setting(cards, unfolded, room))
}

pub(super) fn setting<'a>(cards: &'a Cards, unfolded: &'a [Group], room: f64) -> Setting<'a> {
    Setting {
        language: Language::English,
        now: ago(0).expect("a moment"),
        clock: &|_| "15:12".into(),
        ahead: &|_| "15:20".into(),
        width: &wide,
        unfolded,
        cards,
        cleared: None,
        plans: &[],
        figures: None,
        room,
    }
}

#[test]
fn what_atlas_did_by_itself_stands_last_and_leads_to_where_it_is_set() {
    let mut shown = nothing();
    shown.statement = Some(Statement::Calm);
    shown.idle = vec![session("a", "shop", Some("fix"), State::Idle)];
    let cards = Cards::default();
    let mut setting = setting(&cards, &[Group::Idle], 800.0);
    let without = layout(&shown, &setting);
    setting.cleared = Some(Cleared {
        gigabytes: 12,
        ended_at: ago(10).expect("a moment"),
    });
    let with = layout(&shown, &setting);
    let line = with.rows.parts.last().expect("a line");
    assert_eq!(
        said(line),
        ["Atlas cleared build cache", "12 GB freed", "10 min ago"]
    );
    assert_eq!(line.press, Some(Press::Resources));
    assert_eq!(
        line.spoken,
        "Atlas cleared build cache, 12 GB freed, 10 min ago"
    );
    let above = without.rows.content;
    assert!((line.frame.origin.y - above - BETWEEN_KINDS).abs() < f64::EPSILON);
    assert!((with.height - without.height - BETWEEN_KINDS - ONE_LINE).abs() < f64::EPSILON);
    let stops = with.stops();
    assert!(stops.iter().any(|stop| stop.part.name == Name::ByItself));
}

pub(super) fn said(part: &Part) -> Vec<&str> {
    let texts = part.texts.iter().chain(&part.button);
    texts.map(|text| text.words.as_str()).collect()
}

/// The top and the height of each row.
fn tops(layout: &Layout) -> Vec<(f64, f64)> {
    let parts = layout.rows.parts.iter();
    parts
        .map(|part| (part.frame.origin.y, part.frame.size.height))
        .collect()
}

#[test]
fn one_wait_above_what_works_is_as_high_as_it_was_drawn() {
    let shown = Shown {
        waits: vec![waits("1")],
        works: vec![session("2", "atlas", None, State::Works)],
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    assert_eq!(tops(&layout), [(8.0, 56.0), (72.0, 28.0)]);
    assert!((layout.height - 150.0).abs() < 1e-9, "{}", layout.height);
    let [hairline, window, quit] = layout.foot.parts.as_slice() else {
        panic!("the foot: {:?}", layout.foot.parts);
    };
    assert_eq!(layout.foot.frame, rect(0.0, 108.0, WIDTH, 34.0));
    assert_eq!(hairline.frame, rect(18.0, 0.0, 384.0, 1.0));
    assert_eq!(window.frame, rect(10.0, 3.5, 71.0, 28.0));
    assert_eq!(quit.frame, rect(372.0, 3.5, 38.0, 28.0));
}

#[test]
fn a_row_that_waits_says_who_how_long_and_opens_as_a_whole() {
    let one = session("1", "shop", Some("fix-login"), State::Waits(Wish::Leave));
    let shown = Shown {
        waits: vec![one],
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let row = &layout.rows.parts[0];
    assert_eq!(
        said(row),
        ["shop", "fix-login", "Waiting 12 min for approval", "Open"]
    );
    assert_eq!(row.shape, Shape::Raised);
    assert_eq!(row.press, Some(Press::Session("1".into())));
    assert_eq!(row.spoken, "shop, fix-login, Waiting 12 min for approval");
    let frames: Vec<NSRect> = row.texts.iter().map(|text| text.frame).collect();
    assert_eq!(frames[0], rect(78.0, 10.0, 28.0, 19.0));
    assert_eq!(frames[1], rect(112.0, 10.0, 63.0, 19.0));
    let button = row.button.as_ref().expect("a button").frame;
    assert_eq!(button, rect(348.0, 14.0, 46.0, 28.0));
    assert_eq!(frames[2], rect(78.0, 29.0, 259.0, 17.0));
}

#[test]
fn a_session_that_work_does_not_show_has_no_button_and_says_where_to_answer() {
    let outside = Session {
        lives: None,
        ..waits("1")
    };
    let background = Session {
        is_in_background: true,
        ..waits("2")
    };
    let may = session("3", "shop", None, State::MayWait);
    let was = State::WasWaiting(Wish::Answer, ago(5).expect("a moment"));
    let shown = Shown {
        waits: vec![outside, background],
        others: vec![may, session("4", "shop", None, was)],
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let rows: Vec<_> = layout.rows.parts.iter().map(|part| said(part)[1]).collect();
    assert_eq!(
        rows,
        [
            "Waiting 12 min for an answer. Use its terminal or app",
            "Waiting for an answer. Run claude agents in a terminal",
            "May be waiting for you. Check its terminal or app",
            "Was waiting for an answer at 15:12",
        ]
    );
    let first_stop = layout.stops().first().map(|stop| stop.part.name.clone());
    assert_eq!(first_stop, Some(Name::Window), "none of them presses");
}

#[test]
fn raised_rows_and_one_that_ended_keep_apart_and_plain_ones_do_not() {
    let ended = Session {
        state: State::WaitsNoMore,
        ..waits("2")
    };
    let failed = |agent| session(agent, "shop", None, State::Failed);
    let shown = Shown {
        waits: vec![waits("1"), ended, waits("3")],
        others: vec![failed("4"), failed("5")],
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let tops: Vec<f64> = tops(&layout).into_iter().map(|(top, _)| top).collect();
    assert_eq!(tops, [8.0, 70.0, 132.0, 188.0, 244.0]);
    let ended = &layout.rows.parts[1];
    assert_eq!(said(ended), ["shop", "No longer waiting"]);
    assert_eq!((ended.shape, &ended.press), (Shape::Plain, &None));
    assert_eq!(
        said(&layout.rows.parts[3]),
        ["shop", "Failed 12 min ago", "Open"]
    );
}

#[test]
fn a_line_unfolds_into_its_sessions_and_half_of_the_ninth_says_that_there_are_more() {
    let works: Vec<Session> = (0..13)
        .map(|at| {
            let worktree = format!("slice-{at}");
            session(&at.to_string(), "shop", Some(&worktree), State::Works)
        })
        .collect();
    let shown = Shown {
        statement: Some(Statement::Calm),
        works: works.clone(),
        idle: vec![session("20", "atlas", None, State::Idle)],
        ..nothing()
    };
    let folded = laid_out(&shown, &[], 900.0);
    assert_eq!(tops(&folded), [(8.0, 56.0), (72.0, 28.0), (100.0, 28.0)]);
    assert_eq!(folded.rows.parts[1].unfolds, Some(false));
    assert_eq!(folded.rows.parts[2].unfolds, None, "one opens at once");
    assert_eq!(
        folded.rows.parts[2].press,
        Some(Press::Session("20".into()))
    );

    let layout = laid_out(&shown, &[Group::Works], 900.0);
    let (group, area) = &layout.unfolded[0];
    assert_eq!(*group, Group::Works);
    assert_eq!(area.frame, rect(0.0, 100.0, WIDTH, 204.0));
    assert!((area.content - 13.0 * 24.0).abs() < 1e-9);
    assert_eq!(said(&area.parts[0]), ["slice-0", "12 min"]);
    let line = &layout.rows.parts[1];
    assert_eq!(said(line), ["13 working", "shop"], "no row below names it");
    let left = |part: &Part, at: usize| part.texts[at].frame.origin.x;
    assert!((left(&area.parts[0], 0) - left(line, 1)).abs() < f64::EPSILON);
    assert_eq!(layout.rows.parts[2].frame.origin.y.round(), 310.0);
    // Down through the unfolded rows, then on to the next line and the foot.
    let stops = layout.stops();
    assert_eq!(stops.len(), 1 + 13 + 1 + 2);
    assert_eq!(stops[1].part.name, Name::Unfolded(Group::Works, "0".into()));
    assert_eq!(stops[14].part.name, Name::Group(Group::Idle));

    let two = Shown {
        works: [&works[..1], &[session("21", "atlas", None, State::Works)]].concat(),
        ..nothing()
    };
    let layout = laid_out(&two, &[Group::Works], 900.0);
    let line = &layout.rows.parts[0];
    assert_eq!(said(line), ["2 working"], "the names stand below");
    let rows = &layout.unfolded[0].1.parts;
    assert_eq!(said(&rows[0]), ["shop", "slice-0", "12 min"]);
    assert_eq!(said(&rows[1]), ["atlas", "12 min"]);
}

#[test]
fn moru_stands_in_the_first_row_alone_as_what_it_says() {
    let poses = |shown: &Shown, cleared| {
        let cards = Cards::default();
        let mut setting = setting(&cards, &[], 800.0);
        setting.cleared = cleared;
        let parts = layout(shown, &setting).rows.parts;
        let poses = parts.iter().map(|part| part.moru.map(|(pose, _)| pose));
        assert!(parts[0].compass.is_none());
        poses.collect::<Vec<_>>()
    };
    let calm = |works| Shown {
        statement: Some(Statement::Calm),
        works,
        ..nothing()
    };
    let cleared = Some(Cleared {
        gigabytes: 6,
        ended_at: ago(1).expect("a moment"),
    });
    let works = || vec![session("w", "shop", None, State::Works)];
    assert_eq!(poses(&calm(vec![]), None), [Some(Pose::Dozes)]);
    assert_eq!(poses(&calm(works()), None), [Some(Pose::Works), None]);
    assert_eq!(poses(&calm(vec![]), cleared), [Some(Pose::Tells), None]);
    assert_eq!(poses(&calm(works()), cleared)[0], Some(Pose::Works));
    let failed = session("f", "shop", None, State::Failed);
    let two = Shown {
        waits: vec![waits("1")],
        others: vec![failed.clone()],
        ..nothing()
    };
    assert_eq!(poses(&two, None), [Some(Pose::Calls), None]);
    let one = |one: Session| Shown {
        others: vec![one],
        ..nothing()
    };
    assert_eq!(poses(&one(failed), None), [Some(Pose::Failed)]);
    let ended = session("e", "shop", None, State::WaitsNoMore);
    assert_eq!(poses(&one(ended), None), [Some(Pose::Stands)]);
    let reading = Shown {
        statement: Some(Statement::Reading),
        ..nothing()
    };
    assert_eq!(poses(&reading, None), [Some(Pose::Stands)]);
}

#[test]
fn who_stands_still_is_listed_with_since_when() {
    let idle = |agent: &str, since_at| Session {
        since_at,
        ..session(agent, "shop", Some(agent), State::Idle)
    };
    let ages = |idle: Vec<Session>| {
        let shown = Shown { idle, ..nothing() };
        let layout = laid_out(&shown, &[Group::Idle], 900.0);
        let of_line = layout.rows.parts.into_iter().map(|part| part.spoken);
        let below = layout.unfolded.into_iter().flat_map(|(_, area)| area.parts);
        of_line
            .chain(below.map(|part| part.spoken))
            .collect::<Vec<_>>()
    };
    let several = vec![
        idle("a", Moment::at_epoch_ms(NOW_MIN * 60_000 - 20_000)),
        idle("b", ago(5)),
        idle("c", ago(200)),
        idle("d", None),
    ];
    assert_eq!(
        ages(several),
        [
            "4 idle, shop, a, b, c, d",
            "a, just now",
            "b, 5 min",
            "c, 3 h",
            "d, earlier"
        ]
    );
    let alone = vec![idle("a", ago(5))];
    assert_eq!(ages(alone), ["1 idle, shop, a, 5 min"]);
}

#[test]
fn twelve_idle_leave_the_one_that_waits_its_place() {
    let named = |at: i32| format!("slice-{at}");
    let idle = (0..12).map(|at| session(&at.to_string(), "shop", Some(&named(at)), State::Idle));
    let shown = Shown {
        waits: vec![waits("w")],
        works: vec![session("20", "atlas", None, State::Works)],
        idle: idle.collect(),
        ..nothing()
    };
    let layout = laid_out(&shown, &[Group::Idle], 800.0);
    assert_eq!(tops(&layout), [(8.0, 56.0), (72.0, 28.0), (100.0, 28.0)]);
    assert!((layout.rows.content - layout.rows.frame.size.height).abs() < 1e-9);
    let area = &layout.unfolded[0].1;
    let in_sight = |part: &&Part| part.frame.origin.y + UNFOLDED <= area.frame.size.height;
    assert_eq!(area.parts.iter().filter(in_sight).count(), 8);
}

#[test]
fn a_panel_too_high_for_the_screen_scrolls_its_rows_and_keeps_its_foot() {
    let shown = Shown {
        waits: (0..20).map(|at| waits(&at.to_string())).collect(),
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 600.0);
    assert!((layout.height - 600.0).abs() < 1e-9);
    assert!(layout.rows.content > layout.rows.frame.size.height);
    assert_eq!(layout.foot.frame, rect(0.0, 558.0, WIDTH, 34.0));
    assert!((layout.rows.frame.size.height - 550.0).abs() < 1e-9);
}

#[test]
fn a_plan_to_end_is_told_over_the_foot_with_a_way_back() {
    let shown = Shown {
        statement: Some(Statement::Calm),
        leaves: true,
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let words: Vec<_> = layout.foot.parts.iter().flat_map(said).collect();
    assert_eq!(
        words,
        [
            "",
            "Atlas quits when agents finish",
            "Cancel",
            "Open Atlas",
            "Quit"
        ]
    );
    assert_eq!(layout.foot.parts[2].press, Some(Press::Stay));
    assert!((layout.foot.content - 64.0).abs() < 1e-9);
}

#[test]
fn a_long_name_loses_its_middle_the_worktree_first_and_nothing_overlaps() {
    let project = "customer-portal-backend-service";
    let worktree = "a-very-long-name-of-a-worktree-that-ends-in-7";
    let one = session("1", project, Some(worktree), State::Waits(Wish::Leave));
    let shown = Shown {
        waits: vec![one],
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let row = &layout.rows.parts[0];
    let [first, beside, _] = row.texts.as_slice() else {
        panic!("{:?}", row.texts);
    };
    assert!(beside.words.contains('…') && beside.words.ends_with("-7"));
    assert!(first.words.contains('…') && first.words.ends_with("service"));
    let right = |text: &Text| text.frame.origin.x + text.frame.size.width;
    assert!(right(first) < beside.frame.origin.x);
    assert!(right(beside) <= 337.0, "{}", right(beside));
    assert!(row.spoken.contains(project) && row.spoken.contains(worktree));
}

#[test]
fn a_line_names_as_many_as_fit_and_counts_the_rest() {
    let names = [
        "oh-my-ontology",
        "design-notes",
        "customer-portal",
        "warehouse-of-the-north",
        "shop",
    ];
    let works = (0..5).map(|at| session(&at.to_string(), names[at], None, State::Works));
    let shown = Shown {
        works: works.collect(),
        ..nothing()
    };
    let line = |shown: &Shown| {
        let layout = laid_out(shown, &[], 900.0);
        let part = &layout.rows.parts[0];
        assert!(wide(&part.texts[1].words, Style::Line) <= part.texts[1].frame.size.width);
        part.texts[1].words.clone()
    };
    assert_eq!(
        line(&shown),
        "oh-my-ontology, design-notes and 3 more projects"
    );
    let mut long = shown;
    long.works[0].project = "a-name-that-does-not-fit-on-one-line-of-the-panel".into();
    let cut = line(&long);
    assert!(
        cut.contains('…') && cut.ends_with(" and 4 more projects"),
        "{cut}"
    );
}

#[test]
fn a_lost_list_is_read_again_by_its_button_alone() {
    let lost = Statement::Lost {
        some_wait: true,
        last_read_at: ago(3),
    };
    let shown = Shown {
        waits: vec![waits("1")],
        statement: Some(lost),
        ..nothing()
    };
    let layout = laid_out(&shown, &[], 900.0);
    let row = &layout.rows.parts[1];
    assert_eq!(
        said(row),
        [
            "Cannot tell if more wait",
            "Session list last read at 15:12",
            "Read again"
        ]
    );
    assert_eq!(row.press, Some(Press::ReadAgain));
    assert!((row.frame.origin.y - 64.0).abs() < 1e-9);
}
