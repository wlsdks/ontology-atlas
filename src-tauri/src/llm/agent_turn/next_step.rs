//! The next step comes from the answer's own last `NEXT:` line, never from an extra call: it
//! becomes one prefill chip. A `NEXT:` in mid-body may be a quote and stays in the answer.

use super::citation::wiki_links;
use super::js_text::{collapse_space, is_space, trim};

/// The marker the model writes before the next step; it is never shown.
const NEXT_STEP_MARKER: &str = "NEXT:";

/// `…`, which ends a cut chip.
const ELLIPSIS: u16 = 0x2026;

/// How much fits on one chip, in UTF-16 code units as the panel counts them.
pub(crate) const NEXT_STEP_MAX_CHARS: usize = 140;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct NextStepSplit {
    pub body: String,
    /// UTF-16 code units: the cut below may split a surrogate pair, as the panel's did.
    pub next_step: Option<Vec<u16>>,
}

/// Splits off a `NEXT:` line only when it is the last line that is not blank.
pub(crate) fn split_next_step(text: &str) -> NextStepSplit {
    let lines: Vec<&str> = text.split('\n').collect();
    for (index, line) in lines.iter().enumerate().rev() {
        let line = trim(line);
        if line.is_empty() {
            continue;
        }
        let Some(rest) = line.strip_prefix(NEXT_STEP_MARKER) else {
            break;
        };
        let sentence = normalize_next_step(rest);
        let body = lines.get(..index).unwrap_or_default().join("\n");
        return NextStepSplit {
            body: trim(&body).to_string(),
            next_step: (!sentence.is_empty()).then_some(sentence),
        };
    }
    NextStepSplit {
        body: text.to_string(),
        next_step: None,
    }
}

/// `[[slug]]` becomes its last segment, since the input box shows no citation chips.
fn normalize_next_step(raw: &str) -> Vec<u16> {
    let mut plain = String::with_capacity(raw.len());
    let mut rest = raw;
    for link in wiki_links(raw) {
        let marked = format!("[[{link}]]");
        let Some(at) = rest.find(&marked) else {
            continue;
        };
        plain.push_str(rest.get(..at).unwrap_or_default());
        plain.push_str(tail_of(trim(link)));
        rest = rest.get(at + marked.len()..).unwrap_or_default();
    }
    plain.push_str(rest);
    let plain = collapse_space(&plain);
    let units: Vec<u16> = trim(&plain).encode_utf16().collect();
    if units.len() <= NEXT_STEP_MAX_CHARS {
        return units;
    }
    let kept = units.get(..NEXT_STEP_MAX_CHARS - 1).unwrap_or_default();
    let mut cut = trim_end_units(kept);
    cut.push(ELLIPSIS);
    cut
}

/// Trailing JavaScript whitespace removed; every such character is one UTF-16 unit.
fn trim_end_units(units: &[u16]) -> Vec<u16> {
    let mut end = units.len();
    while let Some(unit) = end.checked_sub(1).and_then(|last| units.get(last)) {
        if char::from_u32(u32::from(*unit)).is_some_and(is_space) {
            end -= 1;
        } else {
            break;
        }
    }
    units.get(..end).unwrap_or_default().to_vec()
}

fn tail_of(slug: &str) -> &str {
    slug.rfind('/')
        .and_then(|index| slug.get(index + 1..))
        .unwrap_or(slug)
}
