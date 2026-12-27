//! Words broken into lines. Korean and English break at a space alone, Japanese and Chinese between any two
//! letters that may stand apart.

/// A line never begins with one of these, nor ends with one of the others.
const NOT_FIRST: &str = "、。，．・：；！？）」』”’ー…,.:;!?)";
const NOT_LAST: &str = "（「『“‘(";

/// In time linear in the words, but for `width`, which is asked once for each place where a line may end.
pub(super) fn lines(words: &str, room: f64, width: &dyn Fn(&str) -> f64) -> Vec<String> {
    let mut lines = Vec::new();
    for paragraph in words.split('\n') {
        let mut line = String::new();
        for piece in pieces(paragraph) {
            let longer = format!("{line}{piece}");
            if !line.is_empty() && width(longer.trim_end()) > room {
                lines.push(line.trim_end().to_owned());
                piece.clone_into(&mut line);
            } else {
                line = longer;
            }
        }
        lines.push(line.trim_end().to_owned());
    }
    lines
}

/// What stays together, each with the space after it.
fn pieces(words: &str) -> Vec<&str> {
    let mut pieces = Vec::new();
    let mut from = 0;
    let next = words.char_indices().skip(1);
    for ((_, before), (at, after)) in words.char_indices().zip(next) {
        if may_break(before, after) {
            pieces.extend(words.get(from..at));
            from = at;
        }
    }
    pieces.extend(words.get(from..));
    pieces
}

fn may_break(before: char, after: char) -> bool {
    if before == ' ' {
        return after != ' ';
    }
    after != ' '
        && !NOT_FIRST.contains(after)
        && !NOT_LAST.contains(before)
        && (is_unspaced(before) || is_unspaced(after))
}

/// Of a script that writes no spaces, its punctuation with it.
const fn is_unspaced(letter: char) -> bool {
    matches!(letter, '\u{3000}'..='\u{30FF}' | '\u{3400}'..='\u{9FFF}' | '\u{FF00}'..='\u{FF60}')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(words: &str, letters: usize) -> Vec<String> {
        let room = f64::from(u32::try_from(letters).expect("few letters"));
        lines(words, room, &|line| line.chars().map(|_| 1.0).sum())
    }

    #[test]
    fn a_word_of_korean_stays_whole() {
        assert_eq!(
            of("허용까지 눌러야 끝나요", 10),
            ["허용까지 눌러야", "끝나요"]
        );
    }

    #[test]
    fn japanese_breaks_between_letters_and_never_before_its_marks() {
        assert_eq!(
            of("許可を押す。次へ「OK」", 5),
            ["許可を押", "す。次へ", "「OK」"]
        );
        assert_eq!(of("一覧でAtlasをオン", 5), ["一覧で", "Atlas", "をオン"]);
    }

    #[test]
    fn a_line_break_of_the_words_is_kept_and_a_word_too_long_stands_alone() {
        assert_eq!(of("one\ntwo", 9), ["one", "two"]);
        assert_eq!(of("a wordtoolong b", 4), ["a", "wordtoolong", "b"]);
    }
}
