use std::path::Path;
use std::time::{Duration, SystemTime};

use super::{
    Candidate, Clear, FreeBytes, GIGABYTE, KeepFree, Kept, Step, Tool, clearable, next, next_of,
};

const KEEP: u32 = 100;
const SHORT: FreeBytes = FreeBytes(99 * GIGABYTE);
const MINUTE: Duration = Duration::from_mins(1);

/// Minutes after the evening began.
fn at(minutes: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH
        + Duration::from_hours(500_000)
        + MINUTE * u32::try_from(minutes).unwrap()
}

/// A folder used last at `last_used`, whose steps return these tenths of a gigabyte.
fn folder(name: &str, last_used: SystemTime, incremental: u64, whole: Option<u64>) -> Candidate {
    let tenth = GIGABYTE / 10;
    Candidate {
        tool: Tool::Cargo,
        profile: name.into(),
        last_used,
        incremental: incremental * tenth,
        whole: whole.map(|whole| whole * tenth),
    }
}

fn named(clear: Option<Clear<'_>>) -> Option<(&Path, Step)> {
    clear.map(|clear| (clear.candidate.profile.as_path(), clear.step))
}

fn by_rule(candidates: &[Candidate], now: SystemTime) -> Option<(&Path, Step)> {
    named(next(SHORT, KeepFree::gigabytes(KEEP), candidates, now))
}

#[test]
fn nothing_goes_while_the_amount_is_free() {
    let folders = [folder("a", at(0), 20, Some(50))];
    let keep = KeepFree::gigabytes(KEEP);
    let when_free = |bytes| named(next(FreeBytes(bytes), keep, &folders, at(600)));
    assert_eq!(when_free(101 * GIGABYTE), None);
    assert_eq!(when_free(100 * GIGABYTE), None);
    assert_eq!(
        when_free(100 * GIGABYTE - 1),
        Some((Path::new("a"), Step::Incremental))
    );
}

#[test]
fn step_one_for_every_folder_goes_before_step_two_for_any() {
    let folders = [
        folder("oldest and largest", at(0), 0, Some(500)),
        folder("newest", at(585), 10, Some(10)),
    ];
    assert_eq!(
        by_rule(&folders, at(600)),
        Some((Path::new("newest"), Step::Incremental))
    );
    assert_eq!(
        by_rule(&folders[..1], at(600)),
        Some((Path::new("oldest and largest"), Step::WholeProfile))
    );
}

#[test]
fn a_folder_waits_ten_minutes_for_step_one_and_an_hour_for_step_two() {
    let second = Duration::from_secs(1);
    for (step, needed) in [
        (Step::Incremental, MINUTE * 10),
        (Step::WholeProfile, MINUTE * 60),
    ] {
        let folders = [folder("a", at(0), 20, Some(50))];
        let after = |unused| next_of(step, &folders, at(0) + unused);
        assert_eq!(after(needed - second), None, "{step:?}");
        assert_eq!(after(needed).unwrap().unused, needed, "{step:?}");
        assert_eq!(
            step.unused(at(0), at(0) + needed - second),
            Err(Kept::RecentlyUsed)
        );
    }
}

#[test]
fn a_time_still_to_come_counts_as_used_just_now() {
    for step in [Step::Incremental, Step::WholeProfile] {
        assert_eq!(step.unused(at(600), at(0)), Err(Kept::RecentlyUsed));
    }
}

#[test]
fn the_folder_unused_the_longest_goes_first() {
    let folders = [
        folder("later", at(100), 90, Some(90)),
        folder("longest", at(0), 10, Some(10)),
        folder("latest", at(200), 50, Some(50)),
    ];
    for step in [Step::Incremental, Step::WholeProfile] {
        assert_eq!(
            named(next_of(step, &folders, at(600))),
            Some((Path::new("longest"), step))
        );
    }
}

