//! Criterion 4 of the spec: a chosen folder opens as it was left, with what moved found again and what
//! is new offered.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use folder_projects::{Desk, Look, Needs, NotOpened, OpenProject, Opened, Project};

use crate::plant::{Planted, cloned};

/// Every place an app of these tests was let open.
static ALLOWED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn allow(asked: &[PathBuf]) {
    ALLOWED.lock().expect("a list").extend(asked.to_vec());
}

fn may_open(place: &Path) -> bool {
    confined_files::real_path(place).is_ok_and(|real| real == place)
}

/// The places below `top` that were let open, each once.
pub fn allowed_below(top: &Path) -> Vec<PathBuf> {
    let mut allowed = ALLOWED.lock().expect("a list").clone();
    allowed.retain(|path| path.starts_with(top));
    allowed.sort();
    allowed.dedup();
    allowed
}

/// An app that starts anew with the records of the one before.
pub fn started(planted: &Planted) -> Desk {
    let desk = desk();
    desk.keep_in(&planted.at("records"));
    desk
}

pub fn desk() -> Desk {
    Desk::new(Needs {
        home: || None,
        may_open,
        allow,
        allow_as_one: |_| {},
        open: |_| None,
    })
}

/// What an app that starts anew lets be opened, before the person opens anything.
pub fn allowed_at_launch(planted: &Planted) -> Vec<PathBuf> {
    let top = planted.top();
    ALLOWED
        .lock()
        .expect("a list")
        .retain(|path| !path.starts_with(&top));
    started(planted);
    allowed_below(&top)
}

pub fn wait_for<T>(mut answer: impl FnMut() -> Option<T>) -> T {
    let began = Instant::now();
    loop {
        if let Some(answer) = answer() {
            return answer;
        }
        assert!(began.elapsed() < Duration::from_secs(20), "no answer");
        std::thread::sleep(Duration::from_millis(5));
    }
}

pub fn looked(desk: &Desk) -> Vec<Project> {
    let seen = wait_for(|| Some(desk.seen(0)).filter(|seen| seen.is_over));
    match seen.look {
        Some(Look::Several { found }) => found.projects,
        other => panic!("not several projects: {other:?}"),
    }
}

/// The open choice once nothing is looked for any more, asked as a page does: only for what is newer.
pub fn settled(desk: &Desk) -> Opened {
    let mut after = 0;
    wait_for(|| {
        let seen = desk.opened(after);
        after = seen.number;
        seen.opened.filter(|opened| !opened.is_looking)
    })
}

pub fn names(projects: &[OpenProject]) -> Vec<&str> {
    projects.iter().map(|one| one.name.as_str()).collect()
}

pub fn places(planted: &Planted, names: &[&str]) -> HashSet<PathBuf> {
    names.iter().map(|name| planted.at(name)).collect()
}

pub fn paths(planted: &Planted, names: &[&str]) -> Vec<String> {
    let path = |name: &&str| planted.at(name).to_string_lossy().into_owned();
    names.iter().map(path).collect()
}

/// `dev` with four projects, of which `a` and `b` are chosen.
pub fn chosen() -> (Planted, PathBuf) {
    let planted = Planted::new();
    for name in ["a", "b", "c", "oss/d"] {
        planted.repository(&format!("dev/{name}"), "", &[cloned(name, 90)]);
    }
    let dev = planted.at("dev");
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    let two = places(&planted, &["dev/a", "dev/b"]);
    desk.open(&two).expect("opens");
    let opened = settled(&desk);
    assert_eq!(names(&opened.projects), ["a", "b"]);
    assert!(opened.is_kept && opened.new.is_empty() && opened.moved.is_empty());
    (planted, dev)
}

pub fn reopened(planted: &Planted, dev: &Path) -> (Desk, Opened) {
    let desk = started(planted);
    desk.reopen(dev).expect("chosen before");
    // At once, before the look behind it has seen anything.
    assert!(desk.opened(0).opened.is_some());
    let opened = settled(&desk);
    (desk, opened)
}

pub fn rename(planted: &Planted, from: &str, to: &str) {
    let to = planted.at(to);
    std::fs::create_dir_all(to.parent().expect("a folder")).expect("folders");
    std::fs::rename(planted.at(from), to).expect("a move");
}

pub fn found(desk: &Desk, lost: &str, to: &Path) {
    desk.show_place(lost, to).expect("shown");
    desk.follow_shown(lost).expect("taken");
}

