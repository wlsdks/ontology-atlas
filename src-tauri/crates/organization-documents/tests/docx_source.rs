//! A quote from a DOCX, XLSX or HTML source is looked for in the text of its units, read through
//! `raw-source-text`: one inside the document passes, one that is not there is refused.

#![expect(
    clippy::disallowed_methods,
    reason = "this test plants the files of a temporary folder, which the reader then walks"
)]

#[path = "support/day.rs"]
mod day;

use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{overview, read_folder};

/// A length as a ZIP header holds it.
fn four_bytes(length: usize) -> [u8; 4] {
    u32::try_from(length)
        .expect("a small archive")
        .to_le_bytes()
}

fn two_bytes(length: usize) -> [u8; 2] {
    u16::try_from(length)
        .expect("a small archive")
        .to_le_bytes()
}

/// A ZIP of stored entries, built as `raw-source-text`'s own tests build theirs
/// (`crates/raw-source-text/tests/hostile_sources.rs`); its reader checks no CRC.
fn stored_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut directory = Vec::new();
    for (name, data) in entries {
        let size = four_bytes(data.len());
        let offset = four_bytes(out.len());
        out.extend(0x0403_4b50_u32.to_le_bytes());
        out.extend([20, 0, 0, 0, 0, 0]);
        out.extend([0; 4]);
        out.extend(0_u32.to_le_bytes());
        out.extend(size);
        out.extend(size);
        out.extend(two_bytes(name.len()));
        out.extend([0, 0]);
        out.extend(name.as_bytes());
        out.extend(*data);
        directory.extend(0x0201_4b50_u32.to_le_bytes());
        directory.extend([20, 0, 20, 0, 0, 0, 0, 0]);
        directory.extend([0; 4]);
        directory.extend(0_u32.to_le_bytes());
        directory.extend(size);
        directory.extend(size);
        directory.extend(two_bytes(name.len()));
        directory.extend([0; 12]);
        directory.extend(offset);
        directory.extend(name.as_bytes());
    }
    let start = four_bytes(out.len());
    out.extend(&directory);
    out.extend(0x0605_4b50_u32.to_le_bytes());
    out.extend([0; 4]);
    out.extend(two_bytes(entries.len()));
    out.extend(two_bytes(entries.len()));
    out.extend(four_bytes(directory.len()));
    out.extend(start);
    out.extend([0, 0]);
    out
}

const DOCUMENT_XML: &str = "<?xml version=\"1.0\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>Refund policy</w:t></w:r></w:p><w:p><w:r><w:t>A refund above 500 is approved </w:t></w:r><w:r><w:t>by the finance lead.</w:t></w:r></w:p></w:body></w:document>";

fn decision(slug_name: &str, quote: &str) -> String {
    decision_from(slug_name, "sources/policy.docx", quote)
}

fn decision_from(slug_name: &str, source: &str, quote: &str) -> String {
    format!(
        "---\ntype: decision\ntitle: {slug_name}\nsummary: Who approves.\nclaims:\n  - says: threshold\n    value: \"500\"\n    basis: written\n    when: 2026-01-10\n    source: {source}\n    quote: \"{quote}\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
    )
}

fn plant(root: &Path, relative: &str, bytes: &[u8]) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().expect("a planted file has a folder"))
        .expect("the folder is made");
    fs::write(path, bytes).expect("the file is planted");
}

#[test]
fn a_quote_inside_a_docx_passes_and_one_that_is_not_there_is_refused() {
    let folder = tempfile::tempdir().unwrap();
    let docx = stored_zip(&[("word/document.xml", DOCUMENT_XML.as_bytes())]);
    plant(folder.path(), "sources/policy.docx", &docx);
    plant(
        folder.path(),
        "organization/decisions/found.md",
        decision("found", "approved by the finance lead").as_bytes(),
    );
    plant(
        folder.path(),
        "organization/decisions/missing.md",
        decision("missing", "approved by the claims lead").as_bytes(),
    );
    let read = read_folder(&VaultRoot::open(folder.path()).unwrap());
    let answer = overview(&read, &day("2026-11-25"));
    let problems: Vec<(&str, &str)> = answer
        .problems
        .iter()
        .map(|problem| (problem.location.as_str(), problem.code.as_str()))
        .collect();
    assert_eq!(
        problems,
        [(
            "organization/decisions/missing claim 1",
            "quote-not-in-source"
        )]
    );
    let found = read.document("organization/decisions/found").unwrap();
    assert_eq!(found.judgement.claims.len(), 1);
    assert!(found.judgement.claims[0].quote_checked);
}

