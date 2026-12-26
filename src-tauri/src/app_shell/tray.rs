//! The item in the menu bar: a compass whose drawing says whether a session waits for the person, and a
//! menu that names each. `lines` holds what stands there and `words` its words; here it is drawn.

mod clock;
mod lines;
mod one_line;
mod words;

use std::path::Path;

use objc2_app_kit::NSAccessibility as _;
use objc2_foundation::{MainThreadMarker, NSLocale, NSRunLoop, NSString};
use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Runtime, Wry};
use tower_watch::Standing;

use self::lines::{Item, Line, Picture, Press};
use self::words::Language;
use super::closed_window::Kept;
use super::deep_link::{OwnPage, keep_own_page};
use super::quit::ask_to_quit;
use super::quit_when_done;
use super::window::show_main_window;
use crate::{APP_LOCALES, DEFAULT_APP_LOCALE};

const NATIVE_TRAY_ID: &str = "ontology-atlas-tray";
const NATIVE_TRAY_OPEN_ID: &str = "ontology-atlas-tray-open";
const NATIVE_TRAY_NEEDS_YOU_ID: &str = "ontology-atlas-tray-needs-you";
const NATIVE_TRAY_WORK_ID: &str = "ontology-atlas-tray-work";
const NATIVE_TRAY_SESSION_STATUS_ID: &str = "ontology-atlas-tray-session-status";
const NATIVE_TRAY_QUIT_ID: &str = "ontology-atlas-tray-quit";
const NATIVE_TRAY_STAY_ID: &str = "ontology-atlas-tray-stay";

/// The item and its whole menu as they are to look.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Appearance {
    item: Item,
    lines: Vec<Line>,
}

fn locale_for_language_tag<'a>(tag: &str, locales: &[&'a str]) -> Option<&'a str> {
    let tag = tag.to_ascii_lowercase();
    let mut parts = tag.split('-');
    let primary = parts.next().unwrap_or_default();
    if primary == "zh" && parts.any(|part| matches!(part, "hant" | "tw" | "hk" | "mo")) {
        return None;
    }
    locales.iter().copied().find(|locale| *locale == primary)
}

fn native_tray_locale<'a>(candidates: &[String], locales: &[&'a str]) -> &'a str {
    candidates
        .iter()
        .find_map(|tag| locale_for_language_tag(tag, locales))
        .unwrap_or(DEFAULT_APP_LOCALE)
}

/// The person's languages, most wanted first, as macOS resolves them for this app; read from
/// memory, so the launch waits on no program.
fn preferred_languages() -> Vec<String> {
    NSLocale::preferredLanguages()
        .iter()
        .map(|language| language.to_string())
        .collect()
}

/// `open` is the folder the window holds; `leaves`: Atlas ends once no agent works.
pub(crate) fn appearance(standing: &Standing, open: Option<&Path>, leaves: bool) -> Appearance {
    let locale = native_tray_locale(&preferred_languages(), &APP_LOCALES);
    let language = Language::of(locale);
    let clock = clock::Clock::now();
    Appearance {
        item: lines::item(standing, language),
        lines: lines::lines(standing, open, leaves, language, &|at| clock.write(at)),
    }
}

/// What a notice says of a project in which a session waits for long.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Notice {
    pub(crate) title: String,
    pub(crate) body: String,
}

pub(super) fn notice(standing: &Standing, project: &str) -> Option<Notice> {
    let locale = native_tray_locale(&preferred_languages(), &APP_LOCALES);
    let clock = clock::Clock::now();
    lines::notice(standing, project, Language::of(locale), &|at| {
        clock.write(at)
    })
}

/// Puts the item there, with its two lasting lines until something is known. It keeps nothing alive
/// after quit, and gives the page no permission for the menu bar.
pub(crate) fn install_native_tray(app: &mut tauri::App) -> tauri::Result<()> {
    let nothing_yet = appearance(&Standing::before_any_look(), None, false);
    TrayIconBuilder::with_id(NATIVE_TRAY_ID)
        .icon_templated(picture(nothing_yet.item.picture))
        .tooltip(&nothing_yet.item.spoken)
        .menu(&menu(app.handle(), &nothing_yet.lines)?)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| pressed(app, event.id().0.as_str()))
        .build(app)?;
    Ok(())
}

