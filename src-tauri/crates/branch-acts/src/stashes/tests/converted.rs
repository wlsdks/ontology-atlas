//! Git may keep another text of a file than the file has. A stash is made of it only where the person
//! gets the same bytes back.

#[cfg(unix)]
use std::process::Command;

use super::*;
use crate::switching::{ChangesGo, Goal};
use crate::test_support::stashed_on_the_way;

const FEATURE: &str = "기능/결제";
const TEXT: &str = "새 글 a.txt";

fn converted(files: &[&str]) -> BranchRefusal {
    BranchRefusal::Converted {
        files: names(files),
    }
}

/// Puts everything aside and brings it back, to the byte.
fn comes_back(repo: &Planted) {
    let before = repo.everything();
    let stash = repo.stash();
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(repo.everything(), before);
}

#[test]
fn line_ends_that_would_not_come_back_are_refused_with_the_files() {
    let repo = Planted::new(
        "ends-auto",
        &[(".gitattributes", "* text=auto\n"), (TEXT, "a\n")],
    );
    // Git for Windows writes CRLF for them of itself.
    repo.git(&["config", "core.autocrlf", "false"]);
    repo.git(&["config", "core.eol", "lf"]);
    repo.branch_with(FEATURE, &[("b.md", "b\n")]);
    repo.write(TEXT, "a\r\nmine\r\n");
    repo.write("새 것.txt", "one\r\n");
    repo.write("plain.txt", "one\n");
    let files = [TEXT, "새 것.txt"];
    assert_eq!(repo.no_stash(), converted(&files));
    let way = repo.no_way(Goal::Branch(FEATURE.into()), ChangesGo::Stash);
    assert_eq!(way, converted(&files));
}

#[test]
fn line_ends_that_come_back_are_no_reason_to_refuse() {
    // As a checkout on Windows writes them, for one kind of file or for all.
    for rule in ["*.txt text eol=crlf\n", "*.txt -text\n", ""] {
        let repo = Planted::new("ends-crlf", &[(".gitattributes", rule), ("a.md", "a\n")]);
        if rule.is_empty() {
            repo.git(&["config", "core.autocrlf", "true"]);
        }
        repo.commit(&[(TEXT, "a\r\n")]);
        repo.write(TEXT, "a\r\nmine\r\n");
        repo.write("새 것.txt", "one\r\ntwo\r\n");
        comes_back(&repo);
    }
}

/// Git would write CRLF for them, by the person's own setting, and keeps the text as it is.
#[test]
fn a_text_that_git_keeps_to_the_byte_is_never_refused() {
    let repo = Planted::new("ends-kept", &[(TEXT, "a\n")]);
    repo.git(&["config", "core.autocrlf", "true"]);
    repo.write(TEXT, "a\nmine\n");
    repo.write("새 것.txt", "one\n");
    let stash = repo.stash();
    let kept =
        |name: &str| run_in(&repo.work, &["cat-file", "blob", &format!("{stash}{name}")]).stdout;
    assert_eq!(kept(&format!(":{TEXT}")), b"a\nmine\n");
    assert_eq!(kept("^3:새 것.txt"), b"one\n");
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert_eq!(repo.give_back(&stash), returned());
    // As a checkout of it would write the text.
    assert_eq!(repo.text(TEXT), "a\r\nmine\r\n");
}

#[test]
fn a_text_that_ident_would_change_is_refused() {
    let repo = Planted::new(
        "ident",
        &[(".gitattributes", "*.c ident\n"), ("a.c", "a\n")],
    );
    repo.write("a.c", "a $Id: my own text $\n");
    assert_eq!(repo.no_stash(), converted(&["a.c"]));
    repo.write("a.c", "a $Id$ b\n");
    repo.stash();
}

/// The rule itself is put aside too, and would not be there yet as the texts come back.
#[test]
fn a_rule_that_goes_along_vouches_for_no_text() {
    let repo = Planted::new("rule-goes", &[(TEXT, "a\n")]);
    repo.write(".gitattributes", "*.txt text eol=crlf\n");
    repo.write(TEXT, "a\r\nmine\r\n");
    assert_eq!(repo.no_stash(), converted(&[TEXT]));
    repo.write(TEXT, "a\nmine\n");
    let stash = repo.stash();
    assert_eq!(repo.git(&["show", &format!("{stash}:{TEXT}")]), "a\nmine");
    let as_told = StashReturned::Returned {
        kept: None,
        rewritten: None,
    };
    assert_eq!(repo.give_back(&stash), Became::Done(as_told));

    // A changed one: the committed files take their places by the committed rule.
    let repo = Planted::new(
        "rule-changes",
        &[(".gitattributes", "*.md text\n"), (TEXT, "a\n")],
    );
    repo.write(".gitattributes", "*.txt text eol=crlf\n");
    repo.write(TEXT, "mine\n");
    let stash = repo.stash();
    assert_eq!(repo.text(TEXT), "a\n");
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
    assert_eq!(repo.give_back(&stash), returned());
}

#[cfg(unix)]
const WORK: &str = "ATLAS_FILTERED_WORK";

