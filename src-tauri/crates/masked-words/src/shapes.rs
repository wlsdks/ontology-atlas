//! What reads as a secret by itself, whatever stands beside it.

use secret_text::{MASK, begins_as_token};

use super::text::{Letters, NONE, Span, is_far, joined};

/// A private key goes whole. Where its end is missing all that follows it goes too, and where its beginning
/// is missing all that is before it. A sentence that only names such a line hides nothing ([`is_begin_named`]).
pub(super) fn without_private_keys(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut copied = 0;
    let mut open = None;
    for mark in marks_of_keys(text) {
        match mark {
            KeyMark::Begins { at } => open = open.or(Some(at)),
            KeyMark::Ends { is_named, .. } if is_named && open.is_none() => {}
            KeyMark::Ends { behind, .. } => {
                kept.push_str(
                    text.get(copied..open.take().unwrap_or(copied))
                        .unwrap_or_default(),
                );
                kept.push_str(MASK);
                copied = behind;
            }
        }
    }
    kept.push_str(
        text.get(copied..open.unwrap_or(text.len()))
            .unwrap_or_default(),
    );
    if open.is_some() {
        kept.push_str(MASK);
    }
    kept
}

enum KeyMark {
    Begins { at: usize },
    Ends { behind: usize, is_named: bool },
}

fn marks_of_keys(text: &str) -> Vec<KeyMark> {
    const KEY: &str = "private key";
    /// `BEGIN SSH2 ENCRYPTED `, and room.
    const LONGEST_KIND: usize = 40;
    const PUTTY_BEGINS: &str = "putty-user-key-file";
    const PUTTY_ENDS: &str = "private-mac:";
    let lower = text.to_ascii_lowercase();
    let is_dash = |letter: char| matches!(letter, '-' | '\u{2010}'..='\u{2015}' | '\u{2212}');
    let is_edge = |letter: char| is_dash(letter) || letter == ' ';
    let edge_of = |at: usize| {
        let before = lower.get(..at)?;
        let edge = before.trim_end_matches(is_edge).len();
        before.get(edge..)?.contains(is_dash).then_some(edge)
    };
    let of_a_key = lower.match_indices(KEY).filter_map(|(at, _)| {
        let from = lower.floor_char_boundary(at.saturating_sub(LONGEST_KIND));
        let kind = lower.get(from..at)?;
        let line = kind.rfind('\n').map_or(0, |end| end + 1);
        let word = |word| Some(from + line + kind.get(line..)?.rfind(word)?);
        let rest = lower.get(at + KEY.len()..)?;
        let rest = rest.strip_prefix(" block").unwrap_or(rest);
        if let Some(edge) = word("begin ").and_then(edge_of) {
            let after = lower.len() - rest.trim_start_matches(is_dash).len();
            let is_named = is_begin_named(text.get(after..)?);
            return (!is_named).then_some((at, KeyMark::Begins { at: edge }));
        }
        let edge = word("end ").and_then(edge_of)?;
        let behind = lower.len() - rest.trim_start_matches(is_edge).len();
        let is_named = is_end_named(text.get(..edge)?);
        Some((at, KeyMark::Ends { behind, is_named }))
    });
    let putty = lower
        .match_indices(PUTTY_BEGINS)
        .map(|(at, _)| (at, KeyMark::Begins { at }));
    let mut marks: Vec<(usize, KeyMark)> = of_a_key.chain(putty).collect();
    if !marks.is_empty() {
        marks.extend(lower.match_indices(PUTTY_ENDS).map(|(at, _)| {
            let line = lower.get(at..).and_then(|rest| rest.find('\n'));
            let behind = line.map_or(lower.len(), |line| at + line);
            let is_named = false;
            (at, KeyMark::Ends { behind, is_named })
        }));
    }
    marks.sort_by_key(|(at, _)| *at);
    marks.into_iter().map(|(_, mark)| mark).collect()
}

