use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, LazyLock};
use std::thread;

use hand_rules::wire::{AskOf, Permission, ToldOf, Why};
use serde_json::json;
use tokio::runtime::{Builder, Runtime};

use super::*;
use crate::planted::{Does, NOTES, PlantedDesk, PlantedHand, PlantedItem, as_asked, installed};

const LONG: Duration = Duration::from_secs(60);
const GIVES_UP_AT_ONCE: Duration = Duration::ZERO;

static THREADS: LazyLock<Runtime> = LazyLock::new(|| {
    let threads = Builder::new_multi_thread().enable_time().build();
    threads.expect("a runtime")
});

/// What macOS says, which a test changes as a person would in System Settings.
#[derive(Clone, Default)]
struct MacOs(Arc<AtomicU8>);

impl MacOs {
    const OFF: u8 = 0;
    const CHOSEN_APPS: u8 = 1;
    const ALL: u8 = 2;

    fn says(&self, now: u8) {
        self.0.store(now, Ordering::SeqCst);
    }

    fn hand(&self) -> PlantedHand {
        let now = self.0.clone();
        PlantedHand::that(move |what| {
            let AskOf::Permission { app, .. } = what else {
                return as_asked(what);
            };
            let is = match (now.load(Ordering::SeqCst), app) {
                (Self::OFF, _) => Permission::Off,
                (Self::CHOSEN_APPS, Some(_)) => Permission::ThisAppNot,
                _ => Permission::Allowed,
            };
            Does::Tells(ToldOf::Permission { is })
        })
    }
}

fn desk(macos: &MacOs, hold: Duration) -> PlantedDesk {
    desk_with(macos.hand(), hold)
}

fn desk_with(hand: PlantedHand, hold: Duration) -> PlantedDesk {
    let notes = installed(NOTES, "Notes");
    let item = PlantedItem::with([crate::planted::picked(&notes)]);
    let desk = PlantedDesk::tried_beside(THREADS.handle(), &[notes], item, hand, hold);
    desk.desk.read_what_is_kept();
    desk
}

fn presses_allow(desk: &PlantedDesk) {
    let done = desk.does("hand_permission_ask", &json!({}));
    assert_eq!(done, Ok(serde_json::Value::Null));
}

fn waits_until(is_so: impl Fn() -> bool) {
    let until = Instant::now() + Duration::from_secs(20);
    while !is_so() {
        assert!(Instant::now() < until, "it never came");
        thread::yield_now();
    }
}

type Guides = watch::Receiver<Option<Told>>;

fn says(guides: &Guides) -> Option<Says> {
    guides.borrow().map(|told| told.says)
}

fn press(guides: &Guides) -> u64 {
    guides.borrow().expect("it stands").press
}

fn asked(desk: &PlantedDesk) -> usize {
    desk.hand.lines().len()
}

#[test]
fn the_guide_stands_once_the_page_is_open_and_says_when_it_is_allowed() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    assert_eq!(says(&guides), None);
    presses_allow(&desk);
    assert_eq!(says(&guides), Some(Says::Add));
    macos.says(MacOs::ALL);
    // Nobody works: it is allowed, and nothing goes on.
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
    // What goes on is read from the board, and the helper is asked nothing more.
    let told = asked(&desk);
    thread::sleep(Duration::from_millis(100));
    assert_eq!(asked(&desk), told);
    desk.desk.guide_is_over(press(&guides));
    waits_until(|| !desk.desk.board().guide.is_looking);
}

#[test]
fn it_stands_and_says_that_it_is_allowed_also_with_nothing_picked() {
    let macos = MacOs::default();
    let (threads, item) = (THREADS.handle(), PlantedItem::default());
    let desk = PlantedDesk::tried_beside(threads, &[], item, macos.hand(), LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    assert_eq!(says(&guides), Some(Says::Add));
    macos.says(MacOs::ALL);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
    assert_eq!(desk.present()["permission"], "allowed");
}

#[test]
fn a_page_that_does_not_open_has_no_guide() {
    let desk = desk(&MacOs::default(), LONG);
    let guides = desk.desk.guides();
    desk.mac.opens_no_page.store(true, Ordering::SeqCst);
    assert!(desk.does("hand_permission_ask", &json!({})).is_err());
    assert_eq!(says(&guides), None);
    assert!(!desk.desk.board().guide.is_looking);
}

#[test]
fn a_build_without_the_hand_shows_no_guide_and_looks_for_nothing() {
    let without = Desk::default();
    let guides = without.guides();
    let log = tempfile::tempdir().expect("a folder");
    let turns = act_door::Turns::shared_with_nobody();
    let door = act_door::Door::with_log_in(log.path().to_path_buf(), turns);
    let refused = crate::planted::acts(&without, door).offer("hand_permission_ask", &json!({}));
    assert!(refused.is_err());
    assert_eq!(says(&guides), None);
    assert!(!without.board().guide.is_looking);
}

#[test]
fn a_call_that_waits_at_that_moment_goes_on_by_itself() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    let turn = desk.turn(1);
    thread::scope(|scope| {
        let waits = scope.spawn(|| desk.looks(&turn, "Notes"));
        waits_until(|| desk.desk.board().guide.calls.len() == 1);
        presses_allow(&desk);
        macos.says(MacOs::ALL);
        waits_until(|| says(&guides) == Some(Says::Allowed(Then::GoesOn)));
        let told = waits.join().expect("it answers");
        assert!(told.contains("Send"), "{told}");
    });
    assert!(desk.desk.board().guide.calls.is_empty());
}

