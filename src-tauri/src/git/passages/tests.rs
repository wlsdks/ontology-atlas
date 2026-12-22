use super::blocks::{Block, Part, body_blocks, properties};
use super::sequence::kept_pairs;
use super::words::{Segment, SegmentKind, pieces, word_change};
use super::*;
use crate::git::commits::read_history;
use crate::git::test_support::Scratch;
use std::path::PathBuf;

fn segments(list: &[(SegmentKind, &str)]) -> Vec<Segment> {
    list.iter()
        .map(|&(kind, text)| Segment {
            kind,
            text: text.to_string(),
        })
        .collect()
}

/// The passage before and after, as a reader joins its segments.
fn both_versions(passage: &Passage) -> (String, String) {
    let without = |other: SegmentKind| {
        passage
            .segments
            .iter()
            .filter(|segment| segment.kind != other)
            .map(|segment| segment.text.as_str())
            .collect()
    };
    (without(SegmentKind::Added), without(SegmentKind::Removed))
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

    fn passages(&self, commit: Option<&str>) -> GitPassages {
        git_passages(self.vault.clone(), commit.map(str::to_string)).unwrap()
    }

    /// The one document `commit` changed.
    fn only(&self, commit: Option<&str>) -> ChangedDocument {
        let mut documents = self.passages(commit).documents;
        assert_eq!(documents.len(), 1, "{documents:?}");
        documents.remove(0)
    }
}

const ORDER: &str = "---\nuid: u-1\nslug: capabilities/order\nkind: capability\ntitle: Place an order\n---\n\nA person places an order and pays for it with a card.\n\n## Includes\n\n- The basket.\n- The receipt.\n";

