//! A language without a grammar here, read by the marks that open and close its comments and
//! literals. Only what those marks settle is read: an unterminated literal or comment, an
//! interpolation that holds its own string's quote, or a form the marks do not delimit (a heredoc,
//! a raw string with a delimiter of its own) gives no reading, and the file compares by its lines.

use super::instruction_comment::instructs_ruby;

/// What a run of space in code stands for.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Breaks {
    /// A space: the language ends a statement by a mark.
    Ignored,
    /// A break ends a statement.
    EndLines,
    /// A break ends a statement, and the space after it is structure.
    Indented,
}

/// The code and literals read so far, with each run of space in code written one way.
pub(super) struct Reduction {
    out: String,
    space: String,
    breaks: Breaks,
}

impl Reduction {
    pub(super) fn new(breaks: Breaks) -> Self {
        Self {
            out: String::new(),
            space: String::new(),
            breaks,
        }
    }

    pub(super) fn code(&mut self, text: &str) {
        for ch in text.chars() {
            if ch.is_whitespace() {
                self.space.push(ch);
            } else {
                self.write_space();
                self.out.push(ch);
            }
        }
    }

    /// Kept byte for byte.
    pub(super) fn literal(&mut self, text: &str) {
        self.write_space();
        self.out.push_str(text);
    }

    fn write_space(&mut self) {
        if !self.space.is_empty() && !self.out.is_empty() {
            match (self.space.rfind('\n'), self.breaks) {
                (Some(at), Breaks::Indented) => {
                    self.out.push_str(self.space.get(at..).unwrap_or("\n"));
                }
                (Some(_), Breaks::EndLines) => self.out.push('\n'),
                _ => self.out.push(' '),
            }
        }
        self.space.clear();
    }

    pub(super) fn finish(self) -> String {
        self.out
    }
}

