//! The blocks of code in a text of Markdown. Code names secrets on many a line that holds none, as
//! `key = row.key`, so a block of a programming language is read as a changed file's lines are
//! (`secret_text::without_secrets`). Any other block is read with the words around it: a value that somebody was
//! to copy stands in one.

use confined_files::composed_name;
use secret_text::{MASK, without_secrets};

use super::shapes::Reads;
use super::text::{Letters, visible};
use super::{masked, shapes};

/// Not among them: a shell, SQL and a file of settings, in which an option or a name gives a secret away.
const LANGUAGES: [&str; 31] = [
    "c",
    "cpp",
    "c++",
    "cs",
    "csharp",
    "css",
    "dart",
    "elixir",
    "go",
    "html",
    "java",
    "javascript",
    "js",
    "jsx",
    "kotlin",
    "kt",
    "mjs",
    "php",
    "py",
    "python",
    "rb",
    "rs",
    "ruby",
    "rust",
    "scala",
    "scss",
    "swift",
    "svelte",
    "ts",
    "tsx",
    "typescript",
];

/// Where a line stands, and what it says there.
struct Line<'a> {
    quotes: usize,
    indent: usize,
    said: &'a str,
}

impl<'a> Line<'a> {
    fn of(line: &'a str) -> Self {
        const TAB: usize = 4;
        let (mut quotes, mut indent) = (0, 0);
        let mut said = line.trim_end();
        while let Some(letter) = said.chars().next() {
            match letter {
                ' ' => indent += 1,
                '\t' => indent += TAB,
                '>' => (quotes, indent) = (quotes + 1, 0),
                _ => break,
            }
            said = said.get(1..).unwrap_or_default();
            if letter == '>' {
                said = said.strip_prefix(' ').unwrap_or(said);
            }
        }
        Self {
            quotes,
            indent,
            said,
        }
    }

    /// Where the words of a list's item begin, for a line that begins one.
    fn words_of_item(&self) -> Option<usize> {
        let digits = self.said.trim_start_matches(|it: char| it.is_ascii_digit());
        let number = self.said.len() - digits.len();
        let mark = if number == 0 {
            ['-', '*', '+'].as_slice()
        } else {
            &['.', ')']
        };
        let rest = digits.strip_prefix(mark)?;
        let blanks = rest.len() - rest.trim_start_matches(' ').len();
        (1..=4)
            .contains(&blanks)
            .then_some(self.indent + number + 1 + blanks)
    }
}

/// An open block.
#[derive(Clone, Copy)]
struct Block<'a> {
    mark: char,
    length: usize,
    language: &'a str,
    quotes: usize,
    /// Where the words of its list's item begin. A line before that is no more of it.
    item: usize,
    /// Where the words between it and the block before it begin.
    words: usize,
    /// Where its first line begins.
    from: usize,
    lines: usize,
}

impl<'a> Block<'a> {
    /// `item` is that of the list the line stands in, or 0.
    fn opened_by(line: &Line<'a>, item: usize, words: usize, from: usize) -> Option<Self> {
        const SHORTEST: usize = 3;
        // Further in it is a block by its indent, whose words say nothing of a language.
        const DEEPEST: usize = 3;
        let mark = line
            .said
            .chars()
            .next()
            .filter(|it| matches!(it, '`' | '~'))?;
        let told = line.said.trim_start_matches(mark);
        let length = line.said.len() - told.len();
        let language = told.split([' ', ',', '{', ':']).find(|it| !it.is_empty());
        let is_a_fence = length >= SHORTEST
            && !told.contains(mark)
            && line.indent.saturating_sub(item) <= DEEPEST;
        is_a_fence.then_some(Self {
            mark,
            length,
            language: language.unwrap_or_default(),
            quotes: line.quotes,
            item: if line.indent >= item { item } else { 0 },
            words,
            from,
            lines: 0,
        })
    }

    fn is_closed_by(&self, line: &Line<'_>) -> bool {
        line.quotes == self.quotes
            && line.said.len() >= self.length
            && line.said.chars().all(|it| it == self.mark)
    }

    fn is_left_by(&self, line: &Line<'_>) -> bool {
        line.quotes < self.quotes || (!line.said.is_empty() && line.indent < self.item)
    }

    fn is_of_a_program(&self, text: &str, to: usize) -> bool {
        let language = self.language.to_ascii_lowercase();
        LANGUAGES.contains(&language.as_str()) && !(self.lines == 1 && self.is_a_value(text, to))
    }

