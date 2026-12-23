use std::sync::mpsc::channel;

use super::*;
use crate::test_folder::TestFolder;

/// A folder in no repository, whose worktrees are what `read` says.
fn held(root: &TestFolder, read: Box<ReadRecords>) -> HeldCodeFolders {
    HeldCodeFolders::reading(root, read)
}

fn records(common: &str, worktrees: &[(&str, bool)]) -> Records {
    Records {
        stamp: None,
        common: PathBuf::from(common),
        worktrees: worktrees
            .iter()
            .map(|(folder, says_so)| (PathBuf::from(folder), *says_so))
            .collect(),
    }
}

fn source_of(held: &HeldCodeFolders, folder: &str) -> Option<usize> {
    held.with_current(|folders| folders.source_of(folder), Option::is_some)
}

#[test]
fn a_disk_that_does_not_answer_holds_up_no_other_question() {
    let root = TestFolder::canonical("code-folders-silent");
    let (release, silent) = channel::<()>();
    let silent = Mutex::new(silent);
    let held = held(
        &root,
        Box::new(move |_, _| {
            let _ = silent.lock().unwrap().recv();
            Some(records("a", &[("/trees/a", true)]))
        }),
    );
    let whole = root.to_string_lossy().into_owned();
    std::thread::scope(|threads| {
        let asked: Vec<_> = (0..3)
            .map(|_| threads.spawn(|| source_of(&held, &whole)))
            .collect();
        let began = Instant::now();
        for asked in asked {
            assert_eq!(asked.join().unwrap(), Some(0));
        }
        assert!(began.elapsed() < READ_WAIT * 4, "{:?}", began.elapsed());
    });
    // The read has had its time: the next question does not wait at all.
    let began = Instant::now();
    assert_eq!(source_of(&held, &whole), Some(0));
    assert!(began.elapsed() < READ_WAIT, "{:?}", began.elapsed());

    release.send(()).unwrap();
    let known = held.held.known();
    let (known, _) = held
        .held
        .read_ended
        .wait_timeout_while(known, Duration::from_secs(20), |known| {
            known.folders.source_of("/trees/a").is_none()
        })
        .unwrap();
    assert_eq!(known.folders.source_of("/trees/a"), Some(0));
}

#[test]
fn no_question_is_answered_while_the_folders_are_locked() {
    let root = TestFolder::canonical("code-folders-unlocked");
    let held = held(&root, Box::new(|_, _| None));
    let is_free = held.with_current(|_| held.held.known.try_lock().is_ok(), |_| true);
    assert!(is_free);
}

#[test]
fn records_are_read_again_for_a_file_left_open_and_at_most_once_a_second() {
    let root = TestFolder::canonical("code-folders-again");
    let reads = Arc::new(Mutex::new(0));
    let counted = Arc::clone(&reads);
    let held = held(
        &root,
        Box::new(move |_, held| {
            // The records' folder keeps its time, as when a worktree is moved.
            if held.is_some() {
                return None;
            }
            let mut reads = counted.lock().unwrap();
            *reads += 1;
            let moved: &[(&str, bool)] = if *reads > 1 {
                &[("/trees/b", true)]
            } else {
                &[]
            };
            Some(records("a", moved))
        }),
    );
    for _ in 0..20 {
        assert_eq!(source_of(&held, "/trees/b"), None);
    }
    assert_eq!(*reads.lock().unwrap(), 1);
    std::thread::sleep(READ_AGAIN_AFTER);
    assert_eq!(source_of(&held, "/trees/b"), Some(0));
    assert_eq!(*reads.lock().unwrap(), 2);
}

#[test]
fn a_worktree_folder_is_the_repository_s_that_made_it_last() {
    let root = TestFolder::canonical("code-folders-owner");
    let held = held(&root, Box::new(|_, _| None));
    let whole = root.to_string_lossy().into_owned();
    let mut known = held.held.known();
    known.take(0, records("a", &[("/trees/x", true)]));
    // Its record is still there, and the folder is gone or not its own.
    known.take(1, records("b", &[("/trees/x", false)]));
    assert_eq!(known.folders.source_of("/trees/x"), Some(0));
    known.take(1, records("b", &[("/trees/x", true)]));
    assert_eq!(known.folders.source_of("/trees/x"), Some(1));
    known.take(0, records("a", &[("/trees/x", false)]));
    assert_eq!(known.folders.source_of("/trees/x"), Some(1));
    // A second code folder of the same repository does not take its worktrees, nor a code folder.
    known.take(2, records("b", &[("/trees/x", true), (&whole, true)]));
    assert_eq!(known.folders.source_of("/trees/x"), Some(1));
    assert_eq!(known.folders.source_of(&whole), Some(0));
}
