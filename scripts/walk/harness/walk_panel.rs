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
use crate::app_shell::outside_window::sessions::{OfTask, Session, Shown, State, Statement, Wish};
use crate::app_shell::outside_window::words::Language;
use super::super::{DRAWN, answers_to, control_tower, language, to_tell};
use super::layout::Part;
use super::{
    Ask, Host, Key, OPEN, Touch, became, closes, follows, hears, is_open, measures, opens, plans_are,
    touched,
};
use crate::app_shell::asks_of_tasks::{Became, Words};
use crate::work_status::build_output::DiskRoom;
use crate::work_status::overview::{By, Held, Overview, PortLine, Runs};

/// `open` opens or closes it, `key:down` is a key, `press:<words>` presses the first part that is read
/// so, `shot:<file>` takes a picture, `look:light` or `look:dark` changes the look, `say:ja` the
/// language, and `trouble` has this
/// Mac low on memory and disk and too hot, and one of three plans used up, until the next reading. `example:<file>` opens it on the example
/// that JSON file tells, with nothing of this Mac, and `example-later:<file>` has another take its place.
/// What stands there then is written to `into`.
pub(crate) fn walks(app: &AppHandle, act: &str, into: &str) {
    let (what, with) = act.split_once(':').unwrap_or((act, ""));
    if what == "moru" {
        return super::super::moru_out::walk_moru::walks(app, with, into);
    }
    match what {
        "open" if is_open() => closes(),
        "open" => stands(app),
        "example" => stands_as_told(app, &example_in(with)),
        "example-later" => follows(shown_in(&example_in(with))),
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

fn example_in(file: &str) -> serde_json::Value {
    let text = std::fs::read_to_string(file).expect("the example");
    serde_json::from_str(&text).expect("an example in JSON")
}

/// The panel on made-up sessions, plans and figures. No reader runs for it, so nothing real takes their place.
fn stands_as_told(app: &AppHandle, told: &serde_json::Value) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let shown = shown_in(told);
    let wanted = std::sync::Arc::new(agent_talk::Wanted::Command {
        command: said(&told["ask"]["command"]),
        description: Some(said(&told["ask"]["why"])),
        in_background: false,
        limit_ms: None,
        others: vec![],
    });
    let host = Host {
        item: NSRect::new(NSPoint::new(900.0, 876.0), NSSize::new(30.0, 24.0)),
        spoken: String::new(),
        asks: Rc::new(|ask| {
            if let Ask::Answer { ask, .. } = ask {
                became(&ask, Became::Sent);
            }
        }),
        closed: Box::new(|| {}),
        words: Box::new(move |_| Some(Words { what: std::sync::Arc::clone(&wanted), elsewhere: None })),
        cleared: Box::new(|| None),
        measures: None,
        plans: None,
    };
    let _ = app;
    opens(mtm, shown, Language::of(&said(&told["language"])), host);
    measures(Some(mac_in(&told["mac"])));
    plans_are(Some(plans_in(&told["plans"])));
}

fn said(of: &serde_json::Value) -> String {
    of.as_str().unwrap_or_default().into()
}

fn minutes_from_now(minutes: i64) -> Option<atlas_contract::Moment> {
    let now = confined_files::epoch_milliseconds(std::time::SystemTime::now());
    // Some seconds over, so that a picture taken a little later says the same minute.
    atlas_contract::Moment::at_epoch_ms(now + minutes * 60_000 - 5_000)
}

fn shown_in(told: &serde_json::Value) -> Shown {
    let session = |one: &serde_json::Value, state: State| Session {
        agent: said(&one["name"]),
        project: said(&told["project"]),
        worktree: Some(said(&one["name"])),
        state,
        since_at: minutes_from_now(-one["minutes"].as_i64().unwrap_or(1)),
        is_in_background: false,
        lives: Some(tower_watch::Whereabouts { repository: "/shop".into(), folders: vec!["/shop".into()], process: process_in(one), started_at_ms: 1 }),
        task: None,
    };
    let all = |of: &str, state: State| told[of].as_array().into_iter().flatten().map(|one| session(one, state)).collect::<Vec<_>>();
    let mut waits = all("waits", State::Waits(Wish::Leave));
    for one in &mut waits {
        one.task = Some(OfTask {
            id: one.agent.clone(),
            terminal: one.agent.clone(),
            folder: one.agent.replace(' ', "-"),
            repository: "/shop".into(),
            asks: vec![(one.agent.clone(), one.since_at)],
        });
    }
    let statement = waits.is_empty().then_some(Statement::Calm);
    Shown { waits, statement, others: vec![], works: all("works", State::Works), idle: all("idle", State::Idle), sessions: std::collections::BTreeMap::new(), leaves: false }
}

/// By it the figures know a session.
fn process_in(one: &serde_json::Value) -> u32 {
    one["process"].as_u64().unwrap_or_default() as u32
}

const GIB: f64 = 1_073_741_824.0;

fn mac_in(told: &serde_json::Value) -> this_mac::ThisMac {
    let number = |of: &str| told[of].as_f64().unwrap_or_default();
    let bytes = |gigabytes: f64| (gigabytes * GIB) as u64;
    let holders = told["holders"].as_array().into_iter().flatten().map(|one| Held {
        by: if one["process"].is_u64() { By::Session(process_in(one)) } else { By::Program(said(&one["name"])) },
        cores: one["cores"].as_f64(),
        memory_bytes: bytes(one["gigabytes"].as_f64().unwrap_or_default()),
    });
    let ports = told["ports"].as_array().into_iter().flatten().map(|one| PortLine {
        ports: vec![one["port"].as_u64().unwrap_or_default() as u16],
        program: said(&one["program"]),
        runs: Runs::InFolder(said(&one["folder"])),
    });
    this_mac::ThisMac {
        load: this_mac::Load::Read(Overview {
            busy_cores: told["busyCores"].as_f64(),
            core_count: number("cores") as u32,
            memory: machine_calls::resources::Memory {
                used_bytes: bytes(number("usedGigabytes")),
                total_bytes: bytes(number("gigabytes")),
                pressure: Some(machine_calls::resources::Pressure::Normal),
            },
            holders: holders.collect(),
            ports: Some(ports.collect()),
        }),
        disk: Some(DiskRoom {
            total: atlas_contract::ByteSize::of((number("diskGigabytes") * 1e9) as u64),
            free: atlas_contract::ByteSize::of((number("freeGigabytes") * 1e9) as u64),
            is_low: false,
        }),
        heat: Some(this_mac::Heat {
            hottest: this_mac::Celsius::Told(number("celsius") as i32),
            fan: Some(machine_calls::macos::sensors::Fan { speed: number("fan") as _, top_speed: 5_777 as _ }),
            judged: this_mac::Judged::Normal,
        }),
    }
}

fn plans_in(told: &serde_json::Value) -> Vec<Plan> {
    told.as_array().into_iter().flatten().map(|one| {
        let window = |lasts, of: &str, minutes| PlanWindow { percent: one[of].as_u64().unwrap_or_default() as u32, lasts, resets_at: minutes_from_now(minutes) };
        Plan {
            agent: if one["agent"] == "Codex" { "Codex" } else { "Claude" },
            account: one["account"].as_str().map(Into::into),
            used: minutes_from_now(0).map(|read_at| Used { windows: vec![window(Lasts::Hours(5), "fiveHours", 130), window(Lasts::Week, "week", 3 * 24 * 60)], read_at }),
        }
    }).collect()
}

/// A line for each part that says something, with its place in what holds it; `>` stands before one that can be pressed, `*` before the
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
    let NSRect { origin, size } = part.frame;
    let _ = writeln!(lines, "{indent}{at}{presses} {} [{button}] {:?} @{},{},{},{}", part.spoken, part.press, origin.x, origin.y, size.width, size.height);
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
