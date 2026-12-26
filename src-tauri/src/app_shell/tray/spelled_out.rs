//! Text of an agent or of a file, with every character that would hide in it, turn it around or break its
//! line written as its number. The rule of the page is `src/shared/lib/agent-chat/spelled-out.ts`; this one
//! also names those that Unicode lets a font leave out.

use icu_properties::props::{
    BidiClass, DefaultIgnorableCodePoint, EmojiModifier, ExtendedPictographic, GeneralCategory,
};
use icu_properties::{CodePointMapData, CodePointSetData};

const JOINER: char = '\u{200d}';
const DRAWN_IN_COLOUR: char = '\u{fe0f}';

fn hides(sign: char) -> bool {
    let category = CodePointMapData::<GeneralCategory>::new().get(sign);
    matches!(
        category,
        GeneralCategory::Control
            | GeneralCategory::Format
            | GeneralCategory::LineSeparator
            | GeneralCategory::ParagraphSeparator
    ) || sign == '\u{2800}'
        || CodePointSetData::new::<DefaultIgnorableCodePoint>().contains(sign)
}

/// Line breaks and tabs stay: they are part of how a script reads.
pub(super) fn spelled_out(text: &str) -> String {
    let mut spelled = String::with_capacity(text.len());
    for sign in text.chars() {
        write(
            &mut spelled,
            sign,
            hides(sign) && !matches!(sign, '\n' | '\t'),
        );
    }
    spelled
}

/// For a name or a sentence on one line. An emoji of several parts stays one.
pub(super) fn on_one_line(text: &str) -> String {
    let is_emoji = |sign: &char| CodePointSetData::new::<ExtendedPictographic>().contains(*sign);
    let is_skin = |sign: &char| CodePointSetData::new::<EmojiModifier>().contains(*sign);
    let signs: Vec<char> = text.replace("\r\n", "\n").chars().collect();
    let mut spelled = String::with_capacity(text.len());
    for (at, sign) in signs.iter().enumerate() {
        let before = |back: usize| at.checked_sub(back).and_then(|at| signs.get(at));
        let is_after_emoji = before(1).is_some_and(is_emoji)
            || (before(1).is_some_and(|one| is_skin(one) || *one == DRAWN_IN_COLOUR)
                && before(2).is_some_and(is_emoji));
        let is_of_emoji = match *sign {
            JOINER => is_after_emoji && signs.get(at + 1).is_some_and(is_emoji),
            DRAWN_IN_COLOUR => before(1).is_some_and(is_emoji),
            _ => false,
        };
        if matches!(sign, '\n' | '\r' | '\t' | '\u{2028}' | '\u{2029}') {
            spelled.push(' ');
        } else {
            write(&mut spelled, *sign, hides(*sign) && !is_of_emoji);
        }
    }
    spelled
}

/// The words around such a letter are drawn in another order than they run.
pub(super) fn has_right_to_left(text: &str) -> bool {
    let class = CodePointMapData::<BidiClass>::new();
    let turns = [
        BidiClass::RightToLeft,
        BidiClass::ArabicLetter,
        BidiClass::ArabicNumber,
    ];
    text.chars().any(|sign| turns.contains(&class.get(sign)))
}

fn write(spelled: &mut String, sign: char, is_spelled: bool) {
    if is_spelled {
        spelled.extend(sign.escape_unicode());
    } else {
        spelled.push(sign);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The page's own list: controls, format characters, and letters that draw as nothing.
    #[test]
    fn whatever_hides_or_turns_the_text_is_written_as_its_number() {
        let hidden = [
            '\0',
            '\r',
            '\u{1b}',
            '\u{7f}',
            '\u{85}',
            '\u{ad}',
            '\u{34f}',
            '\u{61c}',
            '\u{115f}',
            '\u{1160}',
            '\u{180e}',
            '\u{200b}',
            '\u{200d}',
            '\u{200e}',
            '\u{200f}',
            '\u{2028}',
            '\u{2029}',
            '\u{202a}',
            '\u{202e}',
            '\u{2060}',
            '\u{2066}',
            '\u{2069}',
            '\u{2800}',
            '\u{3164}',
            '\u{fe0f}',
            '\u{feff}',
            '\u{ffa0}',
            '\u{fff9}',
            '\u{e0041}',
            '\u{e0100}',
        ];
        for sign in hidden {
            let written = format!("a\\u{{{:x}}}b", u32::from(sign));
            assert_eq!(spelled_out(&format!("a{sign}b")), written);
        }
        let plain = "echo '한글 日本語 é 👩'\n\tdone  # $x \\ \"";
        assert_eq!(spelled_out(plain), plain);
        assert_eq!(spelled_out("👨\u{200d}👩"), "👨\\u{200d}👩");
    }

    #[test]
    fn a_sentence_is_one_line_and_keeps_an_emoji_of_several_parts() {
        let family = "👨🏽\u{200d}👩\u{200d}👧 ❤\u{fe0f}";
        assert_eq!(on_one_line(family), family);
        assert_eq!(
            on_one_line("one\r\ntwo\tthree\u{2028}four"),
            "one two three four"
        );
        assert_eq!(
            on_one_line("rm\u{200d}x 👨\u{200d} a\u{202e}b\u{fe0f}"),
            "rm\\u{200d}x 👨\\u{200d} a\\u{202e}b\\u{fe0f}"
        );
    }

    #[test]
    fn a_letter_of_a_script_from_the_right_is_seen() {
        for text in ["echo שלום", "عربي", "٣", "\u{10d00}"] {
            assert!(has_right_to_left(text), "{text}");
        }
        assert!(!has_right_to_left("echo 한글 日本 3 \u{202e}"));
    }
}
