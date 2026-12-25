//! What a run means, as the judge and the sentence read it: whether a send asks first, and
//! whether a picked block has surely run.

#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use automation_flow::{BlockId, FolderKind, Refusal, WayPart, judge, sentence_parts};

const ORGANIZATION: FolderKind = FolderKind::Organization;

fn id(text: &str) -> BlockId {
    BlockId::parse(text).unwrap()
}

fn file(blocks: &[&str], lines: &[&str], sections: &[&str]) -> String {
    let mut text = format!("---\ntitle: A test\nblocks:\n{}lines:\n", blocks.concat());
    for line in lines {
        text.push_str(&format!("  - {line}\n"));
    }
    text.push_str("---\n");
    for section in sections {
        text.push_str(&format!("\n## {section}\n\nDo the work.\n"));
    }
    text
}

const START: &str = "  - id: go\n    kind: start\n    when: by-hand\n";
const READ: &str = "  - id: r\n    kind: read\n    what: new-sources\n";
const ASK: &str = "  - id: ask\n    kind: ask-me\n    question: Send it?\n";
const POST: &str = "  - id: post\n    kind: connect\n    action: send\n    service: chat\n    to: general\n    text: Hello\n";

fn post_asks_first(lines: &[&str]) -> bool {
    let automation = judge(file(&[START, READ, ASK, POST], lines, &[]), ORGANIZATION).unwrap();
    let parts = sentence_parts(&automation);
    let sent = parts.ends.iter().find_map(|part| match part {
        WayPart::Sent { asks_first, .. } => Some(*asks_first),
        _ => None,
    });
    sent.unwrap()
}

#[test]
fn a_send_asks_first_only_when_every_way_to_it_passes_an_ask_me() {
    let asked = ["go -> r", "r -> ask", "ask -> post"];
    assert!(post_asks_first(&asked));
    let one_way_skips = ["go -> r", "r -> ask", "r -> post", "ask -> post"];
    let swapped = ["go -> r", "r -> post", "r -> ask", "ask -> post"];
    assert!(!post_asks_first(&one_way_skips));
    assert!(!post_asks_first(&swapped));
}

const FORK: &str = "  - id: fork\n    kind: branch\n    test: list-empty\n    subject: ${think}\n";
const EACH: &str = "  - id: each\n    kind: for-each\n    over: ${think}\n    cap: 5\n";

/// Whether the send on the No way of the one branch asks first, and the For each it runs in.
fn post_after_the_branch(blocks: &[&str], lines: &[&str]) -> (bool, Option<String>) {
    let automation = judge(file(blocks, lines, &["think"]), ORGANIZATION).unwrap();
    let parts = sentence_parts(&automation);
    let ways = parts.branches.iter().flat_map(|branch| &branch.no);
    let sent = ways.into_iter().find_map(|part| match part {
        WayPart::Sent {
            asks_first,
            for_each,
            ..
        } => Some((*asks_first, for_each.as_ref().map(ToString::to_string))),
        _ => None,
    });
    sent.unwrap()
}

#[test]
fn a_send_after_a_branch_keeps_the_ask_me_and_the_for_each_before_it() {
    let asked = [
        "go -> r",
        "r -> think",
        "think -> ask",
        "ask -> fork",
        "fork.no -> post",
    ];
    assert_eq!(
        post_after_the_branch(&[START, READ, AI_THINK, ASK, FORK, POST], &asked),
        (true, None)
    );
    let skipped = [&asked[..], &["think -> fork"]].concat();
    assert_eq!(
        post_after_the_branch(&[START, READ, AI_THINK, ASK, FORK, POST], &skipped),
        (false, None)
    );
    let in_each = [
        "go -> r",
        "r -> think",
        "think -> each",
        "each.body -> fork",
        "fork.no -> post",
    ];
    assert_eq!(
        post_after_the_branch(&[START, READ, AI_THINK, EACH, FORK, POST], &in_each),
        (false, Some("each".to_string()))
    );
}

const AI_THINK: &str = "  - id: think\n    kind: ai-step\n    title: Think\n    result: list\n";

fn refusals_of(text: &str) -> Vec<Refusal> {
    judge(text, ORGANIZATION).err().unwrap_or_default()
}

#[test]
fn a_join_both_ways_reach_has_surely_run_before_what_follows_it() {
    let blocks = [
        START,
        READ,
        AI_THINK,
        "  - id: fork\n    kind: branch\n    test: list-empty\n    subject: ${think}\n",
        "  - id: a\n    kind: read\n    what: record-around\n",
        "  - id: b\n    kind: read\n    what: named-file\n    file: notes.md\n",
        "  - id: j\n    kind: ai-step\n    title: Join\n    result: text\n",
        "  - id: out\n    kind: make\n    what: today-line\n    content: ${j}\n",
    ];
    let lines = [
        "go -> r",
        "r -> think",
        "think -> fork",
        "fork.yes -> a",
        "fork.no -> b",
        "a -> j",
        "b -> j",
        "j -> out",
    ];
    assert_eq!(refusals_of(&file(&blocks, &lines, &["think", "j"])), []);
}

#[test]
fn a_block_after_an_ask_me_may_not_have_run_where_another_way_skips_it() {
    let rec = "  - id: rec\n    kind: read\n    what: record-around\n";
    let out = |pick: &str| {
        format!("  - id: out\n    kind: make\n    what: today-line\n    content: ${{{pick}}}\n")
    };
    let lines = [
        "go -> r",
        "r -> ask",
        "ask -> rec",
        "rec -> think",
        "r -> think",
        "think -> out",
    ];
    let picking = |pick: &str| {
        file(
            &[START, READ, ASK, rec, AI_THINK, &out(pick)],
            &lines,
            &["think"],
        )
    };
    assert_eq!(refusals_of(&picking("think")), []);
    assert_eq!(
        refusals_of(&picking("rec")),
        [Refusal::PickNotBefore {
            block: id("out"),
            field: automation_flow::Field::Content,
            pick: id("rec"),
        }]
    );
}
