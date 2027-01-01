//! A text by its letters, and where its words and lines end.

use std::borrow::Cow;

use icu_properties::props::{DefaultIgnorableCodePoint, GeneralCategory};
use icu_properties::{CodePointMapData, CodePointSetData};
use secret_text::MASK;

/// Without what no person sees, which would part a token from its shape or a name from itself. A program
/// colours a name so, as in `ESC[31mtoken`.
pub(super) fn visible(text: &str) -> String {
    let ignorable = CodePointSetData::new::<DefaultIgnorableCodePoint>();
    let category = CodePointMapData::<GeneralCategory>::new();
    without_sequences(text)
        .chars()
        .filter(|one| {
            let is_unseen = one.is_control()
                || ignorable.contains(*one)
                || category.get(*one) == GeneralCategory::Format;
            one.is_whitespace() || !is_unseen
        })
        .collect()
}

/// Without the sequences that colour a terminal, set its title or make a link there.
fn without_sequences(text: &str) -> Cow<'_, str> {
    const ESCAPE: char = '\u{1b}';
    if !text.contains(ESCAPE) {
        return Cow::Borrowed(text);
    }
    let mut kept = String::with_capacity(text.len());
    let mut letters = text.chars().peekable();
    while let Some(letter) = letters.next() {
        if letter != ESCAPE {
            kept.push(letter);
            continue;
        }
        match letters.peek() {
            Some('[') => {
                letters.next();
                while letters
                    .next_if(|it| matches!(it, '\u{20}'..='\u{3f}'))
                    .is_some()
                {}
                letters.next_if(|it| matches!(it, '@'..='~'));
            }
            // It ends at a BEL or at `ESC \`; one that is cut off ends with its line.
            Some(']') => {
                while letters
                    .next_if(|it| !matches!(it, '\u{7}' | '\n' | &ESCAPE))
                    .is_some()
                {}
                if letters.next_if_eq(&ESCAPE).is_some() {
                    letters.next_if_eq(&'\\');
                }
            }
            // `ESC ( B` picks the letters a terminal draws with; `tput sgr0` ends bold by it. Any other letter
            // stays, for it may begin the name of a secret.
            Some('(' | ')' | '*' | '+' | '#' | '%') => {
                letters.next();
                letters.next_if(|it| it.is_ascii_digit() || it.is_ascii_uppercase());
            }
            _ => {}
        }
    }
    Cow::Owned(kept)
}

/// From one letter up to, and without, another.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Span {
    pub(super) from: usize,
    pub(super) to: usize,
}

/// A text of which no step looks at more than a fixed number of letters, so many secrets cost as much each
/// as one.
pub(super) struct Letters {
    own: Vec<char>,
    /// The same with a wide `：` or a curly quote as its plain one.
    seen: Vec<char>,
    /// For each letter where its piece ends: at a blank, or at a mark that is not ASCII.
    piece_ends: Vec<usize>,
    /// For each letter where its line ends.
    line_ends: Vec<usize>,
}

/// Of a writing that sets no space between words, or sets a particle onto one.
pub(super) fn is_far(letter: char) -> bool {
    matches!(letter,
        '\u{1100}'..='\u{11ff}' | '\u{3005}' | '\u{3040}'..='\u{30fa}' | '\u{30fc}'..='\u{30ff}'
        | '\u{3130}'..='\u{318f}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}'
        | '\u{ac00}'..='\u{d7af}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{3134f}')
}

const fn plain(letter: char) -> char {
    match letter {
        '\u{ff01}'..='\u{ff5e}' => match char::from_u32(letter as u32 - 0xfee0) {
            Some(plain) => plain,
            None => letter,
        },
        '“' | '”' | '„' => '"',
        '‘' | '’' => '\'',
        _ => letter,
    }
}

/// No letter: what [`Letters::at`] answers past the end.
pub(super) const NONE: char = '\0';