    /// Whether the words before it say that its only line is a secret, all of it.
    fn is_a_value(&self, text: &str, to: usize) -> bool {
        const FURTHEST_NAME: usize = 400;
        let inside = text.get(self.from..to).unwrap_or_default();
        let mut said = inside.lines().map(|line| Line::of(line).said);
        if !said.any(stands_alone) {
            return false;
        }
        let before = text.get(self.words..self.from).unwrap_or_default();
        let near = before.char_indices().rev().take(FURTHEST_NAME).last();
        let begins = self.words + near.map_or(0, |(at, _)| at);
        let with_its_words = masked(text.get(begins..to).unwrap_or_default());
        let last = with_its_words.lines().rfind(|line| !line.trim().is_empty());
        last.is_some_and(|line| Line::of(line).said == MASK)
    }
}

/// A line without a blank, or one word or one quoted text with no more behind it than a comment.
fn stands_alone(line: &str) -> bool {
    if !line.is_empty() && !line.contains(char::is_whitespace) {
        return true;
    }
    let quoted = line
        .strip_prefix(['"', '\'', '`'])
        .and_then(|inside| inside.split_once(line.get(..1)?));
    let behind = match quoted {
        Some((_, behind)) => behind.trim_start_matches([';', ',']),
        None => line.trim_start_matches(|it: char| !it.is_whitespace()),
    };
    let behind = behind.trim_start();
    !line.is_empty() && (behind.is_empty() || behind.starts_with("//") || behind.starts_with('#'))
}

/// Where each block of program code stands. O(length).
fn programs_in(text: &str) -> Vec<(usize, usize)> {
    let mut programs = Vec::new();
    let mut open: Option<Block<'_>> = None;
    let (mut item, mut item_quotes, mut words, mut at) = (0, 0, 0, 0);
    let mut closes = |block: Block<'_>, to: usize| {
        if block.is_of_a_program(text, to) {
            programs.push((block.from, to));
        }
    };
    for whole in text.split_inclusive('\n') {
        let begins = at;
        at += whole.len();
        let line = Line::of(whole);
        if let Some(block) = &mut open {
            let is_closed = block.is_closed_by(&line);
            if !is_closed && !block.is_left_by(&line) {
                block.lines += usize::from(!line.said.is_empty());
                continue;
            }
            closes(*block, begins);
            open = None;
            words = at;
            if is_closed {
                continue;
            }
        }
        if line.said.is_empty() {
            continue;
        }
        if line.indent < item || line.quotes != item_quotes {
            item = 0;
        }
        item_quotes = line.quotes;
        if let Some(begins) = line.words_of_item() {
            item = begins;
        } else {
            open = Block::opened_by(&line, item, words, at);
        }
    }
    if let Some(block) = open {
        closes(block, text.len());
    }
    programs
}

/// [`masked`] for a text of Markdown, whose program code can still be read. `None` where it shows no secret, as
/// nearly every one. O(length).
pub fn masked_markdown(text: &str) -> Option<String> {
    let mut shown = String::with_capacity(text.len());
    let mut take = |part: &str, mask: fn(&str) -> String| {
        let masked = mask(part);
        shown.push_str(&masked);
        // A mask may have taken the end of the line.
        if part.ends_with('\n') && !masked.ends_with('\n') {
            shown.push('\n');
        }
    };
    let mut from = 0;
    for (begins, ends) in programs_in(text) {
        take(text.get(from..begins).unwrap_or_default(), masked);
        take(text.get(begins..ends).unwrap_or_default(), masked_code);
        from = ends;
    }
    take(text.get(from..).unwrap_or_default(), masked);
    (shown != visible(&composed_name(text))).then_some(shown)
}

fn masked_code(code: &str) -> String {
    let code = shapes::without_private_keys(&visible(&composed_name(code)));
    let mut shown = String::with_capacity(code.len());
    for line in code.split_inclusive('\n') {
        let text = line.strip_suffix('\n').unwrap_or(line);
        shown.push_str(without_secrets(text).as_deref().unwrap_or(text));
        shown.push_str(line.get(text.len()..).unwrap_or_default());
    }
    let letters = Letters::of(&shown);
    let mut hidden = letters.masks();
    shapes::hide(&letters, Reads::Code, &mut hidden);
    letters.without(&hidden)
}
