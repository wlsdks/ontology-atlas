//! The person's latest request and the agent's closing words after it, of the one session the page has
//! open. They are held in memory for 10 s after the page's last ask and go to nobody but that page: `Debug` says how
//! long a text is and never what it says.

#![cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "only macOS reads a session's file")
)]

use atlas_contract::wire;
use unicode_segmentation::UnicodeSegmentation;

use agents_at_work::plain_text::CODE_POINTS_PER_CHAR;

/// The most of a request the page gets, counted as a person sees it.
pub(crate) const REQUEST_MAX_CHARS: usize = 600;
/// The most of an answer.
pub(crate) const ANSWER_MAX_CHARS: usize = 2000;
/// The most bytes of one text looked at: what is shown is far less, and the rest only costs.
const LOOKED_AT_BYTES: usize = 64 * 1024;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LastWords {
    /// Another read runs, a switch is off, or the session's own file is not found yet: the page keeps
    /// what it has.
    NotRead,
    Read {
        /// Absent where no message is marked as a person's own.
        request: Option<Said>,
        /// Absent until the agent answered the request.
        answer: Option<Said>,
    },
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Said {
    /// Its lines, without what may be a secret and without letters no person sees.
    pub(crate) text: String,
    /// More was said than `text` holds.
    pub(crate) is_cut: bool,
}

impl std::fmt::Debug for Said {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Said({} bytes)", self.text.len())
    }
}

impl Said {
    /// `None` where nothing a person can read is left. The mask goes over the text before the cut, so no
    /// cut hides what makes a word a secret.
    pub(crate) fn of(raw: &str, max_chars: usize) -> Option<Self> {
        let mut looked_at = raw.get(..raw.floor_char_boundary(LOOKED_AT_BYTES))?;
        if looked_at.len() < raw.len() {
            // Its last letters may be half of a secret the mask knows only whole.
            looked_at = looked_at.trim_end_matches(|letter: char| letter.is_ascii_graphic());
        }
        let masked = masked_words::masked(looked_at);
        let whole = masked.trim();
        if whole.is_empty() {
            return None;
        }
        let shown: String = whole
            .chars()
            .take(max_chars * CODE_POINTS_PER_CHAR)
            .collect();
        let shown: String = shown.graphemes(true).take(max_chars).collect();
        let is_cut = shown.len() < whole.len() || looked_at.len() < raw.len();
        Some(Self {
            text: shown.trim_end().to_string(),
            is_cut,
        })
    }
}
