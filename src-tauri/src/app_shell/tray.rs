//! The item in the menu bar: a compass whose drawing says whether a session waits for the person, and a
//! panel under it that names each. `rows` holds what stands there; here the item is drawn and pressed.

mod answering;
mod by_itself;
mod clock;
mod moru_out;
mod one_line;
mod panel;
mod rows;
mod spelled_out;
mod words;

use std::cell::RefCell;
use std::rc::Rc;
use std::time::Duration;

use objc2::rc::Retained;
use objc2_app_kit::NSAccessibility as _;
use objc2_foundation::{MainThreadMarker, NSLocale, NSRect, NSString};
use tauri::tray::{MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};
use tower_watch::Standing;

pub(crate) use self::by_itself::{ActsAlone, Cleared};
use self::panel::{Ask, Host};
use self::rows::{Item, Picture, Shown};
pub(super) use self::spelled_out::on_one_line;
pub(super) use self::words::Language;
use super::asks_of_tasks::{Task, TerminalWish};
use super::closed_window::{self, Kept};
use super::control_tower::{self, Asking, Ended};
use super::deep_link::{
    keep_agents, keep_automations, keep_resources, keep_session, keep_session_setting, keep_task,
};
use super::occasions::News;
use super::plan_use;
use super::quit::ask_to_quit;
use super::quit_when_done;
use super::system_calls::macos::panel::{PressTarget, when_pressed};
use super::this_mac;
use super::window::show_main_window;
use crate::{APP_LOCALES, DEFAULT_APP_LOCALE};

const NATIVE_TRAY_ID: &str = "ontology-atlas-tray";

/// The item as it is to look, and what its panel holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Appearance {
    item: Item,
    shown: Shown,
}

thread_local! {
    /// What the item says now, for the panel that a press opens. On the main thread.
    static DRAWN: RefCell<Option<Appearance>> = const { RefCell::new(None) };
    static PRESS_WITHOUT_POINTER: RefCell<Option<Retained<PressTarget>>> =
        const { RefCell::new(None) };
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

/// The language that the window shows, or last showed in an earlier run; before it ever showed one, that of
/// macOS.
pub(super) fn language<R: Runtime>(app: &AppHandle<R>) -> Language {
    closed_window::language(app)
        .unwrap_or_else(|| Language::of(native_tray_locale(&preferred_languages(), &APP_LOCALES)))
}

/// `leaves`: Atlas ends once no agent works.
pub(super) fn appearance<R: Runtime>(
    app: &AppHandle<R>,
    standing: &Standing,
    asking: &Asking,
    leaves: bool,
) -> Appearance {
    let shown = rows::shown(standing, asking, leaves);
    Appearance {
        item: rows::item(standing, &shown, language(app)),
        shown,
    }
}

/// What a notice says of a project in which a session waits for long.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Notice {
    pub(crate) title: String,
    pub(crate) body: String,
}

pub(super) fn notice(app: &AppHandle, standing: &Standing, project: &str) -> Option<Notice> {
    let language = language(app);
    let clock = clock::Clock::now(language);
    rows::notice(standing, project, language, &|at| clock.write(at))
}

/// Has Moru come out with it. `false` where he does not, or the person would not see him: a notice is to say
/// it then. On the main thread.
pub(super) fn moru_tells(app: &AppHandle, agent: &str, took: Duration) -> bool {
    moru_out::tells(app, agent, took)
}

/// The same for what is no session. `false` where he is out already.
pub(super) fn moru_brings(news: News) -> bool {
    moru_out::brings(news)
}

pub(super) fn last_cleared(app: &AppHandle) -> Option<Cleared> {
    (app.state::<ActsAlone>().0)(app)
}

/// He stands on the screen for whoever waits.
pub(super) fn moru_calls() -> bool {
    moru_out::calls_now()
}

pub(super) fn notice_of_end(app: &AppHandle, standing: &Standing, ended: &Ended) -> Option<Notice> {
    rows::notice_of_end(standing, ended, language(app))
}

pub(super) fn notice_of_task(app: &AppHandle, task: &Task, took: Duration) -> Notice {
    rows::notice_of_task(task, took, language(app))
}

pub(super) fn notice_of_waiting_task(app: &AppHandle, task: &Task, wish: TerminalWish) -> Notice {
    rows::notice_of_waiting_task(task, wish, language(app))
}

pub(super) fn told_together(app: &AppHandle, notices: Vec<Notice>) -> Vec<Notice> {
    rows::told_together(notices, language(app))
}

/// Puts the item there. It keeps nothing alive after quit, and gives the page no permission for the
/// menu bar.
pub(crate) fn install_native_tray(app: &mut tauri::App) -> tauri::Result<()> {
    let nothing_yet = appearance(
        app.handle(),
        &Standing::before_any_look(),
        &Asking::default(),
        false,
    );
    let tray = TrayIconBuilder::with_id(NATIVE_TRAY_ID)
        .icon_templated(picture(nothing_yet.item.picture))
        .tooltip(&nothing_yet.item.spoken)
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button_state: MouseButtonState::Down,
                ..
            } => toggles(tray.app_handle()),
            // Letting go of the button dims the item, also while its panel stands open.
            TrayIconEvent::Click { .. } => is_lit(tray, panel::is_open()),
            _ => {}
        })
        .build(app)?;
    let presses = app.handle().clone();
    tray.with_inner_tray_icon(move |tray| {
        let mtm = MainThreadMarker::new()?;
        let button = tray.ns_status_item()?.button(mtm)?;
        let target = when_pressed(mtm, &button, move || toggles(&presses));
        PRESS_WITHOUT_POINTER.set(Some(target));
        Some(())
    })?;
    DRAWN.set(Some(nothing_yet));
    Ok(())
}

