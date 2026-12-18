//! YAML by line. `#` opens a comment at a line's start or after a space, a quote opens a string
//! only where a scalar begins, and a block scalar (`run: |`) keeps every line indented under it as
//! text, `#` included. The indentation of a line is structure.

use super::by_marks::{Breaks, Reduction};

/// `text` without its comments, or `None` when a quoted scalar never closes.
pub(super) fn reduced(text: &str) -> Option<String> {
    let mut out = Reduction::new(Breaks::Indented);
    // The indentation of the line that opened the block scalar being read.
    let mut block: Option<usize> = None;
    let mut quoted: Option<Quoted> = None;
    for (at, line) in text.split('\n').enumerate() {
        if at > 0 {
            match quoted.as_mut() {
                Some(scalar) => scalar.text.push('\n'),
                None => out.code("\n"),
            }
        }
        let indent = line.len() - line.trim_start().len();
        if let Some(opened_at) = block
            && quoted.is_none()
        {
            if line.trim().is_empty() || indent > opened_at {
                out.literal(line);
                continue;
            }
            block = None;
        }
        let tail = read_line(line, &mut quoted, &mut out);
        if quoted.is_none() && opens_block_scalar(&tail) {
            block = Some(indent);
        }
    }
    quoted.is_none().then(|| out.finish())
}

struct Quoted {
    quote: char,
    text: String,
}

/// Where on a line a scalar may begin: after nothing but space, `[`, `{` or `,`, or after `:`,
/// `?` or `-` and a space.
enum Mark {
    LineStart,
    Opener,
    Indicator { spaced: bool },
    Text,
}

impl Mark {
    fn starts_scalar(&self) -> bool {
        matches!(
            self,
            Self::LineStart | Self::Opener | Self::Indicator { spaced: true }
        )
    }

    fn after(self, ch: char) -> Self {
        match (ch, self) {
            (ch, Self::Indicator { .. }) if ch.is_whitespace() => Self::Indicator { spaced: true },
            (ch, before) if ch.is_whitespace() => before,
            ('[' | '{' | ',', _) => Self::Opener,
            (':' | '?' | '-', _) => Self::Indicator { spaced: false },
            _ => Self::Text,
        }
    }
}

/// Reads one line, and gives back its code after the last string on it.
fn read_line(line: &str, quoted: &mut Option<Quoted>, out: &mut Reduction) -> String {
    let mut mark = Mark::LineStart;
    let mut tail = String::new();
    let mut before = ' ';
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if let Some(scalar) = quoted.as_mut() {
            scalar.text.push(ch);
            let is_pair = match scalar.quote {
                '"' => ch == '\\',
                quote => ch == quote && chars.peek() == Some(&quote),
            };
            if is_pair {
                scalar.text.extend(chars.next());
            } else if ch == scalar.quote {
                out.literal(&scalar.text);
                *quoted = None;
                mark = Mark::Text;
            }
            before = ch;
            continue;
        }
        if ch == '#' && before.is_whitespace() {
            break;
        }
        before = ch;
        if matches!(ch, '"' | '\'') && mark.starts_scalar() {
            out.code(&std::mem::take(&mut tail));
            *quoted = Some(Quoted {
                quote: ch,
                text: ch.to_string(),
            });
            continue;
        }
        tail.push(ch);
        mark = mark.after(ch);
    }
    out.code(&tail);
    tail
}

/// Whether a line's code ends in `|` or `>`, with or without its indentation and chomping marks.
fn opens_block_scalar(code: &str) -> bool {
    let code = code
        .trim_end()
        .trim_end_matches(|ch: char| ch.is_ascii_digit() || matches!(ch, '-' | '+'));
    let Some(before) = code.strip_suffix(['|', '>']) else {
        return false;
    };
    let name = before.trim_end();
    name.is_empty() || (name.len() < before.len() && name.ends_with([':', '-']))
}

#[cfg(test)]
mod tests {
    use super::reduced;

    #[test]
    fn a_comment_goes_and_the_text_of_a_block_scalar_stays() {
        let before = "# old\nrun: | # why\n  # kept\n\n  echo\nname: 'a # b' # old\n";
        let after = "run: |\n  # kept\n\n  echo\nname: 'a # b'\n";
        assert!(reduced(before).is_some());
        assert_eq!(reduced(before), reduced(after));
        assert_ne!(reduced(after), reduced(&after.replace("# kept", "# gone")));
    }

    #[test]
    fn indentation_and_a_quote_that_spans_lines_are_read() {
        assert_ne!(reduced("a:\n  b: 1\nc: 2"), reduced("a:\n  b: 1\n  c: 2"));
        assert_ne!(reduced("a: \"x\n  # y\""), reduced("a: \"x\n  # z\""));
        assert_eq!(reduced("a: \"never closed"), None);
        assert_eq!(reduced("a: it's # why"), reduced("a: it's"));
    }
}
