//! A DOCX as its paragraphs in order. A paragraph styled as a heading opens a section, and every
//! paragraph under it carries that heading's `h:<slug>` anchor; paragraphs before the first heading
//! carry `p1`, the one page a short letter or note has.

use std::collections::{HashMap, HashSet};
use std::ops::ControlFlow;

use answer_format::whitespace::{collapse_whitespace, trim};

use crate::citable_unit::{Unit, UnitKind, UnitPlace};
use crate::heading_slug::heading_slug;
use crate::office_xml::{Name, Node, PartStop, ReadStop, Vocabulary::Math, Vocabulary::Word, walk};
use crate::unit_sink::UnitSink;

struct Paragraph {
    text: String,
    /// The anchor a heading would have without a repeat to tell apart; `None` for a paragraph.
    heading_base: Option<String>,
}

/// A `<w:p>` as it is read: its text so far and the first style it names.
#[derive(Default)]
struct OpenParagraph {
    text: String,
    style: Option<String>,
}

fn is_heading_style(style: &str) -> bool {
    let without_digits = style.trim_end_matches(|character: char| character.is_ascii_digit());
    ["heading", "title"]
        .iter()
        .any(|name| without_digits.eq_ignore_ascii_case(name))
        || matches!(
            without_digits,
            "\u{c81c}\u{baa9}" | "\u{898b}\u{51fa}\u{3057}"
        )
}

/// Every `<w:p>` of the document with text, in order, with its text and style (an empty one is
/// dropped as it closes, so a document of empty paragraphs holds none); tabs and line breaks read as
/// spaces, so words do not fuse. Only what the document says now is read: no deleted text, field
/// code or drawing measure, and moved text only where it went. A paragraph ends at the first `</w:p>` after it, so a text box's
/// paragraph inside it is read as part of it and the rest of it after the box is not read.
fn read_paragraphs(document_xml: &str) -> (Vec<OpenParagraph>, Option<ReadStop>) {
    let mut paragraphs = Vec::new();
    let mut open: Option<OpenParagraph> = None;
    let mut in_text = false;
    let mut in_moved_away = false;
    let holds_text = |name: &Name<'_>| name.is(Word, "t") || name.is(Math, "t");
    let walked = walk::<()>(document_xml, |node| {
        match node {
            Node::Open(tag) if holds_text(&tag.name) => in_text = true,
            Node::Close(name) if holds_text(&name) => in_text = false,
            Node::Open(tag) if tag.name.is(Word, "moveFrom") => in_moved_away = true,
            Node::Close(name) if name.is(Word, "moveFrom") => in_moved_away = false,
            Node::Open(tag) if tag.name.is(Word, "p") => {
                open.get_or_insert_with(OpenParagraph::default);
            }
            Node::Close(name) if name.is(Word, "p") => {
                paragraphs.extend(
                    open.take()
                        .filter(|paragraph| !trim(&paragraph.text).is_empty()),
                );
            }
            Node::Open(tag) | Node::Empty(tag) => {
                if let Some(paragraph) = open.as_mut() {
                    if ["tab", "br", "cr"]
                        .iter()
                        .any(|space| tag.name.is(Word, space))
                    {
                        paragraph.text.push(' ');
                    } else if tag.name.is(Word, "noBreakHyphen") {
                        paragraph.text.push('-');
                    } else if tag.name.is(Word, "pStyle") && paragraph.style.is_none() {
                        paragraph.style = tag
                            .attribute(Some(Word), "val")
                            .filter(|style| !style.is_empty());
                    }
                }
            }
            Node::Text(text) => {
                if in_text
                    && !in_moved_away
                    && let Some(paragraph) = open.as_mut()
                {
                    paragraph.text.push_str(text);
                }
            }
            Node::Close(_) => {}
        }
        ControlFlow::Continue(())
    });
    (paragraphs, walked.stop())
}

fn paragraphs_of(document_xml: &str) -> (Vec<Paragraph>, Option<ReadStop>) {
    let (read_paragraphs, stop) = read_paragraphs(document_xml);
    let mut paragraphs = Vec::new();
    let mut heading_count = 0usize;
    for read in read_paragraphs {
        let text = collapse_whitespace(trim(&read.text));
        if text.is_empty() {
            continue;
        }
        if is_heading_style(read.style.as_deref().unwrap_or("")) {
            heading_count += 1;
            let slug = heading_slug(&text);
            let base = if slug.is_empty() {
                format!("h:heading-{heading_count}")
            } else {
                format!("h:{slug}")
            };
            paragraphs.push(Paragraph {
                text,
                heading_base: Some(base),
            });
        } else {
            paragraphs.push(Paragraph {
                text,
                heading_base: None,
            });
        }
    }
    (paragraphs, stop)
}

/// The headings whose natural anchor several headings share, as `base (N occurrences)`.
fn ambiguous_bases(paragraphs: &[Paragraph], counts: &HashMap<&str, usize>) -> Vec<String> {
    let mut seen = HashSet::new();
    paragraphs
        .iter()
        .filter_map(|paragraph| paragraph.heading_base.as_deref())
        .filter(|base| seen.insert(*base))
        .filter(|base| counts.get(base).copied().unwrap_or(0) > 1)
        .map(|base| {
            format!(
                "{base} ({} occurrences)",
                counts.get(base).copied().unwrap_or(0)
            )
        })
        .collect()
}

