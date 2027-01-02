use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use super::past_default::{Measured, commits_past_default, ref_fork};
use crate::operations::{
    BranchesLanded, CodeFolderRefs, CommitsPastDefault, ForkOfRef, RepositoryRefs,
};
use crate::reads::Reads;
use crate::repository_history::git_repository_history;
use crate::repository_history::opened::git_repository_commit;
use atlas_contract::{Budget, Fetch, Fetches};
use granted_vault::{EnforcedScope, GrantedVault};
use shown_changes::test_support::of_a_person::{Planted, assert_recorded, call};

const MINA: [&str; 4] = ["-c", "user.name=Mina", "-c", "user.email=mina@x.example"];

fn asked(folder: &Path) -> Value {
    let input = serde_json::from_value(json!({ "vaultPath": folder })).unwrap();
    let budget = Budget::of(RepositoryRefs::DEADLINE);
    let answer = Fetches::<RepositoryRefs>::fetch(&Reads::default(), input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

fn refs(folder: &Path) -> Value {
    let answer = asked(folder);
    assert_eq!(answer["kind"], "read", "{answer}");
    answer["refs"].clone()
}

/// These fields of each row.
fn each(rows: &Value, fields: &[&str]) -> Vec<Value> {
    let rows = rows.as_array().unwrap().iter();
    rows.map(|row| fields.iter().map(|field| row[field].clone()).collect())
        .collect()
}

fn by_mina(planted: &Planted, folder: &Path, args: &[&str]) {
    planted.git_in(folder, &[&MINA[..], args].concat());
}

fn commit(planted: &Planted, message: &str) -> String {
    planted.git(&["add", "--all"]);
    by_mina(
        planted,
        &planted.work,
        &["commit", "-q", "--allow-empty", "-m", message],
    );
    planted.git(&["rev-parse", "HEAD"])
}

fn write(planted: &Planted, path: &str, text: &str) {
    fs::write(planted.work.join(path), text).unwrap();
}

fn subjects_from(planted: &Planted, hash: &Value) -> Vec<Value> {
    let from = hash.as_str().map(str::to_string);
    let vault = planted.work.to_string_lossy().into_owned();
    let page = git_repository_history(vault, from, 0, None).unwrap();
    let page = serde_json::to_value(page).unwrap();
    let commits = page["commits"].as_array().unwrap().iter();
    commits.map(|commit| commit["subject"].clone()).collect()
}

fn opened(planted: &Planted, hash: &Value) -> Vec<Value> {
    let vault = planted.work.to_string_lossy().into_owned();
    let answer = git_repository_commit(vault, hash.as_str().unwrap().to_string()).unwrap();
    let fields = ["path", "change", "added", "secret"];
    each(&serde_json::to_value(answer).unwrap()["paths"], &fields)
}

/// A repository with every kind: a remote with its `HEAD`, branches that follow it, and the rest.
fn with_every_kind(label: &str) -> Planted {
    let planted = Planted::new(label);
    write(&planted, "a.txt", "one\n");
    commit(&planted, "first");
    planted.git(&["branch", "gone"]);
    planted.git(&["branch", "old"]);
    let origin = planted.top.join("origin.git");
    let to = origin.to_string_lossy().into_owned();
    planted.git(&["clone", "-q", "--bare", ".", &to]);
    planted.git(&["remote", "add", "team/web", &to]);
    planted.git(&["fetch", "-q", "team/web"]);
    planted.git(&["remote", "set-head", "team/web", "main"]);
    // As an older Git let a person add it.
    planted.git(&["config", "remote.team.url", "https://x.example/none.git"]);
    planted.git(&["branch", "-q", "-u", "team/web/main", "main"]);
    planted.git(&["branch", "-q", "-u", "team/web/gone", "gone"]);
    planted.git(&["update-ref", "-d", "refs/remotes/team/web/gone"]);
    planted.git(&["branch", "-q", "-u", "main", "old"]);

    planted.git(&["switch", "-q", "-c", "feat/주문"]);
    commit(&planted, "on the side");
    by_mina(
        &planted,
        &planted.work,
        &["tag", "-a", "-m", "signed off", "v1.0.0"],
    );
    planted.git(&["switch", "-q", "main"]);
    let part = planted.init("part");
    by_mina(
        &planted,
        &part,
        &["commit", "-q", "--allow-empty", "-m", "x"],
    );
    planted.git(&["submodule", "add", "-q", "../part", "part"]);
    commit(&planted, "take the part in");
    planted.git(&["tag", "light"]);
    planted.git(&["tag", "no-commit", "HEAD:a.txt"]);

    write(&planted, "a.txt", "one\ntwo\n");
    write(&planted, "new.txt", "new\n");
    let named = ["stash", "push", "-q", "-u", "-m", "before: the move"];
    by_mina(&planted, &planted.work, &named);
    write(&planted, "a.txt", "one\nthree\n");
    by_mina(&planted, &planted.work, &["stash", "push", "-q"]);

    let beside = |name: &str| planted.top.join(name).to_string_lossy().into_owned();
    planted.git(&["worktree", "add", "-q", &beside("beside"), "feat/주문"]);
    planted.git(&["worktree", "add", "-q", "--detach", &beside("removed")]);
    fs::remove_dir_all(planted.top.join("removed")).unwrap();
    planted
}

#[test]
fn the_git_screens_stubs_serve_the_refs_rust_answers() {
    let planted = with_every_kind("refs-recorded");
    let mut answers = vec![call(json!({}), planted.steady(asked(&planted.work)))];
    planted.git(&["switch", "-q", "--detach"]);
    answers.push(call(json!({}), planted.steady(asked(&planted.work))));
    let unborn = planted.init("unborn");
    answers.push(call(json!({}), planted.steady(asked(&unborn))));
    let outside = planted.top.join("outside");
    fs::create_dir_all(&outside).unwrap();
    answers.push(call(json!({}), asked(&outside)));
    assert_recorded("repository_refs", &answers);
}

#[test]
fn each_kind_is_listed_with_where_it_stands() {
    let planted = with_every_kind("refs-kinds");
    let refs = refs(&planted.work);
    let head = planted.git(&["rev-parse", "HEAD"]);
    let first = planted.git(&["rev-parse", "HEAD~1"]);
    let side = planted.git(&["rev-parse", "feat/주문"]);
    assert_eq!(
        refs["head"],
        json!({ "kind": "branch", "name": "main", "hash": head })
    );
    let beside = planted.top.join("beside").to_string_lossy().into_owned();
    let follows = |name, ahead, behind| json!({ "kind": "held", "name": name, "apart": { "ahead": ahead, "behind": behind } });
    let fields = ["name", "hash", "isCurrent", "openIn", "upstream"];
    assert_eq!(
        each(&refs["branches"], &["subject"]),
        ["take the part in", "on the side", "first", "first"].map(|subject| json!([subject]))
    );
    assert_eq!(
        each(&refs["branches"], &fields),
        [
            json!(["main", head, true, null, follows("team/web/main", 1, 0)]),
            json!(["feat/주문", side, false, beside, null]),
            json!(["gone", first, false, null, { "kind": "gone", "name": "team/web/gone" }]),
            json!(["old", first, false, null, follows("main", 0, 1)]),
        ]
    );
    let remotes = refs["remotes"].as_array().unwrap();
    assert_eq!(
        each(&refs["remotes"], &["name"]),
        [json!(["team"]), json!(["team/web"])]
    );
    assert_eq!(remotes[0]["branches"], json!([]));
    assert_eq!(
        each(&remotes[1]["branches"], &["name", "hash", "subject"]),
        [
            json!(["main", first, "first"]),
            json!(["old", first, "first"])
        ]
    );
    assert_eq!(
        each(&refs["tags"], &["name", "hash"]),
        [json!(["light", head]), json!(["v1.0.0", side])]
    );
    assert_eq!(
        each(&refs["stashes"], &["message", "isNamed", "branch"]),
        [
            json!(["take the part in", false, "main"]),
            json!(["before: the move", true, "main"]),
        ]
    );
    assert_eq!(
        each(
            &refs["worktrees"],
            &["id", "folderName", "branch", "isThis", "isMissing"]
        ),
        [
            json!(["main", "work", "main", true, false]),
            json!(["beside", "beside", "feat/주문", false, false]),
            json!([null, "removed", null, false, true]),
        ]
    );
    assert_eq!(refs["branches"][1]["openInWorktreeId"], "beside");
    let part = planted.git(&["rev-parse", "HEAD:part"]);
    assert_eq!(
        refs["submodules"],
        json!([{ "path": "part", "hash": part }])
    );
}

#[test]
fn the_history_of_any_ref_is_read_from_its_hash_without_switching() {
    let planted = with_every_kind("refs-history");
    commit(&planted, "only on main");
    let refs = refs(&planted.work);
    let side = ["on the side", "first"];
    assert_eq!(subjects_from(&planted, &refs["branches"][1]["hash"]), side);
    assert_eq!(subjects_from(&planted, &refs["tags"][1]["hash"]), side);
    let remote = &refs["remotes"][1]["branches"][0]["hash"];
    assert_eq!(subjects_from(&planted, remote), ["first"]);
}

#[test]
fn an_opened_stash_lists_what_was_stashed_and_the_files_git_did_not_track() {
    let planted = with_every_kind("refs-stash-opened");
    write(&planted, ".env", "TOKEN=1\n");
    let push = ["stash", "push", "-q", "-u"];
    by_mina(&planted, &planted.work, &push);
    let refs = refs(&planted.work);
    let stash = |at: usize| opened(&planted, &refs["stashes"][at]["hash"]);
    assert_eq!(stash(0), [json!([".env", "added", null, true])]);
    assert_eq!(stash(1), [json!(["a.txt", "modified", 1, false])]);
    assert_eq!(
        stash(2),
        [
            json!(["a.txt", "modified", 1, false]),
            json!(["new.txt", "added", 1, false]),
        ]
    );
}

#[test]
fn an_opened_stash_that_took_a_secret_name_away_counts_no_untracked_file() {
    let planted = Planted::new("refs-stash-secret");
    write(&planted, "credentials.json", "planted\n");
    commit(&planted, "first");
    let (from, to) = ("credentials.json", "notes.txt");
    fs::rename(planted.work.join(from), planted.work.join(to)).unwrap();
    let push = ["stash", "push", "-q", "-u"];
    by_mina(&planted, &planted.work, &push);
    let stash = planted.git(&["rev-parse", "stash@{0}"]);
    assert_eq!(
        opened(&planted, &json!(stash)),
        [
            json!([from, "deleted", null, true]),
            json!([to, "added", null, true]),
        ]
    );
}

#[test]
fn an_opened_stash_counts_no_text_that_was_only_staged_under_a_secret_name() {
    let planted = Planted::new("refs-stash-staged");
    write(&planted, "a.txt", "one\n");
    write(&planted, "b.txt", "one\n");
    commit(&planted, "first");
    write(&planted, "credentials.json", "planted\ntext\n");
    planted.git(&["add", "credentials.json"]);
    fs::remove_file(planted.work.join("credentials.json")).unwrap();
    for (path, text) in [
        ("a.txt", "two\n"),
        ("b.txt", "planted\ntext\n"),
        ("notes.txt", "planted\n"),
    ] {
        write(&planted, path, text);
    }
    by_mina(&planted, &planted.work, &["stash", "push", "-q", "-u"]);
    let stash = planted.git(&["rev-parse", "stash@{0}"]);
    assert_eq!(
        opened(&planted, &json!(stash)),
        [
            json!(["a.txt", "modified", 1, false]),
            json!(["b.txt", "modified", null, true]),
            json!(["credentials.json", "added", null, true]),
            json!(["notes.txt", "added", null, true]),
        ]
    );
}

#[test]
fn a_ref_whose_commit_is_not_here_hides_no_other() {
    let planted = with_every_kind("refs-broken");
    let (whole, counts) = (refs(&planted.work), past_default(&planted.work));
    let broken = [
        "refs/heads/broken",
        "refs/remotes/team/web/broken",
        "refs/tags/broken",
    ];
    for name in broken {
        let file = planted.work.join(".git").join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, format!("{}\n", "1".repeat(40))).unwrap();
    }
    let refs = refs(&planted.work);
    for kind in ["head", "branches", "tags", "stashes", "worktrees"] {
        assert_eq!(refs[kind], whole[kind], "{kind}");
    }
    let remotes = |refs: &Value| each(&refs["remotes"], &["name", "branches"]);
    assert_eq!(remotes(&refs), remotes(&whole));
    let left_out = |refs: &Value| each(&refs["remotes"], &["leftOut"]);
    assert_eq!(left_out(&whole), [json!([0]), json!([0])]);
    assert_eq!(left_out(&refs), [json!([0]), json!([1])]);
    assert_eq!(past_default(&planted.work), counts);
    assert_eq!(refs["leftOut"]["branches"], 1);
    assert_eq!(refs["leftOut"]["tags"], 1);

    planted.git(&["symbolic-ref", "HEAD", "refs/heads/broken"]);
    let refs = self::refs(&planted.work);
    assert_eq!(refs["head"]["name"], "broken");
    assert_eq!(
        refs["branches"].as_array().unwrap().len(),
        whole["branches"].as_array().unwrap().len()
    );
}

#[test]
fn a_worktree_and_a_submodule_know_themselves() {
    let planted = with_every_kind("refs-this");
    let beside = refs(&planted.top.join("beside"));
    assert_eq!(beside["head"]["name"], "feat/주문");
    assert_eq!(
        each(&beside["worktrees"], &["folderName", "isThis"])[..2],
        [json!(["beside", true]), json!(["work", false])]
    );
    assert_eq!(beside["stashes"].as_array().unwrap().len(), 2);
    let part = refs(&planted.work.join("part"));
    let part_folder = planted.work.join("part").to_string_lossy().into_owned();
    assert_eq!(
        each(&part["worktrees"], &["path", "isThis", "isMissing"]),
        [json!([part_folder, true, false])]
    );
}

#[test]
fn a_long_list_is_cut_and_says_by_how_many() {
    let planted = Planted::new("refs-many");
    let hash = commit(&planted, "first");
    let mut wanted = String::new();
    for number in 0..1_002 {
        wanted += &format!(
            "create refs/heads/a{number} {hash}\ncreate refs/tags/t{number} {hash}\ncreate refs/remotes/origin/r{number} {hash}\n"
        );
    }
    planted.feed(&["update-ref", "--stdin"], &wanted);
    planted.git(&["remote", "add", "origin", "https://x.example/none.git"]);
    let refs = refs(&planted.work);
    assert_eq!(refs["branches"].as_array().unwrap().len(), 1_000);
    assert_eq!(refs["branches"][0]["name"], "main", "the current one stays");
    assert_eq!(refs["leftOut"]["branches"], 3);
    assert_eq!(refs["leftOut"]["tags"], 2);
    assert_eq!(refs["remotes"][0]["leftOut"], 2);
}

#[test]
fn a_count_that_takes_too_long_holds_no_name_back() {
    let planted = with_every_kind("refs-uncounted");
    let budget = Budget::of(RepositoryRefs::DEADLINE);
    let git = super::Asked {
        repo_root: &planted.work,
        budget: &budget,
    };
    let named = super::named::read(&git, &[], std::time::Duration::ZERO).unwrap();
    let named = serde_json::to_value(named.branches).unwrap();
    let main = json!({ "kind": "held", "name": "team/web/main", "apart": null });
    assert_eq!(named[0]["upstream"], main);
    assert_eq!(named[2]["upstream"]["kind"], "gone");
}

fn past_default(folder: &Path) -> Value {
    let input = serde_json::from_value(json!({ "vaultPath": folder })).unwrap();
    let budget = Budget::of(CommitsPastDefault::DEADLINE);
    let answer = Fetches::<CommitsPastDefault>::fetch(&Reads::default(), input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

fn fork(folder: &Path, hash: &str) -> Value {
    let input = json!({ "vaultPath": folder, "hash": hash });
    let input = serde_json::from_value(input).unwrap();
    let budget = Budget::of(ForkOfRef::DEADLINE);
    let answer = Fetches::<ForkOfRef>::fetch(&Reads::default(), input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

/// `fork`, `commits`, `behind` and `changedFiles`.
fn apart(folder: &Path, hash: &str) -> [Value; 4] {
    let answer = fork(folder, hash);
    ["hash", "commits", "behind", "changedFiles"].map(|field| answer["fork"][field].clone())
}

/// `main` is at `first`, five commits behind `origin/main`, where `side` was cut, which merged a later
/// `origin/main` and a part of its own.
#[test]
fn a_branch_says_where_it_left_the_default_branch_and_what_it_holds_since() {
    let planted = Planted::new("refs-past-default");
    let first = commit(&planted, "first");
    planted.git(&["branch", "held"]);
    planted.git(&["switch", "-q", "-c", "landing"]);
    for number in 1..=5 {
        write(&planted, &format!("landed-{number}.txt"), "landed\n");
        commit(&planted, "landed");
    }
    let left_at = planted.git(&["rev-parse", "HEAD~1"]);
    planted.git(&["update-ref", "refs/remotes/origin/main", "landing"]);
    planted.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/main",
    ]);
    planted.git(&["switch", "-q", "-c", "part", &left_at]);
    write(&planted, "part.txt", "part\n");
    commit(&planted, "part one");
    commit(&planted, "part two");
    planted.git(&["switch", "-q", "-c", "side", &left_at]);
    write(&planted, "side.txt", "side\n");
    commit(&planted, "side");
    for merged in ["part", "landing"] {
        let merge = ["merge", "-q", "--no-ff", "-m", "merge", merged];
        by_mina(&planted, &planted.work, &merge);
    }
    let side = planted.git(&["rev-parse", "HEAD"]);
    planted.git(&["switch", "-q", "--orphan", "alone"]);
    let alone = commit(&planted, "alone");

    let past = past_default(&planted.work);
    assert_eq!(past["past"]["defaultBranch"], "main");
    assert_eq!(
        past["past"]["commits"],
        json!({ "alone": 1, "held": 0, "landing": 0, "part": 2, "side": 5 })
    );
    assert_eq!(past["past"]["against"], "origin/main");
    assert_eq!(
        apart(&planted.work, &side),
        [json!(left_at), json!(5), json!(0), json!(2)],
        "two came with `part`, and what it merged of main is not its own"
    );
    let vault = planted.work.to_string_lossy().into_owned();
    let rows = git_repository_history(vault, Some(side.clone()), 0, None).unwrap();
    let rows = serde_json::to_value(rows).unwrap();
    let rows = rows["commits"].as_array().unwrap().iter();
    let rows: Vec<&str> = rows.map(|row| row["hash"].as_str().unwrap()).collect();
    let cut = rows.iter().position(|hash| *hash == left_at);
    assert_eq!(
        cut,
        Some(3),
        "the rows over the cut are as many as both say"
    );
    for own in &rows[..3] {
        let held = format!("origin/main..{own}");
        let outside = planted.git(&["rev-list", "--max-count=1", &held]);
        assert_eq!(
            &outside, own,
            "the mark of the default branch reaches no row over the cut"
        );
    }
    let args = ["rev-list", "--count", "origin/main..side"];
    assert_eq!(planted.git(&args), "5");
    let two_ahead = planted.git(&["rev-parse", "part"]);
    assert_eq!(
        apart(&planted.work, &two_ahead),
        [json!(left_at), json!(2), json!(1), json!(1)]
    );
    assert_eq!(
        apart(&planted.work, &first),
        [Value::Null, json!(0), json!(5), json!(0)]
    );
    assert_eq!(
        apart(&planted.work, &alone),
        [Value::Null, json!(1), json!(6), Value::Null]
    );
    let tree = planted.git(&["rev-parse", "HEAD^{tree}"]);
    for no_commit in [&"0".repeat(40), &tree, "--all"] {
        let unread = json!({ "kind": "unread", "why": "unreadable" });
        assert_eq!(fork(&planted.work, no_commit), unread, "{no_commit}");
    }

    let vault = GrantedVault::named_or_code(&planted.work.to_string_lossy()).unwrap();
    let budget = Budget::of(ForkOfRef::DEADLINE);
    let zero = std::time::Duration::ZERO;
    let Measured::FromDefault(slow) = commits_past_default(&vault, &budget, zero).unwrap() else {
        panic!("it has a default branch")
    };
    assert_eq!(serde_json::to_value(slow).unwrap()["commits"], Value::Null);
    let Measured::FromDefault(slow) = ref_fork(&vault, &side, &budget, zero).unwrap() else {
        panic!("it has a default branch")
    };
    let nothing = json!({ "defaultBranch": "main", "against": "origin/main", "hash": null, "commits": null, "behind": null, "changedFiles": null });
    assert_eq!(serde_json::to_value(slow).unwrap(), nothing);
}

#[test]
fn without_a_default_branch_there_is_no_fork_and_no_number() {
    let planted = Planted::new("refs-no-default");
    let first = commit(&planted, "first");
    planted.git(&["branch", "-m", "main", "work"]);
    let none = |field: &str| json!({ "kind": "read", field: null });
    assert_eq!(past_default(&planted.work), none("past"));
    assert_eq!(fork(&planted.work, &first), none("fork"));
    let outside = planted.top.join("outside");
    fs::create_dir_all(&outside).unwrap();
    let no_history = json!({ "kind": "unread", "why": "no-history" });
    assert_eq!(past_default(&outside), no_history);
    assert_eq!(fork(&outside, &first), no_history);
}

#[test]
fn a_folder_in_no_repository_is_told_from_one_that_is_not_open() {
    let folder = test_folder::TestFolder::canonical("refs-asked");
    let (open, other) = (folder.join("open"), folder.join("other"));
    fs::create_dir_all(&open).unwrap();
    fs::create_dir_all(&other).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&open));
    let unread = |why: &str| json!({ "kind": "unread", "why": why });
    assert_eq!(asked(&open), unread("no-history"));
    assert_eq!(asked(&other), unread("unreadable"));
}

#[test]
fn a_connected_code_folder_tells_its_branches_and_is_no_opened_folder() {
    let planted = Planted::new("refs-of-code");
    commit(&planted, "first");
    planted.git(&["branch", "login"]);
    // Git would read these as options, so no start takes them.
    planted.git(&["update-ref", "refs/heads/-M", "HEAD"]);
    planted.git(&["remote", "add", "origin", "nowhere"]);
    planted.git(&["update-ref", "refs/remotes/origin/-M", "HEAD"]);
    planted.git(&["update-ref", "refs/remotes/origin/search", "HEAD"]);
    let opened = planted.top.join("opened");
    let names_it = planted.top.join("names-it");
    fs::create_dir_all(&opened).unwrap();
    fs::create_dir_all(&names_it).unwrap();
    let line = format!("gitdir: {}\n", planted.work.join(".git").display());
    fs::write(names_it.join(".git"), line).unwrap();
    let of = |folder: &Path| {
        let input = serde_json::from_value(json!({ "repositoryPath": folder })).unwrap();
        let budget = Budget::of(CodeFolderRefs::DEADLINE);
        let answer = Fetches::<CodeFolderRefs>::fetch(&Reads::default(), input, &budget);
        serde_json::to_value(answer.unwrap()).unwrap()
    };
    let of_code = || of(&planted.work);
    let unread = json!({ "kind": "unread", "why": "unreadable" });
    let _scope = EnforcedScope::granting(std::slice::from_ref(&opened));
    granted_vault::grant_source_root(&names_it);
    let no_history = json!({ "kind": "unread", "why": "no-history" });
    assert_eq!(of(&names_it), no_history);
    assert_eq!(of_code(), unread);
    granted_vault::grant_source_root(&planted.work);
    let names = each(&of_code()["refs"]["branches"], &["name"]);
    assert_eq!(names.len(), 2, "{names:?}");
    let there = each(&of_code()["refs"]["remotes"][0]["branches"], &["name"]);
    assert_eq!(there, [json!(["search"])]);
    assert_eq!(asked(&planted.work), unread);
}

#[test]
fn a_worktree_in_a_folder_called_main_is_not_taken_for_the_main_checkout() {
    let planted = Planted::new("refs-called-main");
    commit(&planted, "first");
    let to = planted.top.join("main").to_string_lossy().into_owned();
    planted.git(&["worktree", "add", "-q", "-b", "topic", &to]);
    let refs = refs(&planted.work);
    assert_eq!(
        each(&refs["worktrees"], &["id", "branch"]),
        [json!(["main", "main"]), json!(["main/", "topic"])]
    );
    assert_eq!(refs["branches"][1]["openInWorktreeId"], "main/");
}

#[test]
fn a_partial_clone_says_where_a_branch_left_and_counts_a_moved_file_as_two() {
    let planted = Planted::new("refs-partial");
    let text: String = (0..200).map(|line| format!("{line}\n")).collect();
    write(&planted, "old.txt", &text);
    let first = commit(&planted, "first");
    planted.git(&["switch", "-q", "-c", "side"]);
    fs::remove_file(planted.work.join("old.txt")).unwrap();
    write(&planted, "new.txt", &format!("{text}more\n"));
    let side = commit(&planted, "move");
    planted.git(&["switch", "-q", "main"]);
    commit(&planted, "later");
    assert_eq!(
        apart(&planted.work, &side),
        [json!(first), json!(1), json!(1), json!(1)]
    );
    planted.git(&["config", "uploadpack.allowFilter", "true"]);
    let from = format!("file://{}", planted.work.display());
    let clone = |filter: &str, name: &str| {
        let to = planted.top.join(name);
        let args = ["clone", "-q", "--no-checkout", filter, &from];
        planted.git(&[&args[..], &[&to.to_string_lossy()]].concat());
        to
    };
    assert_eq!(
        apart(&clone("--filter=blob:none", "no-texts"), &side),
        [json!(first), json!(1), json!(1), json!(2)]
    );
    assert_eq!(
        apart(&clone("--filter=tree:0", "no-lists"), &side),
        [json!(first), json!(1), json!(1), Value::Null]
    );
}

#[test]
fn a_default_branch_apart_from_the_remotes_says_which_was_measured_against_and_has_no_number() {
    let planted = Planted::new("refs-main-apart");
    commit(&planted, "first");
    planted.git(&["switch", "-q", "-c", "theirs"]);
    let theirs = commit(&planted, "theirs");
    planted.git(&["update-ref", "refs/remotes/origin/main", &theirs]);
    planted.git(&["remote", "add", "origin", "https://x.example/none.git"]);
    planted.git(&["switch", "-q", "main"]);
    planted.git(&["branch", "-q", "-u", "origin/main"]);
    let mine = commit(&planted, "mine");
    planted.git(&["branch", "side"]);
    let past = |against: &str, side: u32, theirs: u32| {
        let commits = json!({ "side": side, "theirs": theirs });
        let kept = if against == "main" { "side" } else { "theirs" };
        json!({ "defaultBranch": "main", "against": against, "commits": commits, "likelyKept": [kept] })
    };
    assert_eq!(
        past_default(&planted.work)["past"],
        past("origin/main", 1, 0)
    );
    assert_eq!(fork(&planted.work, &mine)["fork"]["against"], "origin/main");
    planted.git(&["update-ref", "refs/remotes/origin/main", "main~1"]);
    assert_eq!(past_default(&planted.work)["past"], past("main", 0, 1));
}

#[test]
fn a_shallow_clone_tells_only_the_numbers_it_holds_every_commit_of() {
    let planted = Planted::new("refs-shallow");
    let many = |count: usize, says: &str| {
        let made = (0..count).map(|_| commit(&planted, says));
        made.last().unwrap()
    };
    many(5, "shared");
    planted.git(&["switch", "-q", "-c", "far"]);
    let far = many(8, "far");
    planted.git(&["switch", "-q", "main"]);
    let left_at = many(6, "main");
    planted.git(&["switch", "-q", "-c", "near"]);
    write(&planted, "near.txt", "near\n");
    let near = commit(&planted, "near");
    planted.git(&["switch", "-q", "main"]);
    let from = format!("file://{}", planted.work.display());
    let to = planted.top.join("cut");
    let cut = ["clone", "-q", "--depth", "3", "--no-single-branch", &from];
    planted.git(&[&cut[..], &[&to.to_string_lossy()]].concat());
    planted.git_in(&to, &["branch", "-q", "near", "origin/near"]);
    planted.git_in(&to, &["branch", "-q", "far", "origin/far"]);
    planted.git_in(&to, &["branch", "-q", "--track", "follows", "far"]);
    planted.git_in(&to, &["branch", "-q", "-f", "follows", "near"]);
    planted.git_in(&to, &["branch", "-q", "--track", "one-more", "main"]);
    planted.git_in(&to, &["branch", "-q", "-f", "one-more", "near"]);

    let commits = json!({ "far": null, "follows": 1, "near": 1, "one-more": 1 });
    assert_eq!(past_default(&to)["past"]["commits"], commits);
    let unknown = [Value::Null, Value::Null, Value::Null, Value::Null];
    assert_eq!(apart(&to, &far), unknown);
    let known = [json!(left_at), json!(1), json!(0), json!(1)];
    assert_eq!(apart(&to, &near), known);
    let refs = refs(&to);
    let of = |name: &str| {
        let mut branches = refs["branches"].as_array().unwrap().iter();
        let branch = branches.find(|branch| branch["name"] == name).unwrap();
        branch["upstream"]["apart"].clone()
    };
    assert_eq!(of("follows"), Value::Null);
    assert_eq!(of("one-more"), json!({ "ahead": 1, "behind": 0 }));
    assert_eq!(of("far"), json!({ "ahead": 0, "behind": 0 }));
}

#[test]
fn a_ref_below_the_stashs_name_is_no_stash() {
    let planted = Planted::new("refs-below-stash");
    commit(&planted, "first");
    planted.git(&["update-ref", "refs/stash/x", "HEAD"]);
    assert_eq!(refs(&planted.work)["stashes"], json!([]));
}

#[test]
fn a_long_lived_name_and_a_branch_just_made_are_likely_kept() {
    let planted = Planted::new("refs-likely-kept");
    commit(&planted, "first");
    for name in ["develop", "done", "release/develop-x"] {
        planted.git(&["branch", name]);
    }
    commit(&planted, "second");
    planted.git(&["branch", "new"]);
    let past = past_default(&planted.work);
    let commits = json!({ "develop": 0, "done": 0, "new": 0, "release/develop-x": 0 });
    assert_eq!(past["past"]["commits"], commits);
    assert_eq!(past["past"]["likelyKept"], json!(["develop", "new"]));
}

/// `HEAD` keeps the letters that were typed, and the branch has others where the disk folds them.
#[test]
fn a_branch_open_in_other_letters_is_open_and_the_default_one_is_named_as_listed() {
    let planted = Planted::new("refs-letters");
    commit(&planted, "first");
    if !planted.work.join(".GIT").exists() {
        return;
    }
    for name in ["feature", "held"] {
        planted.git(&["branch", name]);
    }
    planted.git(&["checkout", "-q", "Feature"]);
    let heads = planted.work.join(".git/refs/heads");
    fs::rename(heads.join("main"), heads.join("Main")).unwrap();
    let other = planted.top.join("other");
    planted.git(&["worktree", "add", "-q", &other.to_string_lossy(), "Held"]);
    let refs = refs(&planted.work);
    let other = json!(other);
    let open = |name: &str, is_current: bool, folder: &Value| json!([name, is_current, folder]);
    let mut branches = each(&refs["branches"], &["name", "isCurrent", "openIn"]);
    branches.sort_by_key(|row| row[0].to_string());
    assert_eq!(
        branches,
        [
            open("Main", false, &Value::Null),
            open("feature", true, &Value::Null),
            open("held", false, &other)
        ]
    );
    assert_eq!(past_default(&planted.work)["past"]["defaultBranch"], "Main");
}

fn landed(folder: &Path, tips: &[&str]) -> Value {
    let input = json!({ "vaultPath": folder, "tips": tips });
    let input = serde_json::from_value(input).unwrap();
    let budget = Budget::of(BranchesLanded::DEADLINE);
    let answer = Fetches::<BranchesLanded>::fetch(&Reads::default(), input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

#[test]
fn a_squashed_branch_names_the_commit_it_landed_as_and_open_work_names_none() {
    let planted = Planted::new("refs-landed");
    write(&planted, "note.md", "one\n");
    commit(&planted, "first");
    let on_branch = |name: &str, files: [&str; 2]| {
        planted.git(&["switch", "-q", "-c", name, "main"]);
        files.map(|file| {
            write(&planted, file, "work\n");
            commit(&planted, file)
        })
    };
    let [_, squashed] = on_branch("squashed", ["a.md", "b.md"]);
    let [_, open] = on_branch("open", ["c.md", "d.md"]);
    planted.git(&["switch", "-q", "main"]);
    planted.git(&["merge", "-q", "--squash", "squashed"]);
    let landing = commit(&planted, "squashed (#1)");
    write(&planted, "a.md", "edited since\n");
    let base = commit(&planted, "later");
    let status = planted.git(&["count-objects", "-v"]);
    let answer = landed(
        &planted.work,
        &[&squashed, &open, "main", "-x", &"0".repeat(40)],
    );
    assert_eq!(
        answer["landed"],
        json!({ "base": base, "tips": [
            { "tip": squashed, "landedAs": landing },
            { "tip": open, "landedAs": null },
        ] })
    );
    assert_eq!(planted.git(&["count-objects", "-v"]), status);
}

#[test]
fn work_that_a_revert_took_out_again_has_not_landed() {
    let planted = Planted::new("refs-landed-reverted");
    planted.git(&["config", "user.name", "Atlas test"]);
    planted.git(&["config", "user.email", "test@example.com"]);
    write(&planted, "note.md", "one\n");
    commit(&planted, "first");
    planted.git(&["switch", "-q", "-c", "work"]);
    write(&planted, "a.md", "work\n");
    commit(&planted, "a");
    write(&planted, "note.md", "two\n");
    let tip = commit(&planted, "b");
    planted.git(&["switch", "-q", "main"]);
    write(&planted, "other.md", "meanwhile\n");
    commit(&planted, "meanwhile");
    planted.git(&["merge", "-q", "--squash", "work"]);
    let landing = commit(&planted, "work (#1)");
    let told = |folder: &Path| landed(folder, &[&tip])["landed"]["tips"][0]["landedAs"].clone();
    assert_eq!(told(&planted.work), json!(landing));
    planted.git(&["revert", "--no-edit", &landing]);
    assert_eq!(told(&planted.work), Value::Null);
    planted.git(&["revert", "--no-edit", "HEAD"]);
    assert_ne!(told(&planted.work), Value::Null);
}

#[test]
fn without_a_default_branch_or_a_repository_nothing_landed() {
    let planted = Planted::new("refs-landed-none");
    commit(&planted, "first");
    planted.git(&["branch", "-m", "work"]);
    let tip = planted.git(&["rev-parse", "HEAD"]);
    let answer = landed(&planted.work, &[&tip]);
    assert_eq!(answer, json!({ "kind": "read", "landed": null }));
    let folder = tempfile::tempdir().unwrap();
    let answer = landed(folder.path(), &[&tip]);
    assert_eq!(answer["kind"], "unread", "{answer}");
}
