//! What a secret's name says of the words behind it, and of the few before it.

use super::names::{Name, Sureness, names_in};
use super::shapes::{LONGEST_READ, Nearness, core_of, is_plain_thing, looks_given};
use super::text::{Letters, NONE, Span, is_far};

/// How many words behind a name are looked at. A line's end and a stop count as one.
const WORDS_BEHIND: usize = 7;
/// Behind one that means much else besides.
const WORDS_BEHIND_A_DOUBTFUL_ONE: usize = 3;
/// How many words a name still reaches where nothing says that a value comes.
const WORDS_NEAR: usize = 3;
const WORDS_BEFORE: usize = 4;
/// The most letters one name looks at, whatever they are.
const LETTERS_BEHIND: usize = 400;
const LETTERS_BEFORE: usize = 60;
const LONGEST_QUOTE: usize = 200;
/// In letters of a writing that sets no space between words.
const LONGEST_FAR_WORD: usize = 6;

/// Adds what stands around each name and may be what it names.
pub(super) fn hide(letters: &Letters, hidden: &mut Vec<Span>) {
    let mut done = 0;
    for name in names_in(letters) {
        if name.span.from < done {
            continue;
        }
        if name.sureness == Sureness::Sure {
            before(letters, name.span.from, hidden);
        }
        let mut window = Window::behind(letters, name);
        while window.step(hidden) {}
        done = window.done;
    }
}

/// `hunter2x as the password`, and the same order in Korean: only a word with a digit and a letter goes, since
/// what stands before a name is mostly what the sentence is about.
fn before(letters: &Letters, name: usize, hidden: &mut Vec<Span>) {
    let mut at = name;
    let first = name.saturating_sub(LETTERS_BEFORE);
    for _ in 0..WORDS_BEFORE {
        while at > first && letters.before(at).is_whitespace() && letters.before(at) != '\n' {
            at -= 1;
        }
        let end = at;
        while at > first && !letters.before(at).is_whitespace() {
            at -= 1;
        }
        // A sentence or a line before is of something else, and what the cut-off word is nobody knows.
        let ends = matches!(letters.before(end), '.' | '!' | '?' | ':' | ';' | '。');
        if at == end || ends || (at == first && first > 0) {
            return;
        }
        let from = letters.while_of(at, end - at, |it| {
            is_far(it) || !(it.is_ascii_graphic() || it.is_alphanumeric())
        });
        let word = core_of(
            letters,
            Span {
                from,
                to: letters.run_end(from, end - from),
            },
        );
        let part = letters.part(word);
        let has_both =
            part.iter().any(|it| it.is_numeric()) && part.iter().any(|it| it.is_alphabetic());
        let is_a_commit = part.iter().all(|it| matches!(it, '0'..='9' | 'a'..='f'));
        if has_both && !is_a_commit && looks_given(letters, word, Nearness::Further) {
            hidden.push(word);
        }
    }
}

/// Whether a `:`, a `=` or an arrow stands before what comes next.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Given {
    No,
    /// Right behind the name, or behind whose or what for it is.
    ByTheName,
    /// With other words between.
    Further,
}

struct Window<'a> {
    letters: &'a Letters,
    at: usize,
    end: usize,
    words: usize,
    most_words: usize,
    sureness: Sureness,
    given: Given,
    /// A line ended since the `:`.
    is_below: bool,
    /// Only the name, what is in brackets, and whose it is were read so far.
    is_by_the_name: bool,
    /// How many words ago an "is" or a "to" was read.
    since_a_link: usize,
    /// Where the bracket behind the name closes.
    aside_until: usize,
    /// How far what it hid goes.
    done: usize,
}

