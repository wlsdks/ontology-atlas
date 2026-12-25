use super::*;
use crate::recheck::{
    RecheckCommit, RunIds, commit_as_seen, commit_documents, open_vault_with_journal,
};
use crate::test_support::presses::a_turn;
use git_calls::test_git::connect;
use shown_changes::test_support::Scratch;
use std::fs;
use std::process::Command;

const PAY: &str = "capabilities/pay.md";

/// A repository whose vault is `docs/`: `pay` cites `src/pay.ts` and the file of its element, and
/// `guide` cites the document of `pay`.
struct Shop {
    scratch: Scratch,
    kept: KeptDates,
}

impl Shop {
    fn new(name: &str) -> Self {
        let shop = Self {
            scratch: Scratch::new(name),
            kept: KeptDates::default(),
        };
        shop.commit(
            1,
            "feat: pay",
            &[("src/pay.ts", "pay(1);\n"), ("src/card.ts", "card(1);\n")],
        );
        let concepts = [
            (
                "docs/capabilities/pay.md",
                "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\nelements: [src/card.ts]\n---\nPays.\n",
            ),
            (
                "docs/elements/card.md",
                "---\nkind: element\ntitle: Card\npath: src/card.ts\n---\nA card.\n",
            ),
            (
                "docs/capabilities/guide.md",
                "---\nkind: capability\ntitle: Guide\npath: docs/capabilities/pay.md\n---\nExplains.\n",
            ),
        ];
        shop.commit(2, "docs: concepts", &concepts);
        shop
    }

    /// Commits `files` on the given day of December, whatever day it is made on.
    fn commit(&self, day: u32, message: &str, files: &[(&str, &str)]) -> String {
        commit_on(&self.scratch, day, message, files)
    }

    fn vault_path(&self) -> String {
        self.scratch
            .work
            .join("docs")
            .to_string_lossy()
            .into_owned()
    }

    fn standing(&self, document: &str, source: Option<&str>, path: &str, commit: &str) -> Standing {
        let row = ListedRow {
            document: document.into(),
            source: source.map(ToString::to_string),
            path: path.into(),
            commit: Some(commit.into()),
        };
        standing(&self.kept, &self.vault_path(), vec![row])
            .unwrap()
            .unwrap()
    }

    fn seen(&self, document: &str, path: &str, commit: &str) -> SeenPart {
        let [part] =
            <[ListedPart; 1]>::try_from(self.standing(document, None, path, commit).parts).unwrap();
        assert!(part.is_listed);
        part.seen
    }

    fn press(&self, document: &str, seen: &[SeenPart]) -> RecheckCommit {
        let vault_path = self.vault_path();
        let journals = self.scratch.work.join("../app-data/recheck-pending");
        let vault = open_vault_with_journal(&vault_path, &journals).unwrap();
        let before = fs::read_to_string(self.scratch.work.join("docs").join(document)).unwrap();
        let mark = format!("evidence_checked: {}\n---\n", "1".repeat(40));
        let after = before.replacen("\n---\n", &format!("\n{mark}"), 1);
        let pressed = RecheckDocument {
            path: document.into(),
            before,
            after,
        };
        let head = self.scratch.git(&["rev-parse", "HEAD"]);
        commit_as_seen(
            &vault,
            &vault_path,
            &head,
            seen,
            vec![pressed],
            |documents| {
                commit_documents(
                    &a_turn(),
                    &vault,
                    RunIds {
                        round: "recheck-page",
                        pass: "press-1",
                    },
                    &head,
                    "docs: mark",
                    documents,
                    || {},
                )
            },
        )
        .unwrap()
    }
}