/// As far as is looked from a line that begins or ends a key for a word of it.
const NEAR_A_KEY: usize = 600;

/// Whether the line a key begins with is only named, as in ``files that begin with `-----BEGIN PRIVATE
/// KEY-----` are refused``: a mark or a small word goes on right behind it, and neither its line nor the
/// next one holds a word of a key. `after` is what follows its dashes. In doubt it is a key. O(1).
fn is_begin_named(after: &str) -> bool {
    let near = &after[..after.floor_char_boundary(NEAR_A_KEY)];
    let (line, below) = near.split_once('\n').unwrap_or((near, ""));
    let next = below.lines().find(|line| !line.trim().is_empty());
    let closes = line.starts_with(['`', '"', '\'', ')', '.', ',', '\u{201d}', '\u{2019}']);
    !holds_a_key(line)
        && !holds_a_key(next.unwrap_or_default())
        && (closes || line.split_whitespace().next().is_some_and(is_small_word))
}

/// The same for the line a key ends with. `before` is what stands before its dashes.
fn is_end_named(before: &str) -> bool {
    let near = &before[before.ceil_char_boundary(before.len().saturating_sub(NEAR_A_KEY))..];
    let (above, line) = near.rsplit_once('\n').unwrap_or(("", near));
    let last = above.lines().rfind(|line| !line.trim().is_empty());
    let opens = line.ends_with(['`', '"', '\'', '(', '\u{201c}', '\u{2018}']);
    !holds_a_key(line)
        && !holds_a_key(last.unwrap_or_default())
        && (opens
            || line
                .split_whitespace()
                .next_back()
                .is_some_and(is_small_word))
}

/// Whether one of its words is as long as a line of a key and of its letters alone.
fn holds_a_key(line: &str) -> bool {
    const LEAST: usize = 24;
    let is_of_a_key =
        |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '+' | '/' | '=');
    line.split(|letter| !is_of_a_key(letter))
        .any(|word| word.len() >= LEAST)
}