/// What opens a line comment.
#[derive(Clone, Copy, PartialEq, Eq)]
enum LineComment {
    None,
    Slashes,
    /// `//`, only after space or punctuation: `a[href^=http://x]` is a value.
    GuardedSlashes,
    Hash,
    /// `#` where a word begins: `$#` and `${#x}` are values.
    HashAtWord,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Trait {
    BlockComments,
    NestedBlockComments,
    /// A string may hold a line break.
    MultilineStrings,
    /// A triple-quoted string reads no escapes, and a longer run of quotes closes it.
    RawTriples,
    /// `'...'` reads no escapes.
    RawSingles,
    /// `r"..."` reads no escapes.
    RawPrefix,
    /// `@"..."` reads no escapes, and `""` in it is a quote; `$"..."` holds code in braces.
    AtAndDollarStrings,
    /// A name may be written between backticks.
    BacktickNames,
    /// A backslash in code keeps the next mark from opening anything.
    Backslashes,
    Regexes,
    /// `url(...)` without quotes is a value.
    UrlValues,
    Shebang,
}

/// `$(...)` as its opener, the mark that nests inside it, and its closer.
type Interpolation = (&'static str, Option<char>, char);

struct Marks {
    line_comment: LineComment,
    breaks: Breaks,
    traits: &'static [Trait],
    triples: &'static [&'static str],
    interpolations: &'static [Interpolation],
    /// The quotes of the strings that interpolate.
    interpolated: &'static str,
    /// Whether the file holds a form these marks do not delimit.
    has_unread_form: fn(&str) -> bool,
    is_instruction: fn(&str) -> bool,
}

const SLASHES: Marks = Marks {
    line_comment: LineComment::Slashes,
    breaks: Breaks::Ignored,
    traits: &[Trait::BlockComments],
    triples: &[],
    interpolations: &[],
    interpolated: "\"'`",
    has_unread_form: |_| false,
    is_instruction: |_| false,
};

const C: Marks = Marks {
    has_unread_form: has_c_raw_string,
    ..SLASHES
};

const CSHARP: Marks = Marks {
    traits: &[
        Trait::BlockComments,
        Trait::RawTriples,
        Trait::AtAndDollarStrings,
    ],
    triples: &["\"\"\""],
    ..SLASHES
};

const SWIFT: Marks = Marks {
    breaks: Breaks::EndLines,
    traits: &[
        Trait::BlockComments,
        Trait::NestedBlockComments,
        Trait::BacktickNames,
    ],
    triples: &["\"\"\""],
    interpolations: &[("\\(", Some('('), ')')],
    has_unread_form: |text| text.contains("#\""),
    ..SLASHES
};

const SCALA: Marks = Marks {
    breaks: Breaks::EndLines,
    traits: &[
        Trait::BlockComments,
        Trait::NestedBlockComments,
        Trait::RawTriples,
        Trait::BacktickNames,
    ],
    triples: &["\"\"\""],
    interpolations: &[("${", Some('{'), '}')],
    ..SLASHES
};

const DART: Marks = Marks {
    traits: &[
        Trait::BlockComments,
        Trait::NestedBlockComments,
        Trait::RawPrefix,
    ],
    triples: &["\"\"\"", "'''"],
    interpolations: &[("${", Some('{'), '}')],
    ..SLASHES
};

/// Plain CSS has no line comment: `url(http://x)` is a value.
const CSS: Marks = Marks {
    line_comment: LineComment::None,
    traits: &[Trait::BlockComments, Trait::UrlValues],
    ..SLASHES
};

const SCSS: Marks = Marks {
    line_comment: LineComment::GuardedSlashes,
    traits: &[Trait::BlockComments, Trait::UrlValues],
    interpolations: &[("#{", Some('{'), '}')],
    ..SLASHES
};

const SHELL: Marks = Marks {
    line_comment: LineComment::HashAtWord,
    breaks: Breaks::EndLines,
    traits: &[
        Trait::MultilineStrings,
        Trait::RawSingles,
        Trait::Backslashes,
        Trait::Shebang,
    ],
    interpolations: &[
        ("$(", Some('('), ')'),
        ("${", Some('{'), '}'),
        ("`", None, '`'),
    ],
    interpolated: "\"",
    has_unread_form: |text| text.contains("<<"),
    ..SLASHES
};

const RUBY: Marks = Marks {
    line_comment: LineComment::HashAtWord,
    breaks: Breaks::EndLines,
    traits: &[Trait::MultilineStrings, Trait::Regexes, Trait::Shebang],
    interpolations: &[("#{", Some('{'), '}')],
    interpolated: "\"`",
    has_unread_form: has_ruby_literal_form,
    is_instruction: instructs_ruby,
    ..SLASHES
};

const TOML: Marks = Marks {
    line_comment: LineComment::Hash,
    breaks: Breaks::EndLines,
    traits: &[Trait::RawSingles],
    triples: &["\"\"\"", "'''"],
    ..SLASHES
};

fn marks_of(extension: &str) -> Option<&'static Marks> {
    match extension {
        ".c" | ".h" | ".cc" | ".cpp" | ".hpp" => Some(&C),
        ".cs" => Some(&CSHARP),
        ".swift" => Some(&SWIFT),
        ".scala" => Some(&SCALA),
        ".dart" => Some(&DART),
        ".css" => Some(&CSS),
        ".scss" => Some(&SCSS),
        ".sh" | ".bash" | ".zsh" => Some(&SHELL),
        ".rb" => Some(&RUBY),
        ".toml" => Some(&TOML),
        _ => None,
    }
}

fn is_word(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$')
}

/// `R"x(...)x"`, with or without its encoding mark: `STR"x"` is a name and a string.
fn has_c_raw_string(text: &str) -> bool {
    text.match_indices("R\"").any(|(at, _)| {
        let before = text.get(..at).unwrap_or_default();
        ["", "u8", "u", "U", "L"].iter().any(|encoding| {
            before.strip_suffix(encoding).is_some_and(|rest| {
                !rest.ends_with(|ch: char| ch.is_ascii_alphanumeric() || ch == '_')
            })
        })
    })
}

