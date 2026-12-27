use std::path::PathBuf;

use super::face::Face;
use objc2_foundation::NSSize;

use super::layout::{HIGH, Setting, layout};
use super::timing::Now;
use super::*;
use crate::app_shell::system_calls::macos::panel::as_if_on_the_main_thread;
use crate::hand_control::{Act, App, Did, Shows, Step, Waits};

const TWICE: f64 = 2.0;
const CALCULATOR: &str = "/System/Applications/Calculator.app";

pub(super) fn app(name: &str, place: &str) -> App {
    App {
        name: name.to_owned(),
        place: Some(place.into()),
    }
}

/// Every state, as the names of a language have it.
pub(super) fn states(language: Language) -> Vec<(&'static str, Shows, Now)> {
    let (notes, sums, milk, long) = match language {
        Language::English => ("Notes", "Calculator", "Milk", "What we send to customers"),
        Language::Korean => ("메모", "계산기", "우유", "고객에게 보낼 안내 문구"),
        Language::Japanese => ("メモ", "計算機", "牛乳", "お客様に送るご案内の文面"),
        Language::Chinese => ("备忘录", "计算器", "牛奶", "发给客户的通知内容和说明"),
    };
    let notes = app(notes, "/System/Applications/Notes.app");
    let sums = app(sums, CALCULATOR);
    let named_long = app("Blackmagic Disk Speed Test", CALCULATOR);
    let wrote_step = |on: &str| Step {
        act: Act::Write,
        on: on.to_owned(),
    };
    let wrote = |on: &str| Did::Step(wrote_step(on));
    let works = |app: &App, others: &[&App], did: &Did| Shows::Works {
        app: app.clone(),
        others: others.iter().map(|app| (*app).clone()).collect(),
        did: did.clone(),
        last_act_ms: 0,
        waits: None,
    };
    let works_while = |waits| Shows::Works {
        app: notes.clone(),
        others: Vec::new(),
        did: wrote(milk),
        last_act_ms: 0,
        waits: Some(waits),
    };
    let off = |is_kept, stopped| Shows::Off {
        is_kept,
        stopped,
        did_not_turn_on: false,
    };
    let is_waited_for = false;
    let permission = Shows::NeedsPermission { is_waited_for };
    let now = Now::default();
    let quiet = Now {
        quiet_s: Some(40),
        ..now
    };
    let guide_open = Now {
        is_guide_open: true,
        ..now
    };
    vec![
        ("01-off", off(Some(true), None), now),
        ("02-at-rest", Shows::AtRest, now),
        ("03-works", works(&notes, &[], &wrote(milk)), now),
        ("04-quiet", works(&notes, &[], &wrote(milk)), quiet),
        ("05-two-apps", works(&sums, &[&notes], &wrote(milk)), now),
        (
            "06-asks",
            Shows::Asks {
                app: notes.clone(),
                conversation: String::new(),
            },
            now,
        ),
        (
            "07-you-use-it",
            Shows::WaitsForFront { app: notes.clone() },
            now,
        ),
        (
            "08-off-during-work",
            off(Some(true), Some((notes.clone(), wrote(milk)))),
            now,
        ),
        ("09-permission", permission.clone(), now),
        ("10-guide-open", permission, guide_open),
        ("11-off-not-kept", off(Some(false), None), now),
        ("12-long", works(&named_long, &[], &wrote(long)), now),
        ("13-only-looks", works(&notes, &[], &Did::Nothing), now),
        (
            "19-act-under-way",
            works(&notes, &[], &Did::UnderWay(wrote_step(milk))),
            now,
        ),
        ("16-stopping", Shows::Stops { app: notes.clone() }, now),
        ("17-works-one-asks", works_while(Waits::Answer), now),
        (
            "18-works-one-needs-macos",
            works_while(Waits::Permission),
            now,
        ),
        (
            "15-not-turned-on",
            Shows::Off {
                is_kept: Some(true),
                stopped: None,
                did_not_turn_on: true,
            },
            now,
        ),
        (
            "14-off-unknown",
            off(Some(true), Some((notes, Did::CannotTell))),
            now,
        ),
    ]
}

/// For a person to look at: the views as they stand in the window, and no window. It runs alone:
/// `ATLAS_CONTROL_PICTURES=<folder> cargo test -p ontology-atlas --lib hand_control::rendered -- --ignored --test-threads=1`
#[test]
#[ignore = "writes pictures for a person to look at"]
fn every_state_is_drawn_into_a_folder() {
    let folder = std::env::var_os("ATLAS_CONTROL_PICTURES").map(PathBuf::from);
    let folder = folder.expect("the folder is named");
    let languages = [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ];
    for language in languages {
        for more_contrast in [false, true] {
            for (name, shows, now) in states(language) {
                let setting = Setting {
                    language,
                    width: &drawing::width,
                    now,
                };
                let laid_out = layout(&shows, &setting);
                let palette = Palette::of(more_contrast);
                let picture =
                    as_if_on_the_main_thread(|mtm| rendered(mtm, &laid_out, palette, language));
                let kind = if more_contrast { "-contrast" } else { "" };
                let file = format!("{}-{name}{kind}.tiff", language.tag());
                std::fs::write(folder.join(file), picture).expect("the folder takes a file");
            }
        }
    }
}

fn rendered(
    mtm: MainThreadMarker,
    layout: &Layout,
    palette: Palette,
    language: Language,
) -> Vec<u8> {
    let size = NSSize::new(layout.width, HIGH);
    let twice = NSSize::new(size.width * TWICE, size.height * TWICE);
    let face = Face::new(mtm, layout.clone(), palette, language, |_| {});
    let ground = &face.ground;
    ground.setFrameSize(twice);
    ground.setBoundsSize(size);
    face.stands_in(size.width);
    let bounds = ground.bounds();
    let kept = ground.bitmapImageRepForCachingDisplayInRect(bounds);
    let kept = kept.expect("room for a picture");
    ground.cacheDisplayInRect_toBitmapImageRep(bounds, &kept);
    kept.TIFFRepresentation().expect("a picture").to_vec()
}
