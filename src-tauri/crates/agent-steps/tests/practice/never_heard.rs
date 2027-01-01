//! Calls that begin and are never heard to end, as one that a rule or a hook of the person stopped. What
//! changes until the turn is over may be theirs.

use std::path::Path;

use agent_steps::{CallWrites, WatchedTalk};

use crate::stand_in::{Practice, desk_in, over, runs, sh, step_file, told};

fn begins(agent: &WatchedTalk, call: &str) {
    agent.before(call, &CallWrites::Anything);
}

/// The person adds a line to a file of the commit and makes one of their own.
fn person_writes(shop: &Path) {
    sh(
        shop,
        &format!("{}; echo mine > mine.txt", over("a.txt", 20, "PERSON")),
    );
}

fn stands_after_the_undo(practice: &Practice) {
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
    assert_eq!(practice.text("mine.txt"), "mine\n");
}

#[test]
fn what_is_saved_after_a_call_that_was_stopped_is_the_persons() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "stopped");
    person_writes(&shop);
    agent.ends();
    assert_eq!(
        told(&practice.steps()),
        (vec![], vec!["a.txt", "mine.txt"]),
        "named, as nobody knows"
    );
    stands_after_the_undo(&practice);
}

#[test]
fn nor_is_it_of_the_calls_that_come_before_and_after_it() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "stopped");
    runs(&agent, &shop, "echo ours > one.txt");
    person_writes(&shop);
    runs(&agent, &shop, "echo ours > two.txt");
    sh(&shop, "echo mine > late.txt");
    agent.ends();
    assert_eq!(
        told(&practice.steps()),
        (
            vec!["one.txt", "two.txt"],
            vec!["a.txt", "mine.txt", "late.txt"]
        )
    );
    stands_after_the_undo(&practice);
    assert_eq!(practice.text("late.txt"), "mine\n");
    assert!(!shop.join("one.txt").exists() && !shop.join("two.txt").exists());
}

#[test]
fn a_tool_that_was_stopped_did_not_write_the_file_it_named() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    let writes = CallWrites::These(vec!["a.txt".into()]);
    agent.before("stopped", &writes);
    person_writes(&shop);
    agent.ends();
    assert_eq!(told(&practice.steps()), (vec![], vec!["a.txt"]));
    agent.before("failed", &writes);
    sh(&shop, &over("a.txt", 22, "PERSON"));
    agent.may_have_run("failed");
    stands_after_the_undo(&practice);
}

#[test]
fn calls_that_run_side_by_side_keep_their_undo() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "one");
    sh(&shop, "echo 1 > one.txt");
    begins(&agent, "two");
    sh(&shop, &over("a.txt", 3, "CLAUDE"));
    sh(&shop, "echo 2 >> one.txt");
    let so_far = practice.steps();
    assert_eq!(told(&so_far), (vec![], vec!["one.txt"]), "until it is over");
    begins(&agent, "three");
    agent.ended("two");
    sh(&shop, "echo 3 >> one.txt");
    agent.ended("one");
    sh(&shop, "echo 4 > four.txt");
    agent.ended("three");
    let steps = practice.steps();
    let (mut files, left) = told(&steps);
    files.sort_unstable();
    files.dedup();
    assert_eq!(
        (files, left),
        (vec!["a.txt", "four.txt", "one.txt"], vec![])
    );
    // The order they were written in is kept when the app is opened again.
    drop(agent);
    let steps = practice.steps();
    let again = practice.opened_again();
    assert_eq!(again.steps(), steps);
    again.take(&again.of("claude"));
    assert_eq!(again.status(), "");
}

#[test]
fn a_call_beside_one_that_was_stopped_keeps_its_own() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "runs");
    begins(&agent, "stopped");
    sh(&shop, "echo ours > ours.txt");
    agent.ended("runs");
    person_writes(&shop);
    agent.ends();
    assert_eq!(
        told(&practice.steps()),
        (vec!["ours.txt"], vec!["a.txt", "mine.txt"])
    );
}

