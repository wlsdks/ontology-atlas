//! Dates and moves carried from one commit to another are the ones Git answers with there, over
//! histories made up of branches, merges that take either side or neither, removals and undos.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the made-up histories are written by Git itself"
)]
#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::Path;
use std::process::{Command, Stdio};

use hardened_git::{CommitId, RepoPath, Repository};
use source_scan::{
    Carried, DATING_WINDOW_COMMITS, Dating, KnownPath, PathDate, WantedPath, carry_dates,
    date_recently_touched, read_path_dates, trace_moves,
};

const FILES: [&str; 7] = [
    "a.md",
    "docs/b.md",
    "docs/deep/c.md",
    "docs/d.md",
    "src/e.ts",
    "src/deep/f.ts",
    "src/deep/g.ts",
];
const FOLDERS: [&str; 4] = [".", "docs", "src", "src/deep"];
const COMMITS: usize = 90;
const HISTORIES: u64 = 6;

/// Numbers that look drawn by chance and are the same in every run.
struct Dice(u64);

impl Dice {
    fn below(&mut self, sides: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from((self.0 >> 33) % sides as u64).expect("below the sides")
    }
}

type Files = BTreeMap<&'static str, usize>;

/// The input of `git fast-import` for one history, each commit on a branch of its own.
fn made_up(dice: &mut Dice) -> String {
    let mut stream = String::new();
    let mut trees: Vec<Files> = Vec::new();
    for commit in 0..COMMITS {
        let recent = |dice: &mut Dice| commit - 1 - dice.below(commit.min(12));
        let first = (commit > 0).then(|| {
            if dice.below(3) == 0 {
                recent(dice)
            } else {
                commit - 1
            }
        });
        let second = first
            .filter(|_| dice.below(3) == 0)
            .map(|_| recent(dice))
            .filter(|second| Some(*second) != first);
        let mut files = first.map_or_default(|first| trees[first].clone());
        if let Some(second) = second {
            for file in FILES {
                if dice.below(2) == 0 {
                    match trees[second].get(file) {
                        Some(text) => files.insert(file, *text),
                        None => files.remove(file),
                    };
                }
            }
        }
        // A merge that also writes what neither side has.
        if second.is_none() || dice.below(4) == 0 {
            for _ in 0..=dice.below(2) {
                let file = FILES[dice.below(FILES.len())];
                match dice.below(6) {
                    0 => files.remove(file),
                    text => files.insert(file, text),
                };
            }
        }
        let time = 1_700_000_000 + commit * 60 - dice.below(4) * 100;
        writeln!(stream, "commit refs/heads/c{commit}\nmark :{}", commit + 1).unwrap();
        writeln!(
            stream,
            "committer T <t@example.com> {time} +0000\ndata 1\nx"
        )
        .unwrap();
        if let Some(first) = first {
            writeln!(stream, "from :{}", first + 1).unwrap();
        }
        if let Some(second) = second {
            writeln!(stream, "merge :{}", second + 1).unwrap();
        }
        writeln!(stream, "deleteall").unwrap();
        for (file, text) in &files {
            writeln!(stream, "M 100644 inline {file}\ndata 2\n{text}\n").unwrap();
        }
        trees.push(files);
    }
    stream
}

fn git(folder: &Path, args: &[&str], input: &str) -> String {
    let mut child = Command::new("git")
        .args(args)
        .current_dir(folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("git starts");
    child
        .stdin
        .take()
        .unwrap()
        .write_all(input.as_bytes())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success(), "git {args:?}");
    String::from_utf8(output.stdout).unwrap()
}

fn wanted() -> Vec<WantedPath> {
    let path = |path: &str, dating| WantedPath {
        key: path.to_string(),
        resolved: if path == "." {
            RepoPath::root()
        } else {
            RepoPath::new(path).unwrap()
        },
        dating,
    };
    let files = FILES.iter().flat_map(|file| {
        [Dating::NewestCommit, Dating::FirstCommitWithPresentBytes].map(|dating| path(file, dating))
    });
    files
        .chain(
            FOLDERS
                .iter()
                .map(|folder| path(folder, Dating::NewestCommit)),
        )
        .collect()
}

/// Each path asked alone, so that no other path has a say in the way Git goes.
fn asked_alone(repository: &Repository, at: &CommitId, wanted: &[WantedPath]) -> Vec<PathDate> {
    let ask = |path: &WantedPath| {
        let path = std::slice::from_ref(path);
        read_path_dates(repository, Some(at), path, DATING_WINDOW_COMMITS)
            .unwrap()
            .remove(0)
    };
    wanted.iter().map(ask).collect()
}