#[test]
fn a_chosen_folder_opens_as_it_was_left_and_only_its_chosen_projects_are_allowed() {
    let (planted, dev) = chosen();
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "b"]);
    assert!(opened.projects.iter().all(|one| !one.is_gone));
    assert!(opened.new.is_empty() && opened.moved.is_empty());
    let two = [dev.join("a"), dev.join("b")];
    assert_eq!(allowed_below(&planted.top()), two);
}

#[test]
fn a_project_that_moved_is_found_and_a_new_one_is_offered_until_it_is_answered() {
    let (planted, dev) = chosen();
    rename(&planted, "dev/b", "dev/kept/side/b2");
    planted.repository("dev/invoice", "", &[cloned("invoice", 0)]);
    let (desk, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "b2"]);
    assert!(opened.projects.iter().all(|one| !one.is_gone));
    assert_eq!(names(&opened.moved), ["b2"]);
    assert_eq!(opened.moved[0].above, "kept/side");
    assert_eq!(names(&opened.new), ["invoice"]);
    let moves = desk.chosen().expect("known").remove(0).moved;
    assert_eq!(moves, [(dev.join("b"), dev.join("kept/side/b2"))]);

    // Not answered, so it is offered again, and the move is told once.
    let (_, again) = reopened(&planted, &dev);
    assert_eq!(names(&again.new), ["invoice"]);
    assert!(again.moved.is_empty());

    let [invoice] = &paths(&planted, &["dev/invoice"])[..] else {
        panic!("one path");
    };
    desk.set_open(invoice, false).expect("turned down");
    let (desk, after) = reopened(&planted, &dev);
    assert!(after.new.is_empty());
    assert_eq!(names(&after.projects), ["a", "b2"]);
    desk.set_open(invoice, true).expect("opened after all");
    let (_, after) = reopened(&planted, &dev);
    assert_eq!(names(&after.projects), ["a", "b2", "invoice"]);
}

#[test]
fn a_copy_is_never_taken_for_the_project_itself() {
    let (planted, dev) = chosen();
    // The same log at a second place, and the project still at its own.
    planted.repository("dev/b-copy", "", &[cloned("b", 90)]);
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "b"]);
    assert_eq!(names(&opened.new), ["b-copy"]);
    // Two places could be it, so Atlas does not guess.
    planted.repository("dev/b-other", "", &[cloned("b", 90)]);
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    let (_, opened) = reopened(&planted, &dev);
    assert!(opened.moved.is_empty());
    let b = opened.projects.iter().find(|one| one.name == "b");
    assert!(b.is_some_and(|one| one.is_gone), "{opened:?}");
}

#[test]
fn a_project_that_is_gone_leaves_the_others_open_and_the_person_can_show_where_it_is() {
    let (planted, dev) = chosen();
    rename(&planted, "dev/b", "other-disk/b");
    let (desk, opened) = reopened(&planted, &dev);
    let gone: Vec<bool> = opened.projects.iter().map(|one| one.is_gone).collect();
    assert_eq!(gone, [false, true]);

    let [b, a] = &paths(&planted, &["dev/b", "dev/a"])[..] else {
        panic!("two paths");
    };
    let taken = desk.show_place(b, Path::new(a));
    assert_eq!(taken, Err(NotOpened::ListedAlready));
    assert_eq!(desk.follow_shown(b), Err(NotOpened::NotListed));
    found(&desk, b, &planted.at("other-disk/b"));
    assert_eq!(
        desk.follow_shown(b),
        Err(NotOpened::NotListed),
        "taken once"
    );
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "b"]);
    assert!(opened.projects.iter().all(|one| !one.is_gone));
    assert_eq!(
        opened.projects[1].above,
        planted.at("other-disk").to_string_lossy()
    );

    let elsewhere = planted.at("other-disk/b").to_string_lossy().into_owned();
    desk.set_open(&elsewhere, false).expect("taken off");
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a"]);
}

#[test]
fn a_place_shown_for_a_lost_project_may_be_one_that_was_left_closed() {
    let (planted, dev) = chosen();
    // Two places could be it, and both were turned down before the person looked for it.
    planted.repository("dev/x", "", &[cloned("b", 90)]);
    planted.repository("dev/y", "", &[cloned("b", 90)]);
    std::fs::remove_dir_all(dev.join("b")).expect("gone");
    let (desk, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.new), ["x", "y"]);
    let [b, x, y] = &paths(&planted, &["dev/b", "dev/x", "dev/y"])[..] else {
        panic!("three paths");
    };
    desk.set_open(x, false).expect("turned down");
    found(&desk, b, Path::new(x));
    desk.set_open(y, false).expect("turned down");
    let (_, opened) = reopened(&planted, &dev);
    assert_eq!(names(&opened.projects), ["a", "x"]);
    assert!(opened.new.is_empty(), "{opened:?}");
}

