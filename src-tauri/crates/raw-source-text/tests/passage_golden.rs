//! The answers recorded from the readers this crate replaces, replayed over the same bytes
//! (`tests/fixtures/source-passage-golden.json`): an address a wiki page cites must keep naming the
//! same text.

#![expect(
    clippy::indexing_slicing,
    reason = "a golden that lacks a field fails its test"
)]

use std::collections::BTreeSet;

use base64::prelude::{BASE64_STANDARD, Engine};
use raw_source_text::{
    ArchiveFault, DEFAULT_UNIT_LIMIT, MAX_UNIT_LIMIT, MAX_WINDOW_CHARS, Unit, UnitWindow,
    UnitsError, read_source_outline, read_source_passage, read_units, read_whole_source,
};
use serde_json::{Value, json};

const MADE_UP_NAMESPACE: &str = "the input binds `w:` to the namespace `x`, which is not \
    WordprocessingML, so its elements are not Word's and it has no paragraphs; the recorded readers \
    matched the prefix and never looked at what it is bound to";

/// The inputs this crate answers otherwise than recorded on purpose, each with its reason. Every one
/// must differ, so the list cannot outlive its reason, and must get the recorded answer once its
/// bytes bind `w:` to Word's namespace (`base64InTheWordNamespace`), so the reason is the only one.
const EXPECTED_DIFFERENCES: [(&str, &str); 3] = [
    ("a DOCX with unique headings, deflated", MADE_UP_NAMESPACE),
    (
        "a DOCX with colliding headings, whose generated anchors and note are the contract",
        MADE_UP_NAMESPACE,
    ),
    ("a DOCX stored without compression", MADE_UP_NAMESPACE),
];

fn golden() -> Value {
    serde_json::from_str(include_str!(
        "../../../../tests/fixtures/source-passage-golden.json"
    ))
    .expect("the golden is JSON")
}

struct Input {
    bytes: Vec<u8>,
    path: String,
}

impl Input {
    fn read(input: &Value, encoded: &str) -> Self {
        let encoded = input[encoded].as_str().expect("the input's bytes");
        Self {
            bytes: BASE64_STANDARD.decode(encoded).expect("base64"),
            path: input["path"].as_str().expect("a path").to_string(),
        }
    }

    fn extension(&self) -> &str {
        self.path.rsplit_once('.').expect("an extension").1
    }
}

/// Holds what `answer` says of the input `name` to what was recorded, or to the difference named for
/// it in [`EXPECTED_DIFFERENCES`].
fn assert_recorded(
    golden: &Value,
    name: &str,
    asked: &str,
    recorded: &Value,
    answer: impl Fn(&Input) -> Value,
) {
    let input = &golden["inputs"][name];
    let answered = answer(&Input::read(input, "base64"));
    match EXPECTED_DIFFERENCES
        .iter()
        .find(|(named, _)| *named == name)
    {
        None => assert_eq!(&answered, recorded, "{name}: {asked}"),
        Some((_, reason)) => {
            assert_ne!(&answered, recorded, "{name}: {asked}: no longer {reason}");
            let in_word = answer(&Input::read(input, "base64InTheWordNamespace"));
            assert_eq!(&in_word, recorded, "{name}: {asked}, in Word's namespace");
        }
    }
}

fn texts(units: &[Unit]) -> Vec<&str> {
    units.iter().map(|unit| unit.text.as_str()).collect()
}

/// A unit as the golden spells it: every field there, `null` when the unit has none.
fn recorded_form(unit: &Unit) -> Value {
    let written = serde_json::to_value(unit).expect("a unit is JSON");
    json!({
        "anchor": written["anchor"],
        "kind": written["kind"],
        "heading": written["heading"],
        "sheet": written["sheet"],
        "text": written["text"],
    })
}

fn window_of(call: &Value) -> UnitWindow {
    let number = |name: &str| {
        let sent = call[name].as_u64()?;
        Some(usize::try_from(sent).expect("a count of units"))
    };
    UnitWindow {
        from: number("from").unwrap_or(1),
        limit: number("limit").unwrap_or(DEFAULT_UNIT_LIMIT),
        sheet: number("sheet"),
    }
}

#[test]
fn a_window_holds_at_most_what_was_recorded() {
    assert_eq!(
        golden()["bounds"],
        json!({
            "defaultLimit": DEFAULT_UNIT_LIMIT,
            "maxLimit": MAX_UNIT_LIMIT,
            "maxChars": MAX_WINDOW_CHARS,
        })
    );
}

#[test]
fn every_recorded_call_gets_the_recorded_answer() {
    let golden = golden();
    let mut replayed = BTreeSet::new();
    for (name, input) in golden["inputs"].as_object().expect("inputs") {
        for call in input["calls"].as_array().expect("calls") {
            let key = format!("{name} \u{2014} {call}");
            let recorded = &golden["calls"][&key];
            assert!(recorded.is_object(), "`{key}` was not recorded");
            assert_recorded(&golden, name, &key, recorded, |source| {
                let answer = read_units(&source.bytes, source.extension(), &window_of(call))
                    .unwrap_or_else(|error| panic!("{key}: {error}"));
                json!({
                    "format": answer.format,
                    "unitCount": answer.unit_count,
                    "from": answer.from,
                    "truncated": answer.truncated,
                    "next": answer.next,
                    "note": answer.note,
                    "units": answer.units.iter().map(recorded_form).collect::<Vec<_>>(),
                })
            });
            replayed.insert(key);
        }
    }
    let recorded: BTreeSet<String> = golden["calls"]
        .as_object()
        .expect("calls")
        .keys()
        .cloned()
        .collect();
    assert_eq!(replayed, recorded, "every recorded call has its input");
}