impl<'a> Window<'a> {
    fn behind(letters: &'a Letters, name: Name) -> Self {
        let mut window = Self {
            letters,
            at: name.span.to,
            end: (name.span.to + LETTERS_BEHIND).min(letters.len()),
            words: 0,
            most_words: match name.sureness {
                Sureness::Sure => WORDS_BEHIND,
                Sureness::Doubtful => WORDS_BEHIND_A_DOUBTFUL_ONE,
            },
            sureness: name.sureness,
            given: Given::No,
            is_below: false,
            is_by_the_name: true,
            since_a_link: WORDS_BEHIND,
            aside_until: 0,
            done: name.span.to,
        };
        window.rest_of_the_name();
        window
    }

    /// `password_reset_url`, `tokenRefresh`: the name of something about a secret.
    fn rest_of_the_name(&mut self) {
        let is_of_a_name = |it: char| it.is_ascii_alphanumeric() || matches!(it, '_' | '-');
        let to = self.letters.while_of(self.at, LONGEST_READ, is_of_a_name);
        let part = self.letters.part(Span { from: self.at, to });
        // `**password**` and `__password__` end in marks.
        if part.iter().any(char::is_ascii_alphabetic) && !part.iter().any(char::is_ascii_digit) {
            self.at = to;
            self.is_by_the_name = false;
            self.sureness = Sureness::Doubtful;
        }
        self.at = self
            .letters
            .while_of(self.at, LONGEST_READ, |it| "*_~`\"'>".contains(it));
    }

    /// One mark, blank or word further. `false` at the end of the window.
    fn step(&mut self, hidden: &mut Vec<Span>) -> bool {
        if self.at >= self.end || self.words >= self.most_words {
            return false;
        }
        let letter = self.letters.at(self.at);
        let next = self.letters.at(self.at + 1);
        if self.letters.is_mask(self.at) {
            let behind = self.at + secret_text::MASK.chars().count();
            if self.sureness == Sureness::Sure && self.may_be_a_phrase() {
                // The first word went by the shape of a setting, before this was read.
                let to = self.phrase_end(behind);
                if to > behind {
                    self.hides(Span { from: self.at, to }, hidden);
                    return true;
                }
            }
            self.at = behind;
            self.given = Given::No;
            self.is_by_the_name = false;
            self.words += 1;
        } else if letter.is_whitespace() {
            self.blank(hidden);
        } else if letter == ':' && next == ':' {
            self.at += 2;
        } else if matches!(letter, ':' | '=' | '→' | '⇒') || (letter, next) == ('-', '>') {
            self.at += if letter == '-' { 2 } else { 1 };
            self.is_given();
        } else if self.opens_a_quote() && self.quote(hidden) {
        } else if self.begins_a_word() {
            self.word(hidden);
        } else {
            self.mark(letter, next);
        }
        true
    }

    fn is_given(&mut self) {
        self.is_below = false;
        self.given = if self.is_by_the_name {
            Given::ByTheName
        } else {
            Given::Further
        };
    }

    fn mark(&mut self, letter: char, next: char) {
        const LONGEST_ASIDE: usize = 60;
        self.at += 1;
        match letter {
            '(' | '[' if self.is_by_the_name && self.words == 0 => {
                let is_inside = |it: char| !matches!(it, ')' | ']' | '\n');
                let close = self.letters.while_of(self.at, LONGEST_ASIDE, is_inside);
                if matches!(self.letters.at(close), ')' | ']') {
                    self.aside_until = close;
                }
            }
            // It closes what was opened before the name, as in `fix(token): …`.
            ')' | ']' if self.at > self.aside_until + 1 => self.is_by_the_name = false,
            '.' | '!' | '?' | '。' if next.is_whitespace() || next == NONE || letter == '。' => {
                self.words += 1;
                self.is_by_the_name = false;
                self.given = Given::No;
            }
            _ => {}
        }
    }

