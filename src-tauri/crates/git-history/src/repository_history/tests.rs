use std::fmt::Write;
use std::fs;
use std::ops::Deref;
use std::path::Path;

use serde_json::{Value, json};

use super::opened::git_repository_commit;
use super::{GitPastCommit, GitRepositoryHistory, git_repository_history, merged_commits};
use crate::operations::{ChangedFileCounts, MergedCommits};
use crate::reads::Reads;
use atlas_contract::{Budget, Count, Fetch, Fetches};
use granted_vault::GrantedVault;
use shown_changes::test_support::of_a_person::{self, assert_recorded, call};

const MINA: [&str; 4] = ["-c", "user.name=Mina", "-c", "user.email=mina@x.example"];
const JUN: [&str; 4] = ["-c", "user.name=Jun", "-c", "user.email=jun@work.example"];

/// The planted repository of a person, with what these tests ask of its history.
struct Planted(of_a_person::Planted);

impl Deref for Planted {
    type Target = of_a_person::Planted;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Planted {
    fn new(label: &str) -> Self {
        Self(of_a_person::Planted::new(label))
    }

    fn vault(&self) -> String {
        self.work.to_string_lossy().into_owned()
    }

    fn page(&self, from: Option<&str>, skip: u32, query: Option<&str>) -> GitRepositoryHistory {
        let (from, query) = (from.map(str::to_string), query.map(str::to_string));
        let answer = git_repository_history(self.vault(), from, skip, query);
        answer.unwrap().expect("a repository")
    }

    fn merged(&self, merge: &str, skip: u32) -> (Vec<GitPastCommit>, bool) {
        let vault = GrantedVault::named_or_code(&self.vault()).unwrap();
        let answer = merged_commits(&vault, merge, skip, std::time::Duration::from_secs(30));
        answer.unwrap().expect("a repository")
    }

    /// What the page is answered with when it asks `Asked` of this folder.
    fn asked<Asked: Fetch>(&self, mut input: Value) -> Value
    where
        Reads: Fetches<Asked>,
    {
        input["vaultPath"] = json!(self.vault());
        let input = serde_json::from_value(input).unwrap();
        let Ok(answer) = Fetches::<Asked>::fetch(&Reads, input, &Budget::of(Asked::DEADLINE))
        else {
            panic!("{} is not answered", Asked::NAME)
        };
        serde_json::to_value(answer).unwrap()
    }

    fn merge_by(&self, person: [&str; 4], branch: &str, message: &str) -> String {
        let merge = ["merge", "-q", "--no-ff", "-m", message, branch];
        self.git(&[&person[..], &merge].concat());
        self.git(&["rev-parse", "HEAD"])
    }

    fn found(&self, query: &str) -> Vec<String> {
        subjects(&self.page(None, 0, Some(query)))
    }

    fn write(&self, path: &str, text: impl AsRef<[u8]>) {
        let file = self.work.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn commit_by(&self, person: [&str; 4], message: &str) -> String {
        self.git(&["add", "-f", "--all"]);
        let commit = ["commit", "-q", "--allow-empty", "-m", message];
        self.git(&[&person[..], &commit].concat());
        self.git(&["rev-parse", "HEAD"])
    }

    fn opened(&self, commit: &str) -> Value {
        let answer = git_repository_commit(self.vault(), commit.to_string()).unwrap();
        serde_json::to_value(answer).unwrap()
    }

    /// `count` commits, `change 1` the first, a minute apart, from the next day on; after those that `main` has.
    fn grow(&self, count: usize) {
        let mut git = self.command(&self.work);
        let has_commits = git.args(["rev-parse", "-q", "--verify", "main"]);
        let has_commits = has_commits.output().unwrap().status.success();
        let mut stream = String::new();
        for number in 1..=count {
            let time = 1_797_811_200 + number * 60;
            let subject = format!("change {number}");
            let length = subject.len();
            writeln!(
                stream,
                "commit refs/heads/main\ncommitter Mina <mina@x.example> {time} +0900\ndata {length}\n{subject}"
            )
            .unwrap();
            if has_commits && number == 1 {
                stream.push_str("from refs/heads/main^0\n");
            }
            stream.push('\n');
        }
        self.feed(&["fast-import", "--quiet"], &stream);
    }
}

fn subjects(page: &GitRepositoryHistory) -> Vec<String> {
    subjects_of(&page.commits)
}

fn subjects_of(commits: &[GitPastCommit]) -> Vec<String> {
    let subjects = commits.iter().map(|commit| commit.subject.clone());
    subjects.collect()
}

fn numbered(from: usize, to: usize) -> Vec<String> {
    (to..=from)
        .rev()
        .map(|number| format!("change {number}"))
        .collect()
}

/// `path`, how it changed, its lines and whether it is withheld, for each file.
fn rows(opened: &Value) -> Vec<String> {
    let rows = opened["paths"].as_array().unwrap().iter().map(|row| {
        let old = row["oldPath"].as_str().map(|old| format!("{old} > "));
        format!(
            "{}{} {} {} {}{}",
            old.unwrap_or_default(),
            row["path"].as_str().unwrap(),
            row["change"].as_str().unwrap(),
            row["added"],
            row["removed"],
            if row["secret"] == true { " secret" } else { "" }
        )
    });
    rows.collect()
}

#[test]
fn pages_stay_whole_when_a_commit_is_made_between_them() {
    let planted = Planted::new("history-pages");
    planted.grow(401);
    let first = planted.page(None, 0, None);
    assert_eq!(subjects(&first), numbered(401, 202));
    assert!(first.more);

    planted.commit_by(MINA, "made meanwhile");
    let second = planted.page(Some(&first.from), 200, None);
    assert_eq!(subjects(&second), numbered(201, 2));
    assert!(second.more);
    let last = planted.page(Some(&second.from), 400, None);
    assert_eq!(subjects(&last), numbered(1, 1));
    assert!(!last.more);
    assert_eq!(subjects(&planted.page(None, 0, None))[0], "made meanwhile");
}

#[test]
fn a_full_last_page_says_that_there_is_no_more() {
    let planted = Planted::new("history-full-page");
    planted.grow(200);
    for query in [None, Some("change")] {
        let page = planted.page(None, 0, query);
        assert_eq!((page.commits.len(), page.more), (200, false));
    }
}

#[test]
fn a_search_reads_the_whole_history_and_pages_what_it_found() {
    let planted = Planted::new("history-search-pages");
    planted.grow(401);
    assert_eq!(planted.found("change 401"), numbered(401, 401));
    let first = planted.page(None, 0, Some("CHANGE"));
    assert_eq!(subjects(&first), numbered(401, 202));
    assert!(first.more);
    let last = planted.page(Some(&first.from), 400, Some("CHANGE"));
    assert_eq!(subjects(&last), numbered(1, 1));
    assert!(!last.more);
}

#[test]
fn a_search_finds_by_subject_body_author_and_hash() {
    let planted = Planted::new("history-search");
    planted.write("needle.txt", "never found by its name");
    let first = planted.commit_by(
        MINA,
        "Start the shop\n\nTwo customers bought the last\nitem.",
    );
    planted.commit_by(JUN, "주문 취소 문서를 더한다");
    planted.commit_by(MINA, "Hold 100% of it [now] (a.b)");
    let found = |query: &str| planted.found(query);

    assert_eq!(found("start THE"), ["Start the shop"]);
    assert_eq!(found("customers bought"), ["Start the shop"]);
    assert_eq!(
        found("  the last item "),
        ["Start the shop"],
        "over a line break"
    );
    assert_eq!(found("jun"), ["주문 취소 문서를 더한다"]);
    assert_eq!(found("jun@work"), ["주문 취소 문서를 더한다"]);
    let decomposed = "\u{110e}\u{1171}\u{1109}\u{1169}";
    assert_eq!(found(decomposed), ["주문 취소 문서를 더한다"]);
    assert_eq!(found(&first[..7]), ["Start the shop"]);
    assert_eq!(found(&first.to_uppercase()), ["Start the shop"]);
    // As typed: no pattern, no option.
    assert_eq!(
        found("100% of it [now] (a.b)"),
        ["Hold 100% of it [now] (a.b)"]
    );
    assert_eq!(found("a.*b"), [""; 0]);
    assert_eq!(found("--all"), [""; 0]);
    // File names are not searched, nor three letters that start a hash.
    assert_eq!(found("needle"), [""; 0]);
    assert_eq!(found(&first[..3]), [""; 0]);
    assert_eq!(found("   ").len(), 3, "nothing typed is no search");
}

#[test]
fn a_history_before_the_first_commit_is_empty_and_outside_a_repository_none() {
    let planted = Planted::new("history-none");
    let page = planted.page(None, 0, None);
    assert_eq!(
        (page.from.as_str(), page.commits.len(), page.more),
        ("", 0, false)
    );
    let page = planted.page(Some(""), 0, Some("x"));
    assert_eq!((page.from.as_str(), page.commits.len()), ("", 0));

    let outside = test_folder::TestFolder::new("history-outside");
    let vault = outside.to_string_lossy().into_owned();
    let answer = git_repository_history(vault.clone(), None, 0, None);
    assert!(answer.unwrap().is_none());
    let commit = git_repository_commit(vault, "0".repeat(40));
    assert!(commit.unwrap().is_none());
}

#[test]
fn a_name_that_is_no_commit_is_refused() {
    let planted = Planted::new("history-refused");
    planted.write("a.txt", "a\n");
    planted.commit_by(MINA, "first");
    let blob = planted.git(&["rev-parse", "HEAD:a.txt"]);
    let absent = "0".repeat(40);
    for name in ["--output=planted", "HEAD", "main", "abc", &absent, &blob] {
        let page = git_repository_history(planted.vault(), Some(name.to_string()), 0, None);
        assert!(page.is_err() || name == blob, "{name}");
        assert!(
            git_repository_commit(planted.vault(), name.to_string()).is_err(),
            "{name}"
        );
    }
    assert!(!planted.work.join("planted").exists());
}

#[test]
fn an_opened_commit_lists_each_file_against_its_first_parent() {
    let planted = Planted::new("history-opened");
    let ten = "1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n";
    planted.write("old name.txt", ten);
    planted.write("gone.txt", "x\ny\n");
    planted.write(".github/workflows/check.yml", "on: push\n");
    let first = planted.commit_by(MINA, "first");
    assert_eq!(
        rows(&planted.opened(&first)),
        [
            ".github/workflows/check.yml added 1 0",
            "gone.txt added 2 0",
            "old name.txt added 10 0"
        ]
    );

    planted.git(&["mv", "--", "old name.txt", "-rf"]);
    planted.write("-rf", format!("{ten}11\n"));
    fs::remove_file(planted.work.join("gone.txt")).unwrap();
    planted.write(".github/workflows/check.yml", "on: push\nname: x\n");
    planted.write("그림/새 그림.png", b"\x89PNG\0\0\0");
    let second = planted.commit_by(MINA, "second");
    let mut listed = rows(&planted.opened(&second));
    listed.sort();
    assert_eq!(
        listed,
        [
            ".github/workflows/check.yml modified 1 0",
            "gone.txt deleted 0 2",
            "old name.txt > -rf renamed 1 0",
            "그림/새 그림.png added null null"
        ]
    );

    planted.git(&["switch", "-q", "-c", "side", &first]);
    planted.write("side.txt", "side\n");
    planted.commit_by(JUN, "side work");
    planted.git(&["switch", "-q", "main"]);
    let merge = ["merge", "-q", "--no-ff", "-m", "Merge side", "side"];
    planted.git(&[&MINA[..], &merge].concat());
    let page = planted.page(None, 0, None);
    assert!(page.commits[0].merge && !page.commits[1].merge);
    let opened = planted.opened(&page.commits[0].hash);
    assert_eq!(opened["merge"], true);
    assert_eq!(rows(&opened), ["side.txt added 1 0"]);
}

#[test]
fn the_history_lists_what_came_onto_the_branch_and_a_merge_what_it_brought() {
    let planted = Planted::new("history-landed");
    planted.commit_by(MINA, "first");
    planted.git(&["switch", "-q", "-c", "part"]);
    planted.commit_by(JUN, "part one");
    planted.git(&["switch", "-q", "-c", "whole"]);
    planted.commit_by(JUN, "whole one");
    planted.git(&["switch", "-q", "part"]);
    planted.commit_by(JUN, "part two");
    planted.git(&["switch", "-q", "main"]);
    planted.commit_by(MINA, "on main");
    planted.git(&["switch", "-q", "whole"]);
    planted.merge_by(JUN, "part", "Merge part");
    planted.merge_by(JUN, "main", "Merge main");
    planted.git(&["switch", "-q", "main"]);
    let landed = planted.merge_by(
        MINA,
        "whole",
        "Merge pull request #7 from jun/whole\n\nSell the whole shop\n\nMore words.",
    );
    planted.git(&["tag", "v1.0.0"]);
    let signed = ["tag", "-a", "-m", "signed off", "ready,set"];
    planted.git(&[&MINA[..], &signed].concat());
    planted.commit_by(MINA, "last");

    let page = planted.page(None, 0, None);
    assert_eq!(
        subjects(&page),
        [
            "last",
            "Merge pull request #7 from jun/whole",
            "on main",
            "first"
        ]
    );
    let brought: Vec<_> = page.commits.iter().map(|commit| commit.brought).collect();
    assert_eq!(brought, [None, Some(Count::of(3)), None, None]);
    let merge = &page.commits[1];
    assert_eq!(
        merge.pull_request_title.as_deref(),
        Some("Sell the whole shop")
    );
    let mut tags = merge.tags.clone();
    tags.sort();
    assert_eq!(tags, ["ready,set", "v1.0.0"]);

    let mut merged: Vec<String> = subjects_of(&planted.merged(&landed, 0).0);
    merged.sort();
    assert_eq!(merged, ["part one", "part two", "whole one"]);
    assert_eq!(planted.merged(&landed, 2).0.len(), 1);
    assert!(!planted.merged(&landed, 0).1);
    let found = planted.page(None, 0, Some("part one")).commits;
    assert_eq!(subjects_of(&found), ["part one"]);
    let by = found[0].brought_by.as_ref().unwrap();
    assert_eq!((&by.hash, by.brought), (&landed, Count::of(3)));
    assert_eq!(by.subject, "Merge pull request #7 from jun/whole");
    let found = planted.page(None, 0, Some("sell the whole")).commits;
    assert_eq!((found.len(), found[0].brought), (1, Some(Count::of(3))));
    assert_eq!(found[0].brought_by, None);
    let found = planted.page(None, 0, Some("on main")).commits;
    assert_eq!((&found[0].brought_by, found[0].brought), (&None, None));
}

#[test]
fn a_merge_says_what_its_one_commit_said_and_no_subject_twice() {
    let planted = Planted::new("history-said-once");
    let first = planted.commit_by(MINA, "first");
    let bring = |branch: &str, commits: &[&str], message: &str| {
        planted.git(&["switch", "-q", "-c", branch, &first]);
        for commit in commits {
            planted.commit_by(JUN, commit);
        }
        planted.git(&["switch", "-q", "main"]);
        let merge = planted.merge_by(MINA, branch, message);
        planted.opened(&merge)["body"].clone()
    };
    let one = ["fix: hold the stock\n\nTwo customers bought one item."];
    let two = ["one\n\nFirst reason.", "two\n\nSecond reason."];
    let repeated = "fix: hold the stock (#7)\n\nfix: hold the stock";
    assert_eq!(bring("a", &one, repeated), "Two customers bought one item.");
    assert_eq!(bring("b", &two, repeated), "");
    let github = "Merge pull request #9 from jun/d\n\nfix: hold the stock";
    assert_eq!(bring("d", &one, github), "Two customers bought one item.");
    let said_twice = ["it\n\nit\n\nWhy it matters."];
    assert_eq!(bring("e", &said_twice, repeated), "Why it matters.");
    let own = "fix: hold the stock (#8)\n\nfix: hold the stock\n\nIts own words.";
    assert_eq!(bring("c", &one, own), "Its own words.");
    let plain = planted.commit_by(MINA, "say it\n\nsay it again");
    assert_eq!(planted.opened(&plain)["body"], "say it again");
}

#[test]
fn the_files_of_a_page_are_counted_as_an_opened_commit_lists_them() {
    let planted = Planted::new("history-file-counts");
    planted.write("old.txt", "1\n2\n3\n4\n5\n");
    planted.write("그림/한 장.txt", "x\n");
    let first = planted.commit_by(MINA, "first");
    planted.git(&["switch", "-q", "-c", "side"]);
    planted.git(&["mv", "old.txt", "new.txt"]);
    planted.write("side.txt", "side\n");
    planted.commit_by(JUN, "side");
    planted.git(&["switch", "-q", "main"]);
    let merge = planted.merge_by(MINA, "side", "Merge side");
    let empty = planted.commit_by(MINA, "empty");
    let asked = vec![empty.clone(), merge.clone(), first.clone()];
    let read = planted.asked::<ChangedFileCounts>(json!({ "commits": asked }));
    for commit in &asked {
        let opened = rows(&planted.opened(commit)).len();
        assert_eq!(read["files"][commit], json!(opened), "{commit}");
    }
    let counts = [&empty, &merge, &first].map(|commit| read["files"][commit].clone());
    assert_eq!(counts, [0, 2, 2].map(|count| json!(count)));
    let none = planted.asked::<ChangedFileCounts>(json!({ "commits": [] }));
    assert_eq!(none, json!({ "kind": "read", "files": {} }));
}

#[test]
fn a_merge_that_says_only_who_helped_keeps_their_names() {
    let planted = Planted::new("history-co-authors");
    planted.commit_by(MINA, "first");
    planted.git(&["switch", "-q", "-c", "side"]);
    planted.commit_by(JUN, "one\n\nWhy.\n\nCo-authored-by: Ara <ara@x.example>");
    planted.git(&["switch", "-q", "main"]);
    let message = "Merge side\n\nCo-authored-by: Bo <bo@x.example>";
    let opened = planted.opened(&planted.merge_by(MINA, "side", message));
    assert_eq!(opened["body"], "Why.");
    assert_eq!(opened["coAuthors"], json!(["Bo", "Ara"]));
}

#[test]
fn who_helped_is_no_title_of_a_pull_request() {
    let subject = "Merge pull request #9 from jun/side";
    let title = |body| super::pull_request_title(subject, body);
    assert_eq!(title("Co-authored-by: Jun <jun@x.example>"), None);
    let named = title("CO-AUTHORED-BY: Jun <jun@x.example>\n\nHold the stock");
    assert_eq!(named.as_deref(), Some("Hold the stock"));
}

#[test]
fn a_partial_clone_without_the_texts_still_counts_the_files() {
    let planted = Planted::new("history-partial");
    planted.write("old.txt", "1\n2\n3\n4\n5\n6\n7\n8\n");
    planted.commit_by(MINA, "first");
    planted.git(&["mv", "old.txt", "between.txt"]);
    let before = planted.commit_by(MINA, "only renamed");
    planted.git(&["mv", "between.txt", "new.txt"]);
    planted.write("new.txt", "1\n2\n3\n4\n5\n6\n7\nnine\n");
    let edited = planted.commit_by(MINA, "renamed and edited");
    planted.git(&["mv", "new.txt", "last.txt"]);
    let after = planted.commit_by(MINA, "only renamed again");
    planted.git(&["config", "uploadpack.allowFilter", "true"]);
    let partial = planted.top.join("partial");
    let origin = format!("file://{}", slashed(&planted.work));
    let clone = ["clone", "-q", "--no-checkout", "--filter=blob:none"];
    let ends = [origin.as_str(), &partial.to_string_lossy()];
    planted.git_in(&planted.top, &[&clone[..], &ends].concat());
    let vault = GrantedVault::named_or_code(&partial.to_string_lossy()).unwrap();
    let limit = std::time::Duration::from_secs(30);
    let counts =
        super::file_counts::changed_file_counts(&vault, &[&after, &edited, &before], limit);
    let counts = counts.unwrap().unwrap();
    let each = [&after, &edited, &before].map(|commit| counts[commit]);
    assert_eq!(each, [1, 2, 1].map(Count::of));
}

#[test]
fn what_is_no_commit_and_what_is_no_repository_are_told_apart() {
    let planted = Planted::new("history-no-commit");
    planted.commit_by(MINA, "first");
    let unread = |why: &str| json!({ "kind": "unread", "why": why });
    for not_one in ["--all", "HEAD", &"0".repeat(40)] {
        let counts = planted.asked::<ChangedFileCounts>(json!({ "commits": [not_one] }));
        let merged = planted.asked::<MergedCommits>(json!({ "merge": not_one, "skip": 0 }));
        assert_eq!([counts, merged], [(); 2].map(|()| unread("unreadable")));
    }
    fs::remove_dir_all(planted.work.join(".git")).unwrap();
    let hash = "a".repeat(40);
    let counts = planted.asked::<ChangedFileCounts>(json!({ "commits": [hash] }));
    let merged = planted.asked::<MergedCommits>(json!({ "merge": hash, "skip": 0 }));
    assert_eq!([counts, merged], [(); 2].map(|()| unread("no-history")));
}

#[test]
fn a_merge_at_the_end_of_a_page_still_says_what_it_brought() {
    let planted = Planted::new("history-landed-at-the-end");
    planted.commit_by(MINA, "first");
    planted.git(&["switch", "-q", "-c", "side"]);
    planted.commit_by(JUN, "side one");
    planted.commit_by(JUN, "side two");
    planted.git(&["switch", "-q", "main"]);
    planted.merge_by(MINA, "side", "Merge side");
    planted.grow(199);
    let page = planted.page(None, 0, None);
    let last = page.commits.last().unwrap();
    assert_eq!(
        (last.subject.as_str(), last.brought),
        ("Merge side", Some(Count::of(2)))
    );
    assert!(page.more);
}

#[test]
fn a_secret_files_lines_are_not_counted_under_its_old_name_or_its_new_one() {
    let planted = Planted::new("history-secret");
    let secret = "A=1\nB=2\nC=3\nD=4\n";
    planted.write(".env", secret);
    planted.write("app.txt", "app\n");
    let first = planted.commit_by(MINA, "first");
    let added = rows(&planted.opened(&first));
    assert_eq!(added, [".env added null null secret", "app.txt added 1 0"]);

    planted.git(&["mv", ".env", "settings.txt"]);
    planted.write("settings.txt", format!("{secret}E=5\n"));
    let renamed = planted.commit_by(MINA, "second");
    assert_eq!(
        rows(&planted.opened(&renamed)),
        [".env > settings.txt renamed null null secret"]
    );

    // From then on it is an ordinary file under an ordinary name.
    planted.write("settings.txt", format!("{secret}E=5\nF=6\n"));
    let later = planted.commit_by(MINA, "third");
    assert_eq!(rows(&planted.opened(&later)), ["settings.txt modified 1 0"]);
}

#[test]
fn a_commit_of_another_repository_has_no_lines() {
    let planted = Planted::new("history-submodule");
    let part = planted.init("part");
    planted.git_in(
        &part,
        &[&MINA[..], &["commit", "-q", "--allow-empty", "-m", "x"]].concat(),
    );
    planted.git(&["submodule", "add", "-q", "../part", "part"]);
    let commit = planted.commit_by(MINA, "take the part in");
    let listed = rows(&planted.opened(&commit));
    assert!(
        listed.contains(&"part added null null".to_string()),
        "{listed:?}"
    );
}

#[test]
fn an_opened_commit_carries_its_message_and_whom_it_is_by() {
    let planted = Planted::new("history-message");
    let message =
        "Hold the stock\n\nThe second customer\nis told.\n\nCo-authored-by: Claude <c@x.example>";
    let commit = planted.commit_by(JUN, message);
    let opened = planted.opened(&commit);
    for (field, expected) in [
        ("hash", json!(commit)),
        ("shortHash", json!(commit[..7])),
        ("subject", json!("Hold the stock")),
        ("author", json!("Jun")),
        ("authorEmail", json!("jun@work.example")),
        ("body", json!("The second customer\nis told.")),
        ("bodyCut", json!(false)),
        ("coAuthors", json!(["Claude"])),
        ("parentNotFetched", json!(false)),
        (
            "isoTime",
            json!(planted.git(&["log", "-1", "--format=%cI"])),
        ),
    ] {
        assert_eq!(opened[field], expected, "{field}");
    }
    assert_eq!(opened.get("files"), None);
}

/// Its files would all read as new.
#[test]
fn a_commit_whose_parent_was_not_fetched_says_so_and_lists_no_file() {
    let planted = Planted::new("history-shallow");
    planted.write("a.txt", "a\n");
    planted.commit_by(MINA, "first");
    planted.write("b.txt", "b\n");
    let second = planted.commit_by(MINA, "second");
    let shallow = planted.top.join("shallow");
    let from = format!("file://{}", slashed(&planted.work));
    let args = [
        "clone",
        "-q",
        "--depth=1",
        &from,
        &shallow.to_string_lossy(),
    ];
    planted.git_in(&planted.top, &args);
    let vault = shallow.to_string_lossy().into_owned();
    let opened = git_repository_commit(vault, second).unwrap();
    let opened = serde_json::to_value(opened).unwrap();
    assert_eq!(opened["parentNotFetched"], true);
    assert_eq!(rows(&opened), [""; 0]);
}

/// As a `file:` address has it: `/C:/…` on Windows.
fn slashed(folder: &Path) -> String {
    let text = folder.to_string_lossy().replace('\\', "/");
    if text.starts_with('/') {
        text
    } else {
        format!("/{text}")
    }
}

/// Every shape of the two answers.
#[test]
fn the_git_screens_stubs_serve_the_history_rust_answers() {
    let planted = Planted::new("history-recorded");
    let mut pages: Vec<Value> = Vec::new();
    let mut opened: Vec<Value> = Vec::new();
    let mut merged: Vec<Value> = Vec::new();
    let page = |from: Option<&str>, skip: u32, query: Option<&str>| {
        call(
            json!({ "from": from, "skip": skip, "query": query }),
            planted.steady(planted.page(from, skip, query)),
        )
    };
    pages.push(page(None, 0, None));

    planted.write("src/app.txt", "one\ntwo\nthree\nfour\nfive\n");
    planted.write("src/old.txt", "gone\n");
    planted.write(".env", "TOKEN=1\n");
    planted.commit_by(MINA, "Start the shop");
    planted.git(&["mv", "src/app.txt", "src/shop.txt"]);
    planted.write("src/shop.txt", "one\ntwo\nthree\nfour\nfive\nsix\n");
    planted.write(".github/workflows/check.yml", "on: push\n");
    planted.write("picture.png", b"\x89PNG\0\0\0");
    planted.write("map/주문.md", "# 주문\n");
    fs::remove_file(planted.work.join("src/old.txt")).unwrap();
    planted.commit_by(
        JUN,
        "Hold the stock before the order number\n\nTwo customers bought the last item in one minute.\n\nCo-authored-by: Claude <c@x.example>",
    );
    planted.git(&["switch", "-q", "-c", "side"]);
    planted.write("src/side.txt", "side\n");
    planted.commit_by(JUN, "주문 취소 문서를 더한다");
    planted.git(&["switch", "-q", "main"]);
    let merge = [
        "merge",
        "-q",
        "--no-ff",
        "-m",
        "Merge branch 'side'",
        "side",
    ];
    planted.git(&[&MINA[..], &merge].concat());

    planted.git(&["tag", "v1.0.0"]);

    let from = planted.git(&["rev-parse", "HEAD"]);
    merged.push(call(
        json!({ "merge": from, "skip": 0 }),
        planted.steady(planted.asked::<MergedCommits>(json!({ "merge": from, "skip": 0 }))),
    ));
    pages.push(page(None, 0, None));
    pages.push(page(Some(&from), 3, None));
    pages.push(page(None, 0, Some("customers")));
    pages.push(page(None, 0, Some("nothing like it")));
    let side = planted.merged(&from, 0).0;
    let hashes: Vec<String> = planted
        .page(None, 0, None)
        .commits
        .into_iter()
        .map(|commit| commit.hash)
        .collect();
    let asked = json!({ "commits": hashes });
    let counts = planted.asked::<ChangedFileCounts>(asked.clone());
    assert_recorded("changed_file_counts", &[call(asked, counts)]);
    for commit in planted.page(None, 0, None).commits.iter().chain(&side) {
        let answer = planted.steady(planted.opened(&commit.hash));
        opened.push(call(json!({ "commit": commit.hash }), answer));
    }

    let shallow = planted.top.join("shallow");
    let origin = format!("file://{}", slashed(&planted.work));
    let args = [
        "clone",
        "-q",
        "--depth=1",
        &origin,
        &shallow.to_string_lossy(),
    ];
    planted.git_in(&planted.top, &args);
    planted.git_in(&shallow, &["config", "core.abbrev", "7"]);
    let answer = git_repository_commit(shallow.to_string_lossy().into_owned(), from.clone());
    opened.push(call(
        json!({ "commit": from }),
        planted.steady(answer.unwrap()),
    ));

    planted.grow(201);
    pages.push(page(None, 0, None));
    pages.push(call(
        json!({ "from": null, "skip": 0, "query": null }),
        Value::Null,
    ));
    opened.push(call(json!({ "commit": from }), Value::Null));
    assert_recorded("git_repository_history", &pages);
    assert_recorded("merged_commits", &merged);
    assert_recorded("git_repository_commit", &opened);
}

#[cfg(unix)]
#[test]
fn a_history_git_never_finishes_is_an_error_and_not_a_short_one() {
    let planted = Planted::new("history-unanswered");
    planted.grow(3);
    let programs = planted.work.with_file_name("hung");
    fs::create_dir_all(&programs).unwrap();
    test_git_settings::git_that_never_finishes(&programs, "log");
    let _hung =
        git_calls::test_git::stand_in::install(&programs, std::time::Duration::from_secs(2));
    for query in [None, Some("change".to_string())] {
        let answer = git_repository_history(planted.vault(), None, 0, query);
        let error = answer.map(|_| ()).unwrap_err();
        assert!(error.starts_with("git-read-timeout"), "{error}");
    }
}