#[test]
fn a_date_carried_between_any_two_commits_is_the_one_git_answers_with() {
    let wanted = wanted();
    let gone: Vec<RepoPath> = FILES
        .iter()
        .filter_map(|file| RepoPath::new(file))
        .collect();
    let (mut settled, mut open, mut moves_held) = (0, 0, 0);
    for seed in 1..=HISTORIES {
        let folder = tempfile::tempdir().unwrap();
        let mut dice = Dice(seed);
        git(folder.path(), &["init", "-q"], "");
        git(
            folder.path(),
            &["fast-import", "--quiet"],
            &made_up(&mut dice),
        );
        let repository = Repository::at(folder.path());
        let heads: Vec<CommitId> = [40, 55, 70, 80, COMMITS - 1]
            .iter()
            .map(|commit| {
                git(
                    folder.path(),
                    &["rev-parse", &format!("refs/heads/c{commit}")],
                    "",
                )
            })
            .map(|id| CommitId::new(id.trim()).unwrap())
            .collect();
        let read: Vec<Vec<PathDate>> = heads
            .iter()
            .map(|head| asked_alone(&repository, head, &wanted))
            .collect();
        let traced: Vec<_> = heads
            .iter()
            .map(|head| trace_moves(&repository, head, &gone, DATING_WINDOW_COMMITS).unwrap())
            .collect();
        for ((older, was), old_moves) in heads.iter().zip(&read).zip(&traced) {
            let (files, trails): (Vec<_>, Vec<_>) = old_moves
                .iter()
                .map(|(file, trail)| (file, trail.names.as_slice()))
                .unzip();
            let later = heads.iter().zip(&read).zip(&traced);
            for ((newer, is), new_moves) in later.filter(|((newer, _), _)| *newer != older) {
                let known: Vec<KnownPath<'_>> = wanted
                    .iter()
                    .zip(was)
                    .map(|(path, was)| KnownPath {
                        path: &path.resolved,
                        dating: path.dating,
                        past: was.known_past(),
                    })
                    .collect();
                let carried = carry_dates(&repository, older, newer, &known, &trails).unwrap();
                for (((path, was), is), carried) in
                    wanted.iter().zip(was).zip(is).zip(carried.paths)
                {
                    let now = match carried {
                        Carried::AsKnown => was.clone(),
                        Carried::Now(now) => now,
                        Carried::Unknown => {
                            open += 1;
                            if path.dating == Dating::NewestCommit {
                                let path = std::slice::from_ref(&path.resolved);
                                let alone =
                                    date_recently_touched(&repository, newer, path).unwrap();
                                assert_eq!(alone[0], is.date, "{path:?} alone, history {seed}");
                            }
                            continue;
                        }
                    };
                    settled += 1;
                    assert_eq!(now, *is, "{path:?}, history {seed}, {older:?} to {newer:?}");
                }
                for (file, still_holds) in files.iter().zip(carried.trails) {
                    if still_holds {
                        moves_held += 1;
                        let (was, is) = (&old_moves[*file], &new_moves[*file]);
                        assert_eq!(was, is, "{file:?}, history {seed}, {older:?} to {newer:?}");
                    }
                }
            }
        }
    }
    assert!(moves_held > 0, "no move was carried on");
    assert!(settled > 500, "{settled} settled, {open} left to Git");
}

#[test]
fn a_name_kept_in_its_decomposed_letters_is_found_when_asked_alone() {
    let folder = tempfile::tempdir().unwrap();
    git(folder.path(), &["init", "-q"], "");
    git(
        folder.path(),
        &["config", "core.precomposeunicode", "true"],
        "",
    );
    let decomposed = "e\u{301}.md";
    let commit =
        "commit refs/heads/main\ncommitter T <t@example.com> 1700000000 +0000\ndata 1\nx\n";
    let stream = format!("{commit}M 100644 inline {decomposed}\ndata 1\nx\n");
    git(folder.path(), &["fast-import", "--quiet"], &stream);
    let repository = Repository::at(folder.path());
    let head = git(folder.path(), &["rev-parse", "refs/heads/main"], "");
    let head = CommitId::new(head.trim()).unwrap();
    let path = RepoPath::new(decomposed).unwrap();
    let found = date_recently_touched(&repository, &head, &[path]).unwrap();
    assert_eq!(found[0].as_ref().map(|date| &date.commit), Some(&head));
}