/// Answers a line of the menu, and no other id: every menu of the app reports here.
fn pressed(app: &AppHandle, id: &str) {
    match id {
        NATIVE_TRAY_OPEN_ID => show_main_window(app),
        NATIVE_TRAY_NEEDS_YOU_ID => show_page(app, OwnPage::NeedsYou),
        NATIVE_TRAY_WORK_ID => show_page(app, OwnPage::Work),
        NATIVE_TRAY_SESSION_STATUS_ID => show_page(app, OwnPage::SessionStatus),
        NATIVE_TRAY_QUIT_ID => ask_to_quit(app),
        NATIVE_TRAY_STAY_ID => quit_when_done::is_taken_back(app),
        _ => {}
    }
}

/// Has `tell` called when the pointer comes to the item, so before a click can open its menu.
pub(super) fn when_pointed_at(app: &AppHandle, tell: impl Fn() + Send + Sync + 'static) {
    let Some(tray) = app.tray_by_id(NATIVE_TRAY_ID) else {
        return;
    };
    tray.on_tray_icon_event(move |_, event| {
        if matches!(event, TrayIconEvent::Enter { .. }) {
            tell();
        }
    });
}

/// Says under the item, once, that Atlas stays. On the main thread.
/// `true` when it stands there, and when there was nothing to say.
pub(super) fn says_what_stays(app: &AppHandle, is_first: bool, kept: Kept) -> bool {
    let locale = native_tray_locale(&preferred_languages(), &APP_LOCALES);
    let Some(text) = words::at_closing(is_first, kept, Language::of(locale)) else {
        return true;
    };
    let stands = if is_first {
        one_line::READ_TWICE
    } else {
        one_line::GLANCED_AT
    };
    let Some(tray) = app.tray_by_id(NATIVE_TRAY_ID) else {
        return false;
    };
    one_line::shows(app, &tray, text, stands).unwrap_or_else(|error| {
        log::warn!("menu bar: it was not said what stays: {error}");
        false
    })
}

pub(super) fn says_it_opens_with_mac<R: Runtime>(app: &AppHandle<R>) {
    says(app, words::Phrase::OpensWithMac);
}

pub(super) fn says_when_it_ends(app: &AppHandle) {
    says(app, words::Phrase::EndsWhenDone);
}

fn says<R: Runtime>(app: &AppHandle<R>, phrase: words::Phrase<'_>) {
    let locale = native_tray_locale(&preferred_languages(), &APP_LOCALES);
    let text = phrase.say(Language::of(locale));
    let Some(tray) = app.tray_by_id(NATIVE_TRAY_ID) else {
        return;
    };
    match one_line::shows(app, &tray, text, one_line::READ_TWICE) {
        Ok(true) => {}
        Ok(false) => log::warn!("menu bar: no room for a line under the item"),
        Err(error) => {
            log::warn!("menu bar: a line under the item was not said: {error}");
        }
    }
}

/// Draws it, on the main thread. `false` while its menu stands open: one that is replaced closes under
/// the pointer, so nothing is drawn before the person closed it.
pub(super) fn show(app: &AppHandle, now: &Appearance, before: Option<&Appearance>) -> bool {
    if a_menu_stands_open() {
        return false;
    }
    if let Err(error) = draw(app, now, before) {
        log::warn!("menu bar: what is known could not be shown: {error}");
    }
    true
}

/// While a menu is open the main thread runs in this mode, whichever menu of the app it is.
fn a_menu_stands_open() -> bool {
    let mode = NSRunLoop::currentRunLoop().currentMode();
    mode.is_some_and(|mode| mode.to_string() == "NSEventTrackingRunLoopMode")
}

fn draw(app: &AppHandle, now: &Appearance, before: Option<&Appearance>) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(NATIVE_TRAY_ID) else {
        return Ok(());
    };
    let (item, drawn) = (&now.item, before.map(|before| &before.item));
    if drawn.map(|drawn| drawn.picture) != Some(item.picture) {
        tray.set_icon_templated(Some(picture(item.picture)))?;
    }
    if drawn != Some(item) {
        tray.set_title(item.number.as_deref())?;
        tray.set_tooltip(Some(&item.spoken))?;
        let spoken = item.spoken.clone();
        tray.with_inner_tray_icon(move |tray| {
            let mtm = MainThreadMarker::new()?;
            let button = tray.ns_status_item()?.button(mtm)?;
            button.setAccessibilityLabel(Some(&NSString::from_str(&spoken)));
            Some(())
        })?;
    }
    if before.is_none_or(|before| before.lines != now.lines) {
        tray.set_menu(Some(menu(app, &now.lines)?))?;
    }
    Ok(())
}

