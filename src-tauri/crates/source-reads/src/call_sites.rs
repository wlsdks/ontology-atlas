//! Where product code calls `name(`: each call line outside a declaration line, a comment, a
//! doctest (`>>> f(x)`) or a Python docstring, the first few (the rest only counted), so a symbol
//! read can show the guard its caller puts around it. An example in a docstring is no caller, and
//! showing it as one hides the docstring's own rule behind it.

use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::LazyLock;

use rayon::prelude::*;
use regex::Regex;
use repository_survey::js_regex;

use crate::name_scans::calls_name;
use crate::product_index::{ProductFile, ProductIndex};

static NOT_CODE: LazyLock<Regex> =
    LazyLock::new(|| js_regex(r"^\s*(?:\/\/|#|\*|\/\*|>>>|\.\.\.\s)"));

#[derive(Debug, Default)]
pub struct CallSites {
    pub sites: Vec<(String, usize)>,
    pub total: usize,
}

/// The part of a Python line outside a triple-quoted string, and the quote still open after it.
fn code_outside_docstring(
    line: &str,
    open: Option<&'static str>,
) -> (String, Option<&'static str>) {
    code_outside_docstring_with(line, open, &mut |rest, pattern| rest.find(pattern))
}

/// [`code_outside_docstring`] with the search it makes passed in, so a test can count the bytes
/// it looks at.
///
/// Each opener's next place is kept until the scan passes it, and one that is not ahead is never
/// searched for again, so every byte of the line is searched at most once per quote kind and once
/// for the closing quote: a 1 MiB line of `"""a"""` is no longer searched once per docstring.
fn code_outside_docstring_with(
    line: &str,
    open: Option<&'static str>,
    find: &mut impl FnMut(&str, &str) -> Option<usize>,
) -> (String, Option<&'static str>) {
    let mut ahead = [NextQuote::new("\"\"\""), NextQuote::new("'''")];
    let mut text = String::new();
    let mut quote = open;
    let mut at = 0;
    while at < line.len() {
        if let Some(held) = quote {
            let Some(close) = line.get(at..).and_then(|rest| find(rest, held)) else {
                return (text, quote);
            };
            at += close + 3;
            quote = None;
            continue;
        }
        let next = ahead
            .iter_mut()
            .filter_map(|opener| {
                opener
                    .from(line, at, find)
                    .map(|found| (found, opener.quote))
            })
            .min_by_key(|(found, _)| *found);
        let Some((found, opener)) = next else {
            text.push_str(line.get(at..).unwrap_or(""));
            return (text, None);
        };
        text.push_str(line.get(at..found).unwrap_or(""));
        quote = Some(opener);
        at = found + 3;
    }
    (text, quote)
}

/// Where one kind of triple quote next starts in a line, searched for only when the scan has
/// passed the place last found.
struct NextQuote {
    quote: &'static str,
    found: Ahead,
}

#[derive(Clone, Copy)]
enum Ahead {
    Unsearched,
    At(usize),
    Nowhere,
}

impl NextQuote {
    fn new(quote: &'static str) -> Self {
        Self {
            quote,
            found: Ahead::Unsearched,
        }
    }

    fn from(
        &mut self,
        line: &str,
        at: usize,
        find: &mut impl FnMut(&str, &str) -> Option<usize>,
    ) -> Option<usize> {
        match self.found {
            Ahead::Nowhere => return None,
            Ahead::At(found) if found >= at => return Some(found),
            Ahead::At(_) | Ahead::Unsearched => {}
        }
        let found = line
            .get(at..)
            .and_then(|rest| find(rest, self.quote))
            .map(|offset| at + offset);
        self.found = found.map_or(Ahead::Nowhere, Ahead::At);
        found
    }
}

/// The most sites kept of one name; the rest are only counted.
pub const SITES_KEPT: usize = 8;

