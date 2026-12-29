//! A reason stays while its lines do, against the plain Git.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test makes its repository with the plain Git"
)]

use std::path::Path;
use std::process::Command;

use hardened_git::{CommitId, RepoPath, Repository};
use standing_reasons::{
    At, Left, LineShape, Part, Purpose, Standing, folders_of_code, left_of, reasons_saying,
    recent_reasons, standing_at,
};

fn git(folder: &Path, args: &[&str]) -> String {
    let done = Command::new("git")
        .arg("-C")
        .arg(folder)
        .args(args)
        .output();
    let done = done.expect("git runs");
    let told = String::from_utf8_lossy(&done.stderr);
    assert!(done.status.success(), "{told}");
    String::from_utf8_lossy(&done.stdout).trim().to_string()
}

fn commit(folder: &Path, files: &[(&str, &str)], message: &str) -> String {
    for (name, text) in files {
        let file = folder.join(name);
        std::fs::create_dir_all(file.parent().expect("a folder")).expect("the folder");
        std::fs::write(file, text).expect("the file");
    }
    git(folder, &["add", "-A"]);
    git(folder, &["commit", "-q", "-m", message]);
    git(folder, &["rev-parse", "HEAD"])
}

fn head(folder: &Path) -> At {
    let at = CommitId::new(&git(folder, &["rev-parse", "HEAD"])).expect("a commit");
    At::of(Repository::at(folder), at).expect("the repository")
}

fn read(folder: &Path, places: &[&str]) -> Standing {
    let places: Vec<RepoPath> = places.iter().filter_map(|at| RepoPath::new(at)).collect();
    let part = Part::Below(places);
    standing_at(&head(folder), &part).expect("the reasons")
}

fn stands(read: &Standing) -> Vec<(&str, u64)> {
    let reasons = read.changes.iter();
    reasons
        .map(|one| (one.commit.as_str(), one.left.lines))
        .collect()
}

fn lines(word: &str, count: usize) -> String {
    let lines = (0..count).map(|at| format!("let {word}{at} = {at};\n"));
    lines.collect()
}

fn repository() -> tempfile::TempDir {
    let folder = tempfile::tempdir().expect("a folder");
    test_git_settings::repository(folder.path(), &test_git_settings::TESTER);
    folder
}

const ONE_DOOR: &str =
    "feat(door): open one door\n\nTwo doors let a guest leave while the bill was still open.";

#[test]
fn a_reason_leaves_with_its_last_line_and_the_new_one_takes_its_place() {
    let folder = repository();
    let at = folder.path();
    let old = commit(at, &[("src/door.ts", &lines("door", 9))], ONE_DOOR);
    let first = read(at, &["src/door.ts"]);
    assert_eq!(first.lines, 9);
    assert_eq!(stands(&first), [(old.as_str(), 9)]);
    assert_eq!(first.changes[0].said.title, "Open one door");
    assert_eq!(
        first.changes[0].said.paragraphs,
        ["Two doors let a guest leave while the bill was still open."]
    );

    let first_line = LineShape {
        indent: 0,
        length: 14,
    };
    assert_eq!(first.changes[0].left.shapes, [first_line; 9]);

    let half = format!("{}{}", lines("door", 5), lines("gate", 4));
    let new = commit(
        at,
        &[("src/door.ts", &half)],
        "fix(door): close it at night\n\nThe door stayed open after the last guest had gone home.",
    );
    let both = read(at, &["src"]);
    assert_eq!(stands(&both), [(old.as_str(), 5), (new.as_str(), 4)]);
    assert_eq!(both.changes[1].said.purpose, Purpose::Repair);

    let wall = commit(
        at,
        &[("src/door.ts", &lines("wall", 6))],
        "refactor: wall it up",
    );
    let left = read(at, &["src"]);
    assert_eq!(stands(&left), [(wall.as_str(), 6)]);
    assert!(left.changes[0].said.paragraphs.is_empty());
}

#[test]
fn a_change_of_blanks_takes_no_line() {
    let folder = repository();
    let at = folder.path();
    let near = commit(at, &[("src/a.ts", &lines("near", 10))], ONE_DOOR);
    let both = lines("near", 10) + &lines("wide", 12);
    let wide = commit(at, &[("src/a.ts", &both)], "refactor: widen");
    let indented = both.replace("let", "  let");
    commit(at, &[("src/a.ts", &indented)], "style: indent");

    assert_eq!(
        stands(&read(at, &["src"])),
        [(wide.as_str(), 12), (near.as_str(), 10)]
    );
}

#[test]
fn a_reason_goes_with_its_last_words_though_a_bracket_stays() {
    let folder = repository();
    let at = folder.path();
    commit(at, &[("src/a.ts", "{\n  let old = 1;\n};\n")], ONE_DOOR);
    let new = commit(
        at,
        &[("src/a.ts", "{\n  let fresh = [2, 3];\n};\n")],
        "feat: fresh",
    );
    let left = read(at, &["src"]);
    assert_eq!(stands(&left), [(new.as_str(), 1)]);
    assert_eq!(left.lines, 3);
}

