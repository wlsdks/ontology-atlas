//! Quitting while the page holds words nothing else keeps. The page says so whenever that changes, so
//! a quit with nothing to lose never waits on it; otherwise the page asks the one question
//! (`src/app/router/LeaveQuestion.tsx`) and Rust quits on the answer.
//!
//! A quit is never impossible: a page that does not show the question in time quits, and so does a
//! second press while the question stands. macOS ends the app without asking for the Dock's Quit, a
//! log out, a restart and a forced quit, so none of those reaches this module.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, State};

use super::agents_after_quit::AnsweredAtQuit;
use super::closed_window::Said;
use super::window::show_main_window;
use crate::MAIN_WINDOW_LABEL;

/// Asks the page to show the question; `src/app/router/tauri-quit.ts` listens.
const QUIT_ASKED_EVENT: &str = "quit-asked";

/// How long the page has to show the question. Quitting too early loses the words this module is for,
/// while a stuck page only costs the wait, so the bound sits well past a busy page's longest pause and
/// still short enough that nobody reaches for Force Quit.
const SHOW_LIMIT: Duration = Duration::from_secs(3);

/// Presses closer together than this are one press: a held Command Q repeats, and a close button is
/// pressed twice by habit. It is longer than the 375 ms macOS waits by default before a key repeats.
const SAME_PRESS: Duration = Duration::from_millis(500);

#[cfg(target_os = "macos")]
const MENU_QUIT_ID: &str = "ontology-atlas-menu-quit";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Press {
    Quit,
    /// The person pressed again over the question, which loses nothing that can go on.
    QuitUnanswered,
    /// Ask the page; the number names this question to the wait that bounds it.
    Ask(u64),
    /// The question is on its way, or this is the press that raised it.
    Wait,
}

#[derive(Debug, Clone, Copy)]
struct Question {
    number: u64,
    shown: bool,
}

#[derive(Debug, Default)]
struct Standing {
    holds_words: bool,
    asks: bool,
    question: Option<Question>,
    asked: u64,
    last_press: Option<Instant>,
}

impl Standing {
    fn press(&mut self, now: Instant) -> Press {
        let same_press = self
            .last_press
            .replace(now)
            .is_some_and(|last| now.duration_since(last) < SAME_PRESS);
        if !self.asks {
            return Press::Quit;
        }
        match self.question {
            None => {
                self.asked += 1;
                self.question = Some(Question {
                    number: self.asked,
                    shown: false,
                });
                Press::Ask(self.asked)
            }
            Some(Question { shown: true, .. }) if !same_press => Press::QuitUnanswered,
            Some(_) => Press::Wait,
        }
    }

    /// Takes the page's answer to the question; `true` when it ends the app.
    fn answer(&mut self, answer: QuitAnswer) -> bool {
        match answer {
            QuitAnswer::Shown => {
                if let Some(question) = &mut self.question {
                    question.shown = true;
                }
            }
            QuitAnswer::Stay | QuitAnswer::WhenDone => self.question = None,
            QuitAnswer::Quit | QuitAnswer::LeaveAtWork => return true,
        }
        false
    }

    /// Whether the page left this question unshown until its bound.
    fn unanswered(&self, number: u64) -> bool {
        self.question
            .is_some_and(|question| question.number == number && !question.shown)
    }
}

#[derive(Default)]
pub(crate) struct QuitQuestion(Mutex<Standing>);

impl QuitQuestion {
    fn standing(&self) -> MutexGuard<'_, Standing> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether the page holds words or runs something that would end with it.
    pub(crate) fn holds(&self) -> bool {
        self.standing().holds_words
    }

    /// A page that loads again holds no words and shows no question.
    pub(crate) fn forget_page(&self) {
        let mut standing = self.standing();
        standing.holds_words = false;
        standing.asks = false;
        standing.question = None;
    }
}

/// Quits, or raises the question first: the menu and the menu bar, which only macOS has.
#[cfg(target_os = "macos")]
pub(crate) fn ask_to_quit(app: &AppHandle) {
    if may_end_now(app) {
        app.exit(0);
    }
}

