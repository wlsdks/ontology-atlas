//! The judge's refusals, one small file each, beside a neighbour it accepts; and a folder where a
//! malformed file and a valid one are both listed.

#![expect(
    clippy::disallowed_methods,
    clippy::unwrap_used,
    reason = "this test plants the files of a temporary folder, which the reader then walks; a helper outside a test may fail it"
)]

use automation_flow::{
    AUTOMATION_FILE_MAX_BYTES, Answer, BlockId, Exit, Field, FolderKind, MOST_AUTOMATIONS_LISTED,
    MOST_REFUSALS_PER_FILE, Refusal, Unreadable, judge, read_automations,
};
use confined_files::VaultRoot;

const ORGANIZATION: FolderKind = FolderKind::Organization;

fn id(text: &str) -> BlockId {
    BlockId::parse(text).unwrap()
}

/// A file from its block lines and line lines, with one AI step's section when `ai` names it.
fn file(blocks: &str, lines: &[&str], sections: &[&str]) -> String {
    let mut text = format!("---\ntitle: A test\nblocks:\n{blocks}");
    if lines.is_empty() {
        text.push_str("lines: []\n");
    } else {
        text.push_str("lines:\n");
        for line in lines {
            text.push_str(&format!("  - {line}\n"));
        }
    }
    text.push_str("---\n");
    for section in sections {
        text.push_str(&format!("\n## {section}\n\nDo the work.\n"));
    }
    text
}

const START: &str = "  - id: go\n    kind: start\n    when: by-hand\n";
const READ: &str = "  - id: read\n    kind: read\n    what: new-sources\n";
const AI: &str = "  - id: think\n    kind: ai-step\n    title: Think\n    result: list\n";
const BRANCH: &str =
    "  - id: fork\n    kind: branch\n    test: list-empty\n    subject: ${think}\n";
const TODAY: &str = "  - id: today\n    kind: make\n    what: today-line\n    content: ${think}\n";
const DRAFT: &str = "  - id: draft\n    kind: make\n    what: deliverable-draft\n    title: Draft\n    content: ${think}\n";
const ASK: &str = "  - id: ask\n    kind: ask-me\n    question: Go on?\n";

fn refusals_of(text: &str) -> Vec<Refusal> {
    judge(text, ORGANIZATION).err().unwrap_or_default()
}