/// A heredoc, a `=begin` comment or a `%w[...]` literal.
fn has_ruby_literal_form(text: &str) -> bool {
    let follows = |mark: &str, opens: fn(&str) -> bool| {
        text.match_indices(mark)
            .any(|(at, _)| text.get(at + mark.len()..).is_some_and(opens))
    };
    text.lines().any(|line| line.starts_with("=begin"))
        || follows("<<", |rest| {
            rest.strip_prefix(['~', '-'])
                .unwrap_or(rest)
                .starts_with(|ch: char| ch.is_ascii_alphabetic() || "'\"`_".contains(ch))
        })
        || follows("%", |rest| {
            rest.strip_prefix(['q', 'Q', 'w', 'W', 'i', 'I', 'r', 's', 'x'])
                .unwrap_or(rest)
                .starts_with(['{', '(', '[', '<', '|', '!'])
        })
}

/// `text` without its comments, or `None` when its language is not known or not all of it can be
/// read.
pub(super) fn reduced(text: &str, extension: &str) -> Option<String> {
    let marks = marks_of(extension)?;
    if (marks.has_unread_form)(text) {
        return None;
    }
    let mut scan = Scan {
        text,
        marks,
        at: 0,
        out: Reduction::new(marks.breaks),
        last_char: None,
        last_word: "",
        control_heads: Vec::new(),
        closed_control_head: false,
    };
    if marks.traits.contains(&Trait::Shebang) && text.starts_with("#!") {
        scan.at = scan.line_end();
        scan.out.code(text.get(..scan.at)?);
    }
    while scan.at < text.len() {
        scan.step()?;
    }
    Some(scan.out.finish())
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
struct Quote<'mark> {
    quote: &'mark str,
    reads_escapes: bool,
    is_multiline: bool,
    /// `""` inside is a quote.
    doubles: bool,
    /// More quotes after the closing ones belong to it.
    is_greedy: bool,
    interpolations: &'static [Interpolation],
    /// `{...}` is code and `{{` a brace.
    has_braces: bool,
}

struct Scan<'text> {
    text: &'text str,
    marks: &'static Marks,
    at: usize,
    out: Reduction,
    /// The last of the code outside space and comments, which tells a regex from a division.
    last_char: Option<char>,
    last_word: &'text str,
    /// For each open `(`, whether it heads an `if` or a loop.
    control_heads: Vec<bool>,
    closed_control_head: bool,
}

impl<'text> Scan<'text> {
    fn has(&self, wanted: Trait) -> bool {
        self.marks.traits.contains(&wanted)
    }

