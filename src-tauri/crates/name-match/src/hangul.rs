//! Two Hangul keyboard states and no general fuzziness, which would let one consonant reach half
//! the vault: a query of initial consonants, spaces ignored on both sides; and a last syllable the
//! IME has not finished, whose keys are a jamo prefix of the syllable plus the next one's initial
//! (a two-set keyboard shows that initial as a final). Ranges index the haystack's NFC form in
//! UTF-16 code units, as the WebView slices the string it highlights.
//!
//! Jamo are compatibility jamo (U+3131 to U+3163), the code points an IME emits mid-syllable.

use crate::text::{index_of, js_trim, nfc, utf16};

const SYLLABLE_FIRST: u16 = 0xac00;
const SYLLABLE_LAST: u16 = 0xd7a3;
const JUNG_COUNT: u16 = 21;
const JONG_COUNT: u16 = 28;
const SPACE: u16 = 0x20;

/// Initial consonants, in syllable-block order.
const CHO: [u16; 19] = [
    0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145, 0x3146, 0x3147,
    0x3148, 0x3149, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e,
];

/// The first medial vowel; the 21 vowels are consecutive from it in syllable-block order.
const JUNG_FIRST: u16 = 0x314f;

/// Finals in syllable-block order; index 0 is "no final".
const JONG: [u16; 28] = [
    0, 0x3131, 0x3132, 0x3133, 0x3134, 0x3135, 0x3136, 0x3137, 0x3139, 0x313a, 0x313b, 0x313c,
    0x313d, 0x313e, 0x313f, 0x3140, 0x3141, 0x3142, 0x3144, 0x3145, 0x3146, 0x3147, 0x3148, 0x314a,
    0x314b, 0x314c, 0x314d, 0x314e,
];

/// Clusters written as one code point but typed as two keys; splitting them lets the IME's state
/// one keystroke earlier count as a prefix of the finished syllable.
fn cluster_parts(jamo: u16) -> Option<[u16; 2]> {
    Some(match jamo {
        0x3133 => [0x3131, 0x3145],
        0x3135 => [0x3134, 0x3148],
        0x3136 => [0x3134, 0x314e],
        0x313a => [0x3139, 0x3131],
        0x313b => [0x3139, 0x3141],
        0x313c => [0x3139, 0x3142],
        0x313d => [0x3139, 0x3145],
        0x313e => [0x3139, 0x314c],
        0x313f => [0x3139, 0x314d],
        0x3140 => [0x3139, 0x314e],
        0x3144 => [0x3142, 0x3145],
        0x3158 => [0x3157, 0x314f],
        0x3159 => [0x3157, 0x3150],
        0x315a => [0x3157, 0x3163],
        0x315d => [0x315c, 0x3153],
        0x315e => [0x315c, 0x3154],
        0x315f => [0x315c, 0x3163],
        0x3162 => [0x3161, 0x3163],
        _ => return None,
    })
}

fn is_syllable(unit: u32) -> bool {
    (u32::from(SYLLABLE_FIRST)..=u32::from(SYLLABLE_LAST)).contains(&unit)
}

fn is_syllable_unit(unit: u16) -> bool {
    (SYLLABLE_FIRST..=SYLLABLE_LAST).contains(&unit)
}

/// The initial consonant of a syllable code unit.
fn cho_of(unit: u16) -> u16 {
    let index = usize::from((unit - SYLLABLE_FIRST) / (JONG_COUNT * JUNG_COUNT));
    CHO.get(index).copied().unwrap_or(unit)
}

/// The keys of one character: at most five for a syllable (initial, a split vowel, a split
/// final), and one more when the next syllable's initial is appended.
#[derive(Clone, Copy)]
struct Keys {
    units: [u16; 6],
    len: usize,
}

impl Keys {
    fn push(&mut self, unit: u16) {
        if let Some(slot) = self.units.get_mut(self.len) {
            *slot = unit;
            self.len += 1;
        }
    }

    fn push_split(&mut self, jamo: u16) {
        match cluster_parts(jamo) {
            Some([first, second]) => {
                self.push(first);
                self.push(second);
            }
            None => self.push(jamo),
        }
    }

    fn as_slice(&self) -> &[u16] {
        self.units.get(..self.len).unwrap_or(&[])
    }
}