/// A word of a sentence: small letters, or those of a script no key is written in.
fn is_small_word(word: &str) -> bool {
    let bare = word.trim_end_matches(['.', ',', ':']);
    !bare.is_empty()
        && bare
            .chars()
            .all(|letter| letter.is_ascii_lowercase() || !letter.is_ascii())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Reads {
    Words,
    /// `root: PathBuf` is a field there, and no user with a password.
    Code,
}

/// Adds the logins, the tokens, the words that read as chance, and what stands behind a user's name.
pub(super) fn hide(letters: &Letters, reads: Reads, hidden: &mut Vec<Span>) {
    let mut at = 0;
    while at < letters.len() {
        if !is_of_a_run(letters.at(at)) || letters.is_mask(at) {
            at += 1;
            continue;
        }
        let run = Span {
            from: at,
            to: letters.run_end(at, usize::MAX - at),
        };
        let core = core_of(letters, run);
        if let Some(login) = login_in(letters, run, hidden) {
            hidden.push(login);
        } else if has_a_token(letters, core) || is_chance(letters.part(core)) {
            hidden.push(core);
        } else if reads == Reads::Words {
            hidden.extend(behind_a_user(letters, run));
        }
        at = run.to.max(at + 1);
    }
}

fn is_of_a_run(letter: char) -> bool {
    !letter.is_whitespace()
        && !is_far(letter)
        && (letter.is_ascii_graphic() || letter.is_alphanumeric())
}

/// Without the quotes, brackets and stops around it, so a mask leaves the text as readable as it was.
pub(super) fn core_of(letters: &Letters, run: Span) -> Span {
    let part = letters.part(run);
    let opens = |letter: &&char| "\"'`([{<*_~".contains(**letter);
    let closes = |letter: &&char| "\"'`)]}>*_~.,;:!?".contains(**letter);
    let from = run.from + part.iter().take_while(opens).count();
    let to = run.to - part.iter().rev().take_while(closes).count();
    Span {
        from,
        to: to.max(from),
    }
}

fn has_a_token(letters: &Letters, core: Span) -> bool {
    /// More of it says nothing more.
    const READ: usize = 48;
    let mut before = NONE;
    (core.from..core.to).any(|at| {
        let begins = !std::mem::replace(&mut before, letters.at(at)).is_ascii_alphanumeric();
        // The first letter of each known shape.
        begins && "gxsnlAe".contains(letters.at(at)) && {
            let to = core.to.min(at + READ);
            begins_as_token(&letters.text(Span { from: at, to }))
        }
    })
}

/// What stands before the `@` of an address, or may stand there: a password can hold a `/`, and the rest of
/// it may be the next word, which then goes too.
fn login_in(letters: &Letters, run: Span, hidden: &mut Vec<Span>) -> Option<Span> {
    /// The longest name of a host.
    const LONGEST_HOST: usize = 256;
    let part = letters.part(run);
    let last_sign = part.iter().rposition(|letter| *letter == '@');
    let next = letters.while_of(run.to, LONGEST_HOST, char::is_whitespace);
    let next = Span {
        from: next,
        to: letters.piece_end(next).min(next + LONGEST_HOST),
    };
    let next_has_a_sign = next.from > run.to && letters.part(next).contains(&'@');
    let schemes = part.windows(3).enumerate();
    let schemes = schemes.filter(|(_, scheme)| *scheme == [':', '/', '/']);
    for (scheme, _) in schemes {
        let from = scheme + 3;
        let address = part.get(from..).unwrap_or_default();
        let host: String = address
            .iter()
            .take(LONGEST_HOST)
            .take_while(|letter| !matches!(letter, '/' | '?' | '#'))
            .collect();
        let (domain, port_number) = host.split_once(':').unwrap_or((&host, ""));
        let has_a_port = port_number.bytes().all(|byte| byte.is_ascii_digit());
        let is_a_host = has_a_port && !host.contains('@') && domain.contains('.');
        let has_a_sign = last_sign.is_some_and(|sign| sign > from) || next_has_a_sign;
        if address.is_empty() || (has_a_port && (is_a_host || !has_a_sign)) {
            continue;
        }
        if next_has_a_sign {
            hidden.push(next);
        }
        return Some(Span {
            from: run.from + from,
            to: run.to,
        });
    }
    None
}

/// `admin / hunter2x`, `me@shop.test:hunter2x`.
fn behind_a_user(letters: &Letters, run: Span) -> Option<Span> {
    const USERS: [&str; 7] = [
        "admin",
        "administrator",
        "root",
        "user",
        "demo",
        "guest",
        "test",
    ];
    const WIDEST: usize = 4;
    const LONGEST_USER: usize = 64;
    let from = core_of(letters, run).from;
    let is_of_a_user = |letter: char| letter.is_ascii_alphanumeric() || ".@+-_".contains(letter);
    let to = letters.while_of(from, LONGEST_USER, is_of_a_user);
    let user = letters.text(Span { from, to }).to_ascii_lowercase();
    let is_an_address = user
        .split_once('@')
        .is_some_and(|(name, host)| !name.is_empty() && host.contains('.'));
    if !is_an_address && !USERS.contains(&user.as_str()) {
        return None;
    }
    let is_between = |letter: char| letter == ' ' || "/:|`\"'".contains(letter);
    let at = letters.while_of(to, WIDEST + 2, is_between);
    let between = letters.text(Span { from: to, to: at });
    // `admin/page2` is a path.
    if !(between.contains(':') || between.contains(" / ") || between.contains('|')) {
        return None;
    }
    let word = Span {
        from: at,
        to: letters.run_end(at, LONGEST_READ),
    };
    let word = core_of(letters, word);
    looks_given(letters, word, Nearness::Near).then_some(word)
}

/// The end of a token that a space or a line cut stands right behind its mask.
pub(super) fn hide_what_a_cut_left(letters: &Letters, hidden: &mut Vec<Span>) {
    const WIDEST_CUT: usize = 8;
    let mut left = Vec::new();
    let known = joined(hidden);
    let nexts = known.iter().skip(1).map(|next| next.from);
    let nexts = nexts.chain([letters.len()]);
    for (span, next) in known.iter().zip(nexts) {
        let mut end = span.to;
        loop {
            let is_between = |letter: char| letter.is_whitespace() || "\\\"'`*_)".contains(letter);
            let from = letters.while_of(end, WIDEST_CUT, is_between);
            let to = letters.run_end(from, LONGEST_READ);
            let is_apart = letters
                .part(Span {
                    from: end,
                    to: from,
                })
                .iter()
                .any(|it| it.is_whitespace());
            let word = core_of(letters, Span { from, to });
            // `48 29 13`.
            let part = letters.part(word);
            let is_counted_on = letters.before(end).is_ascii_digit()
                && !part.is_empty()
                && part.iter().all(char::is_ascii_digit);
            if !is_apart
                || from >= next
                || is_far(letters.at(from))
                || !(is_counted_on || looks_given(letters, word, Nearness::Near))
            {
                break;
            }
            left.push(word);
            end = word.to;
        }
    }
    hidden.append(&mut left);
}

/// How far into a word its look is read. A longer one is no word of a sentence.
pub(super) const LONGEST_READ: usize = 200;

/// Whether a word stands where a value would.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Nearness {
    Near,
    Further,
}