#[test]
fn a_folder_with_every_project_closed_is_asked_about_again() {
    let (planted, dev) = chosen();
    let (desk, _) = reopened(&planted, &dev);
    for path in paths(&planted, &["dev/a", "dev/b"]) {
        desk.set_open(&path, false).expect("closed");
    }
    assert!(settled(&desk).projects.is_empty());
    let desk = started(&planted);
    assert_eq!(desk.reopen(&dev), Err(NotOpened::NotChosenBefore));
}

#[test]
fn only_a_project_of_the_looked_through_folder_can_be_opened() {
    let (planted, dev) = chosen();
    planted.repository("outside", "", &[]);
    let desk = started(&planted);
    let outside = || places(&planted, &["outside"]);
    assert_eq!(desk.open(&outside()), Err(NotOpened::NotListed));
    assert_eq!(desk.reopen(&planted.top()), Err(NotOpened::NotChosenBefore));
    desk.begin(&dev);
    looked(&desk);
    assert_eq!(desk.open(&outside()), Err(NotOpened::NotListed));
    assert_eq!(desk.open(&HashSet::new()), Err(NotOpened::NotListed));
    desk.reopen(&dev).expect("chosen before");
    assert_eq!(
        desk.set_open(&planted.at("outside").to_string_lossy(), true),
        Err(NotOpened::NotListed)
    );
    assert!(!allowed_below(&planted.top()).contains(&planted.at("outside")));
}

#[test]
fn what_is_added_by_hand_is_remembered_and_the_ticks_are_the_choice_of_before() {
    let (planted, dev) = chosen();
    planted.file("far/legacy/index.php", "");
    let desk = started(&planted);
    desk.begin(&dev);
    looked(&desk);
    let legacy = desk.add(&planted.at("far/legacy")).expect("added");
    assert_eq!(desk.add(&planted.at("far/legacy")), Ok(legacy));
    desk.open(&places(&planted, &["dev/a", "far/legacy"]))
        .expect("opens");

    let desk = started(&planted);
    desk.begin(&dev);
    let ticked: Vec<String> = looked(&desk)
        .into_iter()
        .filter(|one| one.is_ticked)
        .map(|one| one.name)
        .collect();
    assert_eq!(ticked, ["a", "legacy"]);
}

#[test]
fn to_look_through_another_folder_changes_nothing_of_what_is_open() {
    let (planted, dev) = chosen();
    planted.folder("photos/x");
    let (desk, opened) = reopened(&planted, &dev);
    let before = desk.opened(0).number;
    desk.begin(&planted.at("photos"));
    wait_for(|| Some(()).filter(|()| desk.seen(0).is_over));
    assert_eq!(desk.opened(before).opened, None);
    assert_eq!(settled(&desk), opened);
}

#[test]
fn a_choice_made_before_everything_was_seen_calls_nothing_new_later() {
    let (planted, dev) = chosen();
    let file = planted.at("records/chosen-projects.json");
    let text = std::fs::read_to_string(&file).expect("a record");
    let early = text.replace("\"isWhole\":true", "\"isWhole\":false");
    assert_ne!(early, text);
    std::fs::write(&file, early).expect("written");
    planted.repository("dev/not-seen-then", "", &[]);
    assert!(reopened(&planted, &dev).1.new.is_empty());
    planted.repository("dev/new", "", &[]);
    assert_eq!(names(&reopened(&planted, &dev).1.new), ["new"]);
}

#[test]
fn a_newer_choice_is_kept_as_it_is() {
    let (planted, dev) = chosen();
    let file = planted.at("records/chosen-projects.json");
    let text = std::fs::read_to_string(&file).expect("a record");
    let newer = text.replace("\"format\":1", "\"format\":2");
    std::fs::write(&file, &newer).expect("written");
    let desk = started(&planted);
    assert_eq!(desk.reopen(&dev), Err(NotOpened::NotChosenBefore));
    desk.begin(&dev);
    looked(&desk);
    desk.open(&places(&planted, &["dev/c"]))
        .expect("opens for now");
    let opened = settled(&desk);
    assert!(!opened.is_kept);
    assert_eq!(names(&opened.projects), ["c"]);
    assert_eq!(std::fs::read_to_string(&file).expect("a record"), newer);
}