/// One code unit as the keys that type it: a syllable becomes initial, medial and final with
/// clusters split; anything else stays itself, so the comparison degrades to plain equality.
#[expect(
    clippy::similar_names,
    reason = "jung and jong are what Hangul calls the medial and the final"
)]
fn keys_of(unit: u16) -> Keys {
    let mut keys = Keys {
        units: [0; 6],
        len: 0,
    };
    if !is_syllable_unit(unit) {
        keys.push(unit);
        return keys;
    }
    let index = unit - SYLLABLE_FIRST;
    let jong = usize::from(index % JONG_COUNT);
    let jung = (index / JONG_COUNT) % JUNG_COUNT;
    keys.push(cho_of(unit));
    keys.push_split(JUNG_FIRST + jung);
    if jong > 0
        && let Some(&final_jamo) = JONG.get(jong)
    {
        keys.push_split(final_jamo);
    }
    keys
}

/// The first key of `keys_of(unit)`, without building the rest.
fn first_key(unit: u16) -> u16 {
    if is_syllable_unit(unit) {
        cho_of(unit)
    } else {
        unit
    }
}

/// Every Hangul syllable reduced to its initial consonant, every other character left alone. The
/// length in code units is preserved, so an index into the result is an index into the input.
pub fn to_chosung(value: &str) -> String {
    value
        .chars()
        .map(|character| match u16::try_from(character) {
            Ok(unit) if is_syllable_unit(unit) => {
                char::from_u32(u32::from(cho_of(unit))).unwrap_or(character)
            }
            _ => character,
        })
        .collect()
}

/// Nobody types the space between words reduced to initials, so neither side keeps it.
pub fn chosung_key(value: &str) -> String {
    to_chosung(value).replace(' ', "")
}

/// Whether `value` is initial consonants only, spaces aside, and at least one.
pub fn is_chosung_query(value: &str) -> bool {
    let mut saw_consonant = false;
    for character in value.chars() {
        if character == ' ' {
            continue;
        }
        let code = u32::from(character);
        if !CHO.iter().any(|&cho| u32::from(cho) == code) {
            return false;
        }
        saw_consonant = true;
    }
    saw_consonant
}

/// Whether `value` holds a syllable or a compatibility jamo, the block an IME emits mid-syllable.
pub fn contains_hangul(value: &str) -> bool {
    value.chars().any(|character| {
        let code = u32::from(character);
        is_syllable(code) || (0x3131..=0x3163).contains(&code)
    })
}

/// A match, in UTF-16 code units of the haystack's NFC form, end exclusive.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HangulMatchRange {
    pub start: usize,
    pub end: usize,
}

/// How many characters the keys that type `prefix` cover from `target` on: 1, or 2 when they also
/// take `next`'s initial, which a two-set keyboard shows as a final; 0 if none.
fn prefix_reach(target: u16, next: Option<u16>, prefix: u16) -> usize {
    if first_key(target) != first_key(prefix) {
        return 0;
    }
    let mut target_keys = keys_of(target);
    let own_keys = target_keys.len;
    if let Some(next) = next.filter(|&unit| is_syllable_unit(unit)) {
        target_keys.push(cho_of(next));
    }
    let prefix_keys = keys_of(prefix);
    let prefix_keys = prefix_keys.as_slice();
    let target_keys = target_keys.as_slice();
    if prefix_keys.len() > target_keys.len() || !target_keys.starts_with(prefix_keys) {
        return 0;
    }
    if prefix_keys.len() > own_keys { 2 } else { 1 }
}

fn is_surrogate(unit: u16) -> bool {
    (0xd800..=0xdfff).contains(&unit)
}

/// Hangul syllables and compatibility jamo have no case, and no character lowers into them.
fn is_caseless_hangul(unit: u16) -> bool {
    is_syllable_unit(unit) || (0x3131..=0x3163).contains(&unit)
}

/// `a === b || a.toLowerCase() === b.toLowerCase()` for two code units; a lone surrogate lowers
/// to itself.
fn same_character(a: u16, b: u16) -> bool {
    if a == b {
        return true;
    }
    if a < 0x80 && b < 0x80 {
        return u8::try_from(a)
            .ok()
            .zip(u8::try_from(b).ok())
            .is_some_and(|(a, b)| a.eq_ignore_ascii_case(&b));
    }
    if is_surrogate(a) || is_surrogate(b) || is_caseless_hangul(a) || is_caseless_hangul(b) {
        return false;
    }
    match (char::from_u32(a.into()), char::from_u32(b.into())) {
        (Some(a), Some(b)) => a.to_lowercase().eq(b.to_lowercase()),
        _ => false,
    }
}