#[test]
fn a_replaced_hangul_word_is_one_removed_and_one_added_segment() {
    let folder = Folder::new("passages-hangul");
    folder.write(
        "docs/order.md",
        "## 정의\n\n사람이 카드로 주문을 결제한다.\n",
    );
    folder.commit_all("first");
    folder.write(
        "docs/order.md",
        "## 정의\n\n사람이 계좌로 주문을 결제한다.\n",
    );
    let second = folder.commit_all("second");

    let document = folder.only(Some(&second));
    assert_eq!(document.status, DocumentStatus::Modified);
    assert_eq!(
        (document.change.places, document.change.passages.len()),
        (1, 1)
    );
    let passage = &document.change.passages[0];
    assert_eq!(passage.under.as_deref(), Some("정의"));
    assert_eq!(
        passage.segments,
        segments(&[
            (SegmentKind::Kept, "사람이 "),
            (SegmentKind::Removed, "카드로"),
            (SegmentKind::Added, "계좌로"),
            (SegmentKind::Kept, " 주문을 결제한다."),
        ])
    );
    assert_eq!(
        (document.change.words.added, document.change.words.removed),
        (1, 1)
    );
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

#[test]
fn a_changed_property_is_a_passage_under_its_name() {
    let folder = Folder::new("passages-property");
    folder.write("docs/order.md", ORDER);
    folder.commit_all("first");
    let moved = ORDER
        .replace("title: Place an order\n", "")
        .replace("uid: u-1\n", "title: Place one order\nuid: u-1\n");
    folder.write("docs/order.md", &moved);
    let second = folder.commit_all("second");

    let document = folder.only(Some(&second));
    assert_eq!(document.change.places, 1, "{:?}", document.change.passages);
    let passage = &document.change.passages[0];
    assert_eq!(passage.part, Part::Property);
    assert_eq!(passage.under.as_deref(), Some("title"));
    assert_eq!(
        both_versions(passage),
        ("Place an order".to_string(), "Place one order".to_string())
    );
    assert_eq!(document.kind.as_deref(), Some("capability"));
    assert_eq!(document.slug, "capabilities/order");
    assert_eq!(document.title.as_deref(), Some("Place one order"));
}

#[test]
fn a_new_and_a_deleted_document_come_and_go_whole() {
    let folder = Folder::new("passages-new-deleted");
    folder.write("docs/order.md", ORDER);
    let first = folder.commit_all("first");
    let added = folder.only(Some(&first));
    assert_eq!(added.status, DocumentStatus::Added);
    assert_eq!(added.change.places, 8);
    assert!(added.change.passages.iter().all(|passage| {
        passage.segments.len() == 1 && passage.segments[0].kind == SegmentKind::Added
    }));
    assert_eq!(added.change.words.removed, 0);

    folder.scratch.git(&["rm", "-q", "docs/order.md"]);
    folder.write("docs/other.md", "Nothing alike.\n");
    let second = folder.commit_all("second");
    let documents = folder.passages(Some(&second)).documents;
    let gone = &documents[0];
    assert_eq!(gone.status, DocumentStatus::Deleted);
    assert_eq!(gone.title.as_deref(), Some("Place an order"));
    assert_eq!((gone.change.places, gone.change.words.added), (8, 0));
    assert_eq!(gone.change.words.removed, added.change.words.added);
}

#[test]
fn a_renamed_document_is_one_document_with_its_old_name() {
    let folder = Folder::new("passages-rename");
    folder.write("docs/order.md", ORDER);
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/order.md", "docs/purchase.md"]);
    folder.write("docs/purchase.md", &ORDER.replace("basket", "cart"));
    let expected = |document: &ChangedDocument| {
        assert_eq!(document.status, DocumentStatus::Renamed);
        assert_eq!(document.path, "docs/purchase.md");
        assert_eq!(document.renamed_from.as_deref(), Some("docs/order.md"));
        assert_eq!(document.change.places, 1);
    };
    expected(&folder.only(None));
    // Moved by another program: Git's status lists one deleted and one untracked file.
    folder.scratch.git(&["reset", "-q"]);
    expected(&folder.only(None));
    let second = folder.commit_all("second");
    expected(&folder.only(Some(&second)));

    let row = &read_rows(&folder)[0];
    assert_eq!(row, r#"{"added":1,"removed":1}"#, "a rename is no rewrite");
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
fn a_merge_changes_what_it_brought_to_its_first_parent() {
    let scratch = Scratch::new("passages-merge");
    let (vault, merge) = scratch.merged_side_branch();
    let answer = git_passages(vault, Some(merge)).unwrap();
    assert_eq!(answer.documents.len(), 1);
    assert_eq!(answer.documents[0].path, "docs/two.md");
    assert_eq!(answer.documents[0].status, DocumentStatus::Added);
}

#[test]
fn the_uncommitted_folder_covers_untracked_documents_and_says_what_was_read() {
    let folder = Folder::new("passages-uncommitted");
    folder.write("docs/order.md", ORDER);
    folder.write("docs/gone.md", "An old note about shipping costs.\n");
    folder.commit_all("first");
    folder.write("docs/order.md", &ORDER.replace("receipt", "invoice"));
    folder.scratch.git(&["add", "docs/order.md"]);
    folder.write("docs/order.md", &ORDER.replace("receipt", "bill"));
    fs::remove_file(folder.scratch.work.join("docs/gone.md")).unwrap();
    folder.write("docs/new.md", "Written just now.\n");
    folder.write("docs/table.csv", "a,b\n");

    let answer = folder.passages(None);
    assert_eq!(answer.document_count, 4);
    let of = |path: &str| {
        answer
            .documents
            .iter()
            .find(|document| document.path == path)
            .unwrap()
    };
    let order = of("docs/order.md");
    assert_eq!(
        both_versions(&order.change.passages[0]),
        ("- The receipt.".to_string(), "- The bill.".to_string())
    );
    assert!(order.staged_apart, "the staged invoice is in neither text");
    assert_eq!(
        order.read_at,
        file_time(&folder.scratch.work.join("docs/order.md"))
    );
    assert_eq!(of("docs/gone.md").status, DocumentStatus::Deleted);
    assert_eq!(of("docs/gone.md").read_at, None);
    let new = of("docs/new.md");
    assert_eq!((new.status, new.change.places), (DocumentStatus::Added, 1));
    assert!(!new.staged_apart);
    let table = of("docs/table.csv");
    assert_eq!(
        (table.content, table.change.places),
        (Content::NotDocument, 0)
    );
}

#[test]
fn a_change_of_line_breaks_alone_is_said_and_shows_no_words() {
    let folder = Folder::new("passages-line-breaks");
    folder.write("docs/a.md", "One two\nthree four.\n");
    folder.commit_all("first");
    folder.write("docs/a.md", "One two three\nfour.\n");
    let document = folder.only(None);
    assert_eq!(
        (document.change.places, document.change.unseen_change),
        (0, true)
    );
}

#[test]
fn a_repository_without_a_commit_reads_every_document_as_new() {
    let folder = Folder::new("passages-no-commit");
    folder.write("docs/a.md", "First.\n");
    folder.scratch.git(&["update-ref", "-d", "HEAD"]);
    folder.scratch.git(&["rm", "-q", "--cached", "one.md"]);
    let document = folder.only(None);
    assert_eq!(document.status, DocumentStatus::Added);
    assert_eq!(document.change.places, 1);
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

    let answer = folder.passages(Some(&head));
    assert!(answer.parent_not_fetched);
    assert!(answer.documents.is_empty());
    assert_eq!(read_rows(&folder), ["null"]);
}

#[test]
fn a_commit_is_named_by_its_hash_alone() {
    let folder = Folder::new("passages-hash");
    for refused in ["--output=x", "main", "HEAD~1", ""] {
        let error = git_passages(folder.vault.clone(), Some(refused.to_string())).unwrap_err();
        assert!(error.starts_with("restore-source-invalid"), "{error}");
    }
    let unknown = git_passages(folder.vault, Some("a".repeat(40))).unwrap_err();
    assert!(unknown.starts_with("git-command-failed"), "{unknown}");
}

#[test]
fn a_limit_leaves_a_count_of_what_it_left_out() {
    let paragraphs: String = (0..MAX_PASSAGES + 5)
        .map(|at| format!("Paragraph number {at}.\n\n"))
        .collect();
    let folder = Folder::new("passages-limits");
    folder.write("docs/long.md", &paragraphs);
    let wide = format!("{}끝", "가나다라 ".repeat(MAX_PASSAGE_BYTES / 13 + 10));
    folder.write("docs/wide.md", &wide);
    folder.write(
        "docs/huge.md",
        &"word ".repeat(usize::try_from(MAX_DOCUMENT_BYTES).unwrap() / 5 + 1),
    );
    let first = folder.commit_all("first");
    for commit in [None, Some(first.as_str())] {
        if commit.is_none() {
            folder.scratch.git(&["reset", "-q", "--soft", "HEAD~1"]);
        } else {
            folder.scratch.git(&["reset", "-q", "--soft", &first]);
        }
        let documents = folder.passages(commit).documents;
        let huge = &documents[0];
        assert_eq!((huge.content, huge.change.places), (Content::TooLarge, 0));
        let long = &documents[1];
        assert_eq!(long.change.places, MAX_PASSAGES + 5);
        assert_eq!(long.change.passages.len(), MAX_PASSAGES);
        let cut = &documents[2].change.passages[0];
        assert!(cut.cut && cut.text_bytes() <= MAX_PASSAGE_BYTES);
        assert!(wide.starts_with(&cut.segments[0].text));
    }
}

/// A name that says secret is refused before and after a rename, committed or not, and a link is
/// never followed.
#[test]
fn a_secret_name_and_a_link_are_named_and_never_read() {
    let folder = Folder::new("passages-secret");
    let secret = "The password is hunter2 for every one of the servers.\n";
    folder.write("docs/credentials/server.md", secret);
    folder.write("docs/plain.md", "Nothing here.\n");
    let first = folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/credentials/server.md", "docs/server.md"]);
    let staged = folder.passages(None);
    let second = folder.commit_all("second");
    folder.write("docs/credentials/new.md", secret);
    #[cfg(unix)]
    {
        let outside = folder.scratch.work.join("outside.md");
        fs::write(&outside, secret).unwrap();
        std::os::unix::fs::symlink(&outside, folder.scratch.work.join("docs/link.md")).unwrap();
    }
    let untracked = folder.passages(None);
    let answers = [
        folder.passages(Some(&first)),
        staged,
        folder.passages(Some(&second)),
        untracked,
    ];
    for answer in &answers {
        let sent = serde_json::to_string(answer).unwrap();
        assert!(!sent.contains("hunter2"), "{sent}");
        assert!(
            answer
                .documents
                .iter()
                .any(|document| document.content == Content::SecretName),
            "{sent}"
        );
    }
    #[cfg(unix)]
    assert!(answers[3].documents.iter().any(|document| {
        document.path == "docs/link.md" && document.content == Content::NotDocument
    }));
    assert_eq!(read_rows(&folder), ["null", "null"]);
}

#[test]
fn a_document_is_read_as_the_places_a_reader_names() {
    let text = "---\ntitle: T\nlist:\n  - a\n  - b\n---\nLead\nline.\n\n## Part ##\n- one\n  more\n1. two\n| a | b |\n| - | - |\n```sh\n# no heading\n\nrun\n```\nAfter.\n";
    let document = Document::from_text(text);
    let body = document.body();
    let read = |blocks: &[Block<'_>]| -> Vec<(Part, Option<String>, String)> {
        blocks
            .iter()
            .map(|block| (block.part, block.under.clone(), block.text.clone()))
            .collect()
    };
    let named =
        |part, under: Option<&str>, text: &str| (part, under.map(str::to_string), text.to_string());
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
            named(Part::Text, Some("Part"), "- one more"),
            named(Part::Text, Some("Part"), "1. two"),
            named(Part::Text, Some("Part"), "| a | b |"),
            named(Part::Text, Some("Part"), "| - | - |"),
            named(Part::Code, Some("Part"), "```sh\n# no heading\n\nrun\n```"),
            named(Part::Text, Some("Part"), "After."),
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

/// Over the commits this checkout holds of the repository's own folder: every block of both texts
/// is either the same in both or in exactly one passage, whole.
#[test]
fn both_versions_of_this_repositorys_documents_come_back_from_the_segments() {
    let vault = crate::verbatim::canonicalize(
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../docs/ontology"),
    )
    .unwrap();
    let Ok(Some(repo_root)) = crate::git::find_repo_root(&vault) else {
        return;
    };
    let spec = vault_pathspec(&repo_root, &vault);
    let commits = read_history(&repo_root, &vault, &spec, None, 60).unwrap();
    let mut compared = 0;
    for commit in serde_json::to_value(&commits).unwrap().as_array().unwrap() {
        let changes =
            CommitChanges::read(&repo_root, &spec, commit["hash"].as_str().unwrap()).unwrap();
        for version in changes.versions(&repo_root, usize::MAX).unwrap().0 {
            let Ok((old, new)) = version.compared() else {
                continue;
            };
            let change = document_change(old, new);
            let (mut old_left, mut new_left) = (block_texts(old), block_texts(new));
            for passage in &change.passages {
                let (before, after) = both_versions(passage);
                for (text, left) in [(before, &mut old_left), (after, &mut new_left)] {
                    if text.is_empty() {
                        continue;
                    }
                    let at = left
                        .iter()
                        .position(|block| *block == (passage.part, text.clone()));
                    left.remove(at.unwrap_or_else(|| panic!("{}: {text}", version.path)));
                }
            }
            old_left.sort();
            new_left.sort();
            assert_eq!(old_left, new_left, "{}", version.path);
            compared += 1;
        }
    }
    assert!(compared > 0);
}

fn block_texts(text: Option<&str>) -> Vec<(Part, String)> {
    let document = Document::from_text(text.unwrap_or_default());
    let body = document.body();
    properties(&document)
        .into_iter()
        .chain(body_blocks(&body))
        .map(|block| (block.part, block.text))
        .filter(|(_, text)| !text.is_empty())
        .collect()
}

/// In this repository's own folder 108 of 112 documents define themselves before the first `##`,
/// where the nearest heading is their title.
#[test]
fn the_definition_is_known_by_its_place_and_not_by_its_heading() {
    let folder = Folder::new("passages-definition");
    let text = |word: &str| {
        format!(
            "---\ndescription: {word}\n---\n\n# Order {word}\n\nLead {word}.\n\n```\n{word}\n```\n\n## Definition\n\nDefined {word}.\n\n### Notes\n\nNoted {word}.\n\n## Definition\n\nAgain {word}.\n"
        )
    };
    folder.write("docs/order.md", &text("one"));
    folder.commit_all("first");
    folder.write("docs/order.md", &text("two"));
    let change = folder.only(None).change;
    let definitions: Vec<String> = change
        .passages
        .iter()
        .filter(|passage| passage.definition)
        .map(|passage| passage.segments[0].text.clone())
        .collect();
    assert_eq!(definitions, ["Lead ", "Defined "]);
}

#[test]
fn files_outside_the_folder_are_counted_and_never_named() {
    let folder = Folder::new("passages-outside");
    fs::create_dir_all(folder.scratch.work.join("src")).unwrap();
    let long = "a line of code that moves with its file\n".repeat(5);
    folder.write("src/moved.txt", &long);
    folder.write("src/gone.txt", "gone\n");
    folder.commit_all("first");
    folder.write("docs/order.md", "one\n");
    folder.write("src/new.txt", "new\n");
    folder
        .scratch
        .git(&["mv", "src/moved.txt", "src/place.txt"]);
    folder.scratch.git(&["rm", "-q", "src/gone.txt"]);
    let both = folder.commit_all("both");
    let answer = folder.passages(Some(&both));
    assert_eq!((answer.outside_files, answer.document_count), (Some(3), 1));
    let sent = serde_json::to_string(&answer).unwrap();
    assert!(!sent.contains("src/"), "{sent}");

    folder.write("src/new.txt", "newer\n");
    let elsewhere = folder.commit_all("elsewhere");
    let answer = folder.passages(Some(&elsewhere));
    assert_eq!((answer.outside_files, answer.document_count), (Some(1), 0));
    assert_eq!(folder.passages(None).outside_files, None);

    // Across the edge, either way: a change of both sides.
    folder.scratch.git(&["mv", "src/place.txt", "docs/in.txt"]);
    folder.write("docs/out.txt", &long.replace("line", "row"));
    folder.commit_all("one in");
    folder.scratch.git(&["mv", "docs/out.txt", "src/out.txt"]);
    folder.scratch.git(&["mv", "docs/order.md", "docs/sale.md"]);
    let out = folder.commit_all("one out");
    let into = folder.scratch.git(&["rev-parse", "HEAD~1"]);
    for (commit, documents) in [(into, 2), (out, 2)] {
        let answer = folder.passages(Some(&commit));
        assert_eq!(
            (answer.outside_files, answer.document_count),
            (Some(1), documents)
        );
    }
}

/// A moved folder is as many documents as it holds, whoever moved it.
#[test]
fn the_limit_counts_a_renamed_document_once() {
    let folder = Folder::new("passages-moved-folder");
    let count = MAX_DOCUMENTS + 20;
    for n in 0..count {
        let text = format!("---\nuid: u-{n}\n---\n\nDocument {n} says a thing.\n");
        folder.write(&format!("docs/a/d{n:03}.md"), &text);
    }
    folder.commit_all("first");
    let work = &folder.scratch.work;
    fs::rename(work.join("docs/a"), work.join("docs/z")).unwrap();
    let expected = |answer: &GitPassages| {
        assert_eq!(answer.document_count, count);
        assert_eq!(answer.documents.len(), MAX_DOCUMENTS);
        let is_renamed = |document: &ChangedDocument| document.status == DocumentStatus::Renamed;
        assert!(answer.documents.iter().all(is_renamed));
    };
    expected(&folder.passages(None));
    let moved = folder.commit_all("move");
    expected(&folder.passages(Some(&moved)));
}

/// Discard takes such a line away too, whatever else it takes.
#[test]
fn a_front_matter_line_that_is_no_property_is_shown() {
    let folder = Folder::new("passages-comment");
    let text = |line: &str, last: &str| {
        format!("---\ntitle: T\n{line}kind: capability\n---\n\nOne two {last}.\n")
    };
    folder.write("docs/a.md", &text("", "three"));
    folder.commit_all("first");
    for line in ["# why: the owner asked", "loose words nobody parses"] {
        folder.write("docs/a.md", &text(&format!("{line}\n"), "four"));
        let document = folder.only(None);
        assert_eq!(document.change.places, 2, "{line}");
        let shown = &document.change.passages[0];
        assert_eq!((shown.part, &shown.under), (Part::Property, &None));
        assert_eq!(both_versions(shown), (String::new(), line.to_string()));
    }
    folder.write("docs/a.md", &text("# why\n", "three"));
    folder.commit_all("comment");
    folder.write("docs/a.md", &text("# why\n", "four"));
    let change = &folder.only(None).change;
    assert_eq!((change.places, change.unseen_change), (1, false));
}

/// Nothing of the file is told, the names in its front matter neither.
#[test]
fn a_withheld_document_tells_its_path_alone() {
    let folder = Folder::new("passages-withheld-names");
    folder.write("docs/credentials/a.md", ORDER);
    folder.commit_all("first");
    folder
        .scratch
        .git(&["mv", "docs/credentials/a.md", "docs/a.md"]);
    folder.write("docs/a.md", &ORDER.replace("Place", "Make"));
    let document = folder.only(None);
    assert_eq!(document.content, Content::SecretName);
    assert_eq!((&document.kind, &document.title), (&None, &None));
    assert_eq!(document.slug, "a");
}
