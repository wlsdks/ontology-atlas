//! Korean names, written with whole syllables or with their letters apart. A Mac disk takes both for
//! one file and keeps the spelling it was given; Git records what `core.precomposeUnicode` says, and
//! a repository made without the setting can be opened with it.

use super::finish::{finish, with_a_name};
use super::*;

struct Names {
    conflict: &'static str,
    brought: &'static str,
    /// A file on our side and a folder on theirs.
    place: &'static str,
    in_place: &'static str,
    /// Deleted by the other side, whose rules ignore it.
    deleted: &'static str,
}

/// In English: map.txt, sea.txt, record, sky.log and river.log.
const WHOLE: Names = Names {
    conflict: "\u{c9c0}\u{b3c4}.txt",
    brought: "\u{bc14}\u{b2e4}.txt",
    place: "\u{ae30}\u{b85d}",
    in_place: "\u{ae30}\u{b85d}/\u{d558}\u{b298}.log",
    deleted: "\u{ac15}.log",
};
const APART: Names = Names {
    conflict: "\u{110c}\u{1175}\u{1103}\u{1169}.txt",
    brought: "\u{1107}\u{1161}\u{1103}\u{1161}.txt",
    place: "\u{1100}\u{1175}\u{1105}\u{1169}\u{11a8}",
    in_place: "\u{1100}\u{1175}\u{1105}\u{1169}\u{11a8}/\u{1112}\u{1161}\u{1102}\u{1173}\u{11af}.log",
    deleted: "\u{1100}\u{1161}\u{11bc}.log",
};

/// One mark is left, so the file is still open.
const BY_HAND: &str = "one\nby hand\n>>>>>>> side\nthree\n";

struct Case {
    planted: Planted,
    /// As the files were made.
    made: &'static Names,
    /// As Git has them in the index.
    known: &'static Names,
    /// As another program writes them later.
    later: &'static Names,
    label: String,
}

impl Case {
    fn write(&self, name: &str, text: &str) {
        self.planted.write(name, text);
    }

    /// Saved as many programs do: a new file takes the place of the old one, with their spelling.
    fn save(&self, of: fn(&Names) -> &'static str, text: &str) {
        let _ = fs::remove_file(self.planted.work.join(of(self.made)));
        self.write(of(self.later), text);
    }

    fn text(&self, name: &str) -> Option<String> {
        text(&self.planted, name)
    }

    /// Every file is the last commit's, in the index and on disk.
    #[track_caller]
    fn assert_as_committed(&self) {
        let (planted, label) = (&self.planted, &self.label);
        assert!(!planted.work.join(".git/MERGE_HEAD").exists(), "{label}");
        assert_eq!(
            planted.git(&["diff", "--cached", "--name-only"]),
            "",
            "{label}"
        );
        assert_eq!(planted.git(&["diff", "--name-only"]), "", "{label}");
        let texts = [
            (self.known.conflict, "one\nours\nthree\n"),
            (self.known.brought, "old\n"),
            (self.known.place, "a file\n"),
            (self.known.deleted, "old\n"),
        ];
        for (name, text) in texts {
            assert_eq!(self.text(name).as_deref(), Some(text), "{label}");
        }
        assert_eq!(fs::read_dir(&planted.work).unwrap().count(), 6, "{label}");
    }
}

/// A merge stopped with each spelling and the setting on and off, and with the setting turned on after
/// the commits, as a clone on a Mac does. Whatever is saved later has the other spelling.
fn each(test: fn(&Case)) {
    for (spelling, was_on, is_on) in [
        ("whole", true, true),
        ("whole", false, false),
        ("apart", true, true),
        ("apart", false, false),
        ("apart", false, true),
    ] {
        let (made, later) = if spelling == "whole" {
            (&WHOLE, &APART)
        } else {
            (&APART, &WHOLE)
        };
        let planted = stop(made, was_on);
        planted.git(&["config", "core.precomposeUnicode", &is_on.to_string()]);
        let case = Case {
            planted,
            made,
            known: if was_on { &WHOLE } else { made },
            later,
            label: format!("{spelling}; the setting {was_on}, then {is_on}"),
        };
        let has = case.planted.git(&["ls-files", "-z"]);
        assert!(has.split('\0').any(|name| name == case.known.conflict));
        test(&case);
    }
}

fn stop(names: &Names, is_on: bool) -> Planted {
    let planted = Planted::unborn("korean");
    let on = if is_on { "true" } else { "false" };
    planted.git(&["config", "core.precomposeUnicode", on]);
    planted.write("readme.txt", "read me\n");
    planted.write(names.conflict, COMMON);
    planted.write(names.brought, "old\n");
    planted.write(names.place, "a file\n");
    planted.write(names.deleted, "old\n");
    planted.commit_all("common");
    planted.git(&["switch", "-qc", "side"]);
    planted.write(names.conflict, THEIRS);
    planted.write(names.brought, "new\n");
    planted.remove(names.place);
    planted.write(&format!("{}/inside.txt", names.place), "inside\n");
    planted.remove(names.deleted);
    planted.write(".gitignore", "*.log\n");
    planted.commit_all("theirs");
    planted.git(&["switch", "-q", "main"]);
    planted.write(names.conflict, OURS);
    planted.commit_all("ours");
    assert!(!planted.tries(&["merge", "side"]), "the merge stops");
    planted
}

