//! One small file for each refusal kind the other tests do not reach, each answered with exactly
//! that refusal (or holding it, where one fault also leaves a block unreached).

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test fails by panicking"
)]

use automation_flow::{
    BlockId, Field, FolderKind, MOST_BLOCKS, Refusal, ResultShape, Unreadable, judge,
};

const ORGANIZATION: FolderKind = FolderKind::Organization;

fn id(text: &str) -> BlockId {
    BlockId::parse(text).unwrap()
}

fn refusals_of(text: impl Into<Vec<u8>>) -> Vec<Refusal> {
    judge(text, ORGANIZATION).err().unwrap_or_default()
}

fn file(blocks: &[&str], lines: &[&str], sections: &[&str]) -> String {
    let mut text = format!("---\ntitle: A test\nblocks:\n{}lines:\n", blocks.concat());
    if lines.is_empty() {
        text = text.replace("lines:\n", "lines: []\n");
    }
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
const READ: &str = "  - id: read\n    kind: read\n    what: new-sources\n";
const AI_TEXT: &str = "  - id: think\n    kind: ai-step\n    title: Think\n    result: text\n";
const ASK: &str = "  - id: ask\n    kind: ask-me\n    question: Go on?\n";

fn unreadable(reason: Unreadable) -> Vec<Refusal> {
    vec![Refusal::Unreadable { reason }]
}

#[test]
fn a_file_that_cannot_be_read_says_why() {
    assert_eq!(
        refusals_of(b"---\ntitle: \xff\n---\n".to_vec()),
        unreadable(Unreadable::NotUtf8)
    );
    assert_eq!(
        refusals_of("Just prose.\n"),
        unreadable(Unreadable::NoFrontmatter)
    );
    assert_eq!(
        refusals_of("---\ntitle: x\n"),
        unreadable(Unreadable::NeverCloses)
    );
    assert_eq!(
        refusals_of("---\ntitle: [x\n---\n"),
        unreadable(Unreadable::NotYaml)
    );
    assert_eq!(
        refusals_of("---\n- a\n- b\n---\n"),
        unreadable(Unreadable::NotAMap)
    );
    let large = format!(
        "---\ntitle: x\nnotes: \"{}\"\n---\n",
        "y".repeat(200 * 1024)
    );
    assert_eq!(refusals_of(large), unreadable(Unreadable::TooLarge));
    assert_eq!(
        refusals_of("---\ntitle: x\n...\nblocks: []\n---\n"),
        unreadable(Unreadable::SeveralDocuments)
    );
}

#[test]
fn a_repeated_key_is_refused_at_the_top_and_in_a_block() {
    assert_eq!(
        refusals_of("---\ntitle: One\ntitle: Two\nblocks: []\nlines: []\n---\n"),
        unreadable(Unreadable::NotYaml)
    );
    let repeated_field = file(
        &[
            START,
            "  - id: post\n    kind: connect\n    action: send\n    service: chat\n    to: general\n    to: everyone\n    text: Hi\n",
        ],
        &["go -> post"],
        &[],
    );
    assert_eq!(refusals_of(repeated_field), unreadable(Unreadable::NotYaml));
}

#[test]
fn the_file_level_refusals() {
    assert_eq!(
        refusals_of(file(&[START], &[], &[]).replace("title: A test\n", "")),
        [Refusal::MissingTitle]
    );
    assert_eq!(
        refusals_of("---\ntitle: A test\nblocks: one block\nlines: []\n---\n"),
        [
            Refusal::NotAList {
                key: "blocks".into()
            },
            Refusal::NoStart
        ]
    );
    let many: String = (0..=MOST_BLOCKS)
        .map(|at| format!("  - id: b{at}\n    kind: ask-me\n    question: Q\n"))
        .collect();
    assert_eq!(
        refusals_of(format!("---\ntitle: Many\nblocks:\n{many}lines: []\n---\n")),
        [Refusal::TooManyBlocks { most: MOST_BLOCKS }]
    );
}

#[test]
fn the_block_level_refusals() {
    let text = file(&[START, "  - just words\n"], &[], &[]);
    assert_eq!(refusals_of(text), [Refusal::BlockNotAMap { index: 1 }]);
    let text = file(
        &[
            START,
            "  - id: ask\n    kind: ask-me\n    question: [one, two]\n",
        ],
        &["go -> ask"],
        &[],
    );
    assert_eq!(
        refusals_of(text),
        [Refusal::FieldNotText {
            block: id("ask"),
            field: Field::Question
        }]
    );
    let text = file(
        &[
            START,
            READ,
            "  - id: fork\n    kind: branch\n    test: list-empty\n    subject: the ${read}\n",
        ],
        &["go -> read", "read -> fork"],
        &[],
    );
    assert_eq!(
        refusals_of(text),
        [Refusal::NotOnePick {
            block: id("fork"),
            field: Field::Subject
        }]
    );
}

#[test]
fn the_line_refusals() {
    let lines = |lines: &[&str]| refusals_of(file(&[START, READ], lines, &[]));
    assert_eq!(
        lines(&["go -> read", "go => read"]),
        [Refusal::MalformedLine { index: 1 }]
    );
    assert_eq!(
        lines(&["go -> read", "go -> read"]),
        [Refusal::RepeatedLine { index: 1 }]
    );
    // The line back into the Start also closes a loop, which is refused beside it.
    assert!(
        lines(&["go -> read", "read -> go"]).contains(&Refusal::LineIntoStart { block: id("go") })
    );
}

#[test]
fn the_section_refusals() {
    let blocks = [START, READ, AI_TEXT];
    let lines = ["go -> read", "read -> think"];
    let repeated = file(&blocks, &lines, &["think", "think"]);
    assert_eq!(
        refusals_of(repeated),
        [Refusal::RepeatedSection {
            heading: "think".into()
        }]
    );
    let open = format!("{}\n```\nleft open\n", file(&blocks, &lines, &["think"]));
    assert_eq!(
        refusals_of(open),
        [Refusal::UnclosedFence {
            heading: "think".into()
        }]
    );
    let closed = format!(
        "{}\n````\n```\n## not a heading\n````\n",
        file(&blocks, &lines, &["think"])
    );
    assert_eq!(refusals_of(closed), []);
}

#[test]
fn a_fetched_read_names_a_fetch() {
    let text = file(
        &[
            START,
            AI_TEXT,
            "  - id: got\n    kind: read\n    what: fetched\n    from: ${think}\n",
        ],
        &["go -> think", "think -> got"],
        &["think"],
    );
    assert_eq!(
        refusals_of(text),
        [Refusal::NotAFetch {
            block: id("got"),
            pick: id("think")
        }]
    );
}

#[test]
fn a_destination_refuses_a_pick_however_it_is_written() {
    let post = |fields: &str| {
        file(
            &[
                START,
                AI_TEXT,
                &format!("  - id: post\n    kind: connect\n{fields}"),
            ],
            &["go -> think", "think -> post"],
            &["think"],
        )
    };
    let picked = |field| {
        vec![Refusal::DestinationIsPick {
            block: id("post"),
            field,
        }]
    };
    for (fields, field) in [
        (
            "    action: send\n    service: ${think}\n    to: general\n    text: Hi\n",
            Field::Service,
        ),
        (
            "    action: send\n    service: chat\n    to: \"${think}\"\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: send\n    service: chat\n    to: '${think}'\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: send\n    service: chat\n    to: |\n      ${think}\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: send\n    service: chat\n    to: >-\n      the\n      ${think}\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: fetch\n    service: tickets\n    from: ${think}\n",
            Field::From,
        ),
    ] {
        assert_eq!(refusals_of(post(fields)), picked(field), "{fields}");
    }
}

#[test]
fn a_pick_in_a_multi_line_text_is_still_read_as_a_pick() {
    let text = file(
        &[
            START,
            "  - id: ask\n    kind: ask-me\n    question: |\n      Send\n      ${later}?\n",
            "  - id: later\n    kind: read\n    what: new-sources\n",
        ],
        &["go -> ask", "ask -> later"],
        &[],
    );
    assert_eq!(
        refusals_of(text),
        [Refusal::PickNotBefore {
            block: id("ask"),
            field: Field::Question,
            pick: id("later")
        }]
    );
}

#[test]
fn a_pick_must_name_a_result_of_the_shape_its_field_needs() {
    let each = |over: &str| {
        file(
            &[
                START,
                READ,
                AI_TEXT,
                ASK,
                &format!("  - id: each\n    kind: for-each\n    over: {over}\n    cap: 10\n"),
                "  - id: today\n    kind: make\n    what: today-line\n    content: ${each}\n",
            ],
            &[
                "go -> read",
                "read -> think",
                "think -> ask",
                "ask -> each",
                "each.body -> today",
            ],
            &["think"],
        )
    };
    assert_eq!(refusals_of(each("${read}")), []);
    let wrong = |pick: &str, needs| {
        vec![Refusal::PickWrongShape {
            block: id("each"),
            field: Field::Over,
            pick: id(pick),
            needs,
        }]
    };
    assert_eq!(
        refusals_of(each("${ask}")),
        wrong("ask", Some(ResultShape::List))
    );
    assert_eq!(
        refusals_of(each("${think}")),
        wrong("think", Some(ResultShape::List))
    );
    let content_of_start = file(
        &[
            START,
            "  - id: today\n    kind: make\n    what: today-line\n    content: ${go}\n",
        ],
        &["go -> today"],
        &[],
    );
    assert_eq!(
        refusals_of(content_of_start),
        [Refusal::PickWrongShape {
            block: id("today"),
            field: Field::Content,
            pick: id("go"),
            needs: None,
        }]
    );
}
