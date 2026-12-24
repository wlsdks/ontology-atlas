//! A source's name in the two Unicode forms: as the disk holds it, and as a page spells it.

use super::*;

const COMPOSED: &str = "sources/\u{d68c}\u{c758}\u{b85d}.md";
const DECOMPOSED: &str = "sources/\u{1112}\u{116c}\u{110b}\u{1174}\u{1105}\u{1169}\u{11a8}.md";

/// A page and a saved answer about one source, each spelling its name as `cited`.
fn page(cited: &str, extra: &str) -> String {
    let hash = sha256_hex(b"minutes");
    format!(
        "---\ntitle: Minutes\ncreated_by: claude\ncompiled_at: 2026-11-19T00:00:00Z\nsources:\n  - {cited}\nsource_hash:\n  {cited}: {hash}\nstatus: draft\nsummary: What was said.\n{extra}---\n\n## Summary\n\nWhat was said.\n\n## Facts\n\n- It rained. [[src:{cited}#l1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n"
    )
}

/// The row, the page check, the review of an answer and the places cited say one thing, whichever
/// form the file and the page have.
#[test]
fn a_page_finds_its_source_in_either_form_of_the_name() {
    for on_disk in [COMPOSED, DECOMPOSED] {
        for cited in [COMPOSED, DECOMPOSED] {
            let extra = format!(
                "answer_question: \"Did it rain?\"\nanswer_observed_at: 2026-11-19T00:00:00Z\nanswer_scope_sources:\n  - {cited}\nanswer_source_observations:\n  {cited}: {}\n",
                sha256_hex(b"minutes")
            );
            let (minutes, answer) = (page(cited, ""), page(cited, &extra));
            let folder = Opened::new(&[
                (on_disk, "minutes"),
                ("wiki/minutes.md", &minutes),
                ("wiki/answers/2026-11-19-rain.md", &answer),
            ]);
            // The app names a file it hashed as the row does.
            let mut measured = folder.measured(&[]);
            measured[0].path = COMPOSED.to_string();
            let first = folder.rows(None, measured.clone());
            folder.rows(Some(first.answer), Vec::new());
            let rows = folder.rows(None, measured);

            let case = format!("{on_disk:?} cited as {cited:?}");
            let row = source(&rows, COMPOSED);
            assert_eq!(row.state, SourceCompileState::Compiled, "{case}");
            assert_eq!(
                names(&row.cited_by),
                ["wiki/answers/2026-11-19-rain", "wiki/minutes"],
                "{case}"
            );
            for page in all(&rows.pages) {
                let verdict = page.verdict.as_ref().expect("read");
                let codes: Vec<&str> = verdict.problems.iter().map(|it| &*it.code).collect();
                assert!(
                    !codes.contains(&"citation-target-missing"),
                    "{case}: {codes:?}"
                );
            }
            let LibraryReply::CitedPlaces { places } = folder.ask(LibraryQuestion::CitedPlaces {
                source: COMPOSED.to_string(),
            }) else {
                panic!("places");
            };
            assert_eq!(places.len(), 1, "{case}");
            assert_eq!(places[0].pages.len(), 2, "{case}");
            let LibraryReply::AnswerReviews(answer) = folder.ask(LibraryQuestion::AnswerReviews {})
            else {
                panic!("reviews");
            };
            assert!(answer.reviews.is_empty(), "{case}: {:?}", answer.reviews);
        }
    }
}

/// Only some disks hold both. Neither file is picked: the row cannot be read, and is not offered to
/// be written from.
#[test]
fn two_files_of_one_name_are_one_row_that_cannot_be_read() {
    let minutes = page(COMPOSED, "");
    for files in [
        vec![(COMPOSED, "minutes"), (DECOMPOSED, "other")],
        vec![
            (COMPOSED, "minutes"),
            (DECOMPOSED, "other"),
            ("wiki/minutes.md", &minutes),
        ],
    ] {
        let folder = Opened::new(&files);
        let rows = folder.settled();
        assert_eq!(all(&rows.sources).len(), 1);
        let row = source(&rows, COMPOSED);
        assert_eq!(row.state, SourceCompileState::Unreadable);
        assert!(!row.needs_compile);
    }
}
