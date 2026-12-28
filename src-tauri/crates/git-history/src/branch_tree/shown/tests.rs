use std::path::Path;

use serde_json::{Value, json};

use crate::operations::{BranchLine, BranchTree};
use crate::reads::Reads;
use atlas_contract::{Budget, Fetch, Fetches};
use shown_changes::test_support::of_a_person::Planted;

thread_local! {
    /// Of one test.
    static READS: Reads = Reads::default();
}

fn answer(folder: &Path) -> Value {
    READS.with(|reads| answer_of(reads, folder))
}

fn answer_of(reads: &Reads, folder: &Path) -> Value {
    let input = serde_json::from_value(json!({ "vaultPath": folder })).unwrap();
    let budget = Budget::of(BranchTree::DEADLINE);
    let answer = Fetches::<BranchTree>::fetch(reads, input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

fn line(folder: &Path, hash: &Value, skip: u32, take: u32) -> Value {
    let input = json!({ "vaultPath": folder, "hash": hash, "skip": skip, "take": take });
    let budget = Budget::of(BranchLine::DEADLINE);
    let input = serde_json::from_value(input).unwrap();
    let answer = READS.with(|reads| Fetches::<BranchLine>::fetch(reads, input, &budget));
    serde_json::to_value(answer.unwrap()).unwrap()
}

const MINA: [&str; 4] = ["-c", "user.name=Mina", "-c", "user.email=mina@x.example"];

fn commit(planted: &Planted, message: &str) -> String {
    let made = ["commit", "-q", "--allow-empty", "-m", message];
    planted.git(&[&MINA[..], &made].concat());
    planted.git(&["rev-parse", "HEAD"])
}

fn merge(planted: &Planted, branch: &str) -> String {
    let merged = ["merge", "-q", "--no-ff", "--no-edit", branch];
    planted.git(&[&MINA[..], &merged].concat());
    planted.git(&["rev-parse", "HEAD"])
}

fn tree(folder: &Path) -> Value {
    let answer = answer(folder);
    assert_eq!(answer["kind"], "read", "{answer}");
    answer["tree"].clone()
}

/// Where each twig hangs, with its names, its commits and its rows.
fn twigs(tree: &Value) -> Vec<Value> {
    let places = tree["places"].as_array().unwrap().iter();
    let twigs = places.flat_map(|place| {
        let folded = place["folded"].as_array().unwrap().iter();
        let all = place["twigs"].as_array().unwrap().iter().chain(folded);
        all.map(|twig| json!([place["on"], twig["names"], twig["commits"], twig["rows"]]))
    });
    twigs.collect()
}

fn titles(answer: &Value) -> Vec<&str> {
    let commits = answer["commits"].as_array().unwrap().iter();
    commits
        .map(|commit| commit["subject"].as_str().unwrap())
        .collect()
}

fn on(line: &str, hash: &str) -> Value {
    json!({ "kind": line, "hash": hash })
}

/// `main` with two commits and a merge of `merged`; `topic` and `twin` with two from the first;
/// `mine`, checked out, with two and `inner` on the first of them.
fn with_branches(label: &str) -> (Planted, [String; 4]) {
    let planted = Planted::new(label);
    let first = commit(&planted, "first");
    planted.git(&["switch", "-q", "-c", "merged"]);
    commit(&planted, "merged work");
    planted.git(&["switch", "-q", "-c", "topic", "main"]);
    commit(&planted, "topic one");
    commit(&planted, "topic two");
    planted.git(&["branch", "twin"]);
    planted.git(&["switch", "-q", "main"]);
    let second = commit(&planted, "second");
    let landed = merge(&planted, "merged");
    planted.git(&["switch", "-q", "-c", "mine"]);
    commit(&planted, "mine one");
    planted.git(&["branch", "inner"]);
    let mine = commit(&planted, "mine two");
    (planted, [first, second, landed, mine])
}

#[test]
fn the_tree_names_every_branch_with_the_titles_it_draws() {
    let (planted, [first, second, landed, mine]) = with_branches("tree-whole");
    let tree = tree(&planted.work);
    assert_eq!(tree["trunk"]["name"], "main");
    assert_eq!(tree["trunk"]["rows"], json!([landed, second, first]));
    assert_eq!(tree["commits"][&landed]["brought"], 1);
    assert_eq!(tree["mine"]["checkedOut"], "mine");
    assert_eq!(tree["mine"]["hash"], mine.as_str());
    assert_eq!(tree["mine"]["commits"], 2);
    assert_eq!(tree["mine"]["below"], json!({ "rows": 0, "commits": 0 }));
    assert_eq!(tree["mine"]["meets"], landed.as_str());
    assert_eq!(
        twigs(&tree),
        [json!([on("trunk", &first), ["topic", "twin"], 2, 2])]
    );
    let shows = tree["places"][0]["twigs"][0]["shows"].as_str().unwrap();
    assert_eq!(tree["commits"][shows]["subject"], "topic two");
    let inside = tree["inside"].as_array().unwrap().iter();
    let inside: Vec<Value> = inside
        .map(|it| json!([it["names"], it["holder"], it["by"]]))
        .collect();
    assert_eq!(
        inside,
        [
            json!([["inner"], "mine", null]),
            json!([["merged"], "main", landed])
        ]
    );
}

#[test]
fn a_line_opens_to_its_rows_and_says_when_it_has_moved() {
    let (planted, [.., mine]) = with_branches("tree-line");
    let topic = json!(planted.git(&["rev-parse", "topic"]));
    let missing = json!("1".repeat(40));
    tree(&planted.work);
    let first = line(&planted.work, &topic, 0, 1);
    assert_eq!(titles(&first), ["topic two"]);
    assert_eq!(first["below"], json!({ "rows": 1, "commits": 1 }));
    let rest = line(&planted.work, &topic, 1, 200);
    assert_eq!(titles(&rest), ["topic one"]);
    assert_eq!(rest["below"], json!({ "rows": 0, "commits": 0 }));
    let past_the_end = line(&planted.work, &json!(mine), 9, 200);
    assert_eq!(past_the_end["commits"], json!([]));
    assert_eq!(line(&planted.work, &missing, 0, 1)["kind"], "moved");
}

#[test]
fn an_answer_that_was_kept_follows_every_move() {
    let (planted, [_, second, landed, _]) = with_branches("tree-kept");
    let told_anew = || {
        let kept = tree(&planted.work);
        let anew = answer_of(&Reads::default(), &planted.work);
        assert_eq!(kept, anew["tree"]);
        kept
    };
    told_anew();
    commit(&planted, "mine three");
    assert_eq!(told_anew()["mine"]["commits"], 3);
    planted.git(&["branch", "-q", "-D", "twin"]);
    assert_eq!(twigs(&told_anew())[0][1], json!(["topic"]));
    planted.git(&["tag", "v1", &landed]);
    assert_eq!(told_anew()["commits"][&landed]["tags"], json!(["v1"]));
    planted.git(&["branch", "-q", "-f", "main", &second]);
    assert_eq!(told_anew()["mine"]["meets"], second.as_str());
    planted.git(&["switch", "-q", "topic"]);
    let on_topic = told_anew();
    assert_eq!(on_topic["mine"]["checkedOut"], "topic");
    assert_eq!(twigs(&on_topic)[0][1], json!(["mine"]));
}

#[test]
fn the_trunk_that_is_checked_out_is_my_line() {
    let (planted, [_, _, landed, _]) = with_branches("tree-on-main");
    planted.git(&["switch", "-q", "main"]);
    let tree = tree(&planted.work);
    assert_eq!(tree["mine"]["hash"], tree["trunk"]["hash"]);
    assert_eq!(tree["mine"]["rows"], json!([]));
    assert_eq!(tree["mine"]["names"], json!(["main"]));
    assert_eq!(
        twigs(&tree)[0],
        json!([on("trunk", &landed), ["mine"], 2, 2])
    );
}

#[test]
fn a_detached_head_has_a_line_without_a_name() {
    let (planted, [_, _, landed, mine]) = with_branches("tree-detached");
    planted.git(&["switch", "-q", "--detach"]);
    commit(&planted, "loose");
    let tree = tree(&planted.work);
    assert_eq!(tree["mine"]["checkedOut"], Value::Null);
    assert_eq!(tree["mine"]["names"], json!([]));
    assert_eq!(tree["mine"]["commits"], 3);
    assert_eq!(tree["mine"]["meets"], landed.as_str());
    let inside = tree["inside"].as_array().unwrap().iter();
    let mine = inside
        .clone()
        .find(|it| it["hash"] == mine.as_str())
        .unwrap();
    assert_eq!(mine["holder"], Value::Null);
}

#[test]
fn without_a_default_branch_the_checked_out_one_is_the_trunk() {
    let (planted, _) = with_branches("tree-no-default");
    planted.git(&["branch", "-q", "-m", "main", "stable"]);
    let of_branch = tree(&planted.work);
    assert_eq!(of_branch["trunk"]["name"], "mine");
    assert_eq!(of_branch["trunk"]["against"], Value::Null);
    assert_eq!(of_branch["trunk"]["hash"], of_branch["mine"]["hash"]);
    assert_eq!(twigs(&of_branch).len(), 1);
    planted.git(&["switch", "-q", "--detach"]);
    let detached = tree(&planted.work);
    assert_eq!(detached["trunk"]["name"], Value::Null);
    assert_eq!(detached["trunk"]["names"], json!(["mine"]));
}

#[test]
fn a_repository_with_one_commit_or_none_has_an_answer() {
    let planted = Planted::new("tree-first");
    let empty = json!({ "kind": "unread", "why": "no-history" });
    assert_eq!(answer(&planted.work), empty);
    let first = commit(&planted, "first");
    let one = tree(&planted.work);
    assert_eq!(one["trunk"]["rows"], json!([first]));
    assert_eq!(one["mine"]["hash"], first.as_str());
    assert_eq!(one["places"], json!([]));
    planted.git(&["switch", "-q", "--orphan", "fresh"]);
    let unborn = tree(&planted.work);
    assert_eq!(unborn["mine"], Value::Null);
    assert_eq!(unborn["trunk"]["name"], "main");
    commit(&planted, "nothing shared");
    let apart = tree(&planted.work);
    assert_eq!(apart["mine"]["meets"], Value::Null);
    assert_eq!(apart["mine"]["commits"], 1);
    planted.git(&["switch", "-q", "main"]);
    let nothing = json!([{ "kind": "nothing" }, ["fresh"], 1, 1]);
    assert_eq!(twigs(&tree(&planted.work)), [nothing]);
}

#[test]
fn a_shallow_clone_says_what_it_does_not_know_and_a_partial_one_knows_all() {
    let (planted, _) = with_branches("tree-clones");
    planted.git(&["config", "uploadpack.allowFilter", "true"]);
    let from = format!("file://{}", planted.work.display());
    let clone = |name: &str, how: &str| {
        let folder = planted.top.join(name);
        let to = folder.to_string_lossy().into_owned();
        planted.git(&["clone", "-q", "--no-single-branch", how, &from, &to]);
        planted.git_in(&folder, &["remote", "set-head", "origin", "main"]);
        for branch in ["main", "topic"] {
            planted.git_in(
                &folder,
                &["branch", "-q", branch, &format!("origin/{branch}")],
            );
        }
        folder
    };
    let shallow = tree(&clone("shallow", "--depth=1"));
    assert_eq!(shallow["trunk"]["against"], "origin/main");
    let unknown = json!([{ "kind": "unknown" }, ["topic"], null, 1]);
    assert_eq!(twigs(&shallow), [unknown]);
    assert_eq!(shallow["mine"]["commits"], Value::Null);
    let partial = tree(&clone("partial", "--filter=blob:none"));
    assert_eq!(partial["mine"]["commits"], 2);
    assert_eq!(twigs(&partial)[0][2], 2);
}

#[test]
fn a_branch_whose_commit_is_not_here_hides_no_other() {
    let (planted, _) = with_branches("tree-broken");
    let whole = tree(&planted.work);
    let broken = planted.work.join(".git/refs/heads/broken");
    std::fs::write(broken, format!("{}\n", "1".repeat(40))).unwrap();
    let mut without = tree(&planted.work);
    assert_eq!(without["leftOut"], 1);
    without["leftOut"] = json!(0);
    assert_eq!(without, whole);
}

#[test]
fn a_local_default_branch_ahead_of_the_remotes_is_the_trunk() {
    let (planted, [first, _, landed, _]) = with_branches("tree-remote");
    planted.git(&["update-ref", "refs/remotes/origin/main", &first]);
    assert_eq!(tree(&planted.work)["trunk"]["against"], "main");
    planted.git(&["update-ref", "refs/remotes/origin/main", &landed]);
    assert_eq!(tree(&planted.work)["trunk"]["against"], "origin/main");
}
