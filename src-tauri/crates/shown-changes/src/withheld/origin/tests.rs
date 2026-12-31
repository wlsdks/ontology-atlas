use std::collections::BTreeSet;
use std::io::Write;
use std::process::{Command, Stdio};

use super::super::{GuardedChange, is_secret_name};
use super::{MOST_PAIRED, came_from_secret, secret_origins};
use crate::test_support::Scratch;

/// The files of a commit: each name as Git quotes it, and its text ([`text`]).
type Files<'a> = &'a [(&'a str, &'a str)];

/// Small histories in which text leaves `.env`, one for each way Git can tell it or not, with the
/// ordinary names the forward way withholds. A commit's parents are the places of others; the
/// first commit is what the document was written beside.
type Case<'a> = (&'a str, &'a [(&'a [usize], Files<'a>)], &'a [&'a str]);
const CASES: &[Case<'static>] = &[
    (
        "a chain, then a text of its own",
        &[
            (&[], &[(".env", "A"), ("free", "F")]),
            (&[0], &[("one", "A"), ("free", "F")]),
            (&[1], &[("two", "A3"), ("free", "F3")]),
            (&[2], &[("two", "B"), ("free", "F3")]),
        ],
        &["one", "two"],
    ),
    (
        "through a name macOS composes",
        &[
            (&[], &[(".env", "A")]),
            (&[0], &[(r"cafe\314\201", "A")]),
            (&[1], &[("x", "A")]),
            (&[2], &[("x", "B")]),
        ],
        &["cafe\u{301}", "x"],
    ),
    (
        "through a name that is no UTF-8",
        &[
            (&[], &[(".env", "A")]),
            (&[0], &[(r"bad\377", "A")]),
            (&[1], &[("x", "A")]),
            (&[2], &[("x", "B")]),
        ],
        &["bad\u{fffd}", "x"],
    ),
    (
        "through names Git quotes",
        &[
            (&[], &[(".env", "A")]),
            (&[0], &[(r"tab\t\042 [a]*", "A")]),
            (&[1], &[(r":(glob)\303\251", "A")]),
            (&[2], &[(r":(glob)\303\251", "B")]),
        ],
        &[":(glob)\u{e9}", "tab\t\" [a]*"],
    ),
    (
        "names that differ by case alone",
        &[
            (&[], &[(".env", "A"), ("note", "C")]),
            (&[0], &[("Case", "A"), ("note", "C")]),
            (&[1], &[("case", "A"), ("note", "C")]),
            (&[2], &[("case", "B"), ("note", "C")]),
        ],
        &["Case", "case"],
    ),
    (
        "split in two, and joined to another text",
        &[
            (&[], &[(".env", "AB"), ("join", "C")]),
            (&[0], &[("half", "A"), ("rest", "B"), ("join", "C")]),
            (&[1], &[("rest", "B"), ("join", "CA")]),
        ],
        &["half", "join"],
    ),
    (
        "copied in the commit that takes it away",
        &[
            (&[], &[(".env", "A"), ("same", "C"), ("near", "D")]),
            (&[0], &[("copy", "A"), ("same", "A"), ("near", "A3")]),
            (&[1], &[("copy", "B"), ("same", "B"), ("near", "B")]),
        ],
        &["copy", "same"],
    ),
    (
        "swapped, taken away and put back",
        &[
            (&[], &[(".env", "A"), ("swap", "B")]),
            (&[0], &[(".env", "B"), ("swap", "A")]),
            (&[1], &[("later", "B"), ("swap", "C")]),
            (&[2], &[(".env", "D"), ("later", "C")]),
        ],
        &["later", "swap"],
    ),
    (
        "too little alike, and a short text",
        &[
            (&[], &[(".env", "A"), ("keys/id_rsa", "a")]),
            (&[0], &[("low", "A9"), ("short", "a")]),
            (&[1], &[("low", "B"), ("short", "b")]),
        ],
        &["short"],
    ),
    (
        "on a branch, brought in by a merge",
        &[
            (&[], &[(".env", "A"), ("over", "C")]),
            (&[0], &[("over", "A")]),
            (&[0], &[(".env", "A"), ("over", "C"), ("main", "M")]),
            (&[2, 1], &[("over", "A"), ("main", "M")]),
            (&[3], &[("over", "B"), ("main", "M3")]),
        ],
        &["over"],
    ),
    (
        "from a second root, and a rename by the merge itself, which neither way follows",
        &[
            (&[], &[("main", "M")]),
            (&[], &[(".env", "A")]),
            (&[1], &[("side", "A")]),
            (&[0, 2], &[("main", "M"), ("moved", "A")]),
            (&[3], &[("main", "M"), ("moved", "B")]),
        ],
        &["side"],
    ),
];

/// Each letter is twelve lines of its own text, a small one a single short line. A digit gives the
/// text before it that many quarters of new lines, 9 nearly all.
fn text(spec: &str) -> String {
    let mut text = String::new();
    for letter in spec.chars() {
        match letter {
            'A'..='Z' => {
                text.extend((0..12).map(|n| format!("{letter} line {n} of a text long enough\n")));
            }
            'a'..='z' => text = format!("TOKEN={letter}{letter}{letter}\n"),
            _ => {
                let kept = if letter == '9' { 1 } else { 9 };
                let new = (kept..12).map(|n| format!("new {n} in place of the old line there\n"));
                text = text.split_inclusive('\n').take(kept).collect();
                text.extend(new);
            }
        }
    }
    text
}

/// Writes the commits as the branches `<name>-<place>`, in the names' own bytes, which no file
/// system has to take.
fn import(scratch: &Scratch, name: &str, commits: &[(&[usize], Files<'_>)]) {
    let mut stream = String::new();
    for (at, (parents, files)) in commits.iter().enumerate() {
        stream += &format!(
            "commit refs/heads/{name}-{at}\ncommitter a <a@b> {} +0000\ndata 1\nc\n",
            1_700_000_000 + at
        );
        for (nth, parent) in parents.iter().enumerate() {
            let word = if nth == 0 { "from" } else { "merge" };
            stream += &format!("{word} refs/heads/{name}-{parent}\n");
        }
        stream += "deleteall\n";
        for (file, spec) in *files {
            let text = text(spec);
            stream += &format!("M 100644 inline \"{file}\"\ndata {}\n{text}\n", text.len());
        }
    }
    let mut git = Command::new("git")
        // Git on Windows writes no name its disk refuses, but reads one that another system committed.
        .args(["-c", "core.protectNTFS=false", "fast-import", "--quiet"])
        .current_dir(&scratch.work)
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    git.stdin
        .take()
        .unwrap()
        .write_all(stream.as_bytes())
        .unwrap();
    assert!(git.wait().unwrap().success());
}

/// Backwards from one file or forwards from every secret, the same names are withheld. Where the
/// backward way cannot tell it says so, and the forward one is asked.
#[test]
fn a_files_origin_is_the_one_that_following_every_secret_finds() {
    let scratch = Scratch::new("withheld-origin");
    for (at, (case, commits, withheld)) in CASES.iter().enumerate() {
        import(&scratch, &format!("case{at}"), commits);
        let range = format!("case{at}-0..case{at}-{}", commits.len() - 1);
        let mut followed = GuardedChange::default();
        followed.follow_secrets(&scratch.work, &range);
        let ordinary: BTreeSet<&str> = followed.withheld().iter().map(String::as_str).collect();
        let ordinary: Vec<&str> = ordinary
            .into_iter()
            .filter(|name| !is_secret_name(name))
            .collect();
        assert_eq!(ordinary, *withheld, "{case}");

        let plain = commits
            .iter()
            .flat_map(|(_, files)| *files)
            .map(|(name, _)| *name);
        let plain: BTreeSet<&str> = plain
            .filter(|name| !name.contains('\\') && !is_secret_name(name))
            .collect();
        for name in plain.iter().chain(*withheld) {
            let told = came_from_secret(&scratch.work, &range, name);
            let forward = followed.would_print(name);
            assert!(
                told.is_none_or(|told| told == forward),
                "{case}: {name} {told:?}"
            );
        }
    }
    // Most are told from the file itself.
    let told = |at: usize, name: &str| {
        came_from_secret(&scratch.work, &format!("case{at}-0..case{at}-3"), name)
    };
    assert_eq!(told(0, "two"), Some(true));
    assert_eq!(told(0, "free"), Some(false));
    assert_eq!(told(2, "x"), None, "no UTF-8");
}

#[test]
fn a_folder_a_name_nothing_changed_and_a_file_replaced_too_often_are_not_read_backwards() {
    let scratch = Scratch::new("withheld-origin-untold");
    let moved: Files<'_> = &[("docs/notes", "A"), ("often", "B")];
    let mut commits: Vec<(Vec<usize>, Files<'_>)> =
        vec![(Vec::new(), &[(".env", "A")]), (vec![0], moved)];
    let taken: Files<'_> = &[("docs/notes", "A")];
    commits.extend((1..=MOST_PAIRED).map(|n| (vec![n], if n % 2 == 1 { taken } else { moved })));
    let commits: Vec<(&[usize], Files<'_>)> = commits
        .iter()
        .map(|(parents, files)| (parents.as_slice(), *files))
        .collect();
    import(&scratch, "often", &commits);
    let range = format!("often-0..often-{}", commits.len() - 1);
    for name in ["docs", "never", "often"] {
        assert_eq!(
            came_from_secret(&scratch.work, &range, name),
            None,
            "{name}"
        );
    }
    assert_eq!(
        came_from_secret(&scratch.work, &range, "docs/notes"),
        Some(true)
    );
}

/// Up to a commit there is no second way to ask, so a name is asked for as it is spelled, and one
/// that Git's answer does not give whole is an error.
#[test]
fn a_past_is_followed_through_any_name_or_said_to_be_untold() {
    let scratch = Scratch::new("withheld-origin-past");
    for (at, (_, commits, _)) in CASES.iter().enumerate().take(5) {
        import(&scratch, &format!("case{at}"), commits);
    }
    let of = |at: usize, name: &str| {
        let end = format!("case{at}-3");
        secret_origins(&scratch.work, &end, name).map(|names| names.into_iter().collect::<Vec<_>>())
    };
    assert_eq!(of(0, "two").unwrap(), [".env"]);
    assert!(of(0, "free").unwrap().is_empty());
    assert_eq!(of(1, "x").unwrap(), [".env"], "a name macOS composes");
    assert!(of(2, "x").is_err(), "no UTF-8");
    assert_eq!(of(3, ":(glob)\u{e9}").unwrap(), [".env"], "quoted");
    assert_eq!(of(4, "case").unwrap(), [".env"], "by case alone");
}

/// A document's code that nobody touched since is the ordinary case. It is told from the file alone,
/// and only of a file that stands there under this very name.
#[test]
fn a_file_no_commit_touched_took_no_text_over() {
    let scratch = Scratch::new("withheld-origin-untouched");
    let still: &[(&str, &str)] = &[("src/still", "C"), (r"caf\303\251", "D")];
    let with = |more: &[(&'static str, &'static str)]| [still, more].concat();
    let files = [
        with(&[(".env", "A"), ("free", "F")]),
        with(&[("taken", "A"), ("free", "F")]),
        with(&[("taken", "B"), ("free", "F3")]),
    ];
    let parents: [&[usize]; 3] = [&[], &[0], &[1]];
    let commits: Vec<(&[usize], Files<'_>)> = parents
        .into_iter()
        .zip(&files)
        .map(|(parents, files)| (parents, files.as_slice()))
        .collect();
    import(&scratch, "untouched", &commits);
    let range = "untouched-0..untouched-2";
    let told = |name: &str| came_from_secret(&scratch.work, range, name);
    let mut followed = GuardedChange::default();
    followed.follow_secrets(&scratch.work, range);
    assert!(!followed.would_print("src/still"));
    assert_eq!(told("src/still"), Some(false));
    assert_eq!(told("taken"), Some(true));
    assert_eq!(told("src"), None, "a folder");
    assert_eq!(told("SRC/still"), None, "another file's name");
    assert_eq!(
        told("caf\u{e9}"),
        None,
        "a name with more than one spelling"
    );
    assert_eq!(told(".env"), Some(true));
}
