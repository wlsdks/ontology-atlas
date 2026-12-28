#![expect(
    clippy::disallowed_methods,
    reason = "these tests plant a log another start left and read what is on the disk"
)]

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::{ActLog, BegunBy, CUT_PAST_BYTES, Change, KEPT_BYTES, Record};
use crate::door::OfferId;

fn log_holding(folder: &tempfile::TempDir, lines: &str) -> PathBuf {
    let path = folder.path().join("acts.log");
    fs::write(&path, lines).unwrap();
    path
}

fn unended_acts(folder: &Path) -> Vec<String> {
    let log = ActLog::take(folder).unwrap();
    log.unended().iter().map(|line| line.act.clone()).collect()
}

/// More than a start keeps, of changes that ended.
fn ended_changes() -> String {
    let mut lines = String::new();
    for n in 0.. {
        if lines.len() > CUT_PAST_BYTES {
            break;
        }
        for says in [r#""act":"ended","will":{}"#, r#""became":"done""#] {
            lines.push_str(&format!(r#"{{"v":1,"at":1,"id":"old","n":{n},{says}}}"#));
            lines.push('\n');
        }
    }
    lines
}

#[test]
fn a_change_with_its_ending_is_named_no_more() {
    let folder = tempfile::tempdir().unwrap();
    let mut log = ActLog::take(folder.path()).unwrap();
    let offer = OfferId::new();
    for n in 0..2 {
        let record = Record::default().number("n", n);
        let change = Change {
            offer,
            n: usize::try_from(n).unwrap(),
            of: 3,
            by: BegunBy::Person,
        };
        log.will(change, "probe", &record).unwrap();
    }
    let after = Record::default();
    let first = Change {
        offer,
        n: 0,
        of: 1,
        by: BegunBy::Person,
    };
    log.became(first, "done", &after).unwrap();
    drop(log);
    let log = ActLog::take(folder.path()).unwrap();
    let [one] = log.unended() else {
        panic!("{:?}", log.unended());
    };
    assert_eq!((one.act.as_str(), &one.will), ("probe", &json!({ "n": 1 })));
    assert_eq!((&one.id, one.n), (&offer.to_string(), 1));
    assert!(!one.is_of_a_newer_atlas);
}

#[test]
fn what_an_act_found_out_on_the_way_is_told_with_its_line_and_outlives_a_cut() {
    let folder = tempfile::tempdir().unwrap();
    let mut log = ActLog::take(folder.path()).unwrap();
    let change = Change {
        offer: OfferId::new(),
        n: 0,
        of: 1,
        by: BegunBy::Person,
    };
    let will = Record::default().name("branch", "기능/결제");
    log.will(change, "probe", &will).unwrap();
    let found = Record::default().name("stash", "abc");
    log.also(change, &found).unwrap();
    drop(log);

    let path = folder.path().join("acts.log");
    let held = fs::read_to_string(&path).unwrap();
    log_holding(&folder, &(held + &ended_changes()));
    // The first start cuts the log, and the second reads what is left.
    for _ in 0..2 {
        let log = ActLog::take(folder.path()).unwrap();
        let [one] = log.unended() else {
            panic!("{:?}", log.unended());
        };
        assert_eq!(one.will, json!({ "branch": "기능/결제", "stash": "abc" }));
    }
    assert!(fs::metadata(&path).unwrap().len() <= CUT_PAST_BYTES as u64);
}

#[test]
fn a_line_a_person_has_seen_is_named_no_more_and_takes_no_other_with_it() {
    let folder = tempfile::tempdir().unwrap();
    let line = |id: &str, n: u64| {
        format!(r#"{{"v":1,"at":1,"id":"{id}","n":{n},"act":"open","will":{{}}}}"#)
    };
    let path = log_holding(
        &folder,
        &format!("{}\n{}\n{}\n", line("a", 0), line("a", 1), line("b", 0)),
    );
    let named = |log: &ActLog| -> Vec<(String, u64)> {
        log.unended()
            .iter()
            .map(|line| (line.id.clone(), line.n))
            .collect()
    };
    let left = [("a".to_string(), 0), ("b".to_string(), 0)];
    let mut log = ActLog::take(folder.path()).unwrap();
    log.seen("a", 1).unwrap();
    assert_eq!(named(&log), left);
    let held = fs::read_to_string(&path).unwrap();
    log.seen("a", 1).unwrap();
    log.seen("no such change", 0).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        held,
        "a line of nothing was written"
    );
    drop(log);
    assert_eq!(
        named(&ActLog::take(folder.path()).unwrap()),
        left,
        "after the next start"
    );
    assert!(
        held.trim_end()
            .ends_with(r#""id":"a","n":1,"became":"seen"}"#),
        "{held}"
    );
}

#[test]
fn a_cut_keeps_the_newest_lines_and_every_older_one_without_an_ending() {
    let folder = tempfile::tempdir().unwrap();
    let open = r#"{"v":1,"at":1,"id":"open","n":0,"act":"open","will":{"n":7}}"#;
    let path = log_holding(&folder, &format!("{open}\n{}", ended_changes()));
    assert_eq!(unended_acts(folder.path()), ["open"]);
    let cut = fs::read_to_string(&path).unwrap();
    assert!(cut.len() <= KEPT_BYTES + open.len() + 1, "{}", cut.len());
    assert!(cut.len() > KEPT_BYTES - 200, "{}", cut.len());
    assert!(cut.starts_with(open));
    assert_eq!(unended_acts(folder.path()), ["open"], "after the cut");
}

#[test]
fn a_newer_act_log_is_kept_as_it_is() {
    let folder = tempfile::tempdir().unwrap();
    let newer = concat!(
        r#"{"v":2,"at":"2027-01-01T00:00:00Z","id":"a","n":0,"act":"ended","will":{},"by":"agent"}"#,
        "\n",
        r#"{"v":2,"id":"a","n":0,"became":{"done":true}}"#,
        "\n",
        r#"{"v":2,"at":"2027-01-01T00:00:00Z","id":"b","n":0,"act":"open","will":{"more":[1]}}"#,
        "\n",
    );
    let path = log_holding(&folder, &format!("{newer}{}", ended_changes()));
    let log = ActLog::take(folder.path()).unwrap();
    let [one] = log.unended() else {
        panic!("{:?}", log.unended());
    };
    assert_eq!((one.act.as_str(), one.is_of_a_newer_atlas), ("open", true));
    assert!(fs::read_to_string(&path).unwrap().starts_with(newer));
}

#[test]
fn a_torn_line_is_skipped_and_the_lines_around_it_are_read() {
    let folder = tempfile::tempdir().unwrap();
    log_holding(
        &folder,
        "{\"v\":1,\"at\":17\n{\"v\":1,\"at\":1,\"id\":\"b\",\"n\":0,\"act\":\"open\",\"will\":{}}\n{\"v\":1,\"at",
    );
    assert_eq!(unended_acts(folder.path()), ["open"]);
}

#[test]
fn a_record_says_the_last_part_of_a_path_and_each_name_short_and_visible() {
    let record = Record::default()
        .place("folder", Path::new("someone/shop/"))
        .place("folder", Path::new("/"))
        .name("branch", "feat/one\u{1b}[31m\u{202e}\u{200b}")
        .name("long", &"n".repeat(500))
        .number("worktrees", 2)
        .number("worktrees", 3);
    assert_eq!(
        json!(record.says),
        json!({
            "folder": "shop", "folder-2": "", "branch": "feat/one[31m", "long": "n".repeat(120),
            "worktrees": 2, "worktrees-2": 3
        })
    );
}

#[test]
fn a_line_knows_its_repository_again_from_any_worktree_and_holds_no_path_of_it() {
    let folder = tempfile::tempdir().unwrap();
    let shop = folder.path().join("private-shop");
    let own = shop.join(".git/worktrees/fix");
    let (linked, other) = (folder.path().join("fix"), folder.path().join("other"));
    for made in [
        &own,
        &shop.join(".git/objects"),
        &shop.join(".git/refs"),
        &linked,
        &other,
    ] {
        fs::create_dir_all(made).unwrap();
    }
    fs::write(shop.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    fs::write(own.join("commondir"), "../..\n").unwrap();
    fs::write(linked.join(".git"), format!("gitdir: {}\n", own.display())).unwrap();

    let mut log = ActLog::take(folder.path()).unwrap();
    for _ in 0..2 {
        let change = Change {
            offer: OfferId::new(),
            n: 0,
            of: 1,
            by: BegunBy::Person,
        };
        let record = Record::default().in_repository(&shop);
        log.will(change, "probe", &record).unwrap();
    }
    let without = Change {
        offer: OfferId::new(),
        n: 0,
        of: 1,
        by: BegunBy::Person,
    };
    log.will(without, "probe", &Record::default()).unwrap();
    drop(log);

    let log = ActLog::take(folder.path()).unwrap();
    let [one, two, none] = log.unended() else {
        panic!("{:?}", log.unended());
    };
    for line in [one, two] {
        assert_eq!(line.is_in_repository_of(&linked), Some(true));
        assert_eq!(line.is_in_repository_of(&shop.join("src")), Some(true));
        assert_eq!(line.is_in_repository_of(&other), Some(false));
    }
    assert_eq!(none.is_in_repository_of(&shop), None);
    assert_ne!(one.will, two.will);
    let written = fs::read_to_string(folder.path().join("acts.log")).unwrap();
    assert!(!written.contains("private-shop"), "{written}");
}