/// Whether a word beside a name may be what it names: it has a digit, a symbol that no word has, or, near
/// the name, a capital after its first letter beside small ones. A number that counts, a version, a date, a
/// path, an option, an address and the name of a secret are none.
pub(super) fn looks_given(letters: &Letters, word: Span, nearness: Nearness) -> bool {
    let read: String = letters.text(Span {
        from: word.from,
        to: word.to.min(word.from + LONGEST_READ),
    });
    let read = read.trim_end_matches("()");
    if read.is_empty() || is_plain_thing(read) {
        return false;
    }
    let is_near = nearness == Nearness::Near;
    let has = |is_of: fn(char) -> bool| read.chars().any(is_of);
    if has(char::is_numeric) {
        if !has(char::is_alphabetic) {
            let digits = read.chars().filter(|it| it.is_numeric()).count();
            return digits >= SHORTEST_NUMBER && !counts(read, letters.at(word.to));
        }
        if !is_near && is_a_commit(read) {
            return false;
        }
        let shortest = if is_near { SHORTEST_NEAR } else { SHORTEST_FAR };
        return read.chars().count() >= shortest;
    }
    let is_a_symbol = |letter: char| letter.is_ascii_punctuation() && !"-'.,/_".contains(letter);
    let has_a_symbol = read
        .starts_with(|first: char| first.is_ascii_punctuation() && !"./".contains(first))
        || read.chars().any(is_a_symbol);
    let is_mixed = |part: &str| {
        part.chars().skip(1).any(char::is_uppercase) && part.contains(char::is_lowercase)
    };
    has_a_symbol
        || (is_near
            && (read.contains('_')
                || read
                    .split(|it: char| it.is_ascii_punctuation())
                    .any(is_mixed)))
}

/// A shorter number is one a sentence has.
const SHORTEST_NUMBER: usize = 4;
/// A shorter word with a digit is `S10` or `EC2`.
const SHORTEST_NEAR: usize = 5;
/// Further from the name a shorter word with a digit is `utf8` or `OAuth2`.
const SHORTEST_FAR: usize = 7;

/// `52,000`, `2026-12-24`, `10:30`, and a number with a unit behind it.
fn counts(number: &str, next: char) -> bool {
    const UNITS: &str = "년월일시분초개자회번건줄명원個个字年月日時时分秒回件行次";
    let parts: Vec<&str> = number.split(['-', '.', ':', '/', ',']).collect();
    let lengths: Vec<usize> = parts.iter().map(|part| part.len()).collect();
    UNITS.contains(next)
        || (number.contains(',') && lengths.iter().skip(1).all(|length| *length == 3))
        || matches!(lengths.as_slice(), [4 | 2, 2, 2] | [1 | 2, 2])
        || (number.contains('.') && lengths.iter().all(|length| *length <= 3))
}

