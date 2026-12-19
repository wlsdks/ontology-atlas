//! The named settings a session can skip asking by, as `parse.rs` reads them from one Claude Code
//! settings file. A documented value becomes this module's own word; any other text is cut to
//! `UNKNOWN_MAX_CHARS` with control and bidirectional characters removed, and is the only file text
//! the rows can carry.

use serde::{Deserialize, Deserializer, Serialize};

/// The longest unknown value a row repeats, in characters.
pub(crate) const UNKNOWN_MAX_CHARS: usize = 64;

/// Bidirectional controls, which can make a value read differently from its bytes.
fn is_bidi_control(c: char) -> bool {
    matches!(
        c,
        '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'
    )
}

/// At most `UNKNOWN_MAX_CHARS` characters of `text`, without control or bidirectional ones.
pub(crate) fn capped(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !is_bidi_control(*c))
        .take(UNKNOWN_MAX_CHARS)
        .collect()
}

/// A string setting: a word the host documents, or other text, capped.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Named<T> {
    Known(T),
    Unknown(String),
}

pub(crate) trait Word: Sized + Copy + 'static {
    const WORDS: &'static [(&'static str, Self)];

    fn literal(self) -> &'static str
    where
        Self: PartialEq,
    {
        Self::WORDS
            .iter()
            .find(|(_, word)| *word == self)
            .map_or("", |(literal, _)| literal)
    }
}

impl<'de, T: Word> Deserialize<'de> for Named<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        Ok(T::WORDS
            .iter()
            .find(|(literal, _)| *literal == text)
            .map_or_else(
                || Named::Unknown(capped(&text)),
                |(_, word)| Named::Known(*word),
            ))
    }
}

/// `permissions.defaultMode`. `default` and `manual` are one mode under two names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ModeWord {
    Default,
    Manual,
    AcceptEdits,
    Plan,
    Auto,
    DontAsk,
    BypassPermissions,
}

impl Word for ModeWord {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("default", Self::Default),
        ("manual", Self::Manual),
        ("acceptEdits", Self::AcceptEdits),
        ("plan", Self::Plan),
        ("auto", Self::Auto),
        ("dontAsk", Self::DontAsk),
        ("bypassPermissions", Self::BypassPermissions),
    ];
}

/// The mode a session starts in, as the rows name it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Mode {
    Manual,
    AcceptEdits,
    Plan,
    Auto,
    DontAsk,
    BypassPermissions,
}

impl From<ModeWord> for Mode {
    fn from(word: ModeWord) -> Self {
        match word {
            ModeWord::Default | ModeWord::Manual => Self::Manual,
            ModeWord::AcceptEdits => Self::AcceptEdits,
            ModeWord::Plan => Self::Plan,
            ModeWord::Auto => Self::Auto,
            ModeWord::DontAsk => Self::DontAsk,
            ModeWord::BypassPermissions => Self::BypassPermissions,
        }
    }
}

/// `disableAutoMode`, top level or under `permissions`; its one documented value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DisableWord {
    Disable,
}

impl Word for DisableWord {
    const WORDS: &'static [(&'static str, Self)] = &[("disable", Self::Disable)];
}

/// `crossSessionInbound`, from the most open to the strictest.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Inbound {
    Accept,
    Hold,
    Refuse,
}

impl Word for Inbound {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("accept", Self::Accept),
        ("hold", Self::Hold),
        ("refuse", Self::Refuse),
    ];
}

/// One file's named settings; `None` where the file does not set the key, or sets it to a value of
/// another type.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct SkipFields {
    pub default_mode: Option<Named<ModeWord>>,
    /// Either spelling; the top-level one when both are set.
    pub disable_auto_mode: Option<Named<DisableWord>>,
    pub skip_bypass_prompt: Option<bool>,
    pub sandbox_enabled: Option<bool>,
    pub auto_allow_sandboxed: Option<bool>,
    pub project_mcp: Option<bool>,
    pub inbound: Option<Named<Inbound>>,
}

impl SkipFields {
    pub(crate) fn disables_auto(&self) -> bool {
        self.disable_auto_mode == Some(Named::Known(DisableWord::Disable))
    }
}
