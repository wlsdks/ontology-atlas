//! When a list is due, on a clock the test holds.

use std::time::{Duration, Instant};

use session_signals::{Asked, Turns};

struct Day(Instant);

impl Day {
    fn at(&self, milliseconds: u64) -> Instant {
        self.0 + Duration::from_millis(milliseconds)
    }
}

fn day() -> Day {
    Day(Instant::now())
}

fn list(turns: &mut Turns, how: Asked, at: Instant) {
    turns.begins();
    turns.ended(how, at);
}

#[test]
fn the_first_list_is_due_at_once_and_then_only_a_change_makes_one_while_nobody_runs() {
    let day = day();
    let mut turns = Turns::from(day.at(0));
    assert_eq!(turns.due_at(), Some(day.at(0)));
    list(&mut turns, Asked::NoneRuns, day.at(100));
    assert_eq!(turns.due_at(), None);
    turns.changed(day.at(3_600_000));
    assert_eq!(turns.due_at(), Some(day.at(3_600_200)));
}

#[test]
fn a_change_after_a_rest_is_asked_about_at_once_and_a_burst_only_once() {
    let day = day();
    let mut turns = Turns::from(day.at(0));
    list(&mut turns, Asked::SomeRun, day.at(0));
    for milliseconds in [60_000, 60_090, 60_190] {
        turns.changed(day.at(milliseconds));
    }
    assert_eq!(turns.due_at(), Some(day.at(60_200)));
}

#[test]
fn two_lists_are_never_nearer_than_ten_seconds() {
    let day = day();
    let mut turns = Turns::from(day.at(0));
    list(&mut turns, Asked::SomeRun, day.at(1_000));
    turns.changed(day.at(1_500));
    assert_eq!(turns.due_at(), Some(day.at(11_000)));
    turns.changed(day.at(10_990));
    assert_eq!(turns.due_at(), Some(day.at(11_000)), "it is not put off");
}

#[test]
fn a_change_told_while_the_list_is_read_is_asked_about_again() {
    let day = day();
    for how in [Asked::SomeRun, Asked::NoneRuns, Asked::Failed] {
        let mut turns = Turns::from(day.at(0));
        turns.begins();
        turns.changed(day.at(30));
        turns.ended(how, day.at(60));
        assert_eq!(turns.due_at(), Some(day.at(10_060)), "{how:?}");
    }
}

#[test]
fn while_a_session_runs_a_list_comes_every_five_minutes_unasked() {
    let day = day();
    let mut turns = Turns::from(day.at(0));
    list(&mut turns, Asked::SomeRun, day.at(0));
    assert_eq!(turns.due_at(), Some(day.at(300_000)));
}

#[test]
fn a_list_that_fails_is_tried_twice_soon_and_then_once_a_minute() {
    let day = day();
    let mut turns = Turns::from(day.at(0));
    for (failed_at, next) in [(0, 10_000), (10_000, 20_000), (20_000, 80_000)] {
        list(&mut turns, Asked::Failed, day.at(failed_at));
        assert_eq!(turns.due_at(), Some(day.at(next)));
    }
    list(&mut turns, Asked::SomeRun, day.at(80_000));
    list(&mut turns, Asked::Failed, day.at(380_000));
    assert_eq!(turns.due_at(), Some(day.at(390_000)), "it counts anew");
}