/// Offers the units of `document_xml`, adds where it stopped being read to `stops`, and returns
/// the note about headings that repeat, if any.
pub(crate) fn offer_docx_units(
    document_xml: &str,
    collector: &mut impl UnitSink,
    stops: &mut Vec<PartStop>,
) -> Option<String> {
    let (paragraphs, stop) = paragraphs_of(document_xml);
    stops.extend(stop.map(|stop| stop.in_part("word/document.xml", "a document part")));
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for base in paragraphs
        .iter()
        .filter_map(|paragraph| paragraph.heading_base.as_deref())
    {
        *counts.entry(base).or_default() += 1;
    }
    let ambiguous = ambiguous_bases(&paragraphs, &counts);
    // A unique `Scope 2` keeps `h:scope-2` even when `h:scope` repeats, so every natural base is
    // reserved before a repeat is numbered.
    let reserved: HashSet<&str> = counts.keys().copied().collect();
    let mut used: HashSet<String> = HashSet::new();
    let mut next_suffix: HashMap<&str, usize> = HashMap::new();
    let mut anchor = "p1".to_string();
    let mut heading: Option<String> = None;
    for paragraph in &paragraphs {
        let kind = if let Some(base) = paragraph.heading_base.as_deref() {
            heading = Some(paragraph.text.clone());
            if counts.get(base) == Some(&1) {
                anchor = base.to_string();
            } else {
                let suffix = next_suffix.entry(base).or_insert(1);
                anchor = loop {
                    let generated = format!("{base}-{suffix}");
                    *suffix += 1;
                    if !reserved.contains(generated.as_str()) && !used.contains(&generated) {
                        break generated;
                    }
                };
            }
            used.insert(anchor.clone());
            UnitKind::Heading
        } else {
            UnitKind::Paragraph
        };
        collector.offer(|| Unit {
            anchor: anchor.clone(),
            place: UnitPlace::Section(heading.clone()),
            text: paragraph.text.clone(),
            kind,
        });
    }
    (!ambiguous.is_empty()).then(|| {
        format!(
            "Ambiguous legacy DOCX heading addresses: {}. Duplicate headings use distinct generated anchors in the returned units; cite those anchors instead.",
            ambiguous.join(", ")
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::unit_window::{UnitWindow, WindowCollector};

    fn paragraph(style: Option<&str>, text: &str) -> String {
        let style = style.map_or(String::new(), |style| {
            format!("<w:pPr><w:pStyle w:val=\"{style}\"/></w:pPr>")
        });
        format!("<w:p>{style}<w:r><w:t>{text}</w:t></w:r></w:p>")
    }

    #[test]
    fn a_paragraph_of_only_whitespace_is_not_kept() {
        let xml = [
            "<w:p><w:r><w:t> \u{3000}</w:t><w:tab/></w:r></w:p>",
            &paragraph(None, "kept"),
            "<w:p/><w:p></w:p>",
        ]
        .concat();
        let (read, stop) = read_paragraphs(&xml);
        let texts: Vec<&str> = read
            .iter()
            .map(|paragraph| paragraph.text.as_str())
            .collect();
        assert_eq!((texts, stop), (vec!["kept"], None));
    }

    #[test]
    fn a_repeated_heading_is_numbered_around_the_names_unique_headings_keep() {
        let xml = [
            paragraph(None, "before"),
            paragraph(Some("Heading1"), "Scope"),
            paragraph(None, "one"),
            paragraph(Some("Heading1"), "Scope"),
            paragraph(Some("Heading2"), "Scope 1"),
            paragraph(None, "two"),
        ]
        .concat();
        let mut collector = WindowCollector::new(&UnitWindow::default());
        let note = offer_docx_units(&xml, &mut collector, &mut Vec::new()).expect("a note");
        let units = collector.finish().units;
        let anchors: Vec<&str> = units.iter().map(|unit| unit.anchor.as_str()).collect();
        assert_eq!(
            anchors,
            [
                "p1",
                "h:scope-2",
                "h:scope-2",
                "h:scope-3",
                "h:scope-1",
                "h:scope-1"
            ]
        );
        assert!(note.contains("h:scope (2 occurrences)"));
    }

    #[test]
    fn a_paragraph_reads_what_the_document_says_now() {
        let xml = "<w:p>\
            <w:r><w:t>Pay in 30</w:t><w:noBreakHyphen/><w:t>day</w:t><w:cr/><w:t>terms</w:t></w:r>\
            <w:del><w:r><w:delText> or 60</w:delText></w:r></w:del>\
            <w:moveFrom><w:r><w:t> moved</w:t></w:r></w:moveFrom>\
            <w:r><w:instrText> PAGE </w:instrText></w:r>\
            <w:r><w:drawing><wp:posOffset>4500</wp:posOffset></w:drawing></w:r>\
            <m:oMath><m:r><m:t> x=1</m:t></m:r></m:oMath></w:p>";
        let (paragraphs, stop) = paragraphs_of(xml);
        assert!(stop.is_none());
        let texts: Vec<&str> = paragraphs.iter().map(|read| read.text.as_str()).collect();
        assert_eq!(texts, ["Pay in 30-day terms x=1"]);
    }
}