#[test]
fn a_quote_past_where_reading_stopped_says_the_document_was_cut_short() {
    let folder = tempfile::tempdir().unwrap();
    let cut = DOCUMENT_XML.replace(
        "<w:p><w:r><w:t>A refund",
        "<w:p><w:r><w:t><![CDATA[never closed</w:t></w:r></w:p><w:p><w:r><w:t>A refund",
    );
    let docx = stored_zip(&[("word/document.xml", cut.as_bytes())]);
    plant(folder.path(), "sources/policy.docx", &docx);
    plant(
        folder.path(),
        "organization/decisions/after.md",
        decision("after", "approved by the finance lead").as_bytes(),
    );
    let read = read_folder(&VaultRoot::open(folder.path()).unwrap());
    let answer = overview(&read, &day("2026-11-25"));
    let details: Vec<(&str, &str)> = answer
        .problems
        .iter()
        .map(|problem| (problem.code.as_str(), problem.detail.as_str()))
        .collect();
    let at = cut.find("<![CDATA[").unwrap();
    assert_eq!(
        details,
        [(
            "quote-not-in-source",
            format!(
                "approved by the finance lead (not in the text read before reading `word/document.xml` stopped at byte {at}: it is not well-formed XML there; the quote may lie after that point)"
            )
            .as_str()
        )]
    );
}

#[test]
fn a_workbook_quote_matches_whether_or_not_it_keeps_an_empty_cells_place() {
    let folder = tempfile::tempdir().unwrap();
    let workbook =
        br#"<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>"#;
    let sheet = br#"<worksheet><sheetData><row r="1"><c t="inlineStr"><is><t>approver</t></is></c><c s="1"/><c t="inlineStr"><is><t>finance lead</t></is></c></row></sheetData></worksheet>"#;
    let xlsx = stored_zip(&[
        ("xl/workbook.xml", workbook.as_slice()),
        ("xl/worksheets/sheet1.xml", sheet.as_slice()),
    ]);
    plant(folder.path(), "sources/limits.xlsx", &xlsx);
    for (name, quote) in [
        ("old-form", "approver | finance lead"),
        ("new-form", "approver |  | finance lead"),
        ("wrong", "approver | claims lead"),
    ] {
        plant(
            folder.path(),
            &format!("organization/decisions/{name}.md"),
            decision_from(name, "sources/limits.xlsx", quote).as_bytes(),
        );
    }
    let read = read_folder(&VaultRoot::open(folder.path()).unwrap());
    let answer = overview(&read, &day("2026-11-25"));
    let problems: Vec<(&str, &str)> = answer
        .problems
        .iter()
        .map(|problem| (problem.location.as_str(), problem.code.as_str()))
        .collect();
    assert_eq!(
        problems,
        [(
            "organization/decisions/wrong claim 1",
            "quote-not-in-source"
        )]
    );
}

#[test]
fn a_quote_from_html_passes_as_its_words_read_or_as_the_file_spells_it() {
    let folder = tempfile::tempdir().unwrap();
    plant(
        folder.path(),
        "sources/policy.html",
        b"<p>Refunds &amp; returns are <b>approved</b> by the finance lead.</p>",
    );
    for (name, quote) in [
        ("as-read", "Refunds & returns are approved by"),
        ("as-spelled", "Refunds &amp; returns are <b>approved</b> by"),
        ("missing", "Refunds & returns are refused by"),
    ] {
        plant(
            folder.path(),
            &format!("organization/decisions/{name}.md"),
            decision_from(name, "sources/policy.html", quote).as_bytes(),
        );
    }
    let read = read_folder(&VaultRoot::open(folder.path()).unwrap());
    let problems: Vec<String> = overview(&read, &day("2026-11-25"))
        .problems
        .iter()
        .map(|problem| format!("{} {}", problem.location, problem.code))
        .collect();
    assert_eq!(
        problems,
        ["organization/decisions/missing claim 1 quote-not-in-source"]
    );
}
