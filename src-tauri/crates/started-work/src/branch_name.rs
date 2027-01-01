//! A branch's name out of the sentence a person typed, and the names Git takes for a branch.

use confined_files::{composed_name, folded_name};
use icu_properties::CodePointMapData;
use icu_properties::props::{GeneralCategory, GeneralCategoryGroup};
use secret_text::MASK;

use masked_words::without_secrets;

mod in_english;

/// A longer name is cut to whole words.
const LONGEST: usize = 24;
/// One word alone may be this long, since a cut word reads as nothing.
const LONGEST_WORD: usize = 39;
/// The most that is kept of what a work was in, and of a name the person types for it.
pub(crate) const MOST_KEPT: usize = 80;
const SHORTEST_PHRASE: usize = 4;
const MOST_PHRASE_WORDS: usize = 5;
/// The name of a sentence with nothing to name a branch by.
const NOTHING_LEFT: &str = "work-1";
/// A name is made of a message's beginning, however long the message is.
const READ_CHARACTERS: usize = 4_000;
/// A file system holds a name of 255 bytes, and Git adds `.lock` to it.
const LONGEST_TYPED_BYTES: usize = 200;
/// With the longest name Atlas makes behind it, of [`LONGEST_WORD`] letters, a branch still fits.
const LONGEST_PREFIX_BYTES: usize = 40;

const GREETINGS: [&str; 14] = [
    "안녕하세요",
    "안녕",
    "그래",
    "응",
    YES_OR_FOUR,
    "좋아",
    "지금부터",
    "지금",
    "개인적으로",
    "hi",
    "hello",
    "hey",
    "okay",
    "ok",
];
const POLITE: &str = "please";
/// Before a word it is the number, as in "the fourth", and "yes" only before a mark.
const YES_OR_FOUR: &str = "네";

/// The last syllable of the word a Korean particle follows ends in a consonant, or does not.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Follows {
    Any,
    Consonant,
    Vowel,
    VowelOrRieul,
}

const PARTICLES: [(&str, Follows); 11] = [
    ("에서", Follows::Any),
    ("까지", Follows::Any),
    ("으로", Follows::Consonant),
    ("을", Follows::Consonant),
    ("를", Follows::Vowel),
    ("이", Follows::Consonant),
    ("가", Follows::Vowel),
    ("은", Follows::Consonant),
    ("는", Follows::Vowel),
    ("에", Follows::Any),
    ("로", Follows::VowelOrRieul),
];
/// The ends of a verb's stem: what follows one is an ending and no particle.
const VERB_ENDS: [char; 7] = ['하', '되', '있', '없', '않', '할', '로'];

/// The branch name of `message`: one Git takes, never empty, and never cut inside a word. In English
/// where the words of a Korean sentence are known; else the first sentence whole when it is short; else its first noun phrase; else as many words as fit.
pub(crate) fn proposed(message: &str) -> String {
    let message = beginning_of(message);
    let Some((sentence, said)) = first_said(&message) else {
        return NOTHING_LEFT.to_string();
    };
    let whole = said.join("-");
    let name = if let Some(english) = in_english::in_english(sentence) {
        words_that_fit(&english)
    } else if length(&whole) <= LONGEST {
        whole
    } else {
        let phrase = first_phrase(sentence);
        if (SHORTEST_PHRASE..=LONGEST).contains(&length(&phrase)) {
            phrase
        } else {
            words_that_fit(&said)
        }
    };
    if refused_by_git(&name) {
        return NOTHING_LEFT.to_string();
    }
    name
}

/// The first sentence of `message` without greetings and secrets, at most [`MOST_KEPT`] characters.
pub fn kept_words(message: &str) -> String {
    let message = beginning_of(message);
    let sentence = first_said(&message).map_or("", |(sentence, _)| sentence);
    short_line(sentence)
}

/// The first sentence with a word in it. None past one that was a secret: the next may be its end.
fn first_said(message: &str) -> Option<(&str, Vec<String>)> {
    let told = sentences(message)
        .into_iter()
        .map(|sentence| (sentence, words(sentence)));
    let mut told = told.skip_while(|(sentence, said)| said.is_empty() && !sentence.contains(MASK));
    told.next().filter(|(_, said)| !said.is_empty())
}

/// What is kept of a text, and read of a kept one.
pub(crate) fn short_line(text: &str) -> String {
    in_one_line(text).chars().take(MOST_KEPT).collect()
}

/// Every run of blanks as one, so a name or a sentence is one line.
pub(crate) fn in_one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `name` for the `number`th time: the first is `name` itself.
pub(crate) fn numbered(name: &str, number: usize) -> String {
    match (number, name) {
        (0 | 1, _) => name.to_string(),
        (_, NOTHING_LEFT) => format!("work-{number}"),
        _ => format!("{name}-{number}"),
    }
}