#[test]
fn the_neighbour_every_case_starts_from_is_accepted() {
    let text = file(
        &[START, READ, AI, BRANCH, TODAY, ASK, DRAFT].concat(),
        &[
            "go -> read",
            "read -> think",
            "think -> fork",
            "fork.no -> today",
            "fork.yes -> ask",
            "ask -> draft",
        ],
        &["think"],
    );
    assert_eq!(refusals_of(&text), []);
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn each_refusal_names_the_block_and_the_field() {
    let chain = ["go -> read", "read -> think", "think -> today"];
    let ok_blocks = [START, READ, AI, TODAY].concat();
    let cases: Vec<(&str, String, Vec<Refusal>)> = vec![
        (
            "an unknown block kind",
            file(&[START, "  - id: wait\n    kind: sleep\n"].concat(), &["go -> wait"], &[]),
            vec![Refusal::UnknownKind { block: id("wait"), kind: Some("sleep".into()) }],
        ),
        (
            "an unknown field",
            file(&[START, "  - id: read\n    kind: read\n    what: new-sources\n    colour: red\n"].concat(), &["go -> read"], &[]),
            vec![Refusal::UnknownField { block: id("read"), field: "colour".into() }],
        ),
        (
            "an unknown choice",
            file(&[START, "  - id: read\n    kind: read\n    what: everything\n"].concat(), &["go -> read"], &[]),
            vec![Refusal::UnknownChoice { block: id("read"), field: Field::What, choice: "everything".into() }],
        ),
        (
            "a choice of the other kind of folder",
            file(&[START, "  - id: read\n    kind: read\n    what: changed-concepts\n"].concat(), &["go -> read"], &[]),
            vec![Refusal::ChoiceForOtherFolder { block: id("read"), field: Field::What, choice: "changed-concepts".into() }],
        ),
        (
            "a missing field",
            file(&[START, "  - id: ask\n    kind: ask-me\n"].concat(), &["go -> ask"], &[]),
            vec![Refusal::MissingField { block: id("ask"), field: Field::Question }],
        ),
        (
            "a missing id",
            file(&[START, "  - kind: ask-me\n    question: Go?\n"].concat(), &[], &[]),
            vec![Refusal::MissingId { index: 1 }],
        ),
        (
            "an id that is not a short word",
            file(&[START, "  - id: Ask Me\n    kind: ask-me\n    question: Go?\n"].concat(), &[], &[]),
            vec![Refusal::MalformedId { index: 1, id: "Ask Me".into() }],
        ),
        (
            "a repeated id",
            file(&[START, READ, READ].concat(), &["go -> read"], &[]),
            vec![Refusal::RepeatedId { block: id("read") }],
        ),
        (
            "a line to a block that does not exist",
            file(&[START, READ].concat(), &["go -> read", "read -> nowhere"], &[]),
            vec![Refusal::LineToUnknownBlock { index: 1, id: "nowhere".into() }],
        ),
        (
            "a line from a block that does not exist",
            file(&[START, READ].concat(), &["go -> read", "ghost -> read"], &[]),
            vec![Refusal::LineToUnknownBlock { index: 1, id: "ghost".into() }],
        ),
        ("no start", file(READ, &[], &[]), vec![Refusal::NoStart]),
        (
            "two starts",
            file(&[START, "  - id: again\n    kind: start\n    when: source-arrives\n", READ].concat(), &["go -> read", "again -> read"], &[]),
            vec![Refusal::MoreThanOneStart { blocks: vec![id("go"), id("again")] }],
        ),
        (
            "a block no line reaches",
            file(&[START, READ, ASK].concat(), &["go -> read"], &[]),
            vec![Refusal::Unreached { block: id("ask") }],
        ),
        (
            "a cycle",
            file(&[START, READ, ASK].concat(), &["go -> read", "read -> ask", "ask -> read"], &[]),
            vec![Refusal::Cycle { block: id("read") }, Refusal::Cycle { block: id("ask") }],
        ),
        (
            "a branch exit used twice",
            file(
                &[START, READ, AI, BRANCH, TODAY, ASK].concat(),
                &["go -> read", "read -> think", "think -> fork", "fork.yes -> today", "fork.yes -> ask"],
                &["think"],
            ),
            vec![Refusal::ExitUsedTwice { block: id("fork"), exit: Exit::Yes }],
        ),
        (
            "an exit the block does not have",
            file(&[START, READ, ASK].concat(), &["go -> read", "read.yes -> ask"], &[]),
            vec![Refusal::ExitNotOnBlock { block: id("read"), exit: Exit::Yes }, Refusal::Unreached { block: id("ask") }],
        ),
        (
            "an AI step with no instruction",
            file(&ok_blocks, &chain, &[]),
            vec![Refusal::MissingInstruction { block: id("think") }],
        ),
        (
            "a section no block owns",
            file(&ok_blocks, &chain, &["think", "read"]),
            vec![Refusal::SectionNoBlockOwns { heading: "read".into() }],
        ),
        (
            "a Make that is not the end of its path",
            file(&[START, READ, AI, TODAY, "  - id: more\n    kind: read\n    what: record-around\n"].concat(), &[&chain[..], &["today -> more"]].concat(), &["think"]),
            vec![Refusal::NotAnEnd { block: id("today"), next: id("more") }],
        ),
        (
            "an Ask me after a Make that leads anywhere but to an end",
            file(
                &[START, READ, AI, TODAY, ASK, "  - id: more\n    kind: read\n    what: record-around\n"].concat(),
                &[&chain[..], &["today -> ask", "ask -> more"]].concat(),
                &["think"],
            ),
            vec![Refusal::NotAnEnd { block: id("ask"), next: id("more") }],
        ),
        (
            "a pick of a block that comes after",
            file(
                &[START, "  - id: ask\n    kind: ask-me\n    question: About ${think}?\n", AI].concat(),
                &["go -> ask", "ask -> think"],
                &["think"],
            ),
            vec![Refusal::PickNotBefore { block: id("ask"), field: Field::Question, pick: id("think") }],
        ),
        (
            "a pick of a block on another way of a branch",
            file(
                &[START, READ, AI, BRANCH, DRAFT, "  - id: today\n    kind: make\n    what: today-line\n    content: ${draft}\n"].concat(),
                &["go -> read", "read -> think", "think -> fork", "fork.yes -> draft", "fork.no -> today"],
                &["think"],
            ),
            vec![Refusal::PickNotBefore { block: id("today"), field: Field::Content, pick: id("draft") }],
        ),
        (
            "a pick of a block that does not exist",
            file(&[START, "  - id: ask\n    kind: ask-me\n    question: About ${ghost}?\n"].concat(), &["go -> ask"], &[]),
            vec![Refusal::PickNamesUnknownBlock { block: id("ask"), field: Field::Question, pick: "ghost".into() }],
        ),
        (
            "a malformed pick",
            file(&[START, "  - id: ask\n    kind: ask-me\n    question: About ${think?\n"].concat(), &["go -> ask"], &[]),
            vec![Refusal::MalformedPick { block: id("ask"), field: Field::Question }],
        ),
        (
            "a For each body entered from outside",
            file(
                &[
                    START,
                    READ,
                    AI,
                    "  - id: each\n    kind: for-each\n    over: ${think}\n    cap: 5\n",
                    "  - id: today\n    kind: make\n    what: today-line\n    content: ${think}\n",
                ]
                .concat(),
                &["go -> read", "read -> think", "think -> each", "each.body -> today", "think -> today"],
                &["think"],
            ),
            vec![Refusal::EntersForEachBody { block: id("today"), for_each: id("each") }],
        ),
        (
            "an address in a send",
            file(
                &[START, "  - id: post\n    kind: connect\n    action: send-to-address\n    connection: https://hooks.example.com/in\n    text: Hello\n"].concat(),
                &["go -> post"],
                &[],
            ),
            vec![Refusal::AddressInFile { block: id("post"), field: Field::Connection }],
        ),
        (
            "an unreadable file",
            "title: no frontmatter\n".to_string(),
            vec![Refusal::Unreadable { reason: Unreadable::NoFrontmatter }],
        ),
        (
            "an unknown top-level key",
            file(START, &[], &[]).replace("title: A test\n", "title: A test\nenabled: true\n"),
            vec![Refusal::UnknownKey { key: "enabled".into() }],
        ),
    ];
    for (case, text, expected) in cases {
        assert_eq!(refusals_of(&text), expected, "{case}\n{text}");
    }
}

#[test]
fn a_send_whose_destination_is_a_pick_is_refused_and_a_typed_one_passes() {
    let send = |to: &str| {
        file(
            &[START, READ, AI, ASK, &format!("  - id: post\n    kind: connect\n    action: send\n    service: team chat\n    to: {to}\n    text: ${{think}}\n")].concat(),
            &["go -> read", "read -> think", "think -> ask", "ask -> post"],
            &["think"],
        )
    };
    assert_eq!(
        refusals_of(&send("${think}")),
        [Refusal::DestinationIsPick {
            block: id("post"),
            field: Field::To
        }]
    );
    assert_eq!(
        refusals_of(&send("\"#channel-${read}\"")),
        [Refusal::DestinationIsPick {
            block: id("post"),
            field: Field::To
        }]
    );
    assert_eq!(refusals_of(&send("\"#claims-pilot\"")), []);
    let address = file(
        &[START, "  - id: post\n    kind: connect\n    action: send-to-address\n    connection: team ${go}\n    text: Hi\n"].concat(),
        &["go -> post"],
        &[],
    );
    assert_eq!(
        refusals_of(&address),
        [Refusal::DestinationIsPick {
            block: id("post"),
            field: Field::Connection
        }]
    );
}

#[test]
fn a_folder_lists_a_malformed_file_beside_its_valid_neighbour() {
    let folder = tempfile::tempdir().unwrap();
    let automations = folder.path().join("automations");
    std::fs::create_dir_all(automations.join("drafts")).unwrap();
    std::fs::write(
        automations.join("broken.md"),
        file(&[START, READ].concat(), &["go -> nowhere"], &[]),
    )
    .unwrap();
    std::fs::write(
        automations.join("fine.md"),
        file(&[START, READ].concat(), &["go -> read"], &[]),
    )
    .unwrap();
    std::fs::write(automations.join("drafts/deeper.md"), "not an automation").unwrap();
    std::fs::write(folder.path().join("elsewhere.md"), "not an automation").unwrap();
    let root = VaultRoot::open(folder.path()).unwrap();
    let listing = read_automations(&root, ORGANIZATION);
    assert_eq!(listing.not_listed, 0);
    let listed = &listing.automations;
    let summary: Vec<(&str, &str, bool)> = listed
        .iter()
        .map(|item| {
            (
                item.path.as_str(),
                item.name.as_str(),
                matches!(item.answer, Answer::Judged { .. }),
            )
        })
        .collect();
    assert_eq!(
        summary,
        [
            ("automations/broken.md", "broken", false),
            ("automations/fine.md", "fine", true)
        ]
    );
    let Answer::Refused { refusals, more: 0 } = &listed[0].answer else {
        unreachable!()
    };
    assert_eq!(
        refusals,
        &[
            Refusal::LineToUnknownBlock {
                index: 0,
                id: "nowhere".into()
            },
            Refusal::Unreached { block: id("read") },
        ]
    );
}

fn refusals_in(kind: FolderKind, text: &str) -> Vec<Refusal> {
    judge(text, kind).err().unwrap_or_default()
}

/// A Markdown-file Make after the AI step `think`, writing `name` into `folder`.
fn markdown_file(folder: &str, name: &str) -> String {
    file(
        &[
            START,
            READ,
            AI,
            &format!(
                "  - id: page\n    kind: make\n    what: markdown-file\n    folder: {folder}\n    name: {name}\n    content: ${{think}}\n"
            ),
        ]
        .concat(),
        &["go -> read", "read -> think", "think -> page"],
        &["think"],
    )
}

#[test]
fn a_make_writes_one_safe_file_name_under_deliverables_only() {
    assert_eq!(
        refusals_of(&markdown_file("deliverables/handover", "${think}")),
        []
    );
    assert_eq!(
        refusals_of(&markdown_file("deliverables", "Notes ${think}")),
        []
    );
    let name = |field| Refusal::InvalidValue {
        block: id("page"),
        field,
    };
    let not_writable = Refusal::FolderNotWritable {
        block: id("page"),
        field: Field::Folder,
    };
    for (folder, file_name, expected) in [
        (
            "deliverables",
            "../../.git/hooks/post-merge",
            name(Field::Name),
        ),
        ("deliverables", "\".${think}\"", name(Field::Name)),
        ("deliverables", "nul", name(Field::Name)),
        ("deliverables", "\"a: b\"", name(Field::Name)),
        ("automations", "x", not_writable.clone()),
        ("organization/roles", "x", not_writable.clone()),
        ("sources", "x", not_writable),
        ("deliverables/../organization", "x", name(Field::Folder)),
        ("deliverables/.git", "x", name(Field::Folder)),
        (
            "deliverables/${think}",
            "x",
            Refusal::PickNotAllowed {
                block: id("page"),
                field: Field::Folder,
            },
        ),
    ] {
        assert_eq!(
            refusals_of(&markdown_file(folder, file_name)),
            [expected],
            "{folder} {file_name}"
        );
    }
}

#[test]
fn a_typed_name_or_path_refuses_a_pick_and_a_branch_is_a_git_branch() {
    let start = |when: &str| file(&format!("  - id: go\n    kind: start\n{when}"), &[], &[]);
    let codebase = FolderKind::Codebase;
    let commit = |branch: &str| start(&format!("    when: commit-lands\n    branch: {branch}\n"));
    assert_eq!(refusals_in(codebase, &commit("release/2.9")), []);
    for branch in ["\"-f\"", "a..b", "x.lock", "\"--upload-pack=evil\""] {
        assert_eq!(
            refusals_in(codebase, &commit(branch)),
            [Refusal::InvalidValue {
                block: id("go"),
                field: Field::Branch
            }],
            "{branch}"
        );
    }
    let picked = |field| Refusal::PickNotAllowed {
        block: id("go"),
        field,
    };
    assert_eq!(
        refusals_in(codebase, &commit("${go}")),
        [picked(Field::Branch)]
    );
    assert_eq!(
        refusals_in(
            codebase,
            &start("    when: path-changes\n    path: src/${go}\n")
        ),
        [picked(Field::Path)]
    );
    let ai_with_bot = file(
        &[START, "  - id: think\n    kind: ai-step\n    title: Think\n    bot: ${go}\n    result: text\n"].concat(),
        &["go -> think"],
        &["think"],
    );
    assert_eq!(
        refusals_of(&ai_with_bot),
        [Refusal::PickNotAllowed {
            block: id("think"),
            field: Field::Bot
        }]
    );
    let word = file(
        &[START, READ, AI, "  - id: fork\n    kind: branch\n    test: text-holds\n    subject: ${think}\n    word: ${read}\n"].concat(),
        &["go -> read", "read -> think", "think -> fork"],
        &["think"],
    );
    assert_eq!(
        refusals_of(&word),
        [Refusal::PickNotAllowed {
            block: id("fork"),
            field: Field::Word
        }]
    );
}

#[test]
fn a_send_or_fetch_names_its_place_and_never_holds_an_address() {
    let connect = |fields: &str| {
        file(
            &[START, &format!("  - id: post\n    kind: connect\n{fields}")].concat(),
            &["go -> post"],
            &[],
        )
    };
    let address_in = |field| Refusal::AddressInFile {
        block: id("post"),
        field,
    };
    assert_eq!(
        refusals_of(&connect(
            "    action: send-to-address\n    connection: team hook\n    text: Hi\n"
        )),
        []
    );
    for (fields, field) in [
        (
            "    action: send\n    service: chat\n    to: https://chat.example.com/channel\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: send\n    service: www.example.com\n    to: general\n    text: Hi\n",
            Field::Service,
        ),
        (
            "    action: send\n    service: chat\n    to: hooks.example.com/services/T0/B0/x\n    text: Hi\n",
            Field::To,
        ),
        (
            "    action: send\n    service: mail\n    to: \"mailto:team@example.com\"\n    text: Hi\n",
            Field::To,
        ),
    ] {
        assert_eq!(
            refusals_of(&connect(fields)),
            [address_in(field)],
            "{fields}"
        );
    }
    let fetch = |from: &str| {
        connect(&format!(
            "    action: fetch\n    service: tickets\n    from: \"{from}\"\n"
        ))
    };
    assert_eq!(refusals_of(&fetch("open requests")), []);
    assert_eq!(refusals_of(&fetch("https://tickets.example.com/feed")), []);
    for from in [
        "http://tickets.example.com/feed",
        "https://user:secret@tickets.example.com/feed",
        "https://localhost:8080/",
        "https://0x7f.1/",
        "https://169.254.169.254/latest/meta-data",
        "https://192.168.0.10/",
        "https://[::1]/",
        "https://0.0.0.0/",
    ] {
        assert_eq!(
            refusals_of(&fetch(from)),
            [Refusal::AddressNotPublic {
                block: id("post"),
                field: Field::From
            }],
            "{from}"
        );
    }
    assert_eq!(
        refusals_of(&connect(
            "    action: send-to-address\n    address: https://hooks.example.com/x\n    connection: team hook\n    text: Hi\n"
        )),
        [Refusal::UnknownField {
            block: id("post"),
            field: "address".into()
        }]
    );
}

#[test]
fn a_folder_caps_what_it_reads_and_says_what_it_left_out() {
    let folder = tempfile::tempdir().unwrap();
    let automations = folder.path().join("automations");
    std::fs::create_dir_all(&automations).unwrap();
    let huge = format!(
        "---\ntitle: Huge\n---\n{}",
        "x".repeat(usize::try_from(AUTOMATION_FILE_MAX_BYTES).unwrap())
    );
    std::fs::write(automations.join("a-huge.md"), huge).unwrap();
    let unknown_keys: String = (0..MOST_REFUSALS_PER_FILE + 7)
        .map(|at| format!("extra{at}: x\n"))
        .collect();
    std::fs::write(
        automations.join("b-many.md"),
        format!("---\ntitle: Many\n{unknown_keys}blocks: []\nlines: []\n---\n"),
    )
    .unwrap();
    for at in 0..MOST_AUTOMATIONS_LISTED {
        std::fs::write(automations.join(format!("c-{at:03}.md")), "x").unwrap();
    }
    let root = VaultRoot::open(folder.path()).unwrap();
    let listing = read_automations(&root, ORGANIZATION);
    assert_eq!(listing.automations.len(), MOST_AUTOMATIONS_LISTED);
    assert_eq!(listing.not_listed, 2);
    assert_eq!(
        listing.automations[0].answer,
        Answer::Refused {
            refusals: vec![Refusal::Unreadable {
                reason: Unreadable::TooLarge
            }],
            more: 0
        }
    );
    let Answer::Refused { refusals, more } = &listing.automations[1].answer else {
        unreachable!()
    };
    assert_eq!(refusals.len(), MOST_REFUSALS_PER_FILE);
    // 27 unknown keys plus the missing Start.
    assert_eq!(*more, 8);
}