    /// Blanks, and where a line ends the marks that begin the next.
    fn blank(&mut self, hidden: &mut Vec<Span>) {
        let to = self
            .letters
            .while_of(self.at, LONGEST_READ, char::is_whitespace);
        let blank = self.letters.part(Span { from: self.at, to });
        let lines = blank.iter().filter(|it| **it == '\n').count();
        self.at = to;
        if lines == 0 {
            return;
        }
        self.is_below = true;
        if self.given == Given::No {
            self.words += 1;
        }
        if self.letters.has(to, "```") || self.letters.has(to, "~~~") {
            return self.code(hidden);
        }
        let is_a_mark =
            |it: char| it.is_whitespace() || matches!(it, '-' | '*' | '+' | '>' | '|' | '#');
        let begins = self.letters.while_of(to, LONGEST_READ, is_a_mark);
        if self.letters.before(begins).is_whitespace() {
            self.at = begins;
        }
    }

    /// A block of code behind a `:` is what was given, all of it.
    fn code(&mut self, hidden: &mut Vec<Span>) {
        let fence = self.letters.at(self.at);
        let inside = self.letters.line_end(self.at);
        self.at = inside;
        if self.given == Given::No {
            return;
        }
        let mut line = inside + 1;
        while line < self.letters.len() {
            let begins = self.letters.while_of(line, LONGEST_READ, |it| it == ' ');
            if self.letters.has(begins, &fence.to_string().repeat(3)) {
                break;
            }
            line = self.letters.line_end(line) + 1;
        }
        let to = line.saturating_sub(1).max(inside);
        self.hides(
            Span {
                from: (inside + 1).min(to),
                to,
            },
            hidden,
        );
        self.at = self.letters.line_end(line);
    }

    fn hides(&mut self, span: Span, hidden: &mut Vec<Span>) {
        hidden.push(span);
        self.done = self.done.max(span.to);
        self.at = span.to;
        self.words += 1;
        self.given = Given::No;
        self.is_by_the_name = false;
    }

    fn opens_a_quote(&self) -> bool {
        let before = self.letters.before(self.at);
        let is_open = !before.is_alphanumeric() || is_far(before);
        is_open && "\"'`「『《".contains(self.letters.at(self.at))
    }

    /// Hides what is quoted, if that may be the value. `false` where it is read word by word instead.
    fn quote(&mut self, hidden: &mut Vec<Span>) -> bool {
        const LONGEST_VALUE: usize = 6;
        let close = match self.letters.at(self.at) {
            '「' => '」',
            '『' => '』',
            '《' => '》',
            same => same,
        };
        let from = self.at + 1;
        let to = self
            .letters
            .while_of(from, LONGEST_QUOTE, |it| it != close && it != '\n');
        let inside = Span { from, to };
        let text = self.letters.text(inside);
        let is_quote = self.letters.at(to) == close
            && !text.trim().is_empty()
            && !text.starts_with(char::is_whitespace)
            && !text.contains(secret_text::MASK);
        let words = text.split_whitespace().count();
        let is_value = match self.given {
            Given::No => {
                self.sureness == Sureness::Sure
                    && self.is_near()
                    && (words == 1 || self.words == 0 || self.since_a_link == 0)
                    && words <= LONGEST_VALUE
                    && !text.split_whitespace().all(is_plain_thing)
            }
            Given::ByTheName => true,
            Given::Further => !text.split_whitespace().all(is_plain_thing),
        };
        if !is_quote || !is_value || self.sureness == Sureness::Doubtful {
            self.at = from;
            return false;
        }
        self.hides(inside, hidden);
        self.at = to + 1;
        true
    }

    fn is_near(&self) -> bool {
        self.words < WORDS_NEAR || self.since_a_link == 0 || self.given != Given::No
    }

    fn begins_a_word(&self) -> bool {
        let (letter, next) = (self.letters.at(self.at), self.letters.at(self.at + 1));
        letter.is_alphanumeric() || ("$#-+@%&/\\^!".contains(letter) && next.is_ascii_graphic())
    }