/// A literal match whose last character may be a syllable in progress, over code units: an astral
/// character compares as two lone surrogates. O(|text| * |needle|).
pub(crate) fn find_typed_syllables(text: &[u16], needle: &[u16]) -> Option<HangulMatchRange> {
    let last_index = needle.len().checked_sub(1)?;
    let limit = text.len().checked_sub(needle.len())?;
    for start in 0..=limit {
        let mut reach = 1;
        for (offset, &wanted) in needle.iter().enumerate() {
            let target = text.get(start + offset).copied().unwrap_or(0);
            reach = if offset == last_index {
                prefix_reach(target, text.get(start + offset + 1).copied(), wanted)
            } else {
                usize::from(same_character(target, wanted))
            };
            if reach == 0 {
                break;
            }
        }
        if reach > 0 {
            return Some(HangulMatchRange {
                start,
                end: start + last_index + reach,
            });
        }
    }
    None
}

/// What a word must say to count beside a space: two letters, or one character of a script that
/// writes a syllable or a word in it.
const WORD_WEIGHT: usize = 2;

fn weight_of(character: char) -> usize {
    let is_letter_of_a_word = character.is_ascii() || character.is_lowercase();
    if is_letter_of_a_word { 1 } else { WORD_WEIGHT }
}

/// Where `name` says `query` with the spaces elsewhere; the last syllable may be in progress. The
/// words a space parts on either side must say something of their own, so `to` is not found in
/// `project overview`, nor `projects` in `project source`. Both are normalised for matching. The
/// WebView marks the same stretch (`findAcrossSpaces`, held to it by
/// `tests/fixtures/spacing-cases.json`). O(|name| * |query|).
pub(crate) fn find_across_spaces(name: &str, query: &str) -> Option<usize> {
    let first = query.chars().next()?;
    // A lone character may be a syllable in progress, which its name does not start with.
    let is_lone = query.len() == first.len_utf8();
    let mut word_starts = std::iter::once(0)
        .chain(name.match_indices(' ').map(|(space, _)| space + 1))
        .filter(|&start| {
            is_lone
                || name
                    .get(start..)
                    .is_some_and(|rest| rest.starts_with(first))
        });
    let Some((first_word, _)) = query.split_once(' ') else {
        return word_starts
            .find(|&start| crossed_from(name, start, query).is_some_and(|spaces| spaces > 0));
    };
    let weight: usize = first_word.chars().map(weight_of).sum();
    if weight < WORD_WEIGHT {
        return None;
    }
    let found = word_starts.find(|&start| crossed_from(name, start, query).is_some());
    if found.is_some() || weight == WORD_WEIGHT {
        return found;
    }
    name.match_indices(first)
        .map(|(start, _)| start)
        .find(|&start| crossed_from(name, start, query) == Some(0))
}

/// How many spaces lie inside the stretch of `name` that says `query` from `start` on; `None`
/// when it does not, or when what follows the last space of either side is less than a word's
/// weight and not a whole word of `name`.
fn crossed_from(name: &str, start: usize, query: &str) -> Option<usize> {
    let mut rest = name.get(start..)?.chars().peekable();
    let mut wanted = query.chars().peekable();
    let mut spaces = 0;
    let mut weight = 0;
    while let Some(next_wanted) = wanted.next() {
        if next_wanted == ' ' {
            weight = 0;
            continue;
        }
        while rest.next_if_eq(&' ').is_some() {
            spaces += 1;
            weight = 0;
        }
        let target = rest.next()?;
        weight += weight_of(next_wanted);
        if target == next_wanted {
            continue;
        }
        if wanted.peek().is_some() {
            return None;
        }
        let ahead = rest.clone().take_while(|&next| next == ' ').count();
        let next = rest.clone().nth(ahead);
        match typed_reach(target, next, next_wanted) {
            0 => return None,
            1 => {}
            _ => spaces += ahead,
        }
    }
    let ends_word = rest.peek().is_none_or(|&next| next == ' ');
    (weight >= WORD_WEIGHT || ends_word).then_some(spaces)
}

/// [`prefix_reach`] over characters, 0 for one outside the basic plane.
fn typed_reach(target: char, next: Option<char>, wanted: char) -> usize {
    let unit = |character: char| u16::try_from(u32::from(character)).ok();
    match (unit(target), unit(wanted)) {
        (Some(target), Some(wanted)) => prefix_reach(target, next.and_then(unit), wanted),
        _ => 0,
    }
}

