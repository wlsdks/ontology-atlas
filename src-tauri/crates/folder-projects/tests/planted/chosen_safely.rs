//! What nobody chose is never let open, a move is never followed to a copy, and no change of a choice
//! is lost or held up.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use folder_projects::{Desk, Needs, NotForgotten, NotOpened};

use crate::chosen::{
    allowed_at_launch, chosen, desk, found, looked, names, paths, places, rename, reopened,
    settled, started, wait_for,
};
use crate::plant::{Planted, cloned};

fn record(planted: &Planted) -> PathBuf {
    planted.at("records/chosen-projects.json")
}

fn is_gone(opened: &folder_projects::Opened, name: &str) -> bool {
    let one = opened.projects.iter().find(|one| one.name == name);
    one.expect("still in the choice").is_gone
}

fn stopped_before_it_saw_a_project(desk: &Desk, folder: &Path) {
    let shown = wait_for(|| {
        desk.begin(folder);
        desk.stop();
        let seen = wait_for(|| Some(desk.seen(0)).filter(|seen| seen.is_over));
        match seen.look {
            Some(folder_projects::Look::Nothing { found }) => Some(found.projects.len()),
            _ => None,
        }
    });
    assert_eq!(shown, 0);
}

fn forget(desk: &Desk, folder: &Path) {
    desk.forget(folder, |_| Ok(())).expect("forgotten");
}

#[test]
fn the_old_place_of_a_moved_project_is_let_open_no_more() {
    let (planted, dev) = chosen();
    rename(&planted, "dev/b", "dev/b2");
    reopened(&planted, &dev);
    planted.repository("dev/b", "", &[cloned("another", 3)]);
    assert_eq!(allowed_at_launch(&planted), [dev.join("a"), dev.join("b2")]);
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.new), ["b"]);

    rename(&planted, "dev/b2", "far/b2");
    let (desk, _) = reopened(&planted, &dev);
    found(
        &desk,
        &paths(&planted, &["dev/b2"])[0],
        &planted.at("far/b2"),
    );
    planted.repository("dev/b2", "", &[]);
    let two = [dev.join("a"), planted.at("far/b2")];
    assert_eq!(allowed_at_launch(&planted), two);
}

#[test]
fn a_backup_that_was_offered_before_is_not_where_the_project_moved_to() {
    let (planted, dev) = chosen();
    planted.repository("dev/b-backup", "", &[cloned("b", 90)]);
    assert_eq!(names(&reopened(&planted, &dev).1.new), ["b-backup"]);
    rename(&planted, "dev/b", "elsewhere/b");
    let (_, opened) = reopened(&planted, &dev);
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
}

#[test]
fn a_backup_stays_known_through_a_choice_whose_look_was_stopped() {
    let (planted, dev) = chosen();
    planted.repository("dev/b-backup", "", &[cloned("b", 90)]);
    let (desk, _) = reopened(&planted, &dev);
    stopped_before_it_saw_a_project(&desk, &dev);
    desk.add(&planted.at("dev/c")).expect("added");
    desk.open(&places(&planted, &["dev/c"])).expect("opens");
    // The next look saw everything, so the one after it may follow.
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.new), ["b-backup"]);
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    let (_, opened) = reopened(&planted, &dev);
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
}

#[test]
fn a_project_that_shares_its_repository_with_another_of_the_list_is_not_followed() {
    let planted = Planted::new();
    for name in ["b", "b-old", "c"] {
        planted.repository(&format!("dev/{name}"), "", &[cloned("b", 90)]);
    }
    let desk = started(&planted);
    desk.begin(&planted.at("dev"));
    looked(&desk);
    desk.open(&places(&planted, &["dev/b"])).expect("opens");
    settled(&desk);
    for name in ["dev/b", "dev/c"] {
        std::fs::remove_dir_all(planted.at(name)).expect("gone");
    }
    rename(&planted, "dev/b-old", "dev/b-older");
    let (_, opened) = reopened(&planted, &planted.at("dev"));
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
}