    fn word(&mut self, hidden: &mut Vec<Span>) {
        let run = Span {
            from: self.at,
            to: self.letters.run_end(self.at, LONGEST_READ),
        };
        let is_far = is_far(self.letters.at(self.at));
        let piece = Span {
            from: self.at,
            to: self.letters.piece_end(self.at),
        };
        if self.given != Given::No && self.is_the_value(piece) {
            let is_below = self.is_below;
            let mut value = core_of(self.letters, piece);
            if is_below {
                // `admin: hunter2x` has it at the end of the line.
                value.to = self.letters.line_end(value.from);
            } else if self.may_be_a_phrase() {
                value.to = value.to.max(self.phrase_end(value.from));
            }
            value.to = value.to.max(value.from + 1);
            self.hides(value, hidden);
            if is_below && self.next_line_is_of_a_list() {
                (self.given, self.is_by_the_name) = (Given::ByTheName, true);
            }
            return;
        }
        if let Some(number) = self.number_in_groups() {
            return self.hides(number, hidden);
        }
        self.given = Given::No;
        if !is_far {
            let word = core_of(self.letters, run);
            let nearness = if self.sureness == Sureness::Sure && self.is_near() {
                Nearness::Near
            } else {
                Nearness::Further
            };
            if looks_given(self.letters, word, nearness) {
                return self.hides(with_its_particle(self.letters, word, run), hidden);
            }
        }
        self.passes(run, is_far);
    }

    /// On the line of the name and by it. What follows `TOKEN=abc123` is a command.
    fn may_be_a_phrase(&self) -> bool {
        self.given == Given::ByTheName && !self.is_below && self.letters.before(self.at) != '='
    }

    /// Where the words behind a `:` end, when they read as a pass phrase and as no sentence: one that has a
    /// small word of a sentence in it is not told from one, and only its first word goes.
    fn phrase_end(&self, from: usize) -> usize {
        const OF_A_SENTENCE: [&str; 44] = [
            "is", "are", "was", "were", "be", "been", "has", "have", "if", "when", "while", "then",
            "and", "or", "but", "not", "no", "so", "for", "from", "with", "without", "to", "in",
            "on", "at", "of", "by", "as", "into", "before", "after", "that", "this", "it", "you",
            "we", "use", "must", "should", "will", "can", "see", "please",
        ];
        const KOREAN_ENDS: [&str; 15] = [
            "요", "니다", "었다", "았다", "했다", "한다", "된다", "까", "죠", "음", "함", "됨",
            "을", "를", "로",
        ];
        const LONGEST: usize = 160;
        let line = self.letters.line_end(from).min(from + LONGEST);
        let is_of_a_word = |it: &char| it.is_alphanumeric() || matches!(it, '-' | '_' | '\'');
        let mut at = self
            .letters
            .while_of(from, LONGEST, |it| matches!(it, ' ' | '\t'));
        let mut to = from;
        // `密码：hunter 修复登录`: in another writing a sentence goes on.
        let is_far_writing = is_far(self.letters.at(from));
        while at < line {
            let end = self
                .letters
                .while_of(at, line - at, |it| !it.is_whitespace());
            let word = self.letters.part(Span { from: at, to: end });
            let marks = word.iter().rev().take_while(|it| !is_of_a_word(it)).count();
            let bare = word.get(..word.len() - marks).unwrap_or_default();
            let is_a_label = word.last().is_some_and(|it| matches!(it, ':' | '='));
            if is_a_label
                || bare.is_empty()
                || !bare.iter().all(is_of_a_word)
                || is_far(self.letters.at(at)) != is_far_writing
            {
                break;
            }
            let read: String = bare.iter().collect();
            if OF_A_SENTENCE.contains(&read.to_ascii_lowercase().as_str())
                || KOREAN_ENDS.iter().any(|it| read.ends_with(it))
            {
                return from;
            }
            // A setting's value goes with the stop behind it, and so does this one.
            let is_stop = word.last().is_some_and(|it| matches!(it, '.' | '!' | '?'));
            to = if is_stop { end } else { end - marks };
            if marks > 0 {
                break;
            }
            at = self.letters.while_of(end, line - end, char::is_whitespace);
        }
        to
    }