/// The name a person typed, composed as every other name here is and with `-` for a space. `None`
/// where Git takes no such branch: what else it would be is theirs to say.
pub(crate) fn typed(text: &str) -> Option<String> {
    let text = composed_name(text);
    let name = text.split_whitespace().collect::<Vec<_>>().join("-");
    (!refused_by_git(&name)).then_some(name)
}

/// What a person typed to stand before every name Atlas makes, composed as a branch is. `None` where
/// no name behind it would be a branch.
pub(crate) fn prefix(text: &str) -> Option<String> {
    let whole = typed(&format!("{}{NOTHING_LEFT}", text.trim()))?;
    let prefix = whole.strip_suffix(NOTHING_LEFT)?;
    (!prefix.is_empty() && prefix.len() <= LONGEST_PREFIX_BYTES).then(|| prefix.to_string())
}

/// `name`, unless Git takes no branch of it behind `prefix`.
pub(crate) fn behind<'a>(prefix: &str, name: &'a str) -> &'a str {
    if refused_by_git(&format!("{prefix}{name}")) {
        NOTHING_LEFT
    } else {
        name
    }
}

/// The folder of a branch, beside those of the project's other branches.
pub(crate) fn folder_name(branch: &str) -> String {
    branch.replace('/', "-")
}

/// Whether the two cannot both be branches: the same name to a disk that looks past letter case, or
/// one a folder of the other.
pub(crate) fn collide(one: &str, other: &str) -> bool {
    folded_name(one) == folded_name(other) || holds(one, other) || holds(other, one)
}