#[cfg(unix)]
#[test]
fn a_copy_nobody_could_look_at_keeps_a_project_from_being_followed() {
    use std::os::unix::fs::PermissionsExt;
    let refuse = |folder: &Path, mode| {
        std::fs::set_permissions(folder, std::fs::Permissions::from_mode(mode)).expect("a mode");
    };
    // Refused as the project leaves.
    let (planted, dev) = chosen();
    rename(&planted, "dev/b", "dev/b2");
    planted.repository("dev/locked/b-copy", "", &[cloned("b", 90)]);
    refuse(&dev.join("locked"), 0o000);
    let (_, opened) = reopened(&planted, &dev);
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
    refuse(&dev.join("locked"), 0o755);

    // Refused at a look between the one that saw everything and the one that could follow.
    let (planted, dev) = chosen();
    planted.folder("dev/locked");
    reopened(&planted, &dev);
    planted.repository("dev/locked/b-copy", "", &[cloned("b", 90)]);
    refuse(&dev.join("locked"), 0o000);
    reopened(&planted, &dev);
    refuse(&dev.join("locked"), 0o755);
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    let (_, opened) = reopened(&planted, &dev);
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());

    // One of two copies whose log cannot be read.
    let (planted, dev) = chosen();
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    for copy in ["copy1", "copy2"] {
        planted.repository(&format!("dev/{copy}"), "", &[cloned("b", 90)]);
    }
    let logs = dev.join("copy2/.git/logs");
    refuse(&logs, 0o000);
    let (_, opened) = reopened(&planted, &dev);
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
    refuse(&logs, 0o755);

    // Refused at the choice.
    let planted = Planted::new();
    for (name, log) in [("a", "a"), ("b", "b"), ("locked/b-copy", "b")] {
        planted.repository(&format!("dev/{name}"), "", &[cloned(log, 90)]);
    }
    let locked = planted.at("dev/locked");
    refuse(&locked, 0o000);
    let desk = started(&planted);
    desk.begin(&planted.at("dev"));
    looked(&desk);
    desk.open(&places(&planted, &["dev/b"])).expect("opens");
    settled(&desk);
    refuse(&locked, 0o755);
    std::fs::remove_dir_all(planted.at("dev/b")).expect("gone");
    let (_, opened) = reopened(&planted, &planted.at("dev"));
    assert!(is_gone(&opened, "b") && opened.moved.is_empty());
}

#[test]
fn a_look_that_was_stopped_or_replaced_follows_nothing_to_one_of_two_copies() {
    let (planted, dev) = chosen();
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    for copy in ["copy1", "copy2"] {
        planted.repository(&format!("dev/{copy}"), "", &[cloned("b", 90)]);
    }
    for turn in 0..40 {
        let desk = started(&planted);
        desk.reopen(&dev).expect("chosen before");
        std::thread::sleep(Duration::from_micros(turn * 50));
        if turn % 2 == 0 {
            desk.stop();
        } else {
            desk.begin_again();
        }
        let opened = settled(&desk);
        assert!(is_gone(&opened, "b") && opened.moved.is_empty(), "{turn}");
    }
}

#[cfg(target_os = "macos")]
#[test]
fn a_project_whose_name_changed_only_its_case_is_followed() {
    let (planted, dev) = chosen();
    rename(&planted, "dev/b", "dev/B");
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "B"]);
    assert!(!is_gone(&opened, "B") && opened.new.is_empty());
}

#[test]
fn a_change_after_one_that_was_not_kept_begins_from_what_is_open() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    desk.reopen(&dev).expect("chosen before");
    settled(&desk);
    let [a, b, c] = &paths(&planted, &["dev/a", "dev/b", "dev/c"])[..] else {
        panic!("three paths");
    };
    // A folder stands where the record is, so nothing can be written.
    let file = record(&planted);
    let kept = std::fs::read(&file).expect("a record");
    std::fs::remove_file(&file).expect("gone");
    std::fs::create_dir(&file).expect("a folder");
    desk.set_open(a, false).expect("closed for now");
    let opened = settled(&desk);
    assert!(!opened.is_kept);
    assert_eq!(names(&opened.projects), ["b"]);

    // Picked again, it is as it was left.
    desk.reopen(&dev).expect("chosen in this run");
    assert_eq!(names(&settled(&desk).projects), ["b"]);

    std::fs::remove_dir(&file).expect("gone");
    std::fs::write(&file, kept).expect("written");
    desk.set_open(c, true).expect("opened");
    let opened = settled(&desk);
    assert!(opened.is_kept);
    assert_eq!(names(&opened.projects), ["b", "c"]);
    assert_eq!(names(&reopened(&planted, &dev).1.projects), ["b", "c"]);
    desk.set_open(b, false).expect("closed");
    assert_eq!(names(&reopened(&planted, &dev).1.projects), ["c"]);
}

