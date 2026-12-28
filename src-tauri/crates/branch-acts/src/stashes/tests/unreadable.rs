//! A file that cannot be read any more is not a file that is gone. Whatever a read answers, and from
//! whichever step on, each text stays, and a stash whose files could not be read again stays with them.

use std::collections::{BTreeMap, BTreeSet};
use std::io::ErrorKind;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;

use confined_files::fault_points::{Fault, FaultRun};

use super::left_aside::{found, plant_press};
use super::*;

const ASIDE: &str = ".atlas-set-aside";
const NEW: &str = "새 폴더/새 것.md";

/// A changed, a staged and a new file, and what each has when a stash is pressed for.
const FILES: [(&str, &str); 3] = [
    ("b.md", "edited\n"),
    (NOTE, "staged and edited\n"),
    (NEW, "new\n"),
];

fn files_below(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let found = fs::symlink_metadata(&path).unwrap();
        if found.is_file() {
            files.push(path);
        } else if found.is_dir() && !path.ends_with(".git") {
            files.extend(files_below(&path));
        }
    }
    files
}

fn set_mode(path: &Path, mode: u32) {
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}

/// The file with `text` closes to every reader, wherever it is by then.
fn close(work: &Path, text: &str) {
    let mut files = files_below(work).into_iter();
    if let Some(file) = files.find(|it| fs::read(it).is_ok_and(|it| it == text.as_bytes())) {
        set_mode(&file, 0);
    }
}

fn open_all(work: &Path) {
    for file in files_below(work) {
        if fs::metadata(&file)
            .unwrap()
            .permissions()
            .mode()
            .trailing_zeros()
            >= 9
        {
            set_mode(&file, 0o644);
        }
    }
}

/// What went `before` is still there after `went`, and what is not in its place is named.
fn nothing_is_lost(
    repo: &Planted,
    before: &(BTreeSet<Vec<u8>>, BTreeMap<PathBuf, Vec<u8>>),
    went: &Became<StashMade, BranchActFailure>,
    say: &str,
) {
    let (texts, files) = before;
    let now = repo.texts();
    let lost = texts.difference(&now);
    let lost: Vec<_> = lost.map(|it| String::from_utf8_lossy(it)).collect();
    assert_eq!(lost, Vec::<String>::new(), "{say}");
    let named = match went {
        Became::Done(StashMade::Refused { .. }) | Became::NotDone(_) => {
            assert_eq!(&repo.everything().files, files, "{say}");
            assert_eq!(repo.stashes(), Vec::<String>::new(), "{say}");
            return;
        }
        Became::Done(StashMade::Made { stash, left }) => {
            assert_eq!(&repo.stashes(), std::slice::from_ref(stash), "{say}");
            left
        }
        _ => panic!("{say}"),
    };
    let aside = repo.work.join(ASIDE);
    let held = aside.exists().then(|| files_below(&aside));
    for file in held.unwrap_or_default() {
        let name = file.strip_prefix(&repo.work).unwrap().to_str().unwrap();
        if !name.ends_with(".gitignore") && !name.ends_with("/list") && !name.ends_with("/cleared")
        {
            assert!(named.iter().any(|it| it == name), "{name}, {say}");
        }
    }
    let status = repo.git(&["-c", "core.quotePath=false", "status", "--porcelain"]);
    assert_eq!(named.is_empty(), status.is_empty(), "{status}, {say}");
}

/// Every step of a stash in turn, with `other` just before it.
fn at_each_step(what: &str, other: impl Fn(&Path) + Copy + Send + 'static, after: impl Fn(&Path)) {
    let mut steps = 0;
    for at in 0.. {
        let repo = with_changes("aside-unreadable");
        let before = (repo.texts(), repo.everything().files);
        let work = repo.work.clone();
        let fault = Fault::Meanwhile(Box::new(move || other(&work)));
        let run = FaultRun::under(&repo.work, at, fault);
        let went = repo.stash_as(None);
        let reached = run.reached();
        drop(run);
        after(&repo.work);
        if reached.is_none() {
            break;
        }
        steps += 1;
        let say = format!("{what} at {at} {reached:?}: {went:?}");
        nothing_is_lost(&repo, &before, &went, &say);
    }
    assert!(steps > 20, "{what}: {steps}");
}