    fn rest(&self, from: usize) -> &'text str {
        self.text.get(from..).unwrap_or_default()
    }

    fn char_before(&self, at: usize) -> Option<char> {
        self.text.get(..at)?.chars().next_back()
    }

    fn line_end(&self) -> usize {
        self.rest(self.at)
            .find('\n')
            .map_or(self.text.len(), |length| self.at + length)
    }

    fn take_code(&mut self, end: usize) {
        self.out
            .code(self.text.get(self.at..end).unwrap_or_default());
        self.at = end;
    }

    fn take_literal(&mut self, end: usize) {
        let literal = self.text.get(self.at..end).unwrap_or_default();
        self.out.literal(literal);
        self.last_char = literal.chars().next_back();
        self.last_word = "";
        self.closed_control_head = false;
        self.at = end;
    }

    /// Reads what opens at `self.at`; `None` when it does not close.
    fn step(&mut self) -> Option<()> {
        let rest = self.rest(self.at);
        let ch = rest.chars().next()?;
        if self.opens_line_comment(rest) {
            let end = self.line_end();
            if (self.marks.is_instruction)(self.text.get(self.at..end)?) {
                self.take_code(end);
            }
            self.at = end;
        } else if self.has(Trait::BlockComments) && rest.starts_with("/*") && self.may_open() {
            let end = self.block_comment_end()?;
            // A comment between two words keeps them apart; elsewhere it leaves nothing.
            if self.char_before(self.at).is_some_and(is_word) && self.rest(end).starts_with(is_word)
            {
                self.out.code(" ");
            }
            self.at = end;
        } else if ch == '\\' && self.has(Trait::Backslashes) {
            let escaped = rest.chars().nth(1);
            self.take_code(self.at + 1 + escaped.map_or(0, char::len_utf8));
            self.last_char = escaped;
        } else if let Some(end) = self.regex_end(ch) {
            self.take_literal(end);
        } else if let Some(quote) = self.string_opening(rest, ch) {
            let end = self.string_end(self.at, &quote)?;
            self.take_literal(end);
        } else if self.opens_url_value(rest) {
            self.take_literal(self.at + rest.find(')')? + 1);
        } else if is_word(ch) {
            let end = self.at + rest.find(|ch| !is_word(ch)).unwrap_or(rest.len());
            self.last_word = self.text.get(self.at..end)?;
            self.last_char = self.last_word.chars().next_back();
            self.closed_control_head = false;
            self.take_code(end);
        } else {
            self.take_mark(ch);
        }
        Some(())
    }

    fn take_mark(&mut self, ch: char) {
        if !ch.is_whitespace() {
            let is_head = matches!(self.last_word, "if" | "while" | "for" | "with");
            if ch == '(' {
                self.control_heads.push(is_head);
            }
            self.closed_control_head = ch == ')' && self.control_heads.pop().unwrap_or(false);
            self.last_char = Some(ch);
            self.last_word = "";
        }
        self.take_code(self.at + ch.len_utf8());
    }

    /// Whether the place before `self.at` lets a comment open, where the language guards that.
    fn may_open(&self) -> bool {
        self.marks.line_comment != LineComment::GuardedSlashes
            || self
                .char_before(self.at)
                .is_none_or(|ch| ch.is_whitespace() || ";,{}()[]".contains(ch))
    }

    fn opens_line_comment(&self, rest: &str) -> bool {
        match self.marks.line_comment {
            LineComment::None => false,
            LineComment::Slashes | LineComment::GuardedSlashes => {
                rest.starts_with("//") && self.may_open()
            }
            LineComment::Hash => rest.starts_with('#'),
            LineComment::HashAtWord => {
                rest.starts_with('#')
                    && self
                        .char_before(self.at)
                        .is_none_or(|ch| ch.is_whitespace() || ";|&(".contains(ch))
            }
        }
    }

    fn block_comment_end(&self) -> Option<usize> {
        let is_nested = self.has(Trait::NestedBlockComments);
        let mut depth = 1;
        let mut at = self.at + 2;
        loop {
            let rest = self.rest(at);
            let close = rest.find("*/")?;
            let nested = rest.get(..=close).filter(|_| is_nested);
            if let Some(open) = nested.and_then(|before| before.find("/*")) {
                depth += 1;
                at += open + 2;
            } else {
                depth -= 1;
                at += close + 2;
            }
            if depth == 0 {
                return Some(at);
            }
        }
    }

    /// The end of the regex that opens at `self.at`, or `None` when a `/` there divides.
    fn regex_end(&self, ch: char) -> Option<usize> {
        if ch != '/' || !self.has(Trait::Regexes) || !self.may_hold_regex() {
            return None;
        }
        let mut is_in_class = false;
        let mut chars = self.rest(self.at + 1).char_indices();
        while let Some((offset, ch)) = chars.next() {
            match ch {
                '\n' => return None,
                '\\' => {
                    chars.next();
                }
                ']' => is_in_class = false,
                '[' => is_in_class = true,
                '/' if !is_in_class => {
                    let flags = self.at + 1 + offset + 1;
                    let after = self.rest(flags);
                    let length = after.find(|ch: char| !ch.is_ascii_alphabetic());
                    return Some(flags + length.unwrap_or(after.len()));
                }
                _ => {}
            }
        }
        None
    }

    fn may_hold_regex(&self) -> bool {
        const WORDS: [&str; 14] = [
            "return", "in", "do", "else", "yield", "if", "unless", "when", "case", "and", "or",
            "not", "while", "until",
        ];
        self.last_char
            .is_none_or(|ch| "(,=:[!&|?{};+-*%<>~^".contains(ch))
            || WORDS.contains(&self.last_word)
            || (self.last_char == Some(')') && self.closed_control_head)
    }

    /// The string or quoted name that opens at `self.at`.
    fn string_opening(&self, rest: &str, ch: char) -> Option<Quote<'static>> {
        let has_raw_prefix = self.has(Trait::RawPrefix) && self.follows_raw_prefix();
        if let Some(triple) = self
            .marks
            .triples
            .iter()
            .find(|mark| rest.starts_with(**mark))
        {
            let is_raw = self.has(Trait::RawTriples)
                || has_raw_prefix
                || (*triple == "'''" && self.has(Trait::RawSingles));
            return Some(Quote {
                quote: triple,
                reads_escapes: !is_raw,
                is_multiline: true,
                doubles: false,
                is_greedy: self.has(Trait::RawTriples),
                interpolations: self.marks.interpolations,
                has_braces: false,
            });
        }
        let quote = match ch {
            '"' => "\"",
            '\'' => "'",
            '`' if self.has(Trait::BacktickNames) => "`",
            _ => return None,
        };
        let (is_verbatim, has_braces) = self.at_and_dollar(ch);
        let is_raw = is_verbatim
            || has_raw_prefix
            || ch == '`'
            || (ch == '\'' && self.has(Trait::RawSingles));
        Some(Quote {
            quote,
            reads_escapes: !is_raw,
            is_multiline: is_verbatim || (ch != '`' && self.has(Trait::MultilineStrings)),
            doubles: is_verbatim,
            is_greedy: false,
            interpolations: if !is_raw && self.marks.interpolated.contains(ch) {
                self.marks.interpolations
            } else {
                &[]
            },
            has_braces,
        })
    }

    fn follows_raw_prefix(&self) -> bool {
        let before = self.text.get(..self.at).unwrap_or_default();
        before
            .strip_suffix(['r', 'R'])
            .is_some_and(|rest| !rest.ends_with(is_word))
    }

    /// Whether `@` and `$` stand before the quote `ch`: read as written, and with code in braces.
    fn at_and_dollar(&self, ch: char) -> (bool, bool) {
        if !self.has(Trait::AtAndDollarStrings) {
            return (false, false);
        }
        let before = self.text.get(..self.at).unwrap_or_default();
        let ends = |marks: [&str; 2]| marks.iter().any(|mark| before.ends_with(mark));
        (
            ch == '"' && (before.ends_with('@') || ends(["@$", "$@"])),
            before.ends_with('$') || ends(["$@", "@$"]),
        )
    }

    /// The offset past the string that opens at `start`.
    fn string_end(&self, start: usize, string: &Quote<'_>) -> Option<usize> {
        let Quote { quote, .. } = string;
        let mut at = start + quote.len();
        loop {
            let rest = self.rest(at);
            let ch = rest.chars().next()?;
            let opened = string
                .interpolations
                .iter()
                .find(|(opener, ..)| rest.starts_with(opener));
            if let Some((opener, nests, close)) = opened {
                at = self.interpolation_end(at + opener.len(), *nests, *close, quote)?;
            } else if string.has_braces && rest.starts_with("{{") {
                at += 2;
            } else if string.has_braces && ch == '{' {
                at = self.interpolation_end(at + 1, Some('{'), '}', quote)?;
            } else if string.reads_escapes && ch == '\\' {
                at += 1 + rest.chars().nth(1).map_or(0, char::len_utf8);
            } else if let Some(after) = rest.strip_prefix(quote) {
                let end = at + quote.len();
                if string.doubles && after.starts_with(quote) {
                    at = end + quote.len();
                } else if string.is_greedy {
                    return Some(end + after.len() - after.trim_start_matches('"').len());
                } else {
                    return Some(end);
                }
            } else if ch == '\n' && !string.is_multiline {
                return None;
            } else {
                at += ch.len_utf8();
            }
        }
    }

    /// The offset past an interpolation read from `at`; `None` when it holds `quote`, since these
    /// marks then no longer tell where the string ends.
    fn interpolation_end(
        &self,
        mut at: usize,
        nests: Option<char>,
        close: char,
        quote: &str,
    ) -> Option<usize> {
        let mut depth = 1;
        loop {
            let rest = self.rest(at);
            let ch = rest.chars().next()?;
            if rest.starts_with(quote) {
                return None;
            }
            at += ch.len_utf8();
            if ch == '\\' {
                at += self.rest(at).chars().next().map_or(0, char::len_utf8);
            } else if Some(ch) == nests {
                depth += 1;
            } else if ch == close {
                depth -= 1;
                if depth == 0 {
                    return Some(at);
                }
            }
        }
    }

    fn opens_url_value(&self, rest: &str) -> bool {
        self.has(Trait::UrlValues)
            && rest
                .get(..4)
                .is_some_and(|name| name.eq_ignore_ascii_case("url("))
            && !self
                .char_before(self.at)
                .is_some_and(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-'))
            && rest
                .get(4..)
                .and_then(|value| value.trim_start().chars().next())
                .is_some_and(|ch| !matches!(ch, '\'' | '"' | ')'))
    }
}