/// Whether the person's press may end the app at once. If not, the question is on its way and the
/// window comes forward, since the press may have come from the menu bar with Atlas behind.
pub(crate) fn may_end_now(app: &AppHandle) -> bool {
    let number = match app.state::<QuitQuestion>().standing().press(Instant::now()) {
        Press::Quit => return true,
        Press::QuitUnanswered => {
            app.state::<AnsweredAtQuit>().leaves_it_open();
            return true;
        }
        Press::Wait => return false,
        Press::Ask(number) => number,
    };
    show_main_window(app);
    if let Err(error) = app.emit_to(MAIN_WINDOW_LABEL, QUIT_ASKED_EVENT, can_end_when_done(app)) {
        log::warn!("quit: the page was not asked: {error}");
    }
    let waiting = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_LIMIT);
        let unanswered = waiting
            .state::<QuitQuestion>()
            .standing()
            .unanswered(number);
        if unanswered {
            log::warn!("quit: the page did not show the question in time");
            waiting.exit(0);
        }
    });
    false
}

/// Whether Atlas can tell when its agents are done.
#[cfg(target_os = "macos")]
fn can_end_when_done(app: &AppHandle) -> bool {
    super::control_tower::knows_sessions(app)
}

#[cfg(not(target_os = "macos"))]
const fn can_end_when_done(_: &AppHandle) -> bool {
    false
}

