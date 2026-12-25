//! When a list is due, on a clock the test holds.

use std::time::{Duration, Instant};

use session_signals::{Asked, Turns};

struct Day(Instant);

impl Day {
    fn at(&self, milliseconds: u64) -> Instant {
        self.0 + Duration::from_millis(milliseconds)
    }
}

/// A day on which the first list went so and took no time.
fn after_a_first(how: Asked) -> (Day, Turns) {
    let day = Day(Instant::now());
    let mut turns = Turns::from(day.at(0));
    list(&mut turns, how, day.at(0));
    (day, turns)
}

fn list(turns: &mut Turns, how: Asked, at: Instant) {
    turns.begins(at);
    turns.ended(how, at);
}

#[test]
fn the_first_list_is_due_at_once() {
    let now = Instant::now();
    assert_eq!(Turns::from(now).due_at(), Some(now));
}

#[test]
fn while_nobody_runs_only_a_change_makes_a_list_due() {
    let (day, mut turns) = after_a_first(Asked::NoneRuns);
    assert_eq!(turns.due_at(), None);
    turns.changed(day.at(3_600_000));
    assert_eq!(turns.due_at(), Some(day.at(3_601_000)));
}

#[test]
fn a_state_is_asked_about_once_it_stood_for_a_second() {
    let (day, mut turns) = after_a_first(Asked::SomeRun);
    // It waited, and a hook answered for the person after a third of a second.
    for milliseconds in [60_000, 60_300] {
        turns.changed(day.at(milliseconds));
    }
    assert_eq!(turns.due_at(), Some(day.at(61_300)));
}

#[test]
fn changes_without_end_put_a_list_off_for_five_seconds_at_most() {
    let (day, mut turns) = after_a_first(Asked::SomeRun);
    for milliseconds in (60_000..70_000).step_by(300) {
        turns.changed(day.at(milliseconds));
    }
    assert_eq!(turns.due_at(), Some(day.at(65_000)));
}

#[test]
fn what_had_not_settled_as_a_list_began_is_asked_about_again() {
    let (day, mut turns) = after_a_first(Asked::SomeRun);
    turns.changed(day.at(60_000));
    list(&mut turns, Asked::SomeRun, day.at(60_500));
    assert_eq!(turns.due_at(), Some(day.at(70_500)));
    list(&mut turns, Asked::SomeRun, day.at(70_500));
    assert_eq!(turns.due_at(), Some(day.at(370_500)), "it had settled");
}

#[test]
fn two_lists_are_never_nearer_than_ten_seconds() {
    let (day, mut turns) = after_a_first(Asked::SomeRun);
    for milliseconds in [500, 5_000, 8_990] {
        turns.changed(day.at(milliseconds));
        assert_eq!(turns.due_at(), Some(day.at(10_000)));
    }
}

#[test]
fn nothing_is_due_while_a_list_is_read_and_a_change_told_meanwhile_is_not_lost() {
    for how in [Asked::SomeRun, Asked::NoneRuns, Asked::Failed] {
        let (day, mut turns) = after_a_first(Asked::SomeRun);
        turns.begins(day.at(60_000));
        turns.changed(day.at(60_030));
        assert_eq!(turns.due_at(), None, "{how:?}");
        turns.ended(how, day.at(62_000));
        assert_eq!(turns.due_at(), Some(day.at(72_000)), "{how:?}");
    }
}

#[test]
fn while_a_session_runs_a_list_comes_every_five_minutes_unasked() {
    let (day, turns) = after_a_first(Asked::SomeRun);
    assert_eq!(turns.due_at(), Some(day.at(300_000)));
}

#[test]
fn a_list_that_fails_is_tried_twice_soon_and_then_once_a_minute_whatever_changes() {
    let (day, mut turns) = after_a_first(Asked::Failed);
    for (failed_at, next) in [(10_000, 20_000), (20_000, 80_000), (80_000, 140_000)] {
        assert_eq!(turns.due_at(), Some(day.at(failed_at)));
        turns.begins(day.at(failed_at));
        turns.changed(day.at(failed_at));
        turns.ended(Asked::Failed, day.at(failed_at));
        assert_eq!(turns.due_at(), Some(day.at(next)));
    }
    list(&mut turns, Asked::SomeRun, day.at(141_000));
    list(&mut turns, Asked::Failed, day.at(441_000));
    assert_eq!(turns.due_at(), Some(day.at(451_000)), "it counts anew");
}