#[cfg(test)]
mod tests {
    use super::reduced;

    #[track_caller]
    fn assert_same(extension: &str, before: &str, after: &str) {
        let reading = reduced(before, extension);
        assert!(reading.is_some());
        assert_eq!(reading, reduced(after, extension));
    }

    #[track_caller]
    fn assert_changed(extension: &str, before: &str, after: &str) {
        assert_ne!(reduced(before, extension), reduced(after, extension));
    }

    #[test]
    fn a_comment_goes_and_the_space_around_it_becomes_one() {
        assert_same(
            ".css",
            "a { b: c } /* old */\n\n\nd {}\n",
            "a { b: c }\nd {}",
        );
        assert_same(
            ".swift",
            "/* a /* b */ c */ let x = 1 // d\n",
            "let x = 1\n",
        );
        assert_same(".c", "int/* a */b;", "int b;");
        assert_same(".toml", "a = 1 # one\n\nb = 2\n", "a = 1\nb = 2\n");
    }

    #[test]
    fn a_break_that_ends_a_statement_and_a_space_between_selectors_stay() {
        assert_changed(".sh", "echo a\necho b\n", "echo a echo b\n");
        assert_changed(".css", ".card .title {}", ".card.title {}");
    }

    #[test]
    fn a_comment_mark_inside_a_literal_is_text() {
        assert_changed(".cs", "var a = @\"C:\\\"; // x", "var a = @\"D:\\\"; // x");
        assert_changed(
            ".dart",
            "var a = r'\\'; var b = '//x';",
            "var a = r'\\'; var b = '//y';",
        );
        assert_changed(".rb", "a = /[#]x/\n", "a = /[#]y/\n");
        assert_same(".rb", "a = b / 2 # half\n", "a = b / 2\n");
    }

    #[test]
    fn a_form_the_marks_do_not_settle_is_not_read() {
        for (extension, text) in [
            (".sh", "cat <<EOF\n# a\nEOF\n"),
            (".swift", "let a = #\"// b\"#"),
            (".cpp", "auto a = u8R\"x(// b)x\";"),
            (".rb", "a = %w[# b]"),
            (".c", "/* never closed"),
            (".scala", "s\"${a(\"b\")}\""),
        ] {
            assert_eq!(reduced(text, extension), None, "{text}");
        }
        assert!(reduced("puts(STR\"x\");", ".c").is_some());
        assert_eq!(reduced("a", ".txt"), None);
    }
}