/// What the page holds changed: whether words or something that runs end with it (`held`), whether a quit
/// `asks` about them or the person chose for every quit, or what Atlas has to know once the window is
/// closed.
#[tauri::command]
pub(crate) fn quit_words_held<R: tauri::Runtime>(
    app: AppHandle<R>,
    quit: State<'_, QuitQuestion>,
    held: bool,
    asks: bool,
    closed_window: Said,
) {
    {
        let mut standing = quit.standing();
        standing.holds_words = held;
        standing.asks = asks;
    }
    #[cfg(target_os = "macos")]
    super::opens_with_mac::hears_of_work(&app, closed_window.kept());
    super::closed_window::page_said(&app, closed_window);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum QuitAnswer {
    /// The question is on screen, and the person takes the time they need.
    Shown,
    Stay,
    /// Once no agent works. Only a Mac, where Atlas stays without its window, offers it.
    WhenDone,
    Quit,
    /// The agents go on without Atlas.
    LeaveAtWork,
}

#[tauri::command]
pub(crate) fn quit_question_answered(
    app: AppHandle,
    quit: State<'_, QuitQuestion>,
    agents: State<'_, AnsweredAtQuit>,
    answer: QuitAnswer,
) {
    match answer {
        QuitAnswer::Quit => agents.stop(),
        QuitAnswer::LeaveAtWork => agents.go_on(),
        QuitAnswer::Shown | QuitAnswer::Stay | QuitAnswer::WhenDone => {}
    }
    let ends = quit.standing().answer(answer);
    if ends {
        app.exit(0);
    }
    #[cfg(target_os = "macos")]
    if answer == QuitAnswer::WhenDone {
        let main = app.clone();
        let _ = app.run_on_main_thread(move || super::quit_when_done::begins(&main));
    }
}

/// Tauri's own menu with its Quit item replaced, in the same place, words and key: macOS's Quit item
/// ends the app without a word to it.
#[cfg(target_os = "macos")]
pub(crate) fn app_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let menu = tauri::menu::Menu::default(app)?;
    let items = menu.items()?;
    if let Some(app_items) = items.first().and_then(|item| item.as_submenu()) {
        if let Some(last) = app_items.items()?.len().checked_sub(1) {
            app_items.remove_at(last)?;
        }
        app_items.append(&tauri::menu::MenuItem::with_id(
            app,
            MENU_QUIT_ID,
            format!("Quit {}", app.package_info().name),
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    Ok(menu)
}

#[cfg(target_os = "macos")]
pub(crate) fn answer_menu(app: &AppHandle, event: tauri::menu::MenuEvent) {
    if event.id().0 == MENU_QUIT_ID {
        ask_to_quit(app);
    }
}

#[cfg(test)]
mod tests {
    use super::super::closed_window::{ClosedWindow, Said};
    use super::{Press, QuitAnswer, QuitQuestion, SAME_PRESS, Standing, quit_words_held};
    use std::time::{Duration, Instant};
    use tauri::Manager;

    fn holding() -> Standing {
        Standing {
            asks: true,
            ..Standing::default()
        }
    }

    #[test]
    fn with_nothing_to_lose_a_press_quits_at_once() {
        assert_eq!(Standing::default().press(Instant::now()), Press::Quit);
    }

    #[test]
    fn with_words_held_a_press_asks_once_and_a_second_quits() {
        let mut standing = holding();
        let first = Instant::now();
        assert_eq!(standing.press(first), Press::Ask(1));
        standing.answer(QuitAnswer::Shown);
        assert_eq!(standing.press(first + SAME_PRESS), Press::QuitUnanswered);
    }

    /// Each repeat follows the one before, so a key held for long is still one press.
    #[test]
    fn a_held_key_raises_the_question_and_does_not_answer_it() {
        let mut standing = holding();
        let first = Instant::now();
        assert_eq!(standing.press(first), Press::Ask(1));
        standing.answer(QuitAnswer::Shown);
        for repeat in 1..=20 {
            let at = first + Duration::from_millis(375 + 90 * repeat);
            if repeat == 1 {
                assert!(at - first < SAME_PRESS);
            }
            assert_eq!(standing.press(at), Press::Wait, "repeat {repeat}");
        }
    }

    #[test]
    fn a_page_that_shows_nothing_in_time_no_longer_holds_the_quit() {
        let mut standing = holding();
        let first = Instant::now();
        assert_eq!(standing.press(first), Press::Ask(1));
        assert_eq!(
            standing.press(first + SAME_PRESS),
            Press::Wait,
            "nobody saw the question yet, so a second press answers nothing"
        );
        assert!(standing.unanswered(1));
        standing.answer(QuitAnswer::Shown);
        assert!(
            !standing.unanswered(1),
            "a person reading the question is not hurried"
        );
    }

    #[test]
    fn staying_keeps_the_app_and_the_next_quit_asks_again() {
        let mut standing = holding();
        let first = Instant::now();
        standing.press(first);
        assert!(!standing.answer(QuitAnswer::Shown));
        assert!(!standing.answer(QuitAnswer::Stay), "staying ends nothing");
        assert!(!standing.answer(QuitAnswer::WhenDone), "nor does waiting");
        assert!(!standing.unanswered(1));
        assert_eq!(standing.press(first + SAME_PRESS), Press::Ask(2));
        assert!(
            !standing.unanswered(1),
            "the first question's bound ended the second"
        );
    }

    #[test]
    fn choosing_to_quit_ends_the_app() {
        let mut standing = holding();
        standing.press(Instant::now());
        assert!(standing.answer(QuitAnswer::Quit));
        assert!(standing.answer(QuitAnswer::LeaveAtWork));
    }

    #[test]
    fn words_hold_a_quit_until_the_page_lets_them_go() {
        let app = tauri::test::mock_app();
        app.manage(QuitQuestion::default());
        app.manage(ClosedWindow::<tauri::test::MockRuntime>::new(|_| false));
        let press = || {
            let quit = app.state::<QuitQuestion>();
            quit.standing().press(Instant::now())
        };
        let tell = |asks| {
            quit_words_held(
                app.handle().clone(),
                app.state(),
                true,
                asks,
                Said::default(),
            );
        };
        tell(true);
        assert_eq!(press(), Press::Ask(1));
        // The person chose for every quit what becomes of it.
        tell(false);
        assert!(app.state::<QuitQuestion>().holds());
        assert_eq!(press(), Press::Quit);
    }

    #[test]
    fn a_page_loaded_again_holds_nothing_back() {
        let quit = QuitQuestion::default();
        *quit.standing() = holding();
        quit.standing().press(Instant::now());
        quit.forget_page();
        assert!(!quit.standing().unanswered(1));
        assert_eq!(quit.standing().press(Instant::now()), Press::Quit);
    }

    /// The menu, the tray, the window and the exit need a live event loop, so their road here and the
    /// step from the page's answer to the exit are pinned in code.
    #[test]
    fn every_way_a_person_ends_the_app_comes_through_here() {
        let squeezed = |text: &str| text.split_whitespace().collect::<String>();
        let app = squeezed(include_str!("../lib.rs"));
        for road in [
            ".menu(app_shell::quit::app_menu)",
            ".on_menu_event(app_shell::quit::answer_menu)",
            "letstands=ifapp_shell::closed_window::stays(app_handle){app_shell::closed_window::hides(app_handle)}else{!app_shell::quit::may_end_now(app_handle)};ifstands{api.prevent_close();}",
            ".state::<app_shell::quit::QuitQuestion>().forget_page()",
        ] {
            assert!(app.contains(road), "{road} is gone from the app");
        }
        let tray = squeezed(include_str!("tray.rs"));
        assert!(tray.contains("Ask::Quit=>ask_to_quit(app)"));
        let here = include_str!("quit.rs").split_once("#[cfg(test)]");
        let here = squeezed(here.expect("the code above its tests").0);
        assert!(here.contains("letends=quit.standing().answer(answer);ifends{app.exit(0);}"));
    }
}