/// Initial consonants against the text's initials, spaces dropped from both sides and mapped back,
/// so the highlight spans the space again.
fn find_initials(text: &[u16], needle: &[u16]) -> Option<HangulMatchRange> {
    let mut packed = Vec::with_capacity(text.len());
    let mut origin = Vec::with_capacity(text.len());
    for (index, &unit) in text.iter().enumerate() {
        let initial = if is_syllable_unit(unit) {
            cho_of(unit)
        } else {
            unit
        };
        if initial == SPACE {
            continue;
        }
        packed.push(initial);
        origin.push(index);
    }
    let packed_needle: Vec<u16> = needle
        .iter()
        .copied()
        .filter(|&unit| unit != SPACE)
        .collect();
    if packed_needle.is_empty() {
        return None;
    }
    let hit = index_of(&packed, &packed_needle)?;
    let start = *origin.get(hit)?;
    let last = *origin.get(hit + packed_needle.len() - 1)?;
    Some(HangulMatchRange {
        start,
        end: last + 1,
    })
}

/// Where a Hangul `query` is found in `haystack`, by initials or with its last syllable in
/// progress; `None` for a query without Hangul. O(|haystack| * |query|).
pub fn find_hangul_match(haystack: &str, query: &str) -> Option<HangulMatchRange> {
    let text = nfc(haystack);
    let needle_text = nfc(query);
    let needle = js_trim(&needle_text);
    if needle.is_empty() || text.is_empty() || !contains_hangul(needle) {
        return None;
    }
    if is_chosung_query(needle) {
        return find_initials(&utf16(&text), &utf16(needle));
    }
    find_typed_syllables(&utf16(&text), &utf16(needle))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HAN: &str = "\u{d55c}";
    const HANGUK: &str = "\u{d55c}\u{ad6d}";

    #[test]
    fn a_syllable_in_progress_matches_its_finished_form() {
        // "ha" before its final is typed.
        assert_eq!(
            find_hangul_match(HANGUK, "\u{d558}"),
            Some(HangulMatchRange { start: 0, end: 1 })
        );
        // "han" followed by the next syllable's initial shown as a final.
        assert_eq!(
            find_hangul_match(HANGUK, "\u{d55c}\u{ad6c}"),
            Some(HangulMatchRange { start: 0, end: 2 })
        );
        assert_eq!(find_hangul_match(HANGUK, "x"), None);
    }

    #[test]
    fn a_final_borrowed_from_the_next_initial_reaches_two_characters() {
        // "hana" typed as far as "han": the n is the next syllable's initial.
        assert_eq!(
            find_hangul_match("\u{d558}\u{b098}", HAN),
            Some(HangulMatchRange { start: 0, end: 2 })
        );
    }

    #[test]
    fn a_name_is_found_whichever_side_leaves_a_space_out() {
        #[derive(serde::Deserialize)]
        struct SpacingCase {
            name: String,
            query: String,
            /// `[start, end)` in UTF-16 code units; the names hold none of two units before it.
            found: Option<(usize, usize)>,
        }
        let cases: Vec<SpacingCase> =
            serde_json::from_str(include_str!("../tests/fixtures/spacing-cases.json"))
                .expect("the spacing cases parse");
        assert!(cases.len() > 20);
        for case in cases {
            let name = crate::text::normalize_for_match(&case.name);
            let query = crate::text::normalize_for_match(&case.query);
            let start = find_across_spaces(&name, &query)
                .map(|start| name.get(..start).unwrap_or("").chars().count());
            assert_eq!(
                start,
                case.found.map(|(start, _)| start),
                "{query} in {name}"
            );
        }
    }

    #[test]
    fn initials_skip_spaces_on_both_sides() {
        // Initials of "hanguk eo" typed without the space.
        assert_eq!(
            find_hangul_match("\u{d55c}\u{ad6d} \u{c5b4}", "\u{314e}\u{3131}\u{3147}"),
            Some(HangulMatchRange { start: 0, end: 4 })
        );
        assert!(is_chosung_query("\u{314e} \u{3131}"));
        assert!(!is_chosung_query(" "));
        assert!(!is_chosung_query("\u{314f}"));
        assert_eq!(chosung_key(HANGUK), "\u{314e}\u{3131}");
    }
}
