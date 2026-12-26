//! Drives the panel under the menu bar item in a walk build, where it stands on no screen: a child of
//! `tray/panel.rs`, which the product never holds.
#![allow(unsafe_code, unused_imports, clippy::all, clippy::pedantic)]
use std::fmt::Write as _;
use std::rc::Rc;

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_foundation::{MainThreadMarker, NSDictionary, NSPoint, NSRect, NSSize, NSString};
use tauri::AppHandle;

use super::super::{DRAWN, answers_to, language};
use super::{Host, Key, OPEN, closes, hears, is_open, opens, presses};

/// `open` opens or closes it, `key:down` is a key, `press:<words>` presses the first part that is read
/// so, `shot:<file>` takes a picture. What stands there then is written to `into`.
pub(crate) fn walks(app: &AppHandle, act: &str, into: &str) {
    let (what, with) = act.split_once(':').unwrap_or((act, ""));
    match what {
        "open" if is_open() => closes(),
        "open" => stands(app),
        "key" => hears(match with {
            "down" => Key::Next,
            "up" => Key::Previous,
            "enter" => Key::Press,
            "right" => Key::Unfold,
            "left" => Key::Fold,
            _ => Key::Escape,
        }),
        "press" => {
            let press = OPEN.with_borrow(|open| {
                let stops = open.as_ref()?.layout.stops();
                let stop = stops.into_iter().find(|part| {
                    let button = part.button.as_ref().map(|button| button.words.as_str());
                    part.spoken.contains(with) || button == Some(with)
                })?;
                stop.press.clone()
            });
            let Some(press) = press else {
                let _ = std::fs::write(
                    into,
                    format!("panel: nothing to press is called \"{with}\"\n{}", told()),
                );
                return;
            };
            presses(press);
        }
        "shot" => shoots(with),
        _ => {}
    }
    let _ = std::fs::write(into, told());
}

fn stands(app: &AppHandle) {
    let (Some(mtm), Some(now)) = (MainThreadMarker::new(), DRAWN.with_borrow(Clone::clone)) else {
        return;
    };
    let answers = app.clone();
    let host = Host {
        item: NSRect::new(NSPoint::new(900.0, 876.0), NSSize::new(30.0, 24.0)),
        spoken: now.item.spoken,
        asks: Rc::new(move |ask| {
            crate::hidden_walk::note(&format!("panel asks: {ask:?}"));
            answers_to(&answers, ask);
        }),
        closed: Box::new(|| {}),
    };
    opens(mtm, now.shown, language(), host);
}

/// A line for each part that says something; `>` stands before one that can be pressed, `*` before the
/// one the keys are at.
fn told() -> String {
    OPEN.with_borrow(|open| {
        let Some(panel) = open else {
            return "closed".into();
        };
        let mut lines = format!("{} high\n", panel.layout.height);
        let every = panel.layout.rows.parts.iter();
        let under = panel.layout.unfolded.iter().flat_map(|(_, area)| &area.parts);
        for part in every.chain(under).chain(&panel.layout.foot.parts) {
            if part.spoken.is_empty() {
                continue;
            }
            let at = if panel.focus.as_ref() == Some(&part.name) { "*" } else { " " };
            let presses = if part.press.is_some() { ">" } else { " " };
            let button = part.button.as_ref().map_or("", |button| &button.words);
            let _ = writeln!(lines, "{at}{presses} {} [{button}] {:?}", part.spoken, part.press);
        }
        lines
    })
}

fn shoots(file: &str) {
    OPEN.with_borrow(|open| {
        let Some(view) = open.as_ref().and_then(|panel| panel.window.contentView()) else {
            return;
        };
        let bounds = view.bounds();
        // SAFETY: AppKit's own calls on a view of the main thread, each with arguments of its types.
        unsafe {
            let bitmap: *mut AnyObject =
                msg_send![&*view, bitmapImageRepForCachingDisplayInRect: bounds];
            let _: () = msg_send![&*view, cacheDisplayInRect: bounds, toBitmapImageRep: bitmap];
            let none: *mut AnyObject = msg_send![class!(NSDictionary), dictionary];
            let png: *mut AnyObject =
                msg_send![bitmap, representationUsingType: 4usize, properties: none];
            let _: bool = msg_send![png, writeToFile: &*NSString::from_str(file), atomically: true];
        }
    });
}