#[test]
fn a_call_that_got_through_before_the_desk_looked_went_on_as_well() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let turn = desk.turn(1);
    macos.says(MacOs::ALL);
    desk.looks(&turn, "Notes");
    let then = |desk: &PlantedDesk| desk.desk.board().then();
    assert_eq!(then(&desk), Then::Nothing, "it was never held");
    desk.desk.board().guide.got_through = Some(turn);
    assert_eq!(then(&desk), Then::GoesOn);
    desk.ends(&turn);
    waits_until(|| then(&desk) == Then::Nothing);
}

#[test]
fn after_a_call_gave_up_the_person_sends_the_agent_on() {
    let macos = MacOs::default();
    let desk = desk(&macos, GIVES_UP_AT_ONCE);
    let guides = desk.desk.guides();
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    assert!(desk.desk.board().guide.calls.is_empty());
    desk.ends(&turn);
    presses_allow(&desk);
    macos.says(MacOs::ALL);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::PersonGoesOn)));
}

#[test]
fn chosen_apps_alone_are_told_and_a_removed_helper_is_added_like_a_new_one() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    macos.says(MacOs::CHOSEN_APPS);
    waits_until(|| says(&guides) == Some(Says::OnlyChosenApps));
    macos.says(MacOs::OFF);
    waits_until(|| says(&guides) == Some(Says::Add));
    macos.says(MacOs::ALL);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}

#[test]
fn a_press_where_only_chosen_apps_are_allowed_says_so_at_once() {
    let macos = MacOs::default();
    macos.says(MacOs::CHOSEN_APPS);
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    assert_eq!(says(&guides), Some(Says::OnlyChosenApps));
}

#[test]
fn the_looks_go_on_with_the_guide_and_stop_with_it() {
    let desk = desk(&MacOs::default(), LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    let past_the_limit_of_an_unseen_one = Instant::now() + Looks::PLANTED.at_most_unseen * 2;
    waits_until(|| Instant::now() > past_the_limit_of_an_unseen_one);
    let before = asked(&desk);
    waits_until(|| asked(&desk) > before);
    let press = guides.borrow().expect("it stands").press;
    desk.desk.guide_is_over(press + 1);
    assert_eq!(says(&guides), Some(Says::Add), "that was another guide");
    desk.desk.guide_is_over(press);
    assert_eq!(says(&guides), None);
    waits_until(|| !desk.desk.board().guide.is_looking);
    // The one look after it closed is under way at most.
    thread::sleep(Duration::from_millis(100));
    let after = asked(&desk);
    thread::sleep(Duration::from_millis(100));
    assert_eq!(asked(&desk), after);
}

#[test]
fn a_guide_no_window_shows_is_given_up() {
    let desk = desk(&MacOs::default(), LONG);
    presses_allow(&desk);
    assert!(desk.desk.board().guide.is_looking);
    waits_until(|| !desk.desk.board().guide.is_looking);
    assert!(asked(&desk) > 2);
}

#[test]
fn a_second_press_brings_a_closed_guide_back_and_one_desk_looks() {
    let desk = desk(&MacOs::default(), LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    let first = guides.borrow().expect("it stands").press;
    desk.desk.guide_is_over(first);
    presses_allow(&desk);
    let second = guides.borrow().expect("it stands again").press;
    assert!(second > first);
    assert!(desk.desk.board().guide.is_looking);
}

#[test]
fn quitting_system_settings_ends_it_unless_the_last_press_was_allow() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    desk.desk.settings_have_quit(press(&guides));
    waits_until(|| says(&guides).is_none());
    presses_allow(&desk);
    macos.says(MacOs::ALL);
    desk.desk.settings_have_quit(press(&guides));
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}

#[test]
fn macos_may_ask_the_person_about_an_app_once_in_a_press() {
    let macos = MacOs::default();
    macos.says(MacOs::CHOSEN_APPS);
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    let prompts = |desk: &PlantedDesk| {
        let lines = desk.hand.lines();
        let of_the_app = lines
            .iter()
            .filter(|line| matches!(line, AskOf::Permission { app: Some(_), prompts } if *prompts));
        of_the_app.count()
    };
    presses_allow(&desk);
    let before = asked(&desk);
    waits_until(|| asked(&desk) > before + 6);
    assert_eq!(prompts(&desk), 1);
    presses_allow(&desk);
    let before = asked(&desk);
    waits_until(|| asked(&desk) > before + 6);
    assert_eq!(prompts(&desk), 2);
    // The one look after they closed it shows them nothing either.
    desk.desk.guide_is_in_sight(press(&guides), false);
    thread::sleep(Duration::from_millis(100));
    desk.desk.board().guide.prompted.clear();
    desk.desk.settings_have_quit(press(&guides));
    waits_until(|| says(&guides).is_none());
    waits_until(|| !desk.desk.board().guide.is_looking);
    assert_eq!(prompts(&desk), 2);
}

#[test]
fn while_the_turn_is_open_and_nothing_waits_it_says_only_that_it_is_allowed() {
    let macos = MacOs::default();
    let desk = desk(&macos, GIVES_UP_AT_ONCE);
    let guides = desk.desk.guides();
    let turn = desk.turn(1);
    desk.looks(&turn, "Notes");
    presses_allow(&desk);
    macos.says(MacOs::ALL);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
    // It is over while they read, and the page has the button now.
    desk.ends(&turn);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::PersonGoesOn)));
}