#[test]
fn what_another_atlas_dropped_is_not_written_back() {
    let (planted, dev) = chosen();
    let (desk, _) = reopened(&planted, &dev);
    forget(&started(&planted), &dev);
    let a = &paths(&planted, &["dev/a"])[0];
    assert_eq!(desk.set_open(a, false), Err(NotOpened::NotChosenBefore));
    assert_eq!(
        started(&planted).reopen(&dev),
        Err(NotOpened::NotChosenBefore)
    );
}

#[test]
fn what_another_atlas_opened_meanwhile_stays_open() {
    let (planted, dev) = chosen();
    let (first, _) = reopened(&planted, &dev);
    let (second, _) = reopened(&planted, &dev);
    let [a, c] = &paths(&planted, &["dev/a", "dev/c"])[..] else {
        panic!("two paths");
    };
    second.set_open(c, true).expect("opened");
    first.set_open(a, false).expect("closed");
    let opened = settled(&first);
    assert_eq!(names(&opened.projects), ["b", "c"]);
    assert!(!is_gone(&opened, "c"));
}

#[test]
fn a_forgotten_folder_leaves_nothing_to_open_not_even_its_last_look() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    let mut leaving = None;
    let taken = desk.forget(&dev, |told| {
        leaving = told.projects.clone();
        Ok(())
    });
    assert!(taken.is_ok());
    assert_eq!(leaving, Some(vec![dev.join("a"), dev.join("b")]));
    let a = places(&planted, &["dev/a"]);
    assert_eq!(desk.open(&a), Err(NotOpened::NotListed));
    assert_eq!(desk.reopen(&dev), Err(NotOpened::NotChosenBefore));
    assert!(allowed_at_launch(&planted).is_empty());

    desk.begin(&dev);
    looked(&desk);
    desk.forget_every(|| Ok(())).expect("forgotten");
    assert_eq!(desk.open(&a), Err(NotOpened::NotListed));
}

#[test]
fn nothing_of_a_folder_is_opened_while_it_is_being_forgotten_and_others_are() {
    let (planted, dev) = chosen();
    planted.repository("other/x", "", &[]);
    planted.repository("other/y", "", &[]);
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    let taken = desk.forget(&dev, |_| {
        // It may take minutes, on a disk that hangs.
        assert_eq!(desk.reopen(&dev), Err(NotOpened::NotChosenBefore));
        let a = places(&planted, &["dev/a"]);
        assert_eq!(desk.open(&a), Err(NotOpened::NotChosenBefore));
        desk.begin(&planted.at("other"));
        looked(&desk);
        desk.open(&places(&planted, &["other/x"])).expect("opens");
        Ok(())
    });
    assert!(taken.is_ok());
    assert_eq!(names(&settled(&desk).projects), ["x"]);
    forget(&desk, &planted.at("other"));
    assert!(allowed_at_launch(&planted).is_empty());
}

#[test]
fn a_choice_whose_traces_could_not_be_taken_stays() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    let refused = desk.forget(&dev, |_| Err("held".to_string()));
    assert!(matches!(refused, Err(NotForgotten::NotTaken(why)) if why == "held"));
    assert_eq!(desk.reopen(&dev), Ok(()));
}

#[test]
fn a_record_that_cannot_be_read_lets_nothing_be_opened() {
    let (planted, dev) = chosen();
    let file = record(&planted);
    let text = std::fs::read_to_string(&file).expect("a record");
    std::fs::write(&file, "{").expect("written");
    assert!(allowed_at_launch(&planted).is_empty());
    forget(&started(&planted), &dev);

    // This build cannot take a folder out of a newer record, and says so of one that is in it.
    std::fs::write(&file, text.replace("\"format\":1", "\"format\":2")).expect("written");
    assert!(allowed_at_launch(&planted).is_empty());
    let desk = started(&planted);
    let held = |answer| matches!(answer, Err(NotForgotten::HeldByNewer));
    assert!(held(desk.forget(&dev, |_| Ok(()))));
    assert!(held(desk.forget_every(|| Ok(()))));
    forget(&desk, &planted.at("records"));
}

