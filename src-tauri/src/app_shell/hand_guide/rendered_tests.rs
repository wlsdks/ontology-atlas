use std::path::PathBuf;

use super::*;
use crate::app_shell::system_calls::macos::panel::as_if_on_the_main_thread;
use crate::hand_permission::Then;

const TWICE: f64 = 2.0;

/// For a person to look at: the views as they stand in the window, and no window. It runs alone:
/// `ATLAS_GUIDE_PICTURES=<folder> cargo test -p ontology-atlas --lib hand_guide::rendered -- --ignored --test-threads=1`
#[test]
#[ignore = "writes pictures for a person to look at"]
fn every_state_is_drawn_into_a_folder() {
    let folder = std::env::var_os("ATLAS_GUIDE_PICTURES").map(PathBuf::from);
    let folder = folder.expect("the folder is named");
    let languages = [
        Language::English,
        Language::Korean,
        Language::Japanese,
        Language::Chinese,
    ];
    let states = [
        ("add", Says::Add, 900.0),
        ("add-low", Says::Add, 700.0),
        ("add-lowest", Says::Add, 560.0),
        ("switch-on", Says::SwitchOn, 900.0),
        ("chosen-apps", Says::OnlyChosenApps, 900.0),
        ("goes-on", Says::Allowed(Then::GoesOn), 900.0),
        ("person-goes-on", Says::Allowed(Then::PersonGoesOn), 900.0),
        ("allowed", Says::Allowed(Then::Nothing), 900.0),
    ];
    for language in languages {
        for more_contrast in [false, true] {
            for (name, says, room) in states {
                let setting = Setting {
                    language,
                    width: &drawing::width,
                    room,
                };
                let drawn = as_if_on_the_main_thread(|mtm| {
                    rendered(mtm, layout(says, &setting), Palette::of(more_contrast))
                });
                let kind = if more_contrast { "-contrast" } else { "" };
                let file = format!("{}-{name}{kind}.tiff", language.tag());
                std::fs::write(folder.join(file), drawn).expect("the folder takes a file");
            }
        }
    }
}

fn rendered(mtm: MainThreadMarker, layout: Layout, palette: Palette) -> Vec<u8> {
    let Layout { size, parts } = layout;
    let twice = NSSize::new(size.width * TWICE, size.height * TWICE);
    let ground = PartView::new(
        mtm,
        NSRect::new(NSPoint::ZERO, twice),
        move |bounds| drawing::draw_ground(bounds, palette),
        |_| {},
    );
    ground.setBoundsSize(size);
    ground.addSubview(&holds(mtm, size, parts, palette));
    let bounds = ground.bounds();
    let kept = ground.bitmapImageRepForCachingDisplayInRect(bounds);
    let kept = kept.expect("room for a picture");
    ground.cacheDisplayInRect_toBitmapImageRep(bounds, &kept);
    kept.TIFFRepresentation().expect("a picture").to_vec()
}