/// Black and clear, two pixels a point; macOS tints it.
fn picture(picture: Picture) -> tauri::image::Image<'static> {
    match picture {
        Picture::NeedsYou => tauri::include_image!("icons/menu-bar/needs-you.png"),
        Picture::Trouble => tauri::include_image!("icons/menu-bar/trouble.png"),
        Picture::Working => tauri::include_image!("icons/menu-bar/working.png"),
        Picture::Quiet => tauri::include_image!("icons/menu-bar/quiet.png"),
        Picture::NothingKnown => tauri::include_image!("icons/menu-bar/nothing-known.png"),
    }
}

fn menu(app: &AppHandle, lines: &[Line]) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    for line in lines {
        menu.append(drawn(app, line)?.as_ref())?;
    }
    Ok(menu)
}

fn drawn(app: &AppHandle, line: &Line) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    // The library takes a single `&` for the mark of a shortcut key.
    let plain = |text: &str| text.replace('&', "&&");
    Ok(match line {
        Line::Press(text, press) => {
            let id = match press {
                Press::Window => NATIVE_TRAY_OPEN_ID,
                Press::NeedsYou => NATIVE_TRAY_NEEDS_YOU_ID,
                Press::Work => NATIVE_TRAY_WORK_ID,
                Press::SessionStatus => NATIVE_TRAY_SESSION_STATUS_ID,
                Press::Quit => NATIVE_TRAY_QUIT_ID,
                Press::Stay => NATIVE_TRAY_STAY_ID,
            };
            Box::new(MenuItem::with_id(app, id, plain(text), true, None::<&str>)?)
        }
        Line::Aside(text) => Box::new(MenuItem::new(app, plain(text), false, None::<&str>)?),
        Line::More(text, under) => {
            let submenu = Submenu::new(app, plain(text), true)?;
            for line in under {
                submenu.append(drawn(app, line)?.as_ref())?;
            }
            Box::new(submenu)
        }
        Line::Separator => Box::new(PredefinedMenuItem::separator(app)?),
    })
}

/// Brings the window forward and has the page go there by its own router.
fn show_page(app: &AppHandle, page: OwnPage) {
    show_main_window(app);
    if let Err(error) = keep_own_page(app, page) {
        log::warn!("menu bar: the page was not told, and finds the address when it asks: {error}");
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_first_language_the_app_has_is_spoken() {
        let tags = |list: &[&str]| list.iter().map(ToString::to_string).collect::<Vec<_>>();
        let spoken = |list: &[&str]| super::native_tray_locale(&tags(list), &crate::APP_LOCALES);
        assert_eq!(spoken(&["ko-KR", "en-US"]), "ko");
        assert_eq!(spoken(&["en-US", "ko-KR"]), "en");
        assert_eq!(
            spoken(&["fr-FR", "ko-KR"]),
            "ko",
            "a language the app lacks yields to the next one the person reads"
        );
        assert_eq!(spoken(&[]), "en");
    }

    #[test]
    fn the_languages_macos_reports_are_language_tags() {
        let languages = super::preferred_languages();
        assert!(!languages.is_empty(), "macOS reported no language");
        for language in languages {
            assert!(
                language
                    .chars()
                    .all(|letter| letter.is_ascii_alphanumeric() || letter == '-'),
                "{language:?} is not a language tag"
            );
        }
    }

    #[test]
    fn native_tray_locale_maps_any_injected_locale_list() {
        let four = ["en", "ko", "ja", "zh"];
        let tags = |list: &[&str]| list.iter().map(ToString::to_string).collect::<Vec<_>>();
        for (tag, expected) in [
            ("ja-JP", "ja"),
            ("ja", "ja"),
            ("zh-Hans-CN", "zh"),
            ("zh-CN", "zh"),
            ("zh-SG", "zh"),
            ("zh", "zh"),
            ("zh-Hant-TW", "en"),
            ("zh-TW", "en"),
            ("zh-HK", "en"),
            ("fr-FR", "en"),
            ("", "en"),
        ] {
            assert_eq!(
                super::native_tray_locale(&tags(&[tag]), &four),
                expected,
                "{tag}"
            );
        }
        assert_eq!(
            super::native_tray_locale(&tags(&["ja-JP"]), &["en", "ko"]),
            "en"
        );
    }
}