#[test]
fn a_conflict_is_named_shown_settled_put_back_and_finished() {
    each(|case| {
        let Case {
            planted,
            known,
            label,
            ..
        } = case;
        assert_eq!(listed(planted), [known.conflict], "{label}");
        let lines = git_conflict_lines(planted.vault(), known.conflict.to_string());
        assert!(
            json!(lines.unwrap()).to_string().contains("theirs"),
            "{label}"
        );
        case.save(|names| names.conflict, BY_HAND);
        assert_eq!(listed(planted), [known.conflict], "{label}");
        let answer = choose(planted, known.conflict, Choice::Theirs);
        assert_eq!(answer["state"], "settled", "{label}");
        assert_eq!(
            case.text(known.conflict).unwrap().as_bytes(),
            THEIRS,
            "{label}"
        );
        assert_eq!(settled(planted, known.conflict), "theirs", "{label}");
        assert_eq!(
            put_back(planted, &answer),
            json!({"state": "back", "unstaged": false}),
            "{label}"
        );
        assert_eq!(
            case.text(known.conflict).as_deref(),
            Some(BY_HAND),
            "{label}"
        );
        assert_eq!(settled(planted, known.conflict), Value::Null, "{label}");
        choose(planted, known.conflict, Choice::Theirs);
        with_a_name(planted);
        let answer = finish(planted);
        assert!(
            !planted.work.join(".git/MERGE_HEAD").exists(),
            "{label}: {answer}"
        );
        let committed = planted.git(&["ls-tree", "-r", "-z", "--name-only", "HEAD"]);
        assert!(
            committed.split('\0').any(|name| name == known.conflict),
            "{label}"
        );
        assert_eq!(
            planted.git(&["diff", "--name-only", "side", "HEAD"]),
            "",
            "{label}"
        );
    });
}

#[test]
fn an_edit_and_an_ignored_file_are_named_held_and_put_back() {
    each(|case| {
        let Case {
            planted,
            known,
            label,
            ..
        } = case;
        case.save(|names| names.brought, "edited\n");
        case.write(case.later.deleted, "mine\n");
        let question = asked(planted);
        assert_eq!(question["state"], "asks", "{label}: {question}");
        assert_eq!(question["conflicted"], json!([known.conflict]), "{label}");
        let mut kept = [known.brought, known.deleted];
        kept.sort_unstable();
        assert_eq!(question["kept"], json!(kept), "{label}");
        let answer = aborted(planted, &question);
        assert_eq!(answer["state"], "aborted", "{label}: {answer}");
        case.assert_as_committed();
        assert_eq!(
            put_back(planted, &answer),
            json!({"state": "back", "unstaged": false}),
            "{label}"
        );
        assert_eq!(
            case.text(known.brought).as_deref(),
            Some("edited\n"),
            "{label}"
        );
        assert_eq!(
            case.text(known.deleted).as_deref(),
            Some("mine\n"),
            "{label}"
        );
    });
}

#[test]
fn an_ignored_file_in_the_way_is_named_and_stands() {
    each(|case| {
        let Case { planted, label, .. } = case;
        case.write(case.later.in_place, "ignored\n");
        let before = Whole::of(planted);
        let question = asked(planted);
        assert_eq!(question["state"], "waits", "{label}: {question}");
        let paths = question["paths"].as_array().unwrap();
        assert_eq!(paths.len(), 1, "{label}: {question}");
        let named = paths[0].as_str().unwrap();
        assert_eq!(case.text(named).as_deref(), Some("ignored\n"), "{label}");
        assert_eq!(Whole::of(planted), before, "{label}");
        planted.remove(named);
        let answer = aborted(planted, &asked(planted));
        assert_eq!(answer["state"], "aborted", "{label}: {answer}");
        case.assert_as_committed();
    });
}

/// Staged by the person, in the merge or beside it.
#[test]
fn a_staged_edit_is_held_or_stands() {
    each(|case| {
        let Case {
            planted,
            known,
            label,
            ..
        } = case;
        case.save(|names| names.brought, "edited\n");
        planted.git(&["add", "-u"]);
        let question = asked(planted);
        let paths = |of: &str| question[of].to_string();
        assert!(paths("kept").contains(known.brought), "{label}: {question}");
        let answer = aborted(planted, &question);
        assert_eq!(answer["state"], "aborted", "{label}: {answer}");
        case.assert_as_committed();
        assert_eq!(
            put_back(planted, &answer),
            json!({"state": "back", "unstaged": false}),
            "{label}"
        );
        assert_eq!(
            case.text(known.brought).as_deref(),
            Some("edited\n"),
            "{label}"
        );
    });
}
