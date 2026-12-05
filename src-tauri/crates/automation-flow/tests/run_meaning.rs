//! What a run means, as the judge and the sentence read it: whether a send asks first, and
//! whether a picked block has surely run.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test fails by panicking"
)]

use automation_flow::{judge, sentence_parts, BlockId, FolderKind, Refusal, WayPart};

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
const POST: &str =
    "  - id: post\n    kind: connect\n    action: send\n    service: chat\n    to: general\n    text: Hello\n";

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