/// Its short name, as `3f2a91c`.
fn is_a_commit(word: &str) -> bool {
    (7..=12).contains(&word.len())
        && word
            .bytes()
            .all(|it| matches!(it, b'0'..=b'9' | b'a'..=b'f'))
}

/// What anybody can read in a sentence without learning a secret.
pub(super) fn is_plain_thing(word: &str) -> bool {
    /// With a capital inside, and in many a sentence about a sign-in.
    const PRODUCTS: [&str; 7] = [
        "macOS",
        "iOS",
        "GitHub",
        "GitLab",
        "OAuth",
        "JavaScript",
        "TypeScript",
    ];
    is_version(word)
        || is_option(word)
        || is_place(word)
        || is_name_of_a_secret(word)
        || PRODUCTS.contains(&word)
}

/// `v2`, `2.18.0-beta.1`, `30s`, `1st`, `#123`, `50%`.
fn is_version(word: &str) -> bool {
    let number = word.strip_prefix(['v', '#', '~', '^']).unwrap_or(word);
    let number = number.split('-').next().unwrap_or(number);
    let rest = number.trim_start_matches(|it: char| it.is_ascii_digit());
    let digits = number.len() - rest.len();
    let is_dotted = !rest.is_empty()
        && number.split('.').all(|part| {
            (1..=4).contains(&part.len()) && part.bytes().all(|it| it.is_ascii_digit())
        });
    let is_a_number_of = (1..SHORTEST_NUMBER + 2).contains(&digits)
        && rest.len() <= 2
        && !word.contains('-')
        && (!rest.is_empty() || word != number)
        && rest.bytes().all(|it| it.is_ascii_lowercase() || it == b'%');
    // `40-minute`.
    let is_a_length = word.split_once('-').is_some_and(|(count, of)| {
        (1..SHORTEST_NUMBER).contains(&count.len())
            && count.bytes().all(|it| it.is_ascii_digit())
            && !of.is_empty()
            && of.bytes().all(|it| it.is_ascii_lowercase())
    });
    is_dotted || is_a_number_of || is_a_length
}

/// `--flag`, `-p`, `--color-frame`.
fn is_option(word: &str) -> bool {
    word.strip_prefix('-')
        .is_some_and(|name| name.bytes().all(|it| it.is_ascii_lowercase() || it == b'-'))
}

/// A file by its ending, a folder by its parts, an address without a login.
fn is_place(word: &str) -> bool {
    const ENDINGS: [&str; 38] = [
        "p12", "p8", "pem", "jsonl", "ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "md", "mdx",
        "json", "toml", "yml", "yaml", "css", "html", "sh", "py", "go", "java", "kt", "swift",
        "rb", "c", "h", "cpp", "sql", "txt", "png", "svg", "lock", "log", "plist", "app", "com",
    ];
    let word = word.split_once("://").map_or(word, |(_, address)| address);
    let word = word.split([':', '#']).next().unwrap_or(word);
    let is_plain = |part: &str| {
        part.chars()
            .all(|it| it.is_alphanumeric() || "-_.@+$[]()".contains(it))
            && !is_chance_in(part)
    };
    let mut parts = word.split('/');
    let last = parts.next_back().unwrap_or_default();
    let has_ending = last
        .rsplit_once('.')
        .is_some_and(|(name, ending)| !name.is_empty() && ENDINGS.contains(&ending));
    let is_deep = word.matches('/').count() >= 2;
    (has_ending || is_deep) && word.split('/').all(is_plain)
}