#[test]
fn what_is_known_to_have_been_refused_leaves_no_word() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "refused");
    person_writes(&shop);
    begins(&agent, "read");
    agent.never_ran("refused");
    agent.ended("read");
    assert_eq!(practice.steps(), []);
    let again = practice.opened_again();
    assert_eq!(again.steps(), []);
}

#[test]
fn a_call_that_turns_out_to_be_asked_about_wrote_nothing_until_then() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "asked");
    person_writes(&shop);
    begins(&agent, "read");
    agent.ended("read");
    agent.asks(Some("asked"));
    agent.goes_on(Some("asked"));
    sh(&shop, "echo ours > ours.txt");
    agent.ended("asked");
    stands_after_the_undo(&practice);
    assert!(!shop.join("ours.txt").exists());
}

#[test]
fn an_end_that_was_heard_late_says_when_it_was() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "call");
    sh(&shop, "echo ours > ours.txt");
    std::thread::sleep(std::time::Duration::from_millis(30));
    let ended = crate::stand_in::now();
    std::thread::sleep(std::time::Duration::from_millis(30));
    person_writes(&shop);
    begins(&agent, "next");
    agent.ended_at("call", ended);
    agent.ended("next");
    assert_eq!(
        told(&practice.steps()),
        (vec!["ours.txt"], vec!["a.txt", "mine.txt"])
    );
    stands_after_the_undo(&practice);
}

#[test]
fn atlas_that_ends_in_between_leaves_what_was_not_proven() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "call");
    person_writes(&shop);
    begins(&agent, "beside");
    // Whatever is told later comes to the first one alone.
    let later = practice.root.path().join("later");
    std::fs::create_dir(&later).unwrap();
    sh(practice.root.path(), "cp -R kept later/kept");
    let steps = desk_in(&later).steps(&shop.join(".git"));
    assert_eq!(told(&steps), (vec![], vec!["a.txt", "mine.txt"]));
}

#[derive(Debug, Clone, Copy)]
enum Drops {
    TheAgent,
    ThePerson,
    WhileAtlasIsClosed,
}

/// The person keeps lines elsewhere, an agent fetches them, and then the place they came from goes.
#[test]
fn text_whose_other_home_went_is_not_taken_out_of_the_last_one() {
    let stash = "git stash -q";
    let branch = "git switch -qc mine; git commit -qam mine; git switch -q main";
    let fetched = [
        (stash, "git stash apply -q", "git stash drop -q"),
        (branch, "git merge -q --squash mine", "git branch -qD mine"),
        (branch, "git checkout -q mine -- .", "git branch -qD mine"),
        (
            branch,
            "git checkout -q mine -- .; git branch -qD mine",
            "true",
        ),
    ];
    for (keeps, fetches, drops) in fetched {
        for who_drops in [Drops::TheAgent, Drops::ThePerson, Drops::WhileAtlasIsClosed] {
            let mut practice = Practice::new();
            let shop = practice.shop();
            let agent = practice.agent("claude", &shop);
            sh(&shop, &over("a.txt", 20, "PERSON"));
            sh(&shop, keeps);
            runs(&agent, &shop, &over("b.txt", 3, "CLAUDE"));
            runs(&agent, &shop, fetches);
            match who_drops {
                Drops::TheAgent => runs(&agent, &shop, drops),
                Drops::ThePerson => drop(sh(&shop, drops)),
                Drops::WhileAtlasIsClosed => {
                    drop(agent);
                    practice = practice.opened_again_after(drops);
                }
            }
            practice.take(&practice.of("claude"));
            let text = practice.text("a.txt");
            assert!(text.contains("PERSON"), "{fetches}, {drops}, {who_drops:?}");
            assert!(!practice.text("b.txt").contains("CLAUDE"));
            let steps = practice.steps();
            assert!(told(&steps).1.contains(&"a.txt"), "it is named: {fetches}");
        }
    }
}