/// A filter the person set up for all repositories runs, and what it takes out is not lost by it.
#[cfg(unix)]
#[test]
fn the_persons_own_filter_runs_and_a_text_it_shortens_is_refused() {
    let repo = Planted::new("own-filter", &[("a.nb", "cell\n"), ("b.up", "one\n")]);
    repo.commit(&[(".gitattributes", "*.nb filter=strip\n*.up filter=marked\n")]);
    let own = repo.dir.join("own settings");
    let settings = "[user]\n\tuseConfigOnly = true\n\
        [filter \"strip\"]\n\tclean = sed /output/d\n\tsmudge = cat\n\trequired = true\n\
        [filter \"marked\"]\n\tclean = sed s/^stored://\n\tsmudge = sed s/^/stored:/\n";
    fs::write(&own, settings).unwrap();
    let test = "stashes::tests::converted::with_a_filter_of_the_persons_own";
    let atlas = Command::new(std::env::current_exe().unwrap())
        .args([test, "--ignored", "--exact", "--nocapture"])
        .env("ATLAS_TEST_GIT_SETTINGS", &own)
        .env(WORK, &repo.work)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&atlas.stderr);
    assert!(atlas.status.success(), "{said}");
}

#[cfg(unix)]
#[test]
#[ignore = "another test starts it, with settings of its own"]
fn with_a_filter_of_the_persons_own() {
    let repo = Planted::at(std::env::var(WORK).unwrap().into());
    repo.git(&["checkout", "-q", "--", "."]);
    repo.write("a.nb", "cell\nedited\noutput 42 hours\n");
    repo.write("새 것.nb", "new\noutput of a night\n");
    assert_eq!(repo.no_stash(), converted(&["a.nb", "새 것.nb"]));
    let way = repo.no_way(
        Goal::NewAt {
            name: "x".into(),
            commit: repo.git(&["rev-parse", "HEAD~1"]),
        },
        ChangesGo::Stash,
    );
    assert_eq!(way, converted(&["a.nb", "새 것.nb"]));

    // What it gives back as it was goes, and comes back.
    repo.write("a.nb", "cell\nedited\n");
    fs::remove_file(repo.work.join("새 것.nb")).unwrap();
    repo.write("b.up", "stored:one\nstored:mine\n");
    repo.write("새 것.up", "stored:new\n");
    let before = repo.everything();
    let stash = repo.stash();
    assert_eq!(repo.git(&["show", &format!("{stash}:b.up")]), "one\nmine");
    assert_eq!(repo.text("b.up"), "stored:one\n");
    assert_eq!(repo.give_back(&stash), returned());
    assert_eq!(repo.everything(), before);
}

/// Git writes a text by the rules it finds, and this branch has none for it.
#[test]
fn a_text_that_another_branch_writes_with_other_line_ends_is_named_as_it_comes_back() {
    let rule = "*.txt text eol=crlf\n";
    let repo = Planted::new("ends-elsewhere", &[(".gitattributes", rule)]);
    repo.branch_with(FEATURE, &[(".gitattributes", "# none\n")]);
    repo.write(TEXT, "one\r\n");
    repo.write("plain.md", "one\n");
    let stash = stashed_on_the_way(repo.switch(FEATURE, ChangesGo::Stash));
    let went = repo.give_back(&stash);
    let as_told = StashReturned::Returned {
        kept: None,
        rewritten: Some(names(&[TEXT])),
    };
    assert_eq!(went, Became::Done(as_told));
    assert_eq!(repo.text(TEXT), "one\n");
}

/// Whichever setting or rule it comes from: Git is asked for the text itself.
#[test]
fn every_way_to_other_line_ends_is_named() {
    let ends = "core.eol";
    let auto = "core.autocrlf";
    for (here, there, setting, value, is_rewritten) in [
        ("# none", "*.txt text", ends, "crlf", true),
        ("# none", "*.txt text=auto", ends, "crlf", true),
        ("*.txt -text", "# none", auto, "yes", true),
        ("*.txt -text", "# none", auto, "1", true),
        ("*.txt -crlf", "# none", auto, "true", true),
        ("*.txt binary", "*.txt eol=crlf", ends, "lf", true),
        // The rule says it another way, and the text is the same.
        ("*.txt -text", "# none", ends, "crlf", false),
        ("*.txt text", "*.txt eol=lf", ends, "lf", false),
    ] {
        let repo = Planted::new("ends-ways", &[(".gitattributes", here), (TEXT, "a\n")]);
        repo.branch_with(FEATURE, &[(".gitattributes", there)]);
        repo.git(&["config", setting, value]);
        repo.write("새 것.txt", "one\ntwo\n");
        let stash = stashed_on_the_way(repo.switch(FEATURE, ChangesGo::Stash));
        let went = repo.give_back(&stash);
        let is_other = repo.text("새 것.txt") != "one\ntwo\n";
        let say = format!("{here} to {there}, {setting}={value}: {went:?}");
        assert_eq!(is_other, is_rewritten, "{say}");
        let told = if is_other {
            vec!["새 것.txt"]
        } else {
            Vec::new()
        };
        let as_told = StashReturned::Returned {
            kept: None,
            rewritten: Some(names(&told)),
        };
        assert_eq!(went, Became::Done(as_told), "{say}");
    }
}