/// `accessToken`, `API_KEY`: what somebody writes about, and not what is in it.
fn is_name_of_a_secret(word: &str) -> bool {
    const NAMES: [&str; 6] = ["token", "password", "passwd", "secret", "key", "credential"];
    let lower = word.to_ascii_lowercase();
    word.bytes()
        .all(|it| it.is_ascii_alphabetic() || matches!(it, b'_' | b'-' | b'.'))
        && NAMES.iter().any(|name| lower.contains(name))
}

fn is_chance_in(part: &str) -> bool {
    is_chance(&part.chars().collect::<Vec<char>>())
}

/// Whether a word reads as if its letters were drawn: long, of several kinds, and with few letters of one
/// kind in a row. An identifier has whole words in it, a path has them between its strokes.
fn is_chance(word: &[char]) -> bool {
    const SHORTEST_PART: usize = 16;
    const SHORTEST: usize = 20;
    const LONG: usize = 32;
    let parts = || word.split(|it| !it.is_ascii_alphanumeric()).map(Look::of);
    if parts().any(|part| part.letters >= SHORTEST_PART && part.is_drawn()) {
        return true;
    }
    let is_of_a_code = |it: &char| it.is_ascii_alphanumeric() || "+/=_-.".contains(*it);
    if word.len() < SHORTEST || !word.iter().all(is_of_a_code) {
        return false;
    }
    let all = parts().fold(Look::default(), Look::and);
    let drawn: usize = parts()
        .filter(|part| part.letters >= 5 && part.kinds() >= 2 && part.is_jagged())
        .map(|part| part.letters)
        .sum();
    all.kinds() == 3 && drawn * 2 > all.letters && (all.letters >= LONG || all.is_jagged())
}

/// What a word is made of.
#[derive(Default, Clone, Copy)]
struct Look {
    letters: usize,
    small: usize,
    capital: usize,
    digits: usize,
    hex: usize,
    /// How many pieces of one kind it has, a capital before small letters being of them.
    pieces: usize,
}

impl Look {
    fn of(part: &[char]) -> Self {
        let mut look = Self::default();
        let mut before = NONE;
        for letter in part {
            look.letters += 1;
            look.small += usize::from(letter.is_ascii_lowercase());
            look.capital += usize::from(letter.is_ascii_uppercase());
            look.digits += usize::from(letter.is_ascii_digit());
            look.hex += usize::from(matches!(letter, '0'..='9' | 'a'..='f'));
            let goes_on = (before.is_ascii_digit() && letter.is_ascii_digit())
                || (before.is_ascii_uppercase() && letter.is_ascii_alphabetic())
                || (before.is_ascii_lowercase() && letter.is_ascii_lowercase());
            look.pieces += usize::from(!goes_on);
            before = *letter;
        }
        look
    }

    const fn and(self, other: Self) -> Self {
        Self {
            letters: self.letters + other.letters,
            small: self.small + other.small,
            capital: self.capital + other.capital,
            digits: self.digits + other.digits,
            hex: self.hex + other.hex,
            pieces: self.pieces + other.pieces,
        }
    }

    fn kinds(&self) -> usize {
        [self.small, self.capital, self.digits]
            .into_iter()
            .filter(|count| *count > 0)
            .count()
    }

    /// Few letters of one kind in a row.
    const fn is_jagged(&self) -> bool {
        self.letters < self.pieces * 4
    }

    /// Of a word as long as a token's.
    fn is_drawn(&self) -> bool {
        const OF_A_COMMIT: usize = 40;
        const DIGITS_OF_A_NAME: usize = 3;
        if self.digits == self.letters || (self.hex == self.letters && self.letters == OF_A_COMMIT)
        {
            return false;
        }
        if self.digits == 0 {
            return self.kinds() == 2 && self.letters < self.pieces * 3;
        }
        let is_a_name =
            self.digits <= DIGITS_OF_A_NAME && self.small * 2 > self.letters && !self.is_jagged();
        self.kinds() >= 2 && !is_a_name
    }
}