#[test]
fn a_folder_that_returns_under_one_gigabyte_stays() {
    let small = [folder("small", at(0), 9, Some(9))];
    assert_eq!(by_rule(&small, at(600)), None);
    let enough = [folder("enough", at(0), 9, Some(10))];
    assert_eq!(
        by_rule(&enough, at(600)),
        Some((Path::new("enough"), Step::WholeProfile))
    );
    let enough = [folder("enough", at(0), 10, Some(10))];
    assert_eq!(
        by_rule(&enough, at(600)),
        Some((Path::new("enough"), Step::Incremental))
    );
}

#[test]
fn a_folder_is_not_cleared_whole_before_its_size_was_read() {
    assert_eq!(by_rule(&[folder("a", at(0), 9, None)], at(600)), None);
}

#[test]
fn a_press_clears_its_own_step_alone() {
    let folders = [folder("a", at(0), 0, Some(50))];
    assert_eq!(named(next_of(Step::Incremental, &folders, at(600))), None);
    let folders = [folder("a", at(0), 20, Some(50))];
    assert_eq!(
        named(next_of(Step::WholeProfile, &folders, at(600))),
        Some((Path::new("a"), Step::WholeProfile))
    );
}

#[test]
fn the_figure_counts_what_the_step_would_clear() {
    let folders = [
        folder("a", at(0), 20, Some(50)),
        folder("small", at(0), 9, Some(9)),
        folder("b", at(580), 30, Some(70)),
        folder("in use", at(599), 40, Some(80)),
    ];
    let figure = |step| -> u64 {
        clearable(step, &folders, at(600))
            .map(|clear| clear.returned)
            .sum()
    };
    assert_eq!(figure(Step::Incremental), 5 * GIGABYTE);
    assert_eq!(figure(Step::WholeProfile), 5 * GIGABYTE);
}

/// Ten hours after most folders were used, three agents write 3 GB a minute. One builds in `busy`
/// all evening, one stops building in `left` at minute 5.
#[test]
fn an_evening_clears_in_the_order_the_rule_states_and_stops_when_the_amount_is_free() {
    let keep = KeepFree::gigabytes(KEEP);
    let mut folders = vec![
        folder("small", at(10), 9, Some(9)),
        folder("busy", at(600), 400, Some(900)),
        folder("old", at(20), 20, Some(100)),
        folder("left", at(600), 40, Some(100)),
        folder("oldest", at(0), 60, Some(200)),
    ];
    let mut free = 112 * GIGABYTE;
    let mut evening = Vec::new();
    for minute in 600..=620 {
        let now = at(minute);
        free -= 3 * GIGABYTE;
        folders[1].last_used = now;
        if minute <= 605 {
            folders[3].last_used = now;
        }
        while let Some(clear) = next(FreeBytes(free), keep, &folders, now) {
            let (name, step) = (clear.candidate.profile.clone(), clear.step);
            free += clear.returned;
            evening.push((minute, name.display().to_string(), step));
            // As the caller reads the folder again after the delete.
            let cleared = folders
                .iter_mut()
                .find(|folder| folder.profile == name)
                .unwrap();
            cleared.whole = match step {
                Step::Incremental => cleared.whole.map(|whole| whole - cleared.incremental),
                Step::WholeProfile => Some(0),
            };
            cleared.incremental = 0;
        }
    }
    let expected = [
        // 97 GB free: one folder is enough, the other waits.
        (604, "oldest", Step::Incremental),
        // Nothing at minute 605, when the amount is free to the byte. At 606 the last of step one
        // gives too little back, and `left` is too fresh, so step two follows at once.
        (606, "old", Step::Incremental),
        (606, "oldest", Step::WholeProfile),
        (611, "old", Step::WholeProfile),
        // 97 GB at minute 614, but `left` has been quiet for nine minutes only.
        (615, "left", Step::Incremental),
        // Short of the amount from here on: `left` is too fresh for step two, `busy` is in use and
        // `small` returns too little.
    ];
    let expected = expected.map(|(minute, name, step)| (minute, name.to_owned(), step));
    assert_eq!(evening, expected);
    assert!(free < 100 * GIGABYTE);
}