#[test]
fn a_branch_that_was_merged_leaves_the_undo_of_what_was_done_since() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "git switch -qc feature");
    runs(&agent, &shop, &over("a.txt", 3, "CLAUDE"));
    runs(&agent, &shop, "git commit -qam feature; git switch -q main");
    runs(
        &agent,
        &shop,
        "git merge -q feature; git branch -qd feature",
    );
    practice.take(&practice.of("claude"));
    assert!(!practice.text("a.txt").contains("CLAUDE"));
}

#[test]
fn a_line_of_the_person_that_an_agent_threw_away_comes_back() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "echo CLAUDE >> a.txt");
    sh(&shop, "(echo PERSON; cat a.txt) > x.tmp; mv x.tmp a.txt");
    runs(&agent, &shop, "git checkout -q -- a.txt");
    assert!(!practice.text("a.txt").contains("PERSON"));
    practice.take(&practice.of("claude"));
    let text = practice.text("a.txt");
    assert!(text.contains("PERSON") && !text.contains("CLAUDE"));
}

#[test]
fn a_stash_of_which_git_kept_nothing_leaves_every_file_since() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sh(&shop, &over("a.txt", 20, "PERSON"));
    sh(&shop, "git stash -q");
    runs(&agent, &shop, "git stash apply -q");
    drop(agent);
    let practice = practice.opened_again_after(
        "git stash drop -q; git reflog expire --expire=now --all; git gc -q --prune=now",
    );
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
}

/// Where Atlas has no list of the stashes from before, each may have gone.
#[test]
fn a_list_of_stashes_that_cannot_be_read_puts_every_step_in_doubt() {
    let lost: [fn(&serde_json::Value) -> String; 4] = [
        |_| "{".to_owned(),
        |_| String::new(),
        |place| {
            place
                .to_string()
                .replacen("\"format\":1", "\"format\":99", 1)
        },
        |place| {
            let mut place = place.clone();
            place["homes"].take();
            place.to_string()
        },
    ];
    for (index, lost) in lost.iter().enumerate() {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        sh(&shop, &over("a.txt", 20, "PERSON"));
        sh(&shop, "git stash -q");
        runs(&agent, &shop, "git stash apply -q");
        drop(agent);
        let kept = step_file(&practice).with_file_name("repository.json");
        let place = std::fs::read_to_string(&kept).unwrap();
        std::fs::write(&kept, lost(&serde_json::from_str(&place).unwrap())).unwrap();
        let practice = practice.opened_again_after("git stash drop -q");
        practice.take(&practice.of("claude"));
        assert!(practice.text("a.txt").contains("PERSON"), "case {index}");
    }
}

#[test]
fn a_repository_said_in_another_way_keeps_its_list_of_stashes() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sh(&shop, &over("a.txt", 20, "PERSON"));
    sh(&shop, "git stash -q");
    runs(&agent, &shop, "git stash apply -q");
    runs(&agent, &shop, "echo ours > ours.txt");
    drop(agent);
    let kept = step_file(&practice).with_file_name("repository.json");
    let mut place: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&kept).unwrap()).unwrap();
    place["shared"] = "/another/spelling/.git".into();
    std::fs::write(&kept, place.to_string()).unwrap();
    let practice = practice.opened_again_after("git stash drop -q");
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
    assert!(!practice.shop().join("ours.txt").exists());
}