#[test]
fn no_choice_is_dropped_for_a_later_one() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    for at in 0..70 {
        for name in ["x", "y"] {
            planted.repository(&format!("many/{at}/{name}"), "", &[]);
        }
        desk.begin(&planted.at(&format!("many/{at}")));
        looked(&desk);
        desk.open(&places(&planted, &[&format!("many/{at}/x")]))
            .expect("opens");
    }
    assert_eq!(names(&reopened(&planted, &dev).1.projects), ["a", "b"]);
}

#[test]
fn neither_the_picked_folder_nor_one_above_it_can_be_opened_whole() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    for place in [dev.clone(), planted.top()] {
        assert_eq!(desk.add(&place), Err(NotOpened::HoldsTheFolder));
        assert_eq!(desk.open(&[place].into()), Err(NotOpened::NotListed));
    }
    let (desk, _) = reopened(&planted, &dev);
    let b = &paths(&planted, &["dev/b"])[0];
    assert_eq!(desk.show_place(b, &dev), Err(NotOpened::HoldsTheFolder));
}

#[test]
fn a_project_that_is_gone_is_told_as_gone_after_a_choice_made_without_it() {
    let (planted, dev) = chosen();
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    desk.open(&places(&planted, &["dev/a", "dev/c"]))
        .expect("opens");
    let opened = settled(&desk);
    assert_eq!(names(&opened.projects), ["a", "b", "c"]);
    assert!(is_gone(&opened, "b") && !is_gone(&opened, "c"));
}

#[test]
fn only_an_open_project_that_is_lost_can_be_shown_a_new_place() {
    let (planted, dev) = chosen();
    planted.repository("else/z", "", &[]);
    let (desk, _) = reopened(&planted, &dev);
    for name in ["dev/a", "dev/c"] {
        let path = &paths(&planted, &[name])[0];
        let shown = desk.show_place(path, &planted.at("else/z"));
        assert_eq!(shown, Err(NotOpened::NotListed), "{name}");
    }
}

static LATE: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[test]
fn a_launch_lets_every_project_be_opened_but_those_whose_disk_hangs() {
    let planted = Planted::new();
    let healthy: Vec<String> = (0..12).map(|at| format!("dev/p{at:02}")).collect();
    for name in healthy
        .iter()
        .map(String::as_str)
        .chain(["dev/a-slow", "dev/b-slow"])
    {
        planted.repository(name, "", &[]);
    }
    let needs = |may_open| Needs {
        home: || None,
        may_open,
        allow: |places| LATE.lock().expect("a list").extend(places.to_vec()),
        allow_as_one: |_| {},
        open: |_| None,
    };
    let desk = Desk::new(needs(|_| true));
    desk.keep_in(&planted.at("records"));
    desk.begin(&planted.at("dev"));
    let all = looked(&desk).into_iter().map(|one| one.path.into());
    desk.open(&all.collect()).expect("opens");
    settled(&desk);
    for _ in 0..3 {
        LATE.lock().expect("a list").clear();
        let began = Instant::now();
        Desk::new(needs(hangs_on_slow)).keep_in(&planted.at("records"));
        assert!(began.elapsed() < Duration::from_secs(4));
        wait_for(|| Some(()).filter(|()| LATE.lock().expect("a list").len() >= healthy.len()));
        let mut late = LATE.lock().expect("a list").clone();
        late.sort();
        let expected: Vec<PathBuf> = healthy.iter().map(|name| planted.at(name)).collect();
        assert_eq!(late, expected);
    }
}

/// A disk that hangs, as a network one whose server is gone.
fn hangs_on_slow(place: &Path) -> bool {
    if place.to_string_lossy().ends_with("slow") {
        std::thread::sleep(Duration::from_secs(30));
    }
    true
}

