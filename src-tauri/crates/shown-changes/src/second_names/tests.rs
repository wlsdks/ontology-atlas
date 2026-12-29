use super::*;
use crate::test_support::Scratch;

const NAME: &str = "설정 파일.md";

/// `NAME` is committed as `one` and holds `mine`, which Git was told not to look at.
fn with_a_hidden_edit(label: &str) -> Scratch {
    let scratch = Scratch::new(label);
    scratch.commit(NAME, "one");
    scratch.git(&["update-index", "--assume-unchanged", NAME]);
    fs::write(scratch.work.join(NAME), "mine").unwrap();
    scratch
}

fn held(scratch: &Scratch) -> SecondNames<'_> {
    let names = SecondNames::of(&scratch.work, vec![NAME.into()], false);
    names.unwrap().ok().unwrap()
}

fn text(scratch: &Scratch) -> String {
    fs::read_to_string(scratch.work.join(NAME)).unwrap()
}

/// What is left in Git's folder.
fn left(scratch: &Scratch) -> usize {
    let entries = fs::read_dir(scratch.work.join(".git")).unwrap();
    let names = entries.map(|entry| entry.unwrap().file_name());
    names
        .filter(|name| name.to_string_lossy().starts_with(PREFIX))
        .count()
}

/// What the file holds after `does`, and the text that is kept elsewhere.
fn after(went_well: bool, does: impl FnOnce(&Path)) -> (String, Option<String>) {
    let scratch = with_a_hidden_edit("second");
    let held = held(&scratch);
    does(&scratch.work.join(NAME));
    let kept = held.put_back(went_well);
    held.close();
    let kept_text = kept.first().map(|it| {
        assert_eq!(it.name, NAME);
        fs::read_to_string(&it.held_by).unwrap()
    });
    assert_eq!(left(&scratch), kept.len());
    (text(&scratch), kept_text)
}

/// As Git does, and an editor that saves a new file under the name.
fn replace(place: &Path, text: &str) {
    fs::remove_file(place).unwrap();
    fs::write(place, text).unwrap();
}

#[test]
fn a_file_git_took_away_or_wrote_over_is_back() {
    let mine = || ("mine".to_string(), None);
    assert_eq!(after(false, |_| ()), mine());
    let gone = |place: &Path| fs::remove_file(place).unwrap();
    assert_eq!(after(false, gone), mine());
    assert_eq!(after(false, |place| replace(place, "one")), mine());
    assert_eq!(after(true, |_| ()), mine());
}

#[test]
fn the_newer_text_wins_however_it_was_written() {
    for went_well in [true, false] {
        // Into the file itself, which has both names.
        let into = |place: &Path| fs::write(place, "newer").unwrap();
        assert_eq!(after(went_well, into), ("newer".into(), None));
        // Under the name alone. In a failed merge nobody knows what it was made of.
        let kept = (!went_well).then(|| "mine".to_string());
        let anew = |place: &Path| replace(place, "newer");
        assert_eq!(after(went_well, anew), ("newer".into(), kept));
    }
}

/// Between the look that told Git's file and the step that takes it away.
#[test]
fn what_is_saved_as_a_file_is_given_back_is_told_and_stays() {
    for by_rename in [false, true] {
        let scratch = with_a_hidden_edit("second-gap");
        let held = held(&scratch);
        let place = scratch.work.join(NAME);
        replace(&place, "one");
        let folder = held.folder.as_ref().unwrap();
        let mut back = GivesBack {
            top: &scratch.work,
            folder,
            committed: Committed::read(&scratch.work, &folder.names),
            next: folder.names.len(),
            made: Vec::new(),
            saved: Vec::new(),
        };
        assert!(back.is_git_s(NAME.as_bytes()));
        if by_rename {
            fs::write(scratch.work.join("new"), "saved").unwrap();
            fs::rename(scratch.work.join("new"), &place).unwrap();
        } else {
            fs::write(&place, "saved").unwrap();
        }
        assert!(back.give_back(NAME.as_bytes(), &folder.second(0)));
        let [saved] = back.saved.as_slice() else {
            panic!("{:?}", back.saved);
        };
        assert_eq!((saved.name.as_str(), saved.is_note), (NAME, false));
        assert_eq!(fs::read_to_string(&saved.held_by).unwrap(), "saved");
        assert_eq!(text(&scratch), "mine");
        // The next press names it as well, until somebody takes it away.
        fs::remove_file(folder.second(0)).unwrap();
        let saved = saved.clone();
        drop(held);
        for _ in 0..2 {
            let kept = left_before(&scratch.work, |_| NotedEdits::Found, |_| false).unwrap();
            assert_eq!(kept, std::slice::from_ref(&saved));
        }
    }
}

