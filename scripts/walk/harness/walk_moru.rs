//! Drives Moru on the screen in a walk build, where he stands on none: a child of `tray/moru_out.rs`, which
//! the product never holds.
#![allow(unsafe_code, unused_imports, clippy::all, clippy::pedantic)]
use std::fmt::Write as _;
use std::time::{Duration, Instant};

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_app_kit::{NSView, NSWindow};
use objc2_foundation::{MainThreadMarker, NSDictionary, NSString};
use tauri::AppHandle;

use super::super::rows::{Session, Shown, State, Wish};
use super::{MORU, Moru, follows, is_opened, is_pointed_at, is_sent_away, tells, with_moru};

/// `wait` has a session wait for half a minute already, `long` for six, `answer` has it work again, `fail` and
/// `done` end it, `open`, `later` and `point` press and point, and `shot:<file>` takes his picture and, with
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
        "wait" | "long" => {
            let ago = Duration::from_secs(if what == "wait" { 31 } else { 360 });
            let waits = shown(State::Waits(Wish::Leave));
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
        "open" => is_opened(),
        "later" => is_sent_away(),
        "point" => is_pointed_at(),
        "shot" => shoots(with),
        _ => {}
    }
    let _ = std::fs::write(into, told());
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
        let Some(out) = &moru.out else {
            return format!("in, looks again: {}\n", moru.next.is_some());
        };
        let mut lines = String::new();
        let _ = writeln!(lines, "{:?}", out.drawn.borrow().shot);
        let _ = writeln!(lines, "{:?} long: {}", out.call.why, out.is_long);
        let _ = writeln!(lines, "says: {:?}, card: {}", out.says_what(), out.card.is_some());
        let _ = writeln!(lines, "at {:?}", out.window.frame());
        let _ = writeln!(lines, "moves: {}, looks again: {}", out.frames.is_some(), moru.next.is_some());
        lines
    })
    .unwrap_or_else(|| "never came\n".into())
}

fn shoots(file: &str) {
    with_moru(|moru| {
        let Some(out) = &moru.out else {
            return;
        };
        picture(&out.window, file);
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
