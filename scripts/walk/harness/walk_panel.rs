//! Drives the panel under the menu bar item in a walk build, where it stands on no screen: a child of
//! `tray/panel.rs`, which the product never holds.
#![allow(unsafe_code, unused_imports, clippy::all, clippy::pedantic)]
use std::fmt::Write as _;
use std::rc::Rc;

use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_foundation::{MainThreadMarker, NSDictionary, NSPoint, NSRect, NSSize, NSString};
use tauri::AppHandle;

use super::super::super::plan_use;
use agent_programs::plan_use::{Lasts, Plan, PlanWindow, Used};
use super::super::super::this_mac;
use super::super::words::Language;
use super::super::{DRAWN, answers_to, control_tower, language, to_tell};
use super::layout::Part;
use super::{
    Host, Key, OPEN, Touch, closes, hears, is_open, measures, opens, plans_are, touched,
};

/// `open` opens or closes it, `key:down` is a key, `press:<words>` presses the first part that is read
/// so, `shot:<file>` takes a picture, `look:light` or `look:dark` changes the look, `say:ja` the
/// language, and `trouble` has this
/// Mac low on memory and disk and too hot, and one of three plans used up, until the next reading. What stands there then is written to `into`.
pub(crate) fn walks(app: &AppHandle, act: &str, into: &str) {
    let (what, with) = act.split_once(':').unwrap_or((act, ""));
    if what == "moru" {
        return super::super::moru_out::walk_moru::walks(app, with, into);
    }
    match what {
        "open" if is_open() => closes(),
        "open" => stands(app),
        "key" => hears(match with {
            "down" => Key::Down,
            "up" => Key::Up,
            "tab" => Key::Tab,
            "enter" => Key::Return,
            "space" => Key::Space,
            "right" => Key::Unfold,
            "left" => Key::Fold,
            _ => Key::Escape,
        }),
        "press" => {
            let pressed = OPEN.with_borrow(|open| {
                let stops = open.as_ref()?.layout.stops();
                let stop = stops.into_iter().find(|stop| {
                    let button = stop.part.button.as_ref().map(|button| button.words.as_str());
                    let is_called = stop.part.spoken.contains(with) || button == Some(with);
                    stop.part.press.is_some() && is_called
                })?;
                Some(stop.part.name.clone())
            });
            let Some(pressed) = pressed else {
                let _ = std::fs::write(
                    into,
                    format!("panel: nothing to press is called \"{with}\"\n{}", told()),
                );
                return;
            };
            // As a pointer does it, so a press that comes too soon is refused here too.
            touched(&pressed, Touch::Began);
            touched(&pressed, Touch::Pressed);
        }
        "poke" => {
            let moru = OPEN.with_borrow(|open| {
                let stops = &open.as_ref()?.placed;
                stops.iter().find(|(_, placed)| placed.look.borrow().part.moru.is_some()).map(|(name, _)| name.clone())
            });
            for _ in 0..with.parse().unwrap_or(5) {
                if let Some(name) = &moru {
                    touched(name, Touch::Began);
                    touched(name, Touch::Pressed);
                }
            }
        }
        "shot" => shoots(with),
        "look" => OPEN.with_borrow_mut(|open| {
            if let Some(panel) = open {
                panel.wishes.is_dark = with == "dark";
                panel.takes_ground();
            }
        }),
        "say" => OPEN.with_borrow_mut(|open| {
            if let Some(panel) = open {
                panel.language = Language::of(with);
                panel.is_laid_out_anew();
            }
        }),
        "trouble" => {
            let now = OPEN.with_borrow(|open| Some(open.as_ref()?.figures.as_ref()?.mac.clone()));
            measures(now.map(troubled));
            plans_are(Some(used_up()));
        }
        _ => {}
    }
    let _ = std::fs::write(into, told());
}

fn troubled(mut mac: this_mac::ThisMac) -> this_mac::ThisMac {
    if let this_mac::Load::Read(overview) = &mut mac.load {
        overview.memory.pressure = Some(machine_calls::resources::Pressure::Critical);
        overview.memory.used_bytes = overview.memory.total_bytes / 32 * 31;
    }
    if let Some(disk) = &mut mac.disk {
        disk.free = atlas_contract::ByteSize::of(12_400_000_000);
        disk.is_low = true;
    }
    if let Some(heat) = &mut mac.heat {
        heat.judged = this_mac::Judged::SlowsTheMac;
    }
    mac
}

/// Two accounts of one agent, and one that runs out.
fn used_up() -> Vec<Plan> {
    let now = confined_files::epoch_milliseconds(std::time::SystemTime::now());
    let at = |minutes: i64| atlas_contract::Moment::at_epoch_ms(now + minutes * 60_000);
    let window = |lasts, percent, minutes| PlanWindow { percent, lasts, resets_at: at(minutes) };
    let plan = |agent, account: Option<&str>, windows, ago: i64| Plan {
        agent,
        account: account.map(Into::into),
        used: at(-ago).map(|read_at| Used { windows, read_at }),
    };
    let of_claude = |first, second| {
        vec![window(Lasts::Hours(5), first, 100), window(Lasts::Week, second, 3 * 24 * 60)]
    };
    vec![
        plan("Claude", None, of_claude(91, 74), 12),
        plan("Claude", Some("Second account"), of_claude(8, 100), 200),
        plan("Codex", None, vec![window(Lasts::Days(30), 18, 27 * 24 * 60)], 0),
    ]
}

fn stands(app: &AppHandle) {
    let (Some(mtm), Some(now)) = (MainThreadMarker::new(), DRAWN.with_borrow(Clone::clone)) else {
        return;
    };
    let (answers, reads, cleared) = (app.clone(), app.clone(), app.clone());
    let measured = app.clone();
    let watching = this_mac::watches(app, now.shown.listed(), move |mac| {
        let _ = measured.run_on_main_thread(move || measures(mac));
    });
    let told = app.clone();
    let plans = plan_use::watches(app, move |plans| {
        let _ = told.run_on_main_thread(move || plans_are(plans));
    });
    let host = Host {
        item: NSRect::new(NSPoint::new(900.0, 876.0), NSSize::new(30.0, 24.0)),
        spoken: now.item.spoken,
        asks: Rc::new(move |ask| {
            crate::hidden_walk::note(&format!("panel asks: {ask:?}"));
            answers_to(&answers, ask);
        }),
        closed: Box::new(|| {}),
        words: Box::new(move |ask| (control_tower::asks(&reads).words)(&reads, ask)),
        cleared: Box::new(move || to_tell(&cleared)),
        measures: watching,
        plans,
    };
    opens(mtm, now.shown, language(app), host);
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
            says(panel, part, "", &mut lines);
            for inside in &part.parts {
                says(panel, inside, "    ", &mut lines);
            }
        }
        lines
    })
}

fn says(panel: &super::Panel, part: &Part, indent: &str, lines: &mut String) {
    if part.spoken.is_empty() {
        return;
    }
    let at = if panel.focus.as_ref() == Some(&part.name) { "*" } else { " " };
    let presses = if part.press.is_some() { ">" } else { " " };
    let button = part.button.as_ref().map_or("", |button| &button.words);
    let _ = writeln!(lines, "{indent}{at}{presses} {} [{button}] {:?}", part.spoken, part.press);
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
