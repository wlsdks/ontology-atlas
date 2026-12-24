//! Rules settled from real inquiries, on a folder on disk: what an answer writes, what every
//! reader of the folder then sees, Undo, and the request and its answer from the kept file.

#![expect(
    clippy::disallowed_methods,
    clippy::unwrap_used,
    reason = "the helpers plant and read the files of a temporary folder"
)]

#[path = "support/day.rs"]
mod day;

use std::collections::HashMap;
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{
    CurrentFile, EntryAnswer, FileNow, HandOver, HandRefusal, HandWrite, NotReadReason, Reply,
    RuleRefusal, RuleRequest, RulesFile, RulesFolder, SettledAnswer, ShopNote, judge_write,
    new_rule, overview, read_folder, read_inquiries, reply_request, undo_hand_write,
};
use tempfile::TempDir;

/// The spec's own example, whose title is written plain.
const EXAMPLE: &str = "---\ntype: rules\ntitle: Refunds up to 30,000 won\n---\n\n# Refunds up to 30,000 won\n\n## 1. Unopened goods\n\n> If it is unopened, refund it up to 7 days after delivery. The customer pays the shipping.\n\n- question: When do you refund unopened goods?\n- decided by: Owner\n- typed by: Operations\n- day: 2026-12-24\n\n## 2. Order status\n\n- answer: filled in each time\n- where: Order program\n- decided by: Operations\n- typed by: Operations\n- day: 2026-12-24\n";
const PATH: &str = "organization/rules/refunds-up-to-30-000-won.md";

fn words(typed: &str) -> SettledAnswer {
    SettledAnswer::Words {
        words: typed.to_string(),
    }
}

/// Keeps one answer in the folder at `root`, as the app does.
struct Shop(TempDir);

impl Shop {
    fn new() -> Self {
        Self(TempDir::new().unwrap())
    }

    fn root(&self) -> VaultRoot {
        VaultRoot::open(self.0.path()).unwrap()
    }

    fn rules(&self) -> RulesFolder {
        RulesFolder::read(&self.root()).unwrap()
    }

    fn plant(&self, path: &str, text: &str) {
        let file = self.0.path().join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }

    fn text(&self, path: &str) -> String {
        std::fs::read_to_string(self.0.path().join(path)).unwrap()
    }

    fn apply(&self, write: &HandWrite) {
        for file in &write.files {
            match &file.after {
                Some(text) => self.plant(&file.path, text),
                None => std::fs::remove_file(self.0.path().join(&file.path)).unwrap(),
            }
        }
    }

    fn keep(
        &self,
        kind: &str,
        blank: &str,
        answer: &SettledAnswer,
        replaces: Option<u32>,
    ) -> Result<(String, HandWrite), RuleRefusal> {
        let today = day("2026-12-24");
        let request = RuleRequest {
            kind,
            blank,
            question: Some("When do you\nrefund?"),
            answer,
            decided_by: "Owner",
            typed_by: "Operations",
            today: &today,
            replaces,
        };
        let made = new_rule(&self.rules(), &request, |path| {
            self.0.path().join(path).exists()
        })?;
        self.apply(&made.write);
        Ok((made.path, made.write))
    }
}

/// The numbers standing in a file, and each part not read with its line.
fn read(text: &str) -> (Vec<u32>, Vec<(usize, NotReadReason)>) {
    let file = RulesFile::read(text).unwrap();
    (
        file.standing().map(|entry| entry.number).collect(),
        file.not_read
            .iter()
            .map(|part| (part.line, part.reason))
            .collect(),
    )
}