    /// `482 913` behind a `:` or `=`.
    fn number_in_groups(&self) -> Option<Span> {
        const LONGEST: usize = 24;
        const SHORTEST: usize = 4;
        let is_of_it = |it: char| it.is_ascii_digit() || it == ' ';
        let end = self.letters.while_of(self.at, LONGEST, is_of_it);
        let part = self.letters.part(Span {
            from: self.at,
            to: end,
        });
        let digits = part.iter().filter(|it| **it != ' ').count();
        let blanks = part.iter().rev().take_while(|it| **it == ' ').count();
        (self.given != Given::No && digits >= SHORTEST).then_some(Span {
            from: self.at,
            to: end - blanks,
        })
    }

    fn next_line_is_of_a_list(&self) -> bool {
        let line = self.letters.line_end(self.at) + 1;
        let begins = self.letters.while_of(line, LONGEST_READ, |it| it == ' ');
        matches!(self.letters.at(begins), '-' | '*' | '+') && self.letters.at(begins + 1) == ' '
    }

    /// Of what stands behind a `:` or `=`.
    fn is_the_value(&self, piece: Span) -> bool {
        const NOTHING: [&str; 14] = [
            "none",
            "null",
            "nil",
            "undefined",
            "true",
            "false",
            "yes",
            "no",
            "empty",
            "missing",
            "없음",
            "なし",
            "无",
            "無",
        ];
        const MOST_BELOW: usize = 2;
        if self.sureness == Sureness::Doubtful {
            return false;
        }
        let read = core_of(
            self.letters,
            Span {
                to: piece.to.min(piece.from + LONGEST_READ),
                ..piece
            },
        );
        let read = self.letters.text(read).to_lowercase();
        if NOTHING.contains(&read.as_str()) || is_plain_thing(&read) && self.given == Given::Further
        {
            return false;
        }
        let line = Span {
            from: piece.from,
            to: self
                .letters
                .line_end(piece.from)
                .min(piece.from + LONGEST_READ),
        };
        let is_a_clause =
            |word: &str| word.chars().take_while(|it| is_far(*it)).count() > LONGEST_FAR_WORD;
        let line = self.letters.text(line);
        let is_alone = line.split_whitespace().count() <= MOST_BELOW
            && !line.split_whitespace().any(is_a_clause);
        is_alone || (self.given == Given::ByTheName && !self.is_below)
    }

    /// Reads on behind a word that is no value.
    fn passes(&mut self, run: Span, is_far: bool) {
        /// Whose it is or where it counts, which the name still speaks for.
        const OF: [&str; 8] = ["for", "of", "on", "in", "at", "from", "to", "의"];
        const LINKS: [&str; 14] = [
            "is", "was", "to", "now", "as", "be", "are", "with", "from", "becomes", "は", "是",
            "为", "為",
        ];
        const LONGEST_PARTICLE: usize = 2;
        let core = core_of(self.letters, run);
        // The marks behind it say whether a value comes.
        self.at = core.to.max(self.at + 1);
        let word = self.letters.text(core).to_ascii_lowercase();
        let is_link = LINKS.contains(&word.as_str());
        self.since_a_link = if is_link { 0 } else { self.since_a_link + 1 };
        if self.at <= self.aside_until || (is_far && run.to - run.from <= LONGEST_PARTICLE) {
            return;
        }
        if self.words == 0 && !OF.contains(&word.as_str()) {
            self.is_by_the_name = false;
        }
        // A writing without spaces has more than one word in a long run.
        self.words += 1 + if is_far {
            (run.to - run.from) / LONGEST_FAR_WORD
        } else {
            0
        };
    }
}

/// A Korean particle set onto a word goes with it, more of a sentence that has no spaces does not.
fn with_its_particle(letters: &Letters, word: Span, run: Span) -> Span {
    const LONGEST_PARTICLE: usize = 3;
    let to = letters.piece_end(run.to);
    if word.to == run.to && is_far(letters.at(run.to)) && to - run.to <= LONGEST_PARTICLE {
        Span { to, ..word }
    } else {
        word
    }
}