/// A tag, a branch of a remote and what is checked out alone may go without a word.
#[test]
fn a_branch_that_only_something_else_held_is_missed_at_once() {
    for (holds, goes) in [
        ("git tag held mine", "git tag -d held"),
        (
            "git update-ref refs/remotes/origin/mine mine",
            "git update-ref -d refs/remotes/origin/mine",
        ),
        ("git switch -q --detach mine", "git switch -q main"),
    ] {
        let practice = Practice::new();
        let shop = practice.shop();
        let agent = practice.agent("claude", &shop);
        sh(
            &shop,
            "git switch -qc mine; echo PERSON >> a.txt; git commit -qam mine; git switch -q main",
        );
        runs(&agent, &shop, "git checkout -q mine -- a.txt");
        sh(
            &shop,
            &format!("git commit -qm fetched; {holds}; git branch -qD mine"),
        );
        runs(&agent, &shop, "echo ours > ours.txt");
        sh(&shop, goes);
        runs(&agent, &shop, "echo ours > more.txt");
        practice.take(&practice.of("claude"));
        assert!(practice.text("a.txt").contains("PERSON"), "{holds}");
        assert!(!shop.join("more.txt").exists(), "{holds}");
    }
}

/// As after a clean-up. The next call waits for the look, so Git is not asked about each.
#[test]
fn many_branches_that_go_at_once_hold_no_call_up() {
    let practice = Practice::new();
    let shop = practice.shop();
    sh(
        &shop,
        "git switch -qc fetched; echo PERSON >> a.txt; git commit -qam person; git switch -q main; \
         for n in $(seq 100); do \
           git branch \"old-$n\" \"$(git commit-tree -p HEAD -m \"$n\" 'fetched^{tree}')\"; \
         done",
    );
    let agent = practice.agent("claude", &shop);
    runs(&agent, &shop, "git checkout -q fetched -- a.txt");
    sh(&shop, "git branch | grep -v main | xargs git branch -qD");
    let began = std::time::Instant::now();
    runs(&agent, &shop, "echo ours > ours.txt");
    let took = began.elapsed();
    assert!(took < std::time::Duration::from_secs(1), "{took:?}");
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
    assert!(!shop.join("ours.txt").exists());
}

#[test]
fn a_stash_whose_files_cannot_be_read_holds_no_undo_up() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sh(&shop, &over("a.txt", 20, "PERSON"));
    sh(&shop, "git stash -q");
    runs(&agent, &shop, "git stash apply -q");
    sh(
        &shop,
        "tree=$(git rev-parse 'stash^{tree}'); git stash drop -q; \
         rm -f \".git/objects/$(echo $tree | cut -c1-2)/$(echo $tree | cut -c3-)\"",
    );
    runs(&agent, &shop, "echo ours > ours.txt");
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
    assert!(!shop.join("ours.txt").exists());
}

#[test]
fn what_an_agent_did_on_a_branch_keeps_its_undo_once_that_is_squash_merged() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sh(&shop, "git switch -qc feature");
    let in_one = format!("{}; git commit -qam feature", over("a.txt", 3, "CLAUDE"));
    runs(&agent, &shop, &in_one);
    sh(
        &shop,
        "git switch -q main; git merge -q --squash feature; git commit -qm all; git branch -qD feature",
    );
    practice.take(&practice.of("claude"));
    assert!(!practice.text("a.txt").contains("CLAUDE"));
}

#[test]
fn a_line_that_an_agent_put_in_a_stash_and_dropped_later_comes_back() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    sh(&shop, "echo PERSON >> a.txt");
    runs(&agent, &shop, "git stash -q");
    runs(&agent, &shop, "git stash drop -q");
    assert!(!practice.text("a.txt").contains("PERSON"));
    practice.take(&practice.of("claude"));
    assert!(practice.text("a.txt").contains("PERSON"));
}

#[test]
fn an_answer_in_atlas_after_a_key_leaves_what_came_between_to_the_person() {
    let practice = Practice::new();
    let shop = practice.shop();
    let agent = practice.agent("claude", &shop);
    begins(&agent, "asked");
    agent.asks(Some("asked"));
    let _ = agent.may_go_on(&["asked"], crate::stand_in::held_key());
    std::thread::sleep(std::time::Duration::from_millis(30));
    person_writes(&shop);
    agent.goes_on(Some("asked"));
    sh(&shop, "echo ours > ours.txt");
    agent.ended("asked");
    stands_after_the_undo(&practice);
    assert!(!shop.join("ours.txt").exists());
}