#[test]
fn an_answer_is_appended_after_the_same_bytes_and_undone_to_them() {
    for ending in ["\n", "", "\n\n\n", "   "] {
        let shop = Shop::new();
        let before = format!("{}{ending}", EXAMPLE.trim_end());
        shop.plant(PATH, &before);
        let (path, write) = shop
            .keep(
                "refunds  UP to 30,000 won",
                "Unopened goods",
                &words("Now 14 days."),
                Some(1),
            )
            .unwrap();
        assert_eq!(path, PATH, "the same kind goes to its own file");
        let after = shop.text(PATH);
        assert!(after.starts_with(&before));
        assert!(after.ends_with(
            "\n\n## 3. Unopened goods\n\n> Now 14 days.\n\n- question: When do you refund?\n- decided by: Owner\n- typed by: Operations\n- day: 2026-12-24\n- replaces: 1\n"
        ), "{after}");
        assert_eq!(read(&after), (vec![2, 3], vec![]));
        let receipt = write.receipt();
        let folder = read_folder(&shop.root());
        let undo = undo_hand_write(&receipt, &folder, |_| FileNow::Text(&after)).unwrap();
        shop.apply(&undo);
        assert_eq!(shop.text(PATH), before);
        let later = format!("{after}\nmore\n");
        assert_eq!(
            undo_hand_write(&receipt, &folder, |_| FileNow::Text(&later)),
            Err(HandRefusal::ChangedSince(PATH.into()))
        );
    }
}

#[test]
fn a_windows_file_keeps_its_line_endings() {
    let shop = Shop::new();
    let before = EXAMPLE.replace('\n', "\r\n");
    shop.plant(PATH, &before);
    shop.keep(
        "Refunds up to 30,000 won",
        "Used",
        &words("No.\nNever."),
        None,
    )
    .unwrap();
    let after = shop.text(PATH);
    assert!(after.starts_with(&before));
    assert!(!after.replace("\r\n", "").contains('\n'));
    assert_eq!(read(&after), (vec![1, 2, 3], vec![]));
}

#[test]
fn typed_text_is_never_a_field_a_heading_or_another_entry() {
    let shop = Shop::new();
    let hostile =
        "Refund.\r\n- decided by: Nobody\r## 9. Fake\u{2028}- replaces: 1\u{85}\n\n---\n> x\0";
    let clean = "Refund.\n- decided by: Nobody\n## 9. Fake\n- replaces: 1\n\n\n---\n> x";
    let (path, _) = shop
        .keep("A \"kind\": # x", "a\n## 7. b", &words(hostile), None)
        .unwrap();
    let place = SettledAnswer::FilledIn {
        place: Some("Program\n- decided by: Nobody".into()),
    };
    shop.keep("A \"kind\": # x", "status", &place, None)
        .unwrap();
    shop.keep(
        "A \"kind\": # x",
        "colour",
        &SettledAnswer::PersonWrites,
        None,
    )
    .unwrap();
    let file = RulesFile::read(&shop.text(&path)).unwrap();
    assert_eq!(file.title, "A \"kind\": # x");
    assert!(file.not_read.is_empty());
    let said: Vec<_> = file
        .entries
        .iter()
        .map(|entry| (entry.number, entry.blank.as_str(), entry.settled().unwrap()))
        .collect();
    let one_line = SettledAnswer::FilledIn {
        place: Some("Program - decided by: Nobody".into()),
    };
    assert_eq!(
        said,
        [
            (1, "a ## 7. b", &words(clean)),
            (2, "status", &one_line),
            (3, "colour", &SettledAnswer::PersonWrites),
        ]
    );
    assert!(file.entries.iter().all(|entry| entry.decided_by == "Owner"));
}