#[test]
fn a_disk_that_hangs_holds_up_no_other_change() {
    let planted = Planted::new();
    for name in ["a", "b", "slow"] {
        planted.repository(&format!("dev/{name}"), "", &[]);
    }
    let desk = Desk::new(Needs {
        home: || None,
        may_open: hangs_on_slow,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    desk.begin(&planted.at("dev"));
    looked(&desk);
    desk.open(&places(&planted, &["dev/a", "dev/b"]))
        .expect("opens");
    let [a, slow] = &paths(&planted, &["dev/a", "dev/slow"])[..] else {
        panic!("two paths");
    };
    let (other, slow) = (desk.clone(), slow.clone());
    let opening = std::thread::spawn(move || other.set_open(&slow, true));
    std::thread::sleep(Duration::from_millis(100));
    let began = Instant::now();
    desk.set_open(a, false).expect("closed");
    assert!(began.elapsed() < Duration::from_secs(1));
    let opened = opening.join().expect("ended");
    assert_eq!(opened, Err(NotOpened::AllGone));
}

#[test]
fn a_page_that_waits_for_a_look_hears_that_another_took_its_place() {
    let (planted, dev) = chosen();
    planted.folder("photos/x");
    let desk = desk();
    desk.keep_in(&planted.at("records"));
    desk.reopen(&dev).expect("chosen before");
    let told = desk.opened(0);
    desk.begin(&planted.at("photos"));
    let after = wait_for(|| desk.opened(told.number).opened);
    assert!(!after.is_looking);
}

#[test]
fn an_open_project_that_a_stopped_look_never_reached_stays_open_and_is_not_told_as_gone() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    stopped_before_it_saw_a_project(&desk, &dev);
    desk.add(&planted.at("dev/c")).expect("added");
    desk.open(&places(&planted, &["dev/c"])).expect("opens");
    let opened = settled(&desk);
    assert_eq!(names(&opened.projects), ["a", "b", "c"]);
    assert!(opened.projects.iter().all(|one| !one.is_gone), "{opened:?}");
}

#[test]
fn a_look_that_was_stopped_never_lets_the_whole_folder_be_opened() {
    let planted = Planted::new();
    planted.repository("dev/shop", "", &[]);
    planted.repository("dev/secret", "", &[]);
    let desk = desk();
    stopped_before_it_saw_a_project(&desk, &planted.at("dev"));
    assert_eq!(desk.allow_as_one(), Err(NotOpened::NotListed));
}

#[test]
fn a_folder_brought_back_by_its_name_is_never_opened_as_one() {
    let (planted, dev) = chosen();
    planted.repository("dev/1/2/3/4/5/deep", "", &[]);
    for name in ["a", "b", "c", "oss"] {
        std::fs::remove_dir_all(dev.join(name)).expect("gone");
    }
    let desk = started(&planted);
    let is_nothing = |desk: &Desk| {
        let seen =
            wait_for(|| Some(desk.seen(0)).filter(|seen| seen.is_over && seen.look.is_some()));
        matches!(seen.look, Some(folder_projects::Look::Nothing { .. }))
    };
    desk.begin_reopening(dev.join("a"));
    assert!(is_nothing(&desk));
    assert_eq!(desk.allow_as_one(), Err(NotOpened::NotListed));
    // To look again is no pick.
    desk.begin_again();
    assert!(is_nothing(&desk));
    assert_eq!(desk.allow_as_one(), Err(NotOpened::NotListed));

    desk.begin(&dev);
    assert!(is_nothing(&desk));
    assert_eq!(desk.allow_as_one(), Ok(dev));
}

/// A disk that takes a while, as one that has to wake up.
fn wakes_for_late(place: &Path) -> bool {
    if place.to_string_lossy().ends_with("late") {
        std::thread::sleep(Duration::from_millis(600));
    }
    true
}

#[test]
fn what_was_open_before_never_takes_the_place_of_a_folder_picked_meanwhile() {
    let (planted, dev) = chosen();
    for name in ["late", "x"] {
        planted.repository(&format!("other/{name}"), "", &[]);
    }
    let first = started(&planted);
    first.begin(&planted.at("other"));
    looked(&first);
    first
        .open(&places(&planted, &["other/late", "other/x"]))
        .expect("opens");
    settled(&first);

    let desk = Desk::new(Needs {
        home: || None,
        may_open: wakes_for_late,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    desk.keep_in(&planted.at("records"));
    let before = desk.opened(0).number;
    desk.begin_reopening(planted.at("other/x"));
    std::thread::sleep(Duration::from_millis(100));
    desk.begin(&dev);
    wait_for(|| Some(()).filter(|()| desk.opened(0).number > before));
    assert_eq!(desk.looked_through(), Ok(dev));
    assert_eq!(desk.open_folder(), Err(NotOpened::NotChosenBefore));

    // With nothing picked meanwhile, it opens.
    desk.begin_reopening(planted.at("other/x"));
    assert_eq!(names(&settled(&desk).projects), ["late", "x"]);
}

#[test]
fn of_two_folders_in_front_soon_after_each_other_the_later_one_is_open_again() {
    let (planted, _) = chosen();
    for name in ["other/late", "other/x"] {
        planted.repository(name, "", &[]);
    }
    let first = started(&planted);
    first.begin(&planted.at("other"));
    looked(&first);
    let both = places(&planted, &["other/late", "other/x"]);
    first.open(&both).expect("opens");
    settled(&first);

    let desk = Desk::new(Needs {
        home: || None,
        may_open: wakes_for_late,
        allow: |_| {},
        allow_as_one: |_| {},
        open: |_| None,
    });
    desk.keep_in(&planted.at("records"));
    desk.begin_reopening(planted.at("dev/a"));
    desk.begin_reopening(planted.at("other/x"));
    assert_eq!(names(&settled(&desk).projects), ["late", "x"]);
}

#[test]
fn choosing_again_after_a_look_that_was_stopped_looks_anew() {
    let (planted, dev) = chosen();
    let (desk, _) = reopened(&planted, &dev);
    desk.begin_choosing();
    let before = desk.seen(0).number;
    desk.stop();
    desk.begin_choosing();
    let seen = wait_for(|| Some(desk.seen(0)).filter(|seen| seen.is_over && seen.number > before));
    let Some(folder_projects::Look::Several { found }) = seen.look else {
        panic!("several projects");
    };
    assert!(
        matches!(found.stage, folder_projects::Stage::Done { ended } if ended == folder_projects::Ended::Whole)
    );
}

#[test]
fn choosing_again_twice_looks_through_the_folder_once() {
    let (planted, dev) = chosen();
    let (desk, _) = reopened(&planted, &dev);
    desk.begin_choosing();
    desk.begin_choosing();
    let seen = wait_for(|| Some(desk.seen(0)).filter(|seen| seen.is_over));
    assert!(matches!(
        seen.look,
        Some(folder_projects::Look::Several { .. })
    ));
}

#[test]
fn of_two_folders_that_hold_a_project_the_one_opened_last_is_open_again() {
    let (planted, dev) = chosen();
    planted.repository("dev/oss/e", "", &[]);
    let open_in = |folder: &Path, chosen: &[&str]| {
        let desk = started(&planted);
        desk.begin(folder);
        looked(&desk);
        desk.open(&places(&planted, chosen)).expect("opens");
        settled(&desk);
    };
    let reopened_with = |place: &str| {
        let desk = started(&planted);
        desk.begin_reopening(planted.at(place));
        settled(&desk);
        desk.open_folder()
    };
    open_in(&dev, &["dev/oss/d", "dev/a", "dev/b", "dev/c"]);
    open_in(&dev.join("oss"), &["dev/oss/d"]);
    assert_eq!(reopened_with("dev/oss/d"), Ok(dev.join("oss")));
    open_in(&dev, &["dev/oss/d", "dev/a"]);
    assert_eq!(reopened_with("dev/oss/d/atlas"), Ok(dev));
}

#[test]
fn a_choice_that_leaves_is_told_no_more_and_stands_again_where_it_could_not_leave() {
    let (planted, dev) = chosen();
    let desk = started(&planted);
    let count = || desk.chosen().expect("known").len();
    assert_eq!(count(), 1);
    let kept = desk.forget(&dev, |_| {
        assert_eq!(count(), 0);
        Err("a disk is full".into())
    });
    assert!(kept.is_err());
    assert_eq!(count(), 1);
    desk.forget_every(|| {
        assert_eq!(count(), 0);
        Ok(())
    })
    .expect("forgotten");
    assert_eq!(count(), 0);
}
