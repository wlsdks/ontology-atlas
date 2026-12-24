use super::blocks::{Block, Part, body_blocks, properties};
use super::sequence::kept_pairs;
use super::words::{Segment, SegmentKind, pieces, word_change};
use super::*;
use crate::git::test_support::Scratch;
use std::fs;

fn segments(list: &[(SegmentKind, &str)]) -> Vec<Segment> {
    list.iter()
        .map(|&(kind, text)| Segment {
            kind,
            text: text.to_string(),
        })
        .collect()
}

/// A folder in `docs/` of a scratch repository.
struct Folder {
    scratch: Scratch,
    vault: String,
}

impl Folder {
    fn new(name: &str) -> Self {
        let scratch = Scratch::new(name);
        fs::create_dir_all(scratch.work.join("docs")).unwrap();
        let vault = scratch.work.join("docs").to_string_lossy().into_owned();
        Self { scratch, vault }
    }

    fn write(&self, path: &str, text: &str) {
        let file = self.scratch.work.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    fn commit_all(&self, message: &str) -> String {
        self.scratch.git(&["add", "--all"]);
        self.scratch.git(&["commit", "-qm", message]);
        self.scratch.git(&["rev-parse", "HEAD"])
    }
}

const ORDER: &str = "---\nuid: u-1\nslug: capabilities/order\nkind: capability\ntitle: Place an order\n---\n\nA person places an order and pays for it with a card.\n\n## Includes\n\n- The basket.\n- The receipt.\n";

#[test]
fn a_replaced_hangul_word_is_one_removed_and_one_added_segment() {
    let change = word_change(
        "사람이 카드로 주문을 결제한다.",
        "사람이 계좌로 주문을 결제한다.",
    );
    assert_eq!(
        change.segments,
        segments(&[
            (SegmentKind::Kept, "사람이 "),
            (SegmentKind::Removed, "카드로"),
            (SegmentKind::Added, "계좌로"),
            (SegmentKind::Kept, " 주문을 결제한다."),
        ])
    );
    assert_eq!((change.words.added, change.words.removed), (1, 1));
}

#[test]
fn a_replaced_phrase_does_not_alternate() {
    let change = word_change(
        "Atlas is a local-first codebase ontology for your repository.",
        "Atlas is the map you and your AI agent keep for your repository.",
    );
    assert_eq!(
        change.segments,
        segments(&[
            (SegmentKind::Kept, "Atlas is "),
            (SegmentKind::Removed, "a local-first codebase ontology"),
            (SegmentKind::Added, "the map you and your AI agent keep"),
            (SegmentKind::Kept, " for your repository."),
        ])
    );
}

/// Thai has no spaces and `ำ` is a letter to the word rule yet part of the grapheme before it.
#[test]
fn no_piece_ends_inside_a_grapheme() {
    for text in [
        "ทำงาน น้ำ",
        "한글과 각",
        "👩‍👩‍👧‍👦 family 🇰🇷🇯🇵",
        "e\u{301}te\u{301} \u{600}x",
    ] {
        let found = pieces(text);
        assert_eq!(found.concat(), text);
        let graphemes: Vec<usize> =
            unicode_segmentation::UnicodeSegmentation::grapheme_indices(text, true)
                .map(|(at, _)| at)
                .collect();
        let mut at = 0;
        for piece in found {
            assert!(graphemes.contains(&at), "{text:?} cut at {at}");
            at += piece.len();
        }
    }
}

/// The words that `old` lost and `new` gained.
fn counted(old: Option<&str>, new: Option<&str>) -> (usize, usize) {
    let words = changed_words(old, new);
    (words.added, words.removed)
}

#[test]
fn a_property_that_moved_is_no_change_of_its_value() {
    let moved = ORDER
        .replace("title: Place an order\n", "")
        .replace("uid: u-1\n", "title: Place one order\nuid: u-1\n");
    assert_eq!(counted(Some(ORDER), Some(&moved)), (1, 1));
}

#[test]
fn a_new_and_a_deleted_document_come_and_go_whole() {
    let (added, removed) = counted(None, Some(ORDER));
    assert!(added > 0);
    assert_eq!(removed, 0);
    assert_eq!(counted(Some(ORDER), None), (0, added));
}

#[test]
fn a_change_of_line_breaks_alone_counts_no_words() {
    let texts = ("One two\nthree four.\n", "One two three\nfour.\n");
    assert_eq!(counted(Some(texts.0), Some(texts.1)), (0, 0));
}

#[test]
fn a_front_matter_line_that_is_no_property_is_counted() {
    let text = |line: &str| format!("---\ntitle: T\n{line}kind: capability\n---\n\nOne two.\n");
    let commented = text("loose words nobody parses\n");
    assert_eq!(counted(Some(&text("")), Some(&commented)), (4, 0));
}

#[test]
fn a_rename_is_no_rewrite() {
    let folder = Folder::new("passages-rename");
    folder.write("docs/order.md", ORDER);
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/order.md", "docs/purchase.md"]);
    folder.write("docs/purchase.md", &ORDER.replace("basket", "cart"));
    folder.commit_all("second");
    assert_eq!(read_rows(&folder)[0], r#"{"added":1,"removed":1}"#);
}

#[test]
fn a_commit_this_computer_holds_no_parent_of_is_not_read_as_all_new() {
    let folder = Folder::new("passages-shallow");
    folder.write("docs/a.md", "First.\n");
    folder.commit_all("first");
    folder.write("docs/a.md", "First. Second.\n");
    let head = folder.commit_all("second");
    fs::write(
        folder.scratch.work.join(".git/shallow"),
        format!("{head}\n"),
    )
    .unwrap();
    assert_eq!(read_rows(&folder), ["null"]);
}

/// A bar that leaves a document out would be read as a small change.
#[test]
fn a_commit_with_a_document_that_is_not_read_has_no_count() {
    let folder = Folder::new("passages-unread");
    folder.write("docs/credentials/server.md", "The password is hunter2.\n");
    folder.write("docs/plain.md", "Nothing here.\n");
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/credentials/server.md", "docs/server.md"]);
    folder.commit_all("second");
    folder.scratch.git(&["rm", "-q", "docs/server.md"]);
    folder.commit_all("third");
    let huge = usize::try_from(versions::MAX_DOCUMENT_BYTES).unwrap() / 5 + 1;
    folder.write("docs/huge.md", &"word ".repeat(huge));
    folder.commit_all("fourth");
    let rows = read_rows(&folder);
    assert_eq!(rows[0], "null", "too large");
    assert_eq!(rows[2..], ["null", "null"]);
}

/// The words of each history row.
fn read_rows(folder: &Folder) -> Vec<String> {
    let rows = crate::git::commits::git_history(folder.vault.clone(), Some(20), None).unwrap();
    serde_json::to_value(rows)
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["words"].to_string())
        .collect()
}

#[test]
fn a_document_is_read_as_the_places_a_reader_names() {
    let text = "---\ntitle: T\nlist:\n  - a\n  - b\n---\nLead\nline.\n\n## Part ##\n- one\n  more\n1. two\n| a | b |\n| - | - |\n```sh\n# no heading\n\nrun\n```\nAfter.\n";
    let document = Document::from_text(text);
    let body = document.body();
    let read = |blocks: &[Block]| -> Vec<(Part, Option<String>, String)> {
        blocks
            .iter()
            .map(|block| (block.part, block.name.clone(), block.text.clone()))
            .collect()
    };
    let named =
        |part, name: Option<&str>, text: &str| (part, name.map(str::to_string), text.to_string());
    assert_eq!(
        read(&properties(&document)),
        [
            named(Part::Property, Some("title"), "T"),
            named(Part::Property, Some("list"), "- a\n  - b"),
        ]
    );
    assert_eq!(
        read(&body_blocks(&body)),
        [
            named(Part::Text, None, "Lead line."),
            named(Part::Heading, None, "## Part ##"),
            named(Part::Text, None, "- one more"),
            named(Part::Text, None, "1. two"),
            named(Part::Text, None, "| a | b |"),
            named(Part::Text, None, "| - | - |"),
            named(Part::Code, None, "```sh\n# no heading\n\nrun\n```"),
            named(Part::Text, None, "After."),
        ]
    );
}

/// Against the plain quadratic answer, over every pair of lists a small generator makes.
#[test]
fn kept_pairs_are_as_many_as_can_be() {
    let mut state = 7_u32;
    let mut next = |below: u32| {
        state = state.wrapping_mul(1_103_515_245).wrapping_add(12_345);
        (state >> 16) % below
    };
    for _ in 0..500 {
        let lengths = (next(12), next(12));
        let old: Vec<u32> = (0..lengths.0).map(|_| next(4)).collect();
        let new: Vec<u32> = (0..lengths.1).map(|_| next(4)).collect();
        let mut most = vec![vec![0_usize; new.len() + 1]; old.len() + 1];
        for a in (0..old.len()).rev() {
            for b in (0..new.len()).rev() {
                most[a][b] = if old[a] == new[b] {
                    most[a + 1][b + 1] + 1
                } else {
                    most[a + 1][b].max(most[a][b + 1])
                };
            }
        }
        let pairs = kept_pairs(&old, &new);
        assert_eq!(pairs.len(), most[0][0], "{old:?} {new:?}");
        assert!(pairs.iter().all(|&(a, b)| old[a] == new[b]));
        assert!(
            pairs
                .windows(2)
                .all(|two| two[0].0 < two[1].0 && two[0].1 < two[1].1)
        );
    }
}