#[test]
fn what_goes_on_is_corrected_while_it_is_read() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    let turn = desk.turn(1);
    macos.says(MacOs::ALL);
    let call = desk
        .desk
        .board()
        .guide
        .call_waits(&turn, &Cancelled::default());
    presses_allow(&desk);
    assert_eq!(says(&guides), Some(Says::Allowed(Then::GoesOn)));
    desk.desk.board().guide.call_waits_no_more(call, false);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}

#[test]
fn a_call_that_was_cancelled_waits_for_nothing() {
    let desk = desk(&MacOs::default(), LONG);
    let (turn, cancelled) = (desk.turn(1), Cancelled::default());
    desk.desk.board().guide.call_waits(&turn, &cancelled);
    assert_eq!(desk.desk.board().then(), Then::GoesOn);
    cancelled.cancel();
    assert_eq!(desk.desk.board().then(), Then::Nothing);
}

#[test]
fn an_app_the_helper_is_never_in_does_not_keep_it_from_saying_allowed() {
    let hand = PlantedHand::that(|what| {
        Does::Tells(match what {
            AskOf::Permission { app: Some(_), .. } => ToldOf::Refused { why: Why::Never },
            _ => ToldOf::Permission {
                is: Permission::Allowed,
            },
        })
    });
    let desk = desk_with(hand, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}

#[test]
fn out_of_sight_the_helper_rests_until_it_comes_back() {
    let macos = MacOs::default();
    let desk = desk(&macos, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    desk.desk.guide_is_in_sight(press(&guides), false);
    // One look may be under way.
    thread::sleep(Duration::from_millis(100));
    let before = asked(&desk);
    thread::sleep(Duration::from_millis(100));
    assert_eq!(asked(&desk), before);
    macos.says(MacOs::ALL);
    desk.desk.guide_is_in_sight(press(&guides) + 1, true);
    assert_eq!(says(&guides), Some(Says::Add), "that was another guide");
    desk.desk.guide_is_in_sight(press(&guides), true);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}

#[test]
fn a_guide_out_of_sight_is_looked_after_five_times_as_slowly() {
    let (looks, mut guide) = (Looks::default(), Guide::default());
    let press = guide.stands(Instant::now());
    guide.tells(Some(Told {
        press,
        says: Says::Add,
    }));
    assert_eq!(guide.looks_again_in(looks), Duration::from_secs(2));
    guide.comes_in_sight(false);
    assert_eq!(guide.looks_again_in(looks), Duration::from_secs(10));
    guide.comes_in_sight(true);
    assert_eq!(guide.looks_again_in(looks), Duration::ZERO);
}

#[test]
fn a_look_that_breaks_off_leaves_the_next_press_its_own() {
    let macos = MacOs::default();
    let breaks = Arc::new(AtomicU8::new(0));
    let (says_it, breaks_now) = (macos.clone(), breaks.clone());
    let answers = macos.hand();
    let hand = PlantedHand::that(move |what| {
        assert_eq!(breaks_now.load(Ordering::SeqCst), 0, "planted");
        answers.answers(what)
    });
    let desk = desk_with(hand, LONG);
    let guides = desk.desk.guides();
    presses_allow(&desk);
    breaks.store(1, Ordering::SeqCst);
    waits_until(|| !desk.desk.board().guide.is_looking);
    breaks.store(0, Ordering::SeqCst);
    presses_allow(&desk);
    says_it.says(MacOs::ALL);
    waits_until(|| says(&guides) == Some(Says::Allowed(Then::Nothing)));
}
