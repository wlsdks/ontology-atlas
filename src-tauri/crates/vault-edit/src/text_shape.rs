//! The shape a text field does not keep: a page's editor hands back every line ending as one line
//! feed and no byte order mark, and a save must not turn that into a change of every line.

use std::ops::Range;

const BYTE_ORDER_MARK: char = '\u{FEFF}';

/// `text` in the shape of `before`, the text it was made from: the byte order mark, and, when `text`
/// holds no carriage return, the line endings. A line the edit left alone keeps its own ending; one it
/// wrote takes the ending most lines of `before` have. O(length of both).
pub fn in_shape_of(before: &str, text: String) -> String {
    let (mark, before) = match before.strip_prefix(BYTE_ORDER_MARK) {
        Some(rest) => (true, rest),
        None => (false, before),
    };
    let text = if before.contains("\r\n") && !text.contains('\r') {
        with_endings_of(before, &text)
    } else {
        text
    };
    if mark && !text.starts_with(BYTE_ORDER_MARK) {
        format!("{BYTE_ORDER_MARK}{text}")
    } else {
        text
    }
}

fn with_endings_of(before: &str, text: &str) -> String {
    let marked = text.starts_with(BYTE_ORDER_MARK);
    let text = text.strip_prefix(BYTE_ORDER_MARK).unwrap_or(text);
    let held: Vec<&str> = before.split_inclusive('\n').collect();
    let sent: Vec<&str> = text.split_inclusive('\n').collect();
    let crlf = held.iter().filter(|line| line.ends_with("\r\n")).count();
    let lf = held.iter().filter(|line| line.ends_with('\n')).count() - crlf;
    let usual = if crlf >= lf { "\r\n" } else { "\n" };
    let edited = edited_lines(&held, &sent);
    let after_edit = sent.len() - edited.end;
    let mut written = String::with_capacity(text.len() + sent.len());
    if marked {
        written.push(BYTE_ORDER_MARK);
    }
    for (index, line) in sent.iter().enumerate() {
        let Some(words) = line.strip_suffix('\n') else {
            written.push_str(line);
            continue;
        };
        let own = if index < edited.start {
            held.get(index)
        } else if index >= edited.end {
            held.get(held.len() - after_edit + (index - edited.end))
        } else {
            None
        };
        written.push_str(words);
        written.push_str(match own {
            Some(own) if own.ends_with("\r\n") => "\r\n",
            Some(_) => "\n",
            None => usual,
        });
    }
    written
}

/// The lines of `sent` between the first and the last that differ from `held`, endings aside.
fn edited_lines(held: &[&str], sent: &[&str]) -> Range<usize> {
    let same = |(held, sent): &(&&str, &&str)| {
        words_of(held) == words_of(sent) && held.ends_with('\n') == sent.ends_with('\n')
    };
    let start = held.iter().zip(sent).take_while(same).count();
    let room = held.len().min(sent.len()) - start;
    let end = held
        .iter()
        .rev()
        .zip(sent.iter().rev())
        .take(room)
        .take_while(same)
        .count();
    start..sent.len() - end
}

fn words_of(line: &str) -> &str {
    let line = line.strip_suffix('\n').unwrap_or(line);
    line.strip_suffix('\r').unwrap_or(line)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shaped(before: &str, text: &str) -> String {
        in_shape_of(before, text.to_string())
    }

    #[test]
    fn an_edit_of_one_line_leaves_every_other_ending_and_the_mark_as_they_were() {
        let before = "\u{FEFF}one\r\ntwo\nthree\r\nfour\r\n";
        for (text, saved) in [
            ("one\ntwo\nthree\nfour\n", before),
            (
                "one\ntwo\nTHREE\nfour\n",
                "\u{FEFF}one\r\ntwo\nTHREE\r\nfour\r\n",
            ),
            ("one\ntwo\nfour\n", "\u{FEFF}one\r\ntwo\nfour\r\n"),
            (
                "one\nnew\nmore\ntwo\nthree\nfour\n",
                "\u{FEFF}one\r\nnew\r\nmore\r\ntwo\nthree\r\nfour\r\n",
            ),
            (
                "one\ntwo\nthree\nfour\nlast",
                "\u{FEFF}one\r\ntwo\nthree\r\nfour\r\nlast",
            ),
            ("", "\u{FEFF}"),
        ] {
            assert_eq!(shaped(before, text), saved, "{text:?}");
        }
    }

    #[test]
    fn a_text_with_endings_of_its_own_and_a_plain_file_are_left_alone() {
        assert_eq!(shaped("a\r\nb\r\n", "a\r\nB\n"), "a\r\nB\n");
        assert_eq!(shaped("a\nb\n", "a\nB\n"), "a\nB\n");
        assert_eq!(shaped("a\nb\n", "a\r\nb\n"), "a\r\nb\n");
        assert_eq!(shaped("\u{FEFF}a\n", "\u{FEFF}b\n"), "\u{FEFF}b\n");
    }
}
