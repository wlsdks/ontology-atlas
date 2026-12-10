//! Text from the person's own Claude Code (a session's name, a model, a subagent's type, what a
//! tool works on) reduced to one short line of plain text. Such text can be written from the
//! person's own conversation, so it lives only in memory and goes only to the page: its `Debug`
//! form says how long it is and never what it says, so no log line, error or panic message built
//! from a value that holds it can carry the text.

use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;

/// The most characters a name keeps, counted as a person sees them (grapheme clusters), as the
/// page counts them; the page draws one line.
pub(crate) const NAME_MAX_CHARS: usize = 60;
/// The most code points a line keeps per character it may show, so one character built of
/// thousands of combining marks cannot make a long string of one short line.
const CODE_POINTS_PER_CHAR: usize = 4;
/// The most code points a name keeps.
#[cfg(test)]
pub(crate) const NAME_MAX_CODE_POINTS: usize = NAME_MAX_CHARS * CODE_POINTS_PER_CHAR;
/// A model's name longer than this is not a model's name, so none is shown.
pub(crate) const MODEL_MAX_CHARS: usize = 40;

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub(crate) struct PlainText(String);

/// A session's name: one line of plain text of at most `NAME_MAX_CHARS`.
pub(crate) type SessionName = PlainText;

impl std::fmt::Debug for PlainText {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            formatter,
            "PlainText({} characters)",
            self.0.graphemes(true).count()
        )
    }
}

impl PlainText {
    /// A session's name: `line(raw, NAME_MAX_CHARS)`.
    pub(crate) fn name(raw: &str) -> Option<Self> {
        Self::line(raw, NAME_MAX_CHARS)
    }

    /// The first line of `raw`, without control or direction-override characters, trimmed and cut
    /// after `max_chars × 4` code points and then `max_chars` grapheme clusters, so never inside a
    /// character, an emoji sequence or a Hangul syllable written as separate letters. `None` when
    /// no visible character is left. O(length of the first line).
    pub(crate) fn line(raw: &str, max_chars: usize) -> Option<Self> {
        let first_line = raw.split(is_line_break).next().unwrap_or_default();
        let kept: String = first_line
            .chars()
            .filter(|c| !is_removed(*c))
            .skip_while(|c| c.is_whitespace())
            .take(max_chars * CODE_POINTS_PER_CHAR)
            .collect();
        let cut: String = kept.graphemes(true).take(max_chars).collect();
        Self::visible(cut.trim_end())
    }

    /// A model's name without control or direction-override characters; `None` when nothing is
    /// left or more than `MODEL_MAX_CHARS` would be, since a cut name would name another model.
    pub(crate) fn model(raw: &str) -> Option<Self> {
        let kept: String = raw.chars().filter(|c| !is_removed(*c)).collect();
        let kept = kept.trim();
        if kept.chars().count() > MODEL_MAX_CHARS * CODE_POINTS_PER_CHAR
            || kept.graphemes(true).count() > MODEL_MAX_CHARS
        {
            return None;
        }
        Self::visible(kept)
    }

    fn visible(text: &str) -> Option<Self> {
        text.chars()
            .any(|c| !is_invisible(c))
            .then(|| Self(text.to_string()))
    }

    /// How many characters a person sees.
    pub(crate) fn chars(&self) -> usize {
        self.0.graphemes(true).count()
    }

    #[cfg(test)]
    pub(crate) fn text(&self) -> &str {
        &self.0
    }
}

fn is_line_break(c: char) -> bool {
    matches!(
        c,
        '\n' | '\r' | '\u{0B}' | '\u{0C}' | '\u{85}' | '\u{2028}' | '\u{2029}'
    )
}

/// Control characters, and the marks that reorder or embed right-to-left text, which could make a
/// line look like other words on the screen.
fn is_removed(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
        )
}

/// Characters that draw nothing: a line of only these would be an empty line.
fn is_invisible(c: char) -> bool {
    c.is_whitespace() || matches!(c, '\u{200B}'..='\u{200D}' | '\u{2060}' | '\u{FEFF}')
}