/// Whether a branch `above` leaves no room for `below`, which would lie in a folder of its name.
pub(crate) fn holds(above: &str, below: &str) -> bool {
    folded_name(below)
        .strip_prefix(&folded_name(above))
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The rules of `git check-ref-format --branch`, and a length every disk holds.
fn refused_by_git(name: &str) -> bool {
    let refused = |character: char| {
        character.is_control() || character == ' ' || "~^:?*[\\".contains(character)
    };
    let part = |part: &str| part.is_empty() || part.starts_with('.') || part.ends_with(".lock");
    name.starts_with('-')
        || name.ends_with('.')
        || name.contains("..")
        || name.contains("@{")
        || name == "@"
        || name == "HEAD"
        || name.len() > LONGEST_TYPED_BYTES
        || (name.len() == 40 && name.bytes().all(|byte| byte.is_ascii_hexdigit()))
        || name.contains(refused)
        || name.split('/').any(part)
}

/// The start of the message without pictures, secrets, greetings and a leading `-`, composed. The `/`
/// of a command stays: a person reads it, and no word of a branch holds one.
fn beginning_of(message: &str) -> String {
    let message = message.trim_start();
    let mut start = message;
    if let Some((end, _)) = message.char_indices().nth(READ_CHARACTERS) {
        start = message.get(..end).unwrap_or(message);
        // The word at the cut may go on.
        start = start.trim_end_matches(|character: char| !character.is_whitespace());
    }
    // Before anything is cut: a cut can take from a token what tells it apart.
    let text = without_secrets(&without_pictures(start));
    let mut rest = text.trim_start();
    while let Some(after) = after_greeting(rest) {
        rest = after;
    }
    rest.trim_start_matches('-').to_string()
}

/// Without the marks of pictures, Claude Code's `[Image #1]` and Atlas's `[Image 1]`, and without the
/// lines that name their files.
fn without_pictures(text: &str) -> String {
    const PICTURE: &str = "[Image ";
    let mut kept = String::new();
    for line in text.split_inclusive('\n') {
        let mut parts = line.split(PICTURE);
        kept.push_str(parts.next().unwrap_or_default());
        for part in parts {
            let number = part.strip_prefix('#').unwrap_or(part);
            let behind = number.trim_start_matches(|letter: char| letter.is_ascii_digit());
            match behind.strip_prefix(']') {
                Some(file) if file.starts_with(": @\"") => kept.push('\n'),
                Some(after) if behind.len() < number.len() => {
                    kept.push(' ');
                    kept.push_str(after);
                }
                _ => kept.extend([PICTURE, part]),
            }
        }
    }
    kept
}

/// What follows a greeting that stands alone at the start.
fn after_greeting(text: &str) -> Option<&str> {
    let ends = |character: char| {
        character.is_whitespace() || matches!(character, '!' | '.' | ',' | '~' | '?')
    };
    let mut greetings = GREETINGS.iter().chain([&POLITE]);
    greetings.find_map(|greeting| {
        let said = text.get(..greeting.len())?;
        let after = text.get(greeting.len()..)?;
        let next = after.chars().next();
        let stands_alone = next.is_none_or(ends)
            && !(*greeting == YES_OR_FOUR && next.is_some_and(char::is_whitespace));
        (said.eq_ignore_ascii_case(greeting) && stands_alone)
            .then(|| after.trim_start_matches(ends))
    })
}

/// A full stop inside a word, as in `README.md`, ends no sentence.
fn sentences(text: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut from = 0;
    let mut characters = text.char_indices().peekable();
    while let Some((at, character)) = characters.next() {
        let after = characters.peek().map(|(_, next)| *next);
        let ends = matches!(character, '\n' | '。' | '！' | '？')
            || (matches!(character, '.' | '!' | '?') && after.is_none_or(char::is_whitespace));
        if ends {
            found.extend(text.get(from..at));
            from = at + character.len_utf8();
        }
    }
    found.extend(text.get(from..));
    found
}

/// The words a branch's name can hold: letters, digits and their marks, `_`, and inside a word `-`
/// and a `.` between two of them.
fn words(text: &str) -> Vec<String> {
    let mut kept = String::with_capacity(text.len());
    let mut characters = text.chars().peekable();
    let mut follows_kept = false;
    while let Some(character) = characters.next() {
        let stays = match character {
            '-' | '_' => true,
            '.' => follows_kept && characters.peek().is_some_and(|next| is_of_a_word(*next)),
            _ if is_mark(character) => follows_kept,
            _ if is_unseen(character) => continue,
            _ => is_of_a_word(character),
        };
        kept.push(if stays { character } else { ' ' });
        follows_kept = stays && !matches!(character, '-' | '.');
    }
    let trimmed = kept
        .split_whitespace()
        .map(|word| word.trim_matches('-'))
        .filter(|word| word.chars().any(is_of_a_word));
    trimmed
        .map(|word| match word.strip_suffix(".lock") {
            Some(before) => format!("{before}-lock"),
            None => word.to_string(),
        })
        .collect()
}

fn category(character: char) -> GeneralCategory {
    CodePointMapData::<GeneralCategory>::new().get(character)
}

fn is_of_a_word(character: char) -> bool {
    let category = category(character);
    GeneralCategoryGroup::Letter.contains(category)
        || GeneralCategoryGroup::Number.contains(category)
}

fn is_mark(character: char) -> bool {
    GeneralCategoryGroup::Mark.contains(category(character))
}

fn is_unseen(character: char) -> bool {
    category(character) == GeneralCategory::Format
}

/// The first noun phrase: up to the first Korean particle, which is dropped, else the first words.
fn first_phrase(sentence: &str) -> String {
    const WORDS_WITHOUT_A_PARTICLE: usize = 4;
    let clause = sentence.split([',', '，', '、']).next().unwrap_or(sentence);
    let mut phrase = Vec::new();
    let mut is_marked = false;
    for word in words(clause) {
        if let Some(stem) = without_particle(&word) {
            phrase.push(stem.to_string());
            is_marked = true;
            break;
        }
        phrase.push(word);
    }
    if !is_marked {
        phrase.truncate(WORDS_WITHOUT_A_PARTICLE);
        drop_short_end(&mut phrase);
    }
    phrase.truncate(MOST_PHRASE_WORDS);
    phrase.join("-")
}

/// The word before its particle, or `None` where what looks like one is a verb's ending.
fn without_particle(word: &str) -> Option<&str> {
    const DOUBLE_SIOT: u32 = 20;
    const RIEUL: u32 = 8;
    let (stem, follows) = PARTICLES
        .iter()
        .find_map(|(particle, follows)| Some((word.strip_suffix(particle)?, *follows)))?;
    let last = stem.chars().last()?;
    if length(stem) < 2 || VERB_ENDS.contains(&last) {
        return None;
    }
    let final_consonant = final_consonant(last);
    let fits = match (follows, final_consonant) {
        (Follows::Any, _) | (_, None) => true,
        (Follows::Consonant, Some(consonant)) => consonant != 0,
        (Follows::Vowel, Some(consonant)) => consonant == 0,
        (Follows::VowelOrRieul, Some(consonant)) => matches!(consonant, 0 | RIEUL),
    };
    (fits && final_consonant != Some(DOUBLE_SIOT)).then_some(stem)
}

/// The final consonant of a Hangul syllable, 0 for none; `None` for any other letter.
fn final_consonant(syllable: char) -> Option<u32> {
    let index = u32::from(syllable).checked_sub(u32::from('가'))?;
    (index <= u32::from('힣') - u32::from('가')).then_some(index % 28)
}

fn words_that_fit(said: &[String]) -> String {
    let mut name: Vec<String> = Vec::new();
    let mut taken = 0;
    for word in said {
        taken += length(word) + usize::from(!name.is_empty());
        if taken > LONGEST {
            break;
        }
        name.push(word.clone());
    }
    drop_short_end(&mut name);
    if name.is_empty() {
        let first = said.first().filter(|word| length(word) <= LONGEST_WORD);
        return first.map_or_else(|| NOTHING_LEFT.to_string(), Clone::clone);
    }
    name.join("-")
}

/// A last word of one syllable, such as a Korean "not", belongs to the word that did not fit.
fn drop_short_end(words: &mut Vec<String>) {
    while words.len() > 1 && words.last().is_some_and(|word| length(word) < 2) {
        words.pop();
    }
}

fn length(text: &str) -> usize {
    text.chars().count()
}

#[cfg(test)]
mod tests;
