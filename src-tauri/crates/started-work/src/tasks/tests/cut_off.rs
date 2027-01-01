//! Whose agent was open as Atlas ended, and who stops being one of those.

use agent_talk::Said;
use terminal_host::HearsTalk;

use super::ends::{agent_of, heard, rests, works};
use super::*;
use crate::answers::CutOff;

fn open(desk: &Desk, message: &str) -> Uuid {
    let task = desk.started(message);
    desk.wait_for_begin(task.id);
    task.id
}

/// Lists the tasks, as the page does, before it says what one was cut off at.
fn cut_off(desk: &Desk, id: Uuid) -> Option<CutOff> {
    let rows = desk.work.list().unwrap();
    rows.into_iter().find(|row| row.id == id).unwrap().cut_off
}

#[test]
fn a_restart_finds_whose_agent_was_open_and_who_was_at_work() {
    let mut desk = Desk::new();
    let [at_work, at_rest, left, ended] =
        ["one", "two", "three", "four"].map(|message| open(&desk, message));
    let now = Instant::now();
    let hears = |id, said| agent_of(&desk, id).hear("t", said, now);
    hears(at_rest, vec![works(10), rests(10, 20, "Done.")]);
    assert_eq!(cut_off(&desk, at_work), None, "nothing is cut off yet");
    desk.press_enter(left);
    desk.wait_for_agent(left, Agent::Ended { status: 0 });
    desk.work.end(&Turns::of_the_app(), ended).unwrap();

    let agent = agent_of(&desk, at_work);
    agent.hear("t", vec![works(30)], now);
    desk.work.stop();
    // The agent tells that it goes, as Atlas ends it.
    agent.hear("t", vec![heard(40, Said::Gone)], now);
    desk.restart();
    assert_eq!(cut_off(&desk, at_work), Some(CutOff::AtWork));
    assert_eq!(cut_off(&desk, at_rest), Some(CutOff::AtRest));
    assert_eq!(cut_off(&desk, left), None, "it left by itself");
    assert_eq!(cut_off(&desk, ended), None, "the person ended it");
    desk.restart();
    assert_eq!(
        cut_off(&desk, at_work),
        Some(CutOff::AtWork),
        "nobody went on"
    );
}

#[test]
fn a_killed_atlas_leaves_them_cut_off_too() {
    let mut desk = Desk::new();
    let task = open(&desk, "one");
    desk.work.host.end_all();
    desk.work = desk.another_atlas();
    assert_eq!(cut_off(&desk, task), Some(CutOff::AtRest));
}

#[test]
fn going_on_or_letting_it_be_ends_it_and_a_refusal_does_not() {
    let mut desk = Desk::new();
    let [gone_on, let_be] = ["one", "two"].map(|message| open(&desk, message));
    desk.restart();
    let asked = desk.work.cut_off_among(&[let_be, Uuid::new_v4()]);
    let told: Vec<_> = asked.iter().map(|task| (task.id, task.how)).collect();
    assert_eq!(told, [(let_be, CutOff::AtRest)]);
    assert_eq!(desk.work.let_cut_off_be(let_be), Ok(()));
    assert_eq!(cut_off(&desk, let_be), None);
    assert!(desk.row(let_be).can_continue, "alone it still goes on");

    let folder = desk.row(gone_on).folder;
    let aside = desk.at("aside");
    fs::rename(&folder, &aside).unwrap();
    assert!(desk.work.continue_with(gone_on, "", SIZE).is_err());
    assert_eq!(cut_off(&desk, gone_on), Some(CutOff::AtRest));
    fs::rename(&aside, &folder).unwrap();
    desk.work.continue_with(gone_on, "", SIZE).unwrap();
    assert_eq!(cut_off(&desk, gone_on), None);
    desk.restart();
    assert_eq!(
        cut_off(&desk, gone_on),
        Some(CutOff::AtRest),
        "cut off anew"
    );
    assert_eq!(cut_off(&desk, let_be), None, "also after a restart");
}