#[test]
fn a_file_that_closes_to_every_reader_at_any_step_is_not_taken_for_gone() {
    thread::scope(|scope| {
        for (name, text) in FILES {
            scope.spawn(move || at_each_step(name, move |work| close(work, text), open_all));
        }
    });
}

/// Another program makes a folder where the file was, or a file where its folder was.
#[test]
fn a_closed_file_whose_place_is_taken_is_named_where_it_is() {
    let folder = |work: &Path| {
        close(work, "edited\n");
        let place = work.join("b.md");
        if fs::read(&place).is_ok_and(|it| it == b"b\n") {
            fs::remove_file(&place).unwrap();
        }
        if !place.exists() {
            write_in(&place, "안/것.md", "theirs\n");
        }
    };
    let file = |work: &Path| {
        close(work, "new\n");
        if fs::remove_dir(work.join("새 폴더")).is_ok() || !work.join("새 폴더").exists() {
            fs::write(work.join("새 폴더"), "theirs\n").unwrap();
        }
    };
    thread::scope(|scope| {
        scope.spawn(move || at_each_step("a folder", folder, open_all));
        scope.spawn(move || at_each_step("a file", file, open_all));
    });
}

/// The disk fails, or says of a file that stands there that it does not.
#[test]
fn a_disk_that_reads_nothing_from_any_step_on_costs_no_text() {
    thread::scope(|scope| {
        for error in [ErrorKind::Other, ErrorKind::NotFound] {
            scope.spawn(move || {
                let mut steps = 0;
                for at in 0.. {
                    let repo = with_changes("aside-disk");
                    let before = (repo.texts(), repo.everything().files);
                    let (work, planted) = (repo.work.clone(), Arc::new(Mutex::new(None)));
                    let slot = Arc::clone(&planted);
                    let fault = Fault::Meanwhile(Box::new(move || {
                        *slot.lock().unwrap() = Some(FaultRun::unreadable_with(&work, error));
                    }));
                    let run = FaultRun::under(&repo.work, at, fault);
                    let went = repo.stash_as(None);
                    let reached = run.reached();
                    drop(run);
                    planted.lock().unwrap().take();
                    if reached.is_none() {
                        break;
                    }
                    steps += 1;
                    let say = format!("{error:?} at {at} {reached:?}: {went:?}");
                    nothing_is_lost(&repo, &before, &went, &say);
                }
                assert!(steps > 20, "{steps}");
            });
        }
    });
}

/// A look after a crash moves a file it cannot read, and neither deletes it nor writes over another.
#[test]
fn a_look_gives_a_closed_file_its_place_or_one_beside_it() {
    for is_taken in [false, true] {
        let repo = Planted::new("aside-closed", &[("a.md", "a\n")]);
        plant_press(&repo, "", &[("b.md", "mine\n")]);
        if is_taken {
            write_in(&repo.work, "b.md/안.md", "theirs\n");
        }
        close(&repo.work, "mine\n");
        let found = found(&repo);
        open_all(&repo.work);
        let (told, place) = if is_taken {
            (&found.beside, "b.md.atlas-kept")
        } else {
            (&found.back, "b.md")
        };
        assert_eq!(told, &names(&[place]), "{found:?}");
        assert_eq!(repo.text(place), "mine\n");
        assert!(!repo.work.join(ASIDE).exists());
    }
}

/// Without its list nobody knows where the files belong, so they stay and are named.
#[test]
fn files_whose_list_cannot_be_read_are_named_where_they_lie() {
    let repo = Planted::new("aside-no-list", &[("a.md", "a\n")]);
    plant_press(&repo, "", &[("b.md", "mine\n")]);
    let list = repo.work.join(ASIDE).join("1/list");
    set_mode(&list, 0);
    repo.write("a.md", "edited\n");
    repo.stash();
    let alone = set_aside::Alone::enter(&repo.work).unwrap();
    let held = b".atlas-set-aside/1/held/0".to_vec();
    assert_eq!(alone.kept(), [held]);
    drop(alone);
    // Read again, it is as with any other press.
    set_mode(&list, 0o644);
    assert_eq!(found(&repo).back, names(&["b.md"]));
}