/// Where each of `names` is called, in the order of `names`. Every product file is read once.
pub fn call_sites_of(products: &ProductIndex, names: &[String]) -> Vec<CallSites> {
    let calls_by_file: Vec<Vec<Vec<usize>>> = products
        .files
        .par_iter()
        .map(|file| call_lines_in(file, &products.text_of(&file.path), names))
        .collect();
    let mut found: Vec<CallSites> = names.iter().map(|_| CallSites::default()).collect();
    for (file, calls) in products.files.iter().zip(calls_by_file) {
        for (sites, lines) in found.iter_mut().zip(calls) {
            sites.total += lines.len();
            let room = SITES_KEPT - sites.sites.len();
            sites.sites.extend(
                lines
                    .into_iter()
                    .take(room)
                    .map(|line| (file.path.clone(), line)),
            );
        }
    }
    found
}

/// The lines of one file that call each of `names`; empty when it names none of them.
fn call_lines_in(file: &ProductFile, text: &str, names: &[String]) -> Vec<Vec<usize>> {
    let in_text: Vec<(usize, &str)> = names
        .iter()
        .map(String::as_str)
        .enumerate()
        .filter(|(_, name)| text.contains(name))
        .collect();
    if in_text.is_empty() {
        return Vec::new();
    }
    let mut calls = vec![Vec::new(); names.len()];
    let declared: HashSet<usize> = file
        .declarations
        .iter()
        .map(|declaration| declaration.line)
        .collect();
    let python = file.path.ends_with(".py") || file.path.ends_with(".pyi");
    let mut quote: Option<&'static str> = None;
    for (line_number, raw) in (1..).zip(js_lines_for_call_sites(text)) {
        let line = if python {
            let (code, held) = code_outside_docstring(raw, quote);
            quote = held;
            Cow::Owned(code)
        } else {
            Cow::Borrowed(raw)
        };
        if declared.contains(&line_number) {
            continue;
        }
        let mut called = in_text
            .iter()
            .filter(|(_, name)| calls_name(&line, name))
            .peekable();
        if called.peek().is_none() || NOT_CODE.is_match(&line) {
            continue;
        }
        for (index, _) in called {
            if let Some(lines) = calls.get_mut(*index) {
                lines.push(line_number);
            }
        }
    }
    calls
}

/// `text.split(/\r?\n/)`, the one place a line ends at `\n` or `\r\n` only. Every other reader
/// here ends a line at a lone `\r` too (`source_lines::complete_lines`), as a read quotes lines;
/// the script server finds call sites with this split, and a caller's line number must be the one
/// it reports, so a file with lone `\r` ends is one long line here by parity.
fn js_lines_for_call_sites(text: &str) -> impl Iterator<Item = &str> {
    text.split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bytes each search is handed, summed: what one line costs, whatever the machine's load.
    fn scanned(line: &str) -> (String, usize) {
        let mut bytes = 0;
        let (code, _) = code_outside_docstring_with(line, None, &mut |rest, pattern| {
            let found = rest.find(pattern);
            bytes += found.map_or(rest.len(), |at| at + pattern.len());
            found
        });
        (code, bytes)
    }

    #[test]
    fn a_long_line_of_docstrings_is_scanned_a_bounded_number_of_times() {
        let line = format!("{}charge(order)", "\"\"\"a\"\"\"".repeat(1024 * 1024 / 7));
        let (code, bytes) = scanned(&line);
        assert_eq!(code, "charge(order)");
        assert!(
            bytes <= 4 * line.len(),
            "{bytes} bytes searched for a line of {}",
            line.len()
        );
    }

    #[test]
    fn code_between_both_quote_kinds_is_kept_and_a_quote_left_open_is_carried() {
        assert_eq!(
            code_outside_docstring("a(\"\"\"x\"\"\") + b('''y''') + c(", None),
            ("a() + b() + c(".to_string(), None)
        );
        assert_eq!(
            code_outside_docstring("run() '''starts", None),
            ("run() ".to_string(), Some("'''"))
        );
        assert_eq!(
            code_outside_docstring("ends''' then(x)", Some("'''")),
            (" then(x)".to_string(), None)
        );
    }
}