impl Letters {
    pub(super) fn of(text: &str) -> Self {
        let own: Vec<char> = text.chars().collect();
        let (mut piece_end, mut line_end) = (own.len(), own.len());
        let mut ends: Vec<(usize, usize)> = Vec::with_capacity(own.len());
        for (at, letter) in own.iter().enumerate().rev() {
            if *letter == '\n' {
                line_end = at;
            }
            if letter.is_whitespace() || (!letter.is_ascii() && !letter.is_alphanumeric()) {
                piece_end = at;
            }
            ends.push((piece_end, line_end));
        }
        ends.reverse();
        let (piece_ends, line_ends) = ends.into_iter().unzip();
        let seen = own.iter().map(|letter| plain(*letter)).collect();
        Self {
            own,
            seen,
            piece_ends,
            line_ends,
        }
    }

    pub(super) fn len(&self) -> usize {
        self.seen.len()
    }

    pub(super) fn at(&self, at: usize) -> char {
        self.seen.get(at).copied().unwrap_or(NONE)
    }

    pub(super) fn before(&self, at: usize) -> char {
        at.checked_sub(1).map_or(NONE, |before| self.at(before))
    }

    pub(super) fn piece_end(&self, at: usize) -> usize {
        self.piece_ends.get(at).copied().unwrap_or(self.len())
    }

    pub(super) fn line_end(&self, at: usize) -> usize {
        self.line_ends.get(at).copied().unwrap_or(self.len())
    }

    pub(super) fn part(&self, span: Span) -> &[char] {
        self.seen.get(span.from..span.to).unwrap_or_default()
    }

    pub(super) fn text(&self, span: Span) -> String {
        self.part(span).iter().collect()
    }

    /// Whether `text`, of ASCII letters in lower case, stands at `at`, in whatever case.
    pub(super) fn has(&self, at: usize, text: &str) -> bool {
        text.chars()
            .enumerate()
            .all(|(place, letter)| self.at(at + place).to_ascii_lowercase() == letter)
    }

    pub(super) fn is_mask(&self, at: usize) -> bool {
        MASK.chars()
            .enumerate()
            .all(|(place, letter)| self.at(at + place) == letter)
    }

    /// From `at` on up to the first letter that `is_of` is not true for, `most` letters at most.
    pub(super) fn while_of(&self, at: usize, most: usize, is_of: impl Fn(char) -> bool) -> usize {
        let rest = self.seen.get(at..).unwrap_or_default();
        at + rest
            .iter()
            .take(most)
            .take_while(|letter| is_of(**letter))
            .count()
    }

    /// The run of a word that begins at `at`: one writing, with the ASCII marks between and around it.
    pub(super) fn run_end(&self, at: usize, most: usize) -> usize {
        let end = self.piece_end(at).min(at + most);
        let is_of_the_same = is_far(self.at(at));
        let rest = self.seen.get(at..end).unwrap_or_default();
        at + rest
            .iter()
            .take_while(|letter| is_far(**letter) == is_of_the_same)
            .count()
    }

    /// The masks the text already has.
    pub(super) fn masks(&self) -> Vec<Span> {
        let length = MASK.chars().count();
        let mut masks = Vec::new();
        let mut at = 0;
        while at < self.len() {
            if self.is_mask(at) {
                masks.push(Span {
                    from: at,
                    to: at + length,
                });
                at += length;
            } else {
                at += 1;
            }
        }
        masks
    }

    /// The text with [`MASK`] for each of `hidden`, one for those that touch.
    pub(super) fn without(&self, hidden: &[Span]) -> String {
        let mut kept = String::with_capacity(self.len());
        let mut copied = 0;
        for span in joined(hidden) {
            kept.extend(self.own.get(copied..span.from).unwrap_or_default());
            kept.push_str(MASK);
            copied = span.to;
        }
        kept.extend(self.own.get(copied..).unwrap_or_default());
        kept
    }
}

/// In their order, those that touch as one.
pub(super) fn joined(hidden: &[Span]) -> Vec<Span> {
    let mut ordered = hidden.to_vec();
    ordered.sort_unstable();
    let mut joined: Vec<Span> = Vec::with_capacity(ordered.len());
    for span in ordered.into_iter().filter(|span| span.from < span.to) {
        match joined.last_mut().filter(|last| span.from <= last.to) {
            Some(last) => last.to = last.to.max(span.to),
            None => joined.push(span),
        }
    }
    joined
}