/// Git knows nothing of such a file, so the one that is there is never Git's.
#[test]
fn a_new_file_in_the_place_of_an_ignored_one_stays() {
    let scratch = Scratch::new("second-ignored");
    scratch.commit("a.md", "a");
    let place = scratch.work.join("conf");
    fs::write(&place, "mine").unwrap();
    let held = SecondNames::of(&scratch.work, vec![b"conf".to_vec()], false);
    let held = held.unwrap().ok().unwrap();
    replace(&place, "newer");
    let kept = held.put_back(false);
    held.close();
    assert_eq!(fs::read_to_string(&place).unwrap(), "newer");
    assert_eq!(fs::read_to_string(&kept[0].held_by).unwrap(), "mine");
}

/// A press that was killed: nobody holds its lock, and its links are there.
#[test]
fn the_next_press_clears_what_a_killed_one_left_and_names_what_is_nowhere_else() {
    let killed = |scratch: &Scratch| {
        // Its lock goes with it, and nothing else does.
        drop(held(scratch).folder);
        assert_eq!(left(scratch), 1);
    };
    let next =
        |scratch: &Scratch| left_before(&scratch.work, |_| NotedEdits::Found, |_| false).unwrap();
    // The file is as it was, or holds what was written into it since.
    for since in ["mine", "since"] {
        let scratch = with_a_hidden_edit("second-killed");
        killed(&scratch);
        fs::write(scratch.work.join(NAME), since).unwrap();
        assert_eq!(next(&scratch), []);
        assert_eq!((text(&scratch).as_str(), left(&scratch)), (since, 0));
    }
    // Git put the committed one back before the kill.
    let scratch = with_a_hidden_edit("second-killed");
    killed(&scratch);
    replace(&scratch.work.join(NAME), "one");
    for _ in 0..2 {
        let kept = next(&scratch);
        assert_eq!(fs::read_to_string(&kept[0].held_by).unwrap(), "mine");
        assert_eq!((kept.len(), left(&scratch)), (1, 1));
    }
    assert_eq!(text(&scratch), "one");

    // One that is at work is left alone.
    let scratch = with_a_hidden_edit("second-killed");
    let at_work = held(&scratch);
    assert_eq!(next(&scratch), []);
    assert_eq!(left(&scratch), 1);
    assert_eq!(at_work.put_back(true), []);
    at_work.close();
    assert_eq!(left(&scratch), 0);
}

#[test]
fn a_file_that_can_have_no_second_name_is_told_and_nothing_is_left() {
    let scratch = with_a_hidden_edit("second-none");
    let names = vec![NAME.into(), b"none".to_vec()];
    let held = SecondNames::of(&scratch.work, names, false).unwrap();
    assert_eq!(held.err(), Some(vec![b"none".to_vec()]));
    assert_eq!(left(&scratch), 0);
}

/// Told by its own place each time, until somebody takes it away: a note nobody can follow is the only
/// word there is of those edits.
#[test]
fn a_note_that_says_nothing_any_more_is_told() {
    let scratch = with_a_hidden_edit("second-notes");
    let asked = |where_are| {
        let kept = left_before(&scratch.work, |_| where_are, |_| false).unwrap();
        kept.into_iter()
            .inspect(|it| assert!(it.is_note))
            .map(|it| confined_files::verbatim::canonicalize(it.held_by).unwrap())
            .collect::<Vec<_>>()
    };
    let mut names = held(&scratch);
    names.note_edits("0123").unwrap();
    let folder = names.folder.as_ref().unwrap().path.clone();
    drop(names);
    // One spelling for both: macOS puts a link before the folder, Windows a prefix.
    let folder = confined_files::verbatim::canonicalize(folder).unwrap();
    assert_eq!(fs::read_to_string(folder.join(EDITS)).unwrap(), "0123");
    assert!(!folder.join(UNNAMED).exists());
    let note = folder.join(EDITS);
    for _ in 0..2 {
        assert_eq!(asked(NotedEdits::Unknown), [note.as_path()]);
    }
    assert_eq!(asked(NotedEdits::InCommit), Vec::<PathBuf>::new());
    // One that cannot be read is asked about as an empty one.
    fs::remove_file(&note).unwrap();
    fs::create_dir(&note).unwrap();
    let mut said = None;
    let where_are = |commit: &str| {
        said = Some(commit.to_string());
        NotedEdits::Unknown
    };
    left_before(&scratch.work, where_are, |_| false).unwrap();
    assert_eq!(said.as_deref(), Some(""));
    fs::remove_dir(&note).unwrap();
    // Cut off before it had its name, when Git had not begun.
    fs::write(folder.join(UNNAMED), "01").unwrap();
    assert_eq!(asked(NotedEdits::Unknown), Vec::<PathBuf>::new());
    assert_eq!(left(&scratch), 0);
}