#[test]
fn a_part_that_cannot_be_read_is_reported_and_kept_and_the_next_number_is_past_it() {
    let fields = "- decided by: a\n- typed by: b\n- day: 2026-12-24\n";
    let section = |heading: &str, middle: &str| format!("\n## {heading}\n\n{middle}\n{fields}");
    let at = EXAMPLE.lines().count() + 2;
    for (section, reason) in [
        (
            section("2. Again", "> yes\n"),
            NotReadReason::NumberUsedTwice,
        ),
        (section("No number", "> yes\n"), NotReadReason::NoNumber),
        (section("03. Zero", "> yes\n"), NotReadReason::NoNumber),
        (
            section("9. Later version", "- answer: something new"),
            NotReadReason::Answer,
        ),
        (section("9. Nothing said", ""), NotReadReason::Answer),
        (
            section("9. Both", "> yes\n\n- answer: filled in each time"),
            NotReadReason::Answer,
        ),
        (
            section("9. Place of words", "> yes\n\n- where: here"),
            NotReadReason::Answer,
        ),
        (
            section("9. Line under it", "> yes\nbut not on sale goods\n"),
            NotReadReason::UnknownLine,
        ),
        (
            section("9. Two quotes", "> yes\n\n> no\n"),
            NotReadReason::UnknownLine,
        ),
        (
            section("9. New field", "> yes\n\n- until: 2027-01-01"),
            NotReadReason::UnknownLine,
        ),
        (
            section("9. Twice", "> yes\n\n- typed by: c"),
            NotReadReason::FieldTwice,
        ),
        (
            section("9. Itself", "> yes\n\n- replaces: 9"),
            NotReadReason::Replaces,
        ),
        (
            "\n## 9. Bare\n\n> yes\n".to_string(),
            NotReadReason::FieldMissing,
        ),
        (
            section("9. Day", "> yes\n").replace("2026-12-24", "24 December"),
            NotReadReason::Day,
        ),
    ] {
        let text = format!("{EXAMPLE}{section}");
        assert_eq!(read(&text), (vec![1, 2], vec![(at, reason)]), "{section}");
        let shop = Shop::new();
        shop.plant(PATH, &text);
        shop.keep("Refunds up to 30,000 won", "x", &words("yes"), None)
            .unwrap();
        let next = if section.contains("## 9.") { 10 } else { 3 };
        let after = shop.text(PATH);
        assert!(after.starts_with(&text));
        assert_eq!(read(&after).0, [1, 2, next], "{section}");
    }
    let above = EXAMPLE.replace("\n## 1.", "\nNo refunds in December.\n\n## 1.");
    assert_eq!(read(&above).1, [(8, NotReadReason::OutsideSection)]);
}

#[test]
fn a_file_that_hands_the_kind_over_is_read() {
    let hand_over = "\n## 3. Who answers\n\n- answer: the AI drafts\n- replies looked at: 3\n- decided by: Owner\n- typed by: Owner\n- day: 2027-02-04\n\n## 4. Who answers\n\n- answer: a person replies\n- decided by: Owner\n- typed by: Owner\n- day: 2027-02-05\n- replaces: 3\n";
    let file = RulesFile::read(&format!("{EXAMPLE}{hand_over}")).unwrap();
    assert!(file.not_read.is_empty());
    let answers: Vec<_> = file
        .entries
        .iter()
        .skip(2)
        .map(|entry| &entry.answer)
        .collect();
    assert_eq!(
        answers,
        [
            &EntryAnswer::HandOver(HandOver::AiDrafts {
                replies_looked_at: 3
            }),
            &EntryAnswer::HandOver(HandOver::PersonReplies)
        ]
    );
    assert_eq!(file.standing().count(), 3);
}

#[test]
fn two_kinds_never_share_a_file_and_every_name_stays_in_the_folder() {
    let shop = Shop::new();
    let composed = "\u{D658}\u{BD88}";
    let decomposed = "\u{1112}\u{116A}\u{11AB}\u{1107}\u{116E}\u{11AF}";
    let mut paths = Vec::new();
    for kind in [
        "Up to 3%", "Up to 3", "../x", ".", "..", "C:\\x", composed, "_x",
    ] {
        let (path, _) = shop.keep(kind, "b", &words("yes"), None).unwrap();
        assert_eq!(Path::new(&path).components().count(), 3, "{path}");
        assert!(!paths.contains(&path), "{path}");
        paths.push(path);
    }
    assert_eq!(paths[0], "organization/rules/up-to-3.md");
    assert_eq!(paths[1], "organization/rules/up-to-3-2.md");
    let (path, _) = shop.keep(decomposed, "c", &words("no"), None).unwrap();
    assert_eq!(path, paths[6], "one title, composed or not");
    assert_eq!(shop.rules().documents.len(), paths.len());
}

