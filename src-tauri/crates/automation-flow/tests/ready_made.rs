//! The ready-made automations: the six of an organization folder, kept in the organization
//! template, and the codebase folder's after-a-merge. Each passes the judge; its judged
//! automation, layout order and sentence parts are held to `fixtures/golden/<name>.json`
//! (rewrite with `AUTOMATION_GOLDEN_WRITE=1`); writing it gives its own bytes back; read with CRLF
//! line ends it is the same automation.

#![allow(
    clippy::disallowed_methods,
    clippy::unwrap_used,
    clippy::panic,
    reason = "this test reads the ready-made files and writes the goldens on request; a helper outside a test may fail it"
)]

use std::path::{Path, PathBuf};

use automation_flow::{judge, write_automation, Answer, FolderKind};

const ORGANIZATION: [&str; 6] = [
    "after-a-meeting",
    "weekly-note",
    "promise-follow-up",
    "scope-answer-no",
    "product-team-note",
    "handover",
];
const CODEBASE: [&str; 1] = ["after-a-merge"];

fn manifest() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
}

fn ready_made() -> Vec<(String, PathBuf, FolderKind)> {
    let template = manifest().join("../../../templates/organization/automations");
    let organization = ORGANIZATION.iter().map(|name| {
        (
            name.to_string(),
            template.join(format!("{name}.md")),
            FolderKind::Organization,
        )
    });
    let codebase = CODEBASE.iter().map(|name| {
        (
            name.to_string(),
            manifest().join(format!("tests/fixtures/codebase/{name}.md")),
            FolderKind::Codebase,
        )
    });
    organization.chain(codebase).collect()
}

fn read(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

#[test]
fn the_template_holds_exactly_the_six_ready_made_automations() {
    let template = manifest().join("../../../templates/organization/automations");
    let mut names: Vec<String> = std::fs::read_dir(template)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    let mut expected: Vec<String> = ORGANIZATION
        .iter()
        .map(|name| format!("{name}.md"))
        .collect();
    expected.sort();
    assert_eq!(names, expected);
}

#[test]
fn each_ready_made_automation_is_judged_laid_out_and_worded_as_its_golden_file() {
    let write = std::env::var_os("AUTOMATION_GOLDEN_WRITE").is_some();
    for (name, path, kind) in ready_made() {
        let answer = Answer::of(read(&path).into_bytes(), kind);
        assert!(
            matches!(answer, Answer::Judged { .. }),
            "{name}: {answer:#?}"
        );
        let golden_path = manifest().join(format!("tests/fixtures/golden/{name}.json"));
        let json = serde_json::to_value(&answer).unwrap();
        if write {
            std::fs::create_dir_all(golden_path.parent().unwrap()).unwrap();
            std::fs::write(
                &golden_path,
                format!("{}\n", serde_json::to_string_pretty(&json).unwrap()),
            )
            .unwrap();
            continue;
        }
        let golden: serde_json::Value = serde_json::from_str(&read(&golden_path)).unwrap();
        assert_eq!(json, golden, "{name}");
    }
}

#[test]
fn a_ready_made_automation_is_not_one_for_the_other_kind_of_folder() {
    for (name, path, kind) in ready_made() {
        let other = match kind {
            FolderKind::Organization => FolderKind::Codebase,
            FolderKind::Codebase => FolderKind::Organization,
        };
        assert!(judge(read(&path), other).is_err(), "{name}");
    }
}

#[test]
fn parse_write_parse_gives_the_same_automation_and_the_same_bytes() {
    for (name, path, kind) in ready_made() {
        let text = read(&path);
        let automation = judge(text.clone(), kind).unwrap();
        let written = write_automation(&automation);
        assert_eq!(
            written, text,
            "{name}: the ready-made file is in the written form"
        );
        assert_eq!(judge(written, kind).unwrap(), automation, "{name}");
    }
}

#[test]
fn a_file_with_crlf_line_ends_and_a_byte_order_mark_is_the_same_automation() {
    for (name, path, kind) in ready_made() {
        let text = read(&path);
        let windows = format!("\u{feff}{}", text.replace('\n', "\r\n"));
        assert_eq!(
            judge(windows, kind).unwrap(),
            judge(text, kind).unwrap(),
            "{name}"
        );
    }
}

#[test]
fn a_hand_edit_is_written_back_changing_only_what_the_writer_documents() {
    let path = manifest().join("../../../templates/organization/automations/after-a-meeting.md");
    let text = read(&path);
    let hand = text
        .replace(
            "title: After a meeting\n",
            "# the person's own comment\ntitle: 'After a meeting'   \n",
        )
        .replace(
            "    question: Draft a summary of what differs from the record?\n",
            "    question: \"Draft a summary of what differs from the record?\"\n",
        )
        .replace("## extract\n\n", "## extract   \n\n\n\n")
        .replace('\n', "\r\n")
        + "\r\n\r\n";
    let automation = judge(hand, FolderKind::Organization).unwrap();
    assert_eq!(write_automation(&automation), text);
}

#[test]
fn a_value_yaml_could_misread_is_written_so_it_reads_back_the_same() {
    let text = concat!(
        "---\n",
        "title: \"2026: plan #1, \\\"draft\\\" \\\\ next\"\n",
        "blocks:\n",
        "  - id: \"null\"\n",
        "    kind: start\n",
        "    when: by-hand\n",
        "  - id: \"true\"\n",
        "    kind: read\n",
        "    what: changed-files\n",
        "  - id: \"yes\"\n",
        "    kind: ask-me\n",
        "    question: \"- yes: {really} ${true}?\"\n",
        "  - id: post\n",
        "    kind: connect\n",
        "    action: send\n",
        "    service: Chat, the team's\n",
        "    to: \"#general\"\n",
        "    text: Tab\\there ${true}\n",
        "    tries: 3\n",
        "lines:\n",
        "  - null -> true\n",
        "  - true -> yes\n",
        "  - yes -> post\n",
        "---\n",
    );
    let automation = judge(text, FolderKind::Codebase).unwrap();
    let written = write_automation(&automation);
    assert_eq!(
        judge(written.clone(), FolderKind::Codebase).unwrap(),
        automation,
        "{written}"
    );
    assert_eq!(
        write_automation(&judge(written.clone(), FolderKind::Codebase).unwrap()),
        written
    );
}