/// The windows of a file, one after the other, are the whole read.
#[test]
fn a_whole_read_is_every_window_joined() {
    let golden = golden();
    for (name, input) in golden["inputs"].as_object().expect("inputs") {
        for encoded in ["base64", "base64InTheWordNamespace"] {
            if input[encoded].is_null() {
                continue;
            }
            let source = Input::read(input, encoded);
            let whole = read_whole_source(&source.bytes, source.extension()).expect(name);
            let mut units = Vec::new();
            let mut from = Some(1);
            while let Some(first) = from {
                let window = UnitWindow {
                    from: first,
                    limit: 100,
                    sheet: None,
                };
                let part = read_units(&source.bytes, source.extension(), &window).expect(name);
                assert_eq!((part.format, &part.note), (whole.format, &whole.note));
                units.extend(part.units);
                from = part.next;
            }
            assert_eq!(units, whole.units, "{name}");
        }
    }
}

#[test]
fn every_recorded_citation_names_the_recorded_passage() {
    let golden = golden();
    let citations = golden["citedPassages"].as_array().expect("citations");
    assert!(!citations.is_empty());
    for citation in citations {
        let name = citation["case"].as_str().expect("a case");
        let anchor = citation["anchor"].as_str().expect("an anchor");
        // The caption is chosen on the screen; `before`, `after` and `candidates` are recorded only
        // where they say something.
        let asked: Vec<&str> = ["state", "cited", "before", "after", "candidates"]
            .into_iter()
            .filter(|field| !citation[*field].is_null())
            .collect();
        let only = |answer: &Value| -> Value {
            asked
                .iter()
                .map(|field| ((*field).to_string(), answer[*field].clone()))
                .collect::<serde_json::Map<_, _>>()
                .into()
        };
        assert_recorded(&golden, name, anchor, &only(citation), |source| {
            let passage = read_source_passage(&source.bytes, source.extension(), anchor)
                .unwrap_or_else(|error| panic!("{name}#{anchor}: {error}"));
            only(&json!({
                "state": passage.state,
                "cited": texts(&passage.cited),
                "before": texts(&passage.before),
                "after": texts(&passage.after),
                "candidates": passage.candidates,
            }))
        });
    }
}

/// An address the reader gives out always resolves, to a passage that holds the unit it was given
/// for; an address no file holds gives no text and no alternative.
#[test]
fn every_unit_is_in_the_passage_its_own_anchor_names() {
    let golden = golden();
    let mut resolved = 0;
    for (name, input) in golden["inputs"].as_object().expect("inputs") {
        for encoded in ["base64", "base64InTheWordNamespace"] {
            if input[encoded].is_null() {
                continue;
            }
            let source = Input::read(input, encoded);
            let ask = |anchor: &str| {
                let passage = read_source_passage(&source.bytes, source.extension(), anchor);
                passage.unwrap_or_else(|error| panic!("{name}#{anchor}: {error}"))
            };
            let whole = read_whole_source(&source.bytes, source.extension()).expect(name);
            for unit in &whole.units {
                let passage = ask(&unit.anchor);
                assert!(passage.cited.contains(unit), "{name}#{}", unit.anchor);
                assert_eq!(passage.unit_count, whole.units.len());
                resolved += 1;
            }
            let missing = ask("h:retention");
            assert!(
                [&missing.cited, &missing.before, &missing.after]
                    .iter()
                    .all(|units| units.is_empty())
                    && missing.candidates.is_empty(),
                "{name}"
            );
        }
    }
    assert!(resolved > 300, "only {resolved} units were asked for");
}

/// A stored entry with one byte changed keeps its length, so only its checksum tells. A person is
/// never shown it as the document's own words.
#[test]
fn a_document_damaged_on_disk_is_refused_by_a_whole_read() {
    let golden = golden();
    let mut source = Input::read(
        &golden["inputs"]["a DOCX stored without compression"],
        "base64InTheWordNamespace",
    );
    assert!(read_source_passage(&source.bytes, "docx", "h:stored").is_ok());
    let word = b"compression";
    let at = source
        .bytes
        .windows(word.len())
        .position(|bytes| bytes == word)
        .expect("the stored text");
    source.bytes[at] ^= 1;
    let refused = UnitsError::Archive(ArchiveFault::WrongChecksum {
        name: "word/document.xml".to_string(),
    });
    assert_eq!(
        read_source_passage(&source.bytes, "docx", "h:stored"),
        Err(refused.clone())
    );
    assert_eq!(read_source_outline(&source.bytes, "docx"), Err(refused));
}

#[test]
fn every_recorded_outline_is_the_files_outline() {
    let golden = golden();
    let outlines = golden["outlines"].as_array().expect("outlines");
    assert_eq!(
        outlines.len(),
        golden["inputs"].as_object().expect("inputs").len()
    );
    for entry in outlines {
        let name = entry["input"].as_str().expect("an input");
        assert_recorded(&golden, name, "outline", &entry["outline"], |source| {
            let outline = read_source_outline(&source.bytes, source.extension())
                .unwrap_or_else(|error| panic!("{name}: {error}"));
            assert!(!outline.stopped, "{name}");
            let mut answer = serde_json::to_value(outline).expect("an outline is JSON");
            // The readers recorded here did not say whether they had stopped.
            answer.as_object_mut().expect("an object").remove("stopped");
            answer
        });
    }
}