fn is_lit(tray: &TrayIcon, is_lit: bool) {
    let lights = tray.with_inner_tray_icon(move |tray| {
        let button = tray.ns_status_item()?.button(MainThreadMarker::new()?)?;
        button.highlight(is_lit);
        Some(())
    });
    if let Err(error) = lights {
        log::warn!("menu bar: the item could not be lit: {error}");
    }
}

/// Of the item, on the screen as AppKit measures.
fn place_of(tray: &TrayIcon) -> Option<NSRect> {
    let place = tray.with_inner_tray_icon(|tray| {
        let button = tray.ns_status_item()?.button(MainThreadMarker::new()?)?;
        Some(button.window()?.frame())
    });
    place.ok().flatten()
}

/// Opens the panel under the item, or closes the one that stands there.
pub(crate) fn toggles(app: &AppHandle) {
    if panel::is_open() {
        panel::closes();
        return;
    }
    let (Some(mtm), Some(tray)) = (MainThreadMarker::new(), app.tray_by_id(NATIVE_TRAY_ID)) else {
        return;
    };
    let Some(item) = place_of(&tray) else {
        log::warn!("menu bar: the item stands nowhere, so its panel has no place");
        return;
    };
    let Some(now) = DRAWN.with_borrow(Clone::clone) else {
        return;
    };
    is_lit(&tray, true);
    let of_the_panel = app.clone();
    let measures = this_mac::watches(app, now.shown.listed(), move |mac| {
        // Only once Atlas ends does the main thread take nothing more.
        let _ = of_the_panel.run_on_main_thread(move || panel::measures(mac));
    });
    let tells = app.clone();
    let plans = plan_use::watches(app, move |plans| {
        let _ = tells.run_on_main_thread(move || panel::plans_are(plans));
    });
    let (answers, reads, cleared) = (app.clone(), app.clone(), app.clone());
    let host = Host {
        item,
        spoken: now.item.spoken,
        asks: Rc::new(move |ask| answers_to(&answers, ask)),
        closed: Box::new(move || is_lit(&tray, false)),
        words: Box::new(move |ask| (control_tower::asks(&reads).words)(&reads, ask)),
        cleared: Box::new(move || to_tell(&cleared)),
        measures,
        plans,
    };
    panel::opens(mtm, now.shown, language(app), host);
}

/// What Atlas did by itself, where the panel is to say so now.
fn to_tell(app: &AppHandle) -> Option<Cleared> {
    by_itself::to_show(last_cleared(app), clock::Clock::now(language(app)).now)
}

fn answers_to(app: &AppHandle, ask: Ask) {
    match ask {
        Ask::Session(lives) => {
            show_main_window(app);
            if let Err(error) = keep_session(app, &lives) {
                log::warn!("menu bar: the session was not opened: {error}");
            }
        }
        Ask::Task(task) => {
            show_main_window(app);
            if let Err(error) = keep_task(app, &task.id, &task.repository) {
                log::warn!("menu bar: the task was not opened: {error}");
            }
        }
        Ask::Answer {
            ask,
            terminal,
            answer,
        } => answering::sends(app, ask, terminal, answer),
        Ask::ReadAgain => control_tower::looks_now(app),
        Ask::Resources => {
            show_main_window(app);
            if let Err(error) = keep_resources(app) {
                log::warn!("menu bar: the page was not told, and looks when it next asks: {error}");
            }
        }
        Ask::Agents => {
            show_main_window(app);
            if let Err(error) = keep_agents(app) {
                log::warn!("menu bar: the page was not told, and looks when it next asks: {error}");
            }
        }
        Ask::Show => moru_out::shows_now(),
        Ask::Automations => {
            show_main_window(app);
            if let Err(error) = keep_automations(app) {
                log::warn!("menu bar: the page was not told, and looks when it next asks: {error}");
            }
        }
        Ask::Window => show_main_window(app),
        Ask::SessionStatus => {
            show_main_window(app);
            if let Err(error) = keep_session_setting(app) {
                log::warn!("menu bar: the page was not told, and looks when it next asks: {error}");
            }
        }
        Ask::Stay => quit_when_done::is_taken_back(app),
        Ask::Quit => ask_to_quit(app),
    }
}

/// Says under the item, once, that Atlas stays. On the main thread.
/// `true` when it stands there, and when there was nothing to say.
pub(super) fn says_what_stays(app: &AppHandle, is_first: bool, kept: Kept) -> bool {
    let Some(text) = words::at_closing(is_first, kept, language(app)) else {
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
    let text = phrase.say(language(app));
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

/// Draws it, on the main thread.
pub(super) fn show(app: &AppHandle, now: &Appearance) {
    let before = DRAWN.replace(Some(now.clone()));
    if let Err(error) = draw(app, now, before.as_ref()) {
        log::warn!("menu bar: what is known could not be shown: {error}");
    }
    if before.is_none_or(|before| before.shown != now.shown) {
        panel::follows(now.shown.clone());
    }
    moru_out::follows(app, &now.shown);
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
