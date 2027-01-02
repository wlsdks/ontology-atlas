//! Drives Moru on the screen in a walk build, where he stands on none: a child of `tray/moru_out.rs`, which
//! the product never holds.
#![allow(unsafe_code, unused_imports, clippy::all, clippy::pedantic)]
use std::fmt::Write as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_app_kit::{NSView, NSWindow};
use objc2_foundation::{MainThreadMarker, NSDictionary, NSString};
use tauri::AppHandle;

use crate::app_shell::outside_window::sessions::{Session, Shown, State, Wish};
use super::{MORU, Moru, News, brings, follows, is_opened, is_pointed_at, is_sent_away, is_tickled, tells, time_passed, with_moru};

pub(super) static IS_IN_SIGHT: AtomicBool = AtomicBool::new(true);
pub(super) static IS_POINTED_AT: AtomicBool = AtomicBool::new(false);

/// `wait` has a session wait for half a minute already, `long` for six, `answer` has it work again, `fail` and
/// `done` end it, `news:<what>` has him bring something else, `question` waits for an answer,
/// `hide` has an app in full screen over him and `show-him` takes it away, `rest` leaves the pointer on him
/// and `away` takes it off, `turn:<0 to 8>` has him come in that way next, `show:<0 to 4>` begins that show and `tickle:<which>` presses a dancer, `open`, `later` and `point` press and point, and `shot:<file>` takes his picture and, with
/// `-card` to its name, that of what he says. What stands there then is written to `into`.
pub(crate) fn walks(app: &AppHandle, act: &str, into: &str) {
    let (what, with) = act.split_once(':').unwrap_or((act, ""));
    let shown = |state| Shown {
        waits: if matches!(state, State::Waits(_)) { vec![one(state)] } else { vec![] },
        statement: None,
        others: if state == State::Failed { vec![one(state)] } else { vec![] },
        works: vec![],
        idle: if state == State::Idle { vec![one(state)] } else { vec![] },
        sessions: Default::default(),
        leaves: false,
    };
    match what {
        "wait" | "question" | "long" => {
            let ago = Duration::from_secs(if what == "long" { 360 } else { 31 });
            let wish = if what == "question" { Wish::Answer } else { Wish::Leave };
            let waits = shown(State::Waits(wish));
            follows(app, &shown(State::Works));
            with_moru(|moru| {
                moru.shown = waits.clone();
                moru.calls.follow(&waits, Instant::now().checked_sub(ago).unwrap());
                moru.looks();
            });
        }
        "answer" => follows(app, &shown(State::Works)),
        "fail" => {
            follows(app, &shown(State::Works));
            follows(app, &shown(State::Failed));
        }
        "done" => {
            follows(app, &shown(State::Idle));
            let came = tells(app, "walked", Duration::from_secs(38 * 60));
            crate::hidden_walk::note(&format!("moru came for work that ended: {came}"));
        }
        "news" => {
            follows(app, &shown(State::Works));
            let came = brings(news(with));
            crate::hidden_walk::note(&format!("moru came with {with}: {came}"));
        }
        "show" => {
            follows(app, &shown(State::Idle));
            with_moru(|moru| {
                moru.turn = with.parse::<usize>().unwrap() + 4;
                moru.begins_a_show();
            });
        }
        "turn" => {
            follows(app, &shown(State::Works));
            with_moru(|moru| moru.turn = with.parse::<usize>().unwrap() + 8);
        }
        "tickle" => is_tickled(with.parse().unwrap()),
        "open" => is_opened(),
        "later" => is_sent_away(),
        "point" => is_pointed_at(),
        "hide" | "show-him" => {
            IS_IN_SIGHT.store(what == "show-him", Ordering::Relaxed);
            time_passed();
        }
        "rest" | "away" => IS_POINTED_AT.store(what == "rest", Ordering::Relaxed),
        "shot" => shoots(with),
        _ => {}
    }
    let _ = std::fs::write(into, told());
}

fn news(what: &str) -> News {
    let name = || String::from("Nightly check");
    let whose = || String::from("Claude · work");
    match what {
        "memory" => News::MemoryRunsOut,
        "heat" => News::Overheats,
        "fans" => News::FansRace,
        "cpu" => News::ProcessorFull,
        "disk" => News::DiskRunsOut { free_gigabytes: 4 },
        "merge" => News::MergeStopped {
            project: "shop".into(),
            lives: tower_watch::Whereabouts { repository: "/code/shop".into(), folders: vec![], process: 1, started_at_ms: 0 },
        },
        "low" => News::PlanRunsOut { whose: whose(), percent: 96 },
        "anew" => News::PlanStartsAnew { whose: whose() },
        "failed" => News::RunFailed { name: name() },
        "map" => News::ToCheck { name: name(), count: 3 },
        "letter" => News::ToRead { name: name(), count: 2 },
        "update" => News::UpdateInstalled { version: "2.17.12".into() },
        _ => News::Cleared { gigabytes: 12 },
    }
}

fn one(state: State) -> Session {
    Session {
        agent: "walked".into(),
        project: "shop".into(),
        worktree: Some("checkout".into()),
        state,
        since_at: None,
        is_in_background: false,
        lives: None,
        task: None,
    }
}

fn told() -> String {
    with_moru(|moru| {
        if let Some(show) = &moru.show {
            let seen = show.dancers.iter().filter(|one| one.is_out && !one.is_gone);
            let lines = seen.map(|one| format!("{:?} at {:?}\n", one.body.shot(), one.body.window.frame()));
            return lines.collect();
        }
        let Some(out) = &moru.out else {
            return format!("in, looks again: {}\n", moru.next.is_some());
        };
        let mut lines = String::new();
        let _ = writeln!(lines, "{:?}", out.body.shot());
        let _ = writeln!(lines, "{:?} long: {}", out.matter, out.is_long);
        let _ = writeln!(lines, "says: {:?}, card: {}", out.says_what(), out.card.is_some());
        let _ = writeln!(lines, "at {:?}", out.body.window.frame());
        let _ = writeln!(lines, "moves: {}, looks again: {}", out.frames.is_some(), moru.next.is_some());
        lines
    })
    .unwrap_or_else(|| "never came\n".into())
}

/// Of a show one picture for each who is out, `-0` and on to its name.
fn shoots(file: &str) {
    with_moru(|moru| {
        if let Some(show) = &moru.show {
            let seen = show.dancers.iter().filter(|one| one.is_out && !one.is_gone);
            for (at, one) in seen.enumerate() {
                picture(&one.body.window, &file.replace(".png", &format!("-{at}.png")));
            }
            return;
        }
        let Some(out) = &moru.out else {
            return;
        };
        picture(&out.body.window, file);
        if let Some(card) = &out.card {
            picture(&card.window, &file.replace(".png", "-card.png"));
        }
    });
}

fn picture(window: &NSWindow, file: &str) {
    let Some(view) = window.contentView() else {
        return;
    };
    let bounds = view.bounds();
    // SAFETY: AppKit's own calls on a view of the main thread, each with arguments of its types.
    unsafe {
        let bitmap: *mut AnyObject = msg_send![&*view, bitmapImageRepForCachingDisplayInRect: bounds];
        let _: () = msg_send![&*view, cacheDisplayInRect: bounds, toBitmapImageRep: bitmap];
        let none: *mut AnyObject = msg_send![class!(NSDictionary), dictionary];
        let png: *mut AnyObject = msg_send![bitmap, representationUsingType: 4usize, properties: none];
        let _: bool = msg_send![png, writeToFile: &*NSString::from_str(file), atomically: true];
    }
}
