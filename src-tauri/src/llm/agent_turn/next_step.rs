//! The next step comes from the answer's own last `NEXT:` line, never from an extra call: it
//! becomes one prefill chip. A `NEXT:` in mid-body may be a quote and stays in the answer.

use super::citation::wiki_links;
use super::js_text::{collapse_space, is_space, trim};

/// The marker the model writes before the next step; it is never shown.
const NEXT_STEP_MARKER: &str = "NEXT:";

/// Ends a cut chip.
const ELLIPSIS: char = '…';

/// How much fits on one chip, in UTF-16 code units as the panel counts them.
pub(crate) const NEXT_STEP_MAX_CHARS: usize = 140;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct NextStepSplit {
    pub body: String,
    pub next_step: Option<String>,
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

/// `[[slug]]` becomes its last segment, since the input box shows no citation chips. A long
/// sentence is cut on a character boundary, so an emoji is kept whole or left out.
fn normalize_next_step(raw: &str) -> String {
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
    let sentence = trim(&plain);
    if sentence.encode_utf16().count() <= NEXT_STEP_MAX_CHARS {
        return sentence.to_string();
    }
    let mut kept_units = 0;
    let kept: String = sentence
        .chars()
        .take_while(|character| {
            kept_units += character.len_utf16();
            kept_units < NEXT_STEP_MAX_CHARS
        })
        .collect();
    format!("{}{ELLIPSIS}", kept.trim_end_matches(is_space))
}

fn tail_of(slug: &str) -> &str {
    slug.rfind('/')
        .and_then(|index| slug.get(index + 1..))
        .unwrap_or(slug)
}