#[test]
fn where_a_shallow_clone_cuts_the_history_no_commit_is_given_as_the_reason() {
    let folder = repository();
    let at = folder.path();
    commit(at, &[("src/a.ts", &lines("old", 6))], ONE_DOOR);
    commit(
        at,
        &[("src/b.ts", &lines("cut", 4))],
        "feat: b\n\nThe second door was asked for by the kitchen every single day.",
    );
    let known = commit(at, &[("src/b.ts", &lines("new", 4))], ONE_DOOR);
    let whole = read(at, &["src"]);
    assert!(!whole.is_cut);

    let shallow = tempfile::tempdir().expect("a folder");
    let from = format!("file://{}", at.display());
    let to = shallow.path().join("clone");
    let named = to.to_string_lossy().into_owned();
    git(at, &["clone", "-q", "--depth", "2", &from, &named]);
    let left = read(&to, &["src"]);
    assert_eq!(stands(&left), [(known.as_str(), 4)]);
    assert_eq!((left.lines, left.is_cut), (10, true));
    let recent = recent_reasons(&head(&to), 9).expect("the reasons");
    let recent: Vec<&str> = recent.iter().map(|one| one.commit.as_str()).collect();
    assert_eq!(recent, [known.as_str()]);
}

#[test]
fn a_search_finds_words_that_stand_on_two_lines() {
    let folder = repository();
    let at = folder.path();
    let said = "fix: a\n\nThe page was read again at each press, which froze the\nwindow until the read had ended.";
    commit(at, &[("src/a.ts", &lines("a", 2))], said);
    let found = |words: &str| {
        reasons_saying(&head(at), words, 9)
            .expect("the reasons")
            .len()
    };
    assert_eq!(found("froze the window"), 1);
    assert_eq!(found("FROZE"), 1);
    assert_eq!(found("window froze"), 0);
    assert_eq!(found(" "), 0);
}

#[test]
fn what_git_cannot_read_is_a_failure_and_no_empty_answer() {
    let folder = repository();
    let at = folder.path();
    commit(at, &[("src/a.ts", &lines("old", 6))], ONE_DOOR);
    let old = git(at, &["rev-parse", "HEAD:src/a.ts"]);
    commit(at, &[("src/a.ts", &lines("new", 6))], ONE_DOOR);
    let (folder_of_it, name) = old.split_at(2);
    std::fs::remove_file(at.join(".git/objects").join(folder_of_it).join(name)).expect("it goes");
    let part = Part::Below(vec![RepoPath::root()]);
    assert!(standing_at(&head(at), &part).is_err());

    std::fs::create_dir(at.join(".mailmap")).expect("a folder in the place of a file");
    let commit = CommitId::new(&git(at, &["rev-parse", "HEAD"])).expect("a commit");
    assert!(At::of(Repository::at(at), commit).is_err());
}

#[test]
fn only_written_code_below_the_places_is_read() {
    let folder = repository();
    let at = folder.path();
    commit(
        at,
        &[
            ("src/a b\u{e9}.ts", &lines("one", 3)),
            ("src/a.test.ts", &lines("test", 30)),
            ("src/words.md", "a page\n"),
            ("other/b.ts", &lines("other", 30)),
            ("other/below/c.ts", &lines("below", 7)),
        ],
        ONE_DOOR,
    );
    let here = read(at, &["src", "gone"]);
    assert_eq!((here.files, here.files_unread, here.lines), (1, 0, 3));
    assert_eq!(here.changes[0].left.files[0].path, "src/a b\u{e9}.ts");
    assert_eq!(read(at, &["."]).lines, 40);
    let head = head(at);
    let folders = folders_of_code(&head).expect("the folders");
    assert_eq!(folders, ["other", "other/below", "src"]);
    let other = Part::Folder(RepoPath::new("other").expect("a folder"));
    let itself = standing_at(&head, &other).expect("the reasons");
    assert_eq!(itself.lines, 30);
    assert_eq!(read(at, &[]), Standing::default());
    assert_eq!(read(at, &["gone"]).changes, []);
}

#[test]
fn a_recent_reason_tells_what_is_left_of_it() {
    let folder = repository();
    let at = folder.path();
    let old = commit(
        at,
        &[
            ("src/a.ts", &lines("one", 6)),
            ("src/b.ts", &lines("two", 2)),
        ],
        ONE_DOOR,
    );
    commit(at, &[("src/c.ts", "let c = 1;\n")], "feat: no reason given");
    commit(
        at,
        &[("words.md", "a page\n")],
        "docs: a page\n\nIt says at length why the page was worth a commit.",
    );
    std::fs::remove_file(at.join("src/b.ts")).expect("the file goes");
    let half = lines("one", 2) + &lines("new", 9);
    let new = commit(
        at,
        &[("src/a.ts", &half)],
        "fix: a\n\nThe door stayed open after the last guest had gone home.",
    );

    let head = head(at);
    let recent = recent_reasons(&head, 9).expect("the reasons");
    let named: Vec<&str> = recent.iter().map(|one| one.commit.as_str()).collect();
    assert_eq!(named, [new.as_str(), old.as_str()]);
    let asked: Vec<_> = recent
        .into_iter()
        .map(|one| (one.commit, one.files))
        .collect();
    let left = left_of(&head, &asked).expect("what is left");
    let counted: Vec<(u64, usize)> = left
        .iter()
        .map(|one| (one.lines, one.shapes.len()))
        .collect();
    assert_eq!(counted, [(9, 9), (2, 2)]);
    let gone = [(
        asked[1].0.clone(),
        vec![RepoPath::new("src/b.ts").expect("a path")],
    )];
    assert_eq!(left_of(&head, &gone).expect("nothing"), [Left::default()]);
}
