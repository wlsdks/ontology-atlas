use std::path::PathBuf;

use super::layout::{Setting, layout};
use super::*;
use crate::app_shell::dark_panel::draw_ground;
use crate::app_shell::system_calls::macos::panel::as_if_on_the_main_thread;
use crate::hand_control::{Act, App, Did, Shows, Step};

const TWICE: f64 = 2.0;

pub(super) fn app(name: &str, place: &str) -> App {
    App {
        name: name.to_owned(),
        place: place.into(),
    }
}

/// Every state, as the names of a language have it.
pub(super) fn states(language: Language) -> Vec<(&'static str, Shows, Option<u64>)> {
    let (notes, sums, milk, long) = match language {
        Language::English => ("Notes", "Calculator", "Milk", "What we send to customers"),
        Language::Korean => ("메모", "계산기", "우유", "고객에게 보낼 안내 문구"),
        Language::Japanese => ("メモ", "計算機", "牛乳", "お客様に送るご案内の文面"),
        Language::Chinese => ("备忘录", "计算器", "牛奶", "发给客户的通知内容和说明"),
    };
    let notes = app(notes, "/System/Applications/Notes.app");
    let sums = app(sums, "/System/Applications/Calculator.app");
    let named_long = app("Blackmagic Disk Speed Test", &sums.place.to_string_lossy());
    let wrote = |on: &str| {
        Did::Step(Step {
            act: Act::Write,
            on: on.to_owned(),
        })
    };
    let works = |app: &App, others: &[&App], did: &Did| Shows::Works {
        app: app.clone(),
        others: others.iter().map(|app| (*app).clone()).collect(),
        did: did.clone(),
        last_act_ms: 0,
    };
    let off = |is_kept, stopped| Shows::Off { is_kept, stopped };
    vec![
        ("01-off", off(Some(true), None), None),
        ("02-at-rest", Shows::AtRest, None),
        ("03-works", works(&notes, &[], &wrote(milk)), None),
        ("04-quiet", works(&notes, &[], &wrote(milk)), Some(40)),
        ("05-two-apps", works(&sums, &[&notes], &wrote(milk)), None),
        (
            "06-asks",
            Shows::Asks {
                app: notes.clone(),
                conversation: String::new(),
            },
            None,
        ),
        (
            "07-you-use-it",
            Shows::WaitsForFront { app: notes.clone() },
            None,
        ),
        (
            "08-off-during-work",
            off(Some(true), Some((notes.clone(), wrote(milk)))),
            None,
        ),
        (
            "09-permission",
            Shows::NeedsPermission {
                is_guide_open: false,
            },
            None,
        ),
        (
            "10-guide-open",
            Shows::NeedsPermission {
                is_guide_open: true,
            },
            None,
        ),
        ("11-off-not-kept", off(Some(false), None), None),
        ("12-long", works(&named_long, &[], &wrote(long)), None),
        ("13-only-looks", works(&notes, &[], &Did::Nothing), None),
        (
            "14-off-unknown",
            off(Some(true), Some((notes, Did::CannotTell))),
            None,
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
            for (name, shows, quiet_s) in states(language) {
                let setting = Setting {
                    language,
                    width: &drawing::width,
                    quiet_s,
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
    let ground = PartView::new(
        mtm,
        NSRect::new(NSPoint::ZERO, twice),
        move |bounds| draw_ground(bounds, palette),
        |_| {},
    );
    ground.setBoundsSize(size);
    ground.addSubview(&drawn(mtm, layout, palette, language, |_| {}).holds);
    let bounds = ground.bounds();
    let kept = ground.bitmapImageRepForCachingDisplayInRect(bounds);
    let kept = kept.expect("room for a picture");
    ground.cacheDisplayInRect_toBitmapImageRep(bounds, &kept);
    kept.TIFFRepresentation().expect("a picture").to_vec()
}