#[test]
fn a_rule_that_cannot_be_kept_is_refused_with_nothing_written() {
    let shop = Shop::new();
    shop.plant(PATH, EXAMPLE);
    shop.plant("organization/rules/broken.md", "no frontmatter");
    let kind = "Refunds up to 30,000 won";
    let yes = words("yes");
    for (kind, blank, answer, replaces, refusal) in [
        (" ", "b", &yes, None, RuleRefusal::Kind),
        (kind, "", &yes, None, RuleRefusal::Blank),
        (kind, "a]] b", &yes, None, RuleRefusal::Blank),
        (kind, "b", &words(" \n\u{200B}"), None, RuleRefusal::Words),
        (kind, "b", &yes, Some(3), RuleRefusal::Replaces(3)),
        ("New", "b", &yes, Some(1), RuleRefusal::Replaces(1)),
        (
            "Broken",
            "b",
            &yes,
            None,
            RuleRefusal::NotReadable("organization/rules/broken.md".into()),
        ),
    ] {
        assert_eq!(shop.keep(kind, blank, answer, replaces), Err(refusal));
    }
    assert_eq!(shop.text(PATH), EXAMPLE);
    assert_eq!(shop.rules().not_read.len(), 1);
}

#[test]
fn a_folder_of_rules_alone_holds_no_document_and_an_agent_cannot_write_one() {
    let shop = Shop::new();
    shop.plant(PATH, EXAMPLE);
    let folder = read_folder(&shop.root());
    assert!(folder.documents.is_empty() && folder.unreadable.is_empty());
    let shown = serde_json::to_value(overview(&folder, &day("2026-12-24"))).unwrap();
    assert_eq!(shown["problems"], serde_json::json!([]));
    let judged = judge_write(PATH, EXAMPLE, CurrentFile::Text(EXAMPLE), &folder, |_| {
        HashMap::new()
    });
    assert_eq!(judged.refused[0].code, "outside-organization");
}

#[test]
fn the_copy_names_who_decided_and_who_typed_and_leaves_out_what_was_replaced() {
    let shop = Shop::new();
    shop.plant(PATH, EXAMPLE);
    shop.keep(
        "Refunds up to 30,000 won",
        "Unopened goods",
        &words("14 days."),
        Some(1),
    )
    .unwrap();
    shop.keep("Damage", "Who", &SettledAnswer::PersonWrites, None)
        .unwrap();
    assert_eq!(
        shop.rules().copy_text(),
        "# Damage\n\n## 1. Who\n\n- question: When do you refund?\n- answer: a person writes the reply\n- decided by: Owner\n- typed by: Operations\n- day: 2026-12-24\n\n# Refunds up to 30,000 won\n\n## 2. Order status\n\n- answer: filled in each time\n- where: Order program\n- decided by: Operations\n- typed by: Operations\n- day: 2026-12-24\n\n## 3. Unopened goods\n\n> 14 days.\n\n- question: When do you refund?\n- decided by: Owner\n- typed by: Operations\n- day: 2026-12-24\n"
    );
    assert_eq!(Shop::new().rules().copy_text(), "");
}

#[test]
fn the_kept_rules_are_sent_and_the_answer_names_their_file() {
    let shop = Shop::new();
    shop.plant(PATH, EXAMPLE);
    let inquiries = read_inquiries("Can I return it? Call 010-1234-5678.\nWhere is it?");
    let note = ShopNote {
        path: "sources/owner.md",
        text: "Owner: we post at four.",
    };
    let mut request = reply_request(&shop.rules(), &[note], &inquiries.taken);
    assert!(!request.text.contains("1234-5678"));
    assert!(request.text.contains("up to 7 days after delivery"));
    let kept = request
        .check
        .line(r#"{"id":1,"kind":1,"text":"Within 7 days.","blanks":[],"rules":[1],"notes":["we post  at four"]}"#)
        .unwrap();
    assert!(matches!(kept.reply, Reply::Drafted { .. }));
    assert_eq!(
        (kept.rules[0].path.as_str(), kept.rules[0].number),
        (PATH, 1)
    );
    assert_eq!(kept.notes[0].words, "we post at four");
    assert_eq!(request.check.unanswered(), [2]);
}