fn commit_on(scratch: &Scratch, day: u32, message: &str, files: &[(&str, &str)]) -> String {
    for (path, text) in files {
        let path = scratch.work.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    scratch.git(&["add", "-A", "."]);
    dated(scratch, day, &["commit", "-qm", message]);
    scratch.git(&["rev-parse", "HEAD"])
}

fn dated(scratch: &Scratch, day: u32, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .env("GIT_COMMITTER_DATE", format!("2025-12-{day:02}T09:00:00Z"))
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
}

#[test]
fn a_press_marks_a_part_whose_code_is_what_was_listed_though_the_branch_went_on() {
    let shop = Shop::new("listed-same");
    let moved = shop.commit(3, "fix: pay", &[("src/pay.ts", "pay(2);\n")]);
    let seen = shop.seen(PAY, "src/pay.ts", &moved);
    assert_eq!(seen.files, ["src/pay.ts", "src/card.ts"]);
    assert_eq!((&seen.head, &seen.code_head), (&moved, &moved));
    shop.commit(4, "feat: ship", &[("src/ship.ts", "ship();\n")]);
    let result = shop.press(PAY, &[seen]);
    assert_eq!(
        (result.outcome, result.written.as_slice()),
        ("committed", &[PAY.to_string()][..])
    );
}

#[test]
fn a_press_marks_nothing_once_any_cited_file_moved_even_by_a_merge_dated_before() {
    let shop = Shop::new("listed-moved");
    shop.scratch.git(&["checkout", "-qb", "side"]);
    shop.commit(3, "feat: charge twice", &[("src/card.ts", "card(2);\n")]);
    shop.scratch.git(&["checkout", "-q", "main"]);
    let moved = shop.commit(5, "refactor: pay", &[("src/pay.ts", "pay(2);\n")]);
    let seen = shop.seen(PAY, "src/pay.ts", &moved);
    dated(
        &shop.scratch,
        6,
        &["merge", "-q", "--no-ff", "-m", "Merge side", "side"],
    );
    let result = shop.press(PAY, &[seen]);
    assert_eq!(
        (result.outcome, result.code_moved.as_slice()),
        ("nothing", &[PAY.to_string()][..])
    );
    assert!(result.changed_meanwhile.is_empty());
    let text = fs::read_to_string(shop.scratch.work.join("docs").join(PAY)).unwrap();
    assert!(!text.contains("evidence_checked"));
}

#[test]
fn a_mark_on_a_document_another_part_cites_is_no_move_and_a_change_of_its_text_is() {
    let shop = Shop::new("listed-own-mark");
    let guide = "capabilities/guide.md";
    let text = fs::read_to_string(shop.scratch.work.join("docs").join(PAY)).unwrap();
    let moved = shop.commit(
        3,
        "docs: say more",
        &[(
            "docs/capabilities/pay.md",
            &text.replace("Pays.", "Pays once."),
        )],
    );
    let seen = shop.seen(guide, "docs/capabilities/pay.md", &moved);
    let text = fs::read_to_string(shop.scratch.work.join("docs").join(PAY)).unwrap();
    let marked = text.replacen("\n---\n", &format!("\nevidence_checked: {moved}\n---\n"), 1);
    shop.commit(
        4,
        "docs: mark 1 concept",
        &[("docs/capabilities/pay.md", &marked)],
    );
    assert_eq!(
        shop.press(guide, std::slice::from_ref(&seen)).outcome,
        "committed"
    );
    shop.scratch.git(&["reset", "-q", "--hard", "HEAD^"]);
    shop.commit(
        5,
        "docs: say less",
        &[(
            "docs/capabilities/pay.md",
            &marked.replace("Pays once.", "Pays."),
        )],
    );
    assert_eq!(shop.press(guide, &[seen]).code_moved, [guide]);
}

#[test]
fn a_press_leaves_a_document_that_says_something_else_than_it_did_and_a_part_nobody_was_shown() {
    let shop = Shop::new("listed-document");
    let moved = shop.commit(3, "fix: pay", &[("src/pay.ts", "pay(2);\n")]);
    let seen = shop.seen(PAY, "src/pay.ts", &moved);
    assert_eq!(shop.press(PAY, &[]).code_moved, [PAY]);
    let text = fs::read_to_string(shop.scratch.work.join("docs").join(PAY)).unwrap();
    shop.commit(
        4,
        "docs: reword",
        &[(
            "docs/capabilities/pay.md",
            &text.replace("Pays.", "Pays twice."),
        )],
    );
    let result = shop.press(PAY, &[seen]);
    assert_eq!(
        (result.outcome, result.changed_meanwhile.as_slice()),
        ("nothing", &[PAY.to_string()][..])
    );
}

/// The card's file written in `pay` the way an agent may write a path from the repository's root.
fn cites_card_as(shop: &Shop, path: &str) {
    let pay = format!(
        "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\nelements: [{path}]\n---\nPays.\n"
    );
    shop.commit(2, "docs: card", &[("docs/capabilities/pay.md", &pay)]);
}

#[test]
fn a_file_cited_from_the_repository_root_is_looked_at_as_any_other() {
    let shop = Shop::new("listed-dot-slash");
    cites_card_as(&shop, "./src/card.ts");
    shop.commit(3, "feat!: charge twice", &[("src/card.ts", "card(2);\n")]);
    let moved = shop.commit(4, "refactor: pay", &[("src/pay.ts", "pay(2);\n")]);
    let standing = shop.standing(PAY, None, "src/pay.ts", &moved);
    let told = behind(&standing);
    assert_eq!(
        told,
        [
            ("refactor: pay", "src/pay.ts"),
            ("feat!: charge twice", "src/card.ts")
        ]
    );
    let seen = standing.parts[0].seen.clone();
    shop.commit(5, "feat!: charge again", &[("src/card.ts", "card(3);\n")]);
    assert_eq!(shop.press(PAY, &[seen]).code_moved, [PAY]);
}

#[test]
fn a_part_that_cites_a_path_git_cannot_be_asked_about_is_no_tidy_up_and_can_still_be_marked() {
    let shop = Shop::new("listed-refused-path");
    cites_card_as(&shop, "../elsewhere/card.ts");
    let moved = shop.commit(4, "refactor: pay", &[("src/pay.ts", "pay(2);\n")]);
    let standing = shop.standing(PAY, None, "src/pay.ts", &moved);
    assert!(standing.parts[0].changes.is_none());
    let seen = standing.parts[0].seen.clone();
    assert_eq!(shop.press(PAY, &[seen]).outcome, "committed");
}

#[test]
fn a_part_listed_on_another_branch_is_not_marked_with_a_commit_this_one_does_not_hold() {
    let shop = Shop::new("listed-off-branch");
    let moved = shop.commit(3, "fix: pay", &[("src/pay.ts", "pay(2);\n")]);
    shop.scratch.git(&["checkout", "-qb", "side"]);
    shop.commit(4, "docs: a note", &[("note.txt", "a note\n")]);
    let seen = shop.seen(PAY, "src/pay.ts", &moved);
    shop.scratch.git(&["checkout", "-q", "main"]);
    let result = shop.press(PAY, std::slice::from_ref(&seen));
    assert_eq!(result.outcome, "nothing");
    assert_eq!(result.off_branch, [PAY]);
    assert!(result.code_moved.is_empty() && result.changed_meanwhile.is_empty());
    let again = shop.seen(PAY, "src/pay.ts", &moved);
    assert_eq!(shop.press(PAY, &[again]).outcome, "committed");
}

#[test]
fn a_part_that_cites_other_code_than_it_did_is_not_marked() {
    let shop = Shop::new("listed-cites");
    let by_its_card = "---\nkind: capability\ntitle: Pay\nelements: [elements/card]\n---\nPays.\n";
    shop.commit(2, "docs: pay", &[("docs/capabilities/pay.md", by_its_card)]);
    let moved = shop.commit(3, "fix: card", &[("src/card.ts", "card(2);\n")]);
    let seen = shop.seen(PAY, "src/card.ts", &moved);
    let card = "---\nkind: element\ntitle: Card\npath: src/other.ts\n---\nA card.\n";
    shop.commit(
        4,
        "docs: move card",
        &[
            ("docs/elements/card.md", card),
            ("src/other.ts", "other();\n"),
        ],
    );
    assert_eq!(shop.press(PAY, &[seen]).code_moved, [PAY]);
}

/// The subjects behind the one part of `standing` and the file each is told by, newest first.
fn behind(standing: &Standing) -> Vec<(&str, &str)> {
    let changes = standing.parts[0].changes.as_ref().unwrap();
    changes
        .iter()
        .map(|touch| {
            let change = &standing.changes[touch.change];
            assert!(is_commit_name(&change.commit) && change.committed_at.contains('T'));
            (change.subject.as_str(), touch.path.as_str())
        })
        .collect()
}

#[test]
fn every_change_of_every_cited_file_since_the_document_was_checked_is_named() {
    let shop = Shop::new("listed-changes");
    shop.scratch.git(&["checkout", "-qb", "side", "HEAD^"]);
    let card = shop.commit(
        1,
        "fix: card on a side branch",
        &[("src/card.ts", "card(3);\n")],
    );
    shop.scratch.git(&["checkout", "-q", "main"]);
    shop.commit(3, "feat: charge twice", &[("src/pay.ts", "pay(2);\n")]);
    shop.commit(4, "feat: ship", &[("src/ship.ts", "ship();\n")]);
    let moved = shop.commit(5, "refactor: pay", &[("src/pay.ts", "pay(2) ;\npaid();\n")]);
    dated(
        &shop.scratch,
        6,
        &["merge", "-q", "--no-ff", "-m", "Merge side", "side"],
    );
    let standing = shop.standing(PAY, None, "src/pay.ts", &moved);
    assert_eq!(
        behind(&standing),
        [
            ("refactor: pay", "src/pay.ts"),
            ("feat: charge twice", "src/pay.ts"),
            ("fix: card on a side branch", "src/card.ts"),
        ],
        "and {card}, dated before the document, came in after it"
    );
}

#[test]
fn a_mark_starts_the_changes_of_its_part_again() {
    let shop = Shop::new("listed-changes-marked");
    let moved = shop.commit(3, "feat: charge twice", &[("src/pay.ts", "pay(2);\n")]);
    let seen = shop.seen(PAY, "src/pay.ts", &moved);
    assert_eq!(shop.press(PAY, &[seen]).outcome, "committed");
    dated(&shop.scratch, 4, &["commit", "-q", "--amend", "--no-edit"]);
    let moved = shop.commit(5, "style: pay", &[("src/pay.ts", "pay(2);\npaid();\n")]);
    assert_eq!(
        behind(&shop.standing(PAY, None, "src/pay.ts", &moved)),
        [("style: pay", "src/pay.ts")]
    );
}

#[test]
fn a_breaking_change_is_read_from_the_footer_and_a_revert_from_its_message() {
    let shop = Shop::new("listed-footers");
    shop.commit(
        3,
        "refactor: pay\n\nTidies.\n\nBREAKING CHANGE: pay takes cents",
        &[("src/pay.ts", "pay(2);\n")],
    );
    shop.commit(
        4,
        "chore: pay\n\nBREAKING-CHANGE: pay takes euros",
        &[("src/pay.ts", "pay(3);\n")],
    );
    let moved = shop.commit(
        5,
        "chore: card\n\nThis reverts commit 1234567.",
        &[("src/card.ts", "card(2);\n")],
    );
    let standing = shop.standing(PAY, None, "src/card.ts", &moved);
    let mut said: Vec<_> = standing
        .changes
        .iter()
        .map(|change| (change.subject.as_str(), change.breaking, change.reverts))
        .collect();
    said.sort_unstable();
    assert_eq!(
        said,
        [
            ("chore: card", false, true),
            ("chore: pay", true, false),
            ("refactor: pay", true, false)
        ]
    );
}

#[test]
fn a_row_older_than_what_git_says_is_not_listed_as_it_stands() {
    let shop = Shop::new("listed-behind");
    let shown = shop.commit(3, "fix: pay", &[("src/pay.ts", "pay(2);\n")]);
    shop.commit(4, "fix: card", &[("src/card.ts", "card(2);\n")]);
    let standing = shop.standing(PAY, None, "src/pay.ts", &shown);
    assert!(!standing.parts[0].is_listed);
}

#[test]
fn the_code_of_a_connected_folder_is_compared_in_its_own_repository() {
    let shop = Shop::new("listed-connected");
    let code = Scratch::new("listed-connected-code");
    commit_on(
        &code,
        1,
        "feat: pay",
        &[("src/pay.ts", "pay(1);\n"), ("src/card.ts", "card(1);\n")],
    );
    let root = confined_files::verbatim::canonicalize(&code.work).unwrap();
    connect(Path::new(&shop.vault_path()), &[("shop", &root)]);
    let moved = commit_on(&code, 3, "fix: pay", &[("src/pay.ts", "pay(2);\n")]);
    let root = root.to_string_lossy().into_owned();
    let standing = shop.standing(PAY, Some(&root), "src/pay.ts", &moved);
    let part = &standing.parts[0];
    assert!(part.is_listed);
    assert_eq!(part.seen.code_head, moved);
    assert_eq!(behind(&standing), [("fix: pay", "src/pay.ts")]);
    let seen = [part.seen.clone()];
    commit_on(&code, 4, "fix: card", &[("src/card.ts", "card(2);\n")]);
    assert_eq!(shop.press(PAY, &seen).code_moved, [PAY]);
    code.git(&["reset", "-q", "--hard", "HEAD^"]);
    assert_eq!(shop.press(PAY, &seen).outcome, "committed");
}

#[test]
fn a_part_whose_file_moved_is_listed_by_its_name_now_and_a_later_change_there_stops_the_press() {
    let shop = Shop::new("listed-moved");
    fs::create_dir_all(shop.scratch.work.join("lib")).unwrap();
    shop.scratch.git(&["mv", "src/pay.ts", "lib/pay.ts"]);
    dated(&shop.scratch, 3, &["commit", "-q", "-m", "refactor: move"]);
    let changed = shop.commit(
        4,
        "feat: pay twice",
        &[("lib/pay.ts", "pay(1);\npay(2);\n")],
    );

    let seen = shop.seen(PAY, "lib/pay.ts", &changed);
    assert_eq!(seen.files, ["src/pay.ts", "src/card.ts"]);
    assert_eq!(seen.moved_to, ["lib/pay.ts"]);
    let standing = shop.standing(PAY, None, "lib/pay.ts", &changed);
    assert_eq!(
        behind(&standing),
        [
            ("feat: pay twice", "lib/pay.ts"),
            ("refactor: move", "src/pay.ts")
        ]
    );

    shop.commit(5, "feat: pay thrice", &[("lib/pay.ts", "pay(3);\n")]);
    let pressed = shop.press(PAY, &[seen]);
    assert_eq!(pressed.code_moved, [PAY]);
}

#[test]
fn a_change_made_between_two_moves_is_among_the_changes_behind_the_part() {
    let shop = Shop::new("listed-between-moves");
    let text = |last: &str| format!("one\ntwo\nthree\nfour\nfive\n{last}\n");
    let guide = "docs/capabilities/ship.md";
    shop.commit(
        3,
        "feat: ship",
        &[
            ("src/ship.ts", &text("six")),
            (
                guide,
                "---\nkind: capability\ntitle: Ship\npath: src/ship.ts\n---\nShips.\n",
            ),
        ],
    );
    let work = &shop.scratch.work;
    let to = |day, message: &str, from: &str, to: &str| {
        fs::create_dir_all(work.join(to).parent().unwrap()).unwrap();
        fs::rename(work.join(from), work.join(to)).unwrap();
        shop.commit(day, message, &[])
    };
    to(4, "refactor: move", "src/ship.ts", "lib/ship.ts");
    let charged = shop.commit(
        5,
        "feat: ship twice",
        &[("lib/ship.ts", &text("six, twice"))],
    );
    let last = to(6, "refactor: move again", "lib/ship.ts", "core/ship.ts");

    let standing = shop.standing("capabilities/ship.md", None, "core/ship.ts", &last);
    let part = &standing.parts[0];
    assert!(part.is_listed);
    assert_eq!(part.seen.moved_to, ["lib/ship.ts", "core/ship.ts"]);
    let behind: Vec<&str> = part
        .changes
        .iter()
        .flatten()
        .map(|change| &*standing.changes[change.change].commit)
        .collect();
    assert!(behind.contains(&&*charged), "{behind:?}");
}
