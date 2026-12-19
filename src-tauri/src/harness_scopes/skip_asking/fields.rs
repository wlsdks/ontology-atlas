//! The named settings a session can skip asking by, as `parse.rs` reads them from one Claude Code
//! settings file. A documented value becomes this module's own word; other text is cut to
//! `UNKNOWN_MAX_CHARS` with control, bidirectional and other invisible characters removed, and a
//! value of another JSON type keeps only that type's name. Nothing else of the file is kept.

use serde::de::{Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Serialize};
use std::fmt;

/// The longest unknown value a row repeats, in characters.
pub(crate) const UNKNOWN_MAX_CHARS: usize = 64;

/// Bidirectional controls and other invisible format characters, which can make text read
/// differently from its bytes or hide part of it.
fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{034F}'
            | '\u{0600}'..='\u{0605}'
            | '\u{061C}'
            | '\u{06DD}'
            | '\u{070F}'
            | '\u{115F}'
            | '\u{1160}'
            | '\u{17B4}'
            | '\u{17B5}'
            | '\u{180B}'..='\u{180F}'
            | '\u{200B}'..='\u{200F}'
            | '\u{2028}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}'
            | '\u{3164}'
            | '\u{FE00}'..='\u{FE0F}'
            | '\u{FEFF}'
            | '\u{FFA0}'
            | '\u{FFF9}'..='\u{FFFB}'
            | '\u{110BD}'
            | '\u{1D173}'..='\u{1D17A}'
            | '\u{E0000}'..='\u{E0FFF}'
    )
}

/// `text` without control, bidirectional or invisible format characters: what a row may show of
/// a name or value read from disk.
pub(crate) fn shown(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !is_invisible(*c))
        .collect()
}

/// At most `UNKNOWN_MAX_CHARS` characters of `text`, as `shown` leaves it.
pub(crate) fn capped(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !is_invisible(*c))
        .take(UNKNOWN_MAX_CHARS)
        .collect()
}

/// A JSON type, named when a setting holds a value of a type it does not take.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum JsonType {
    String,
    Boolean,
    Number,
    Object,
    Array,
    Null,
}

/// A setting's value: one the host documents, other text (capped), or another JSON type, of which
/// only the type's name is kept.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Named<T> {
    Known(T),
    Unknown(String),
    WrongType(JsonType),
}

impl<T> Named<T> {
    pub(crate) fn known(&self) -> Option<&T> {
        match self {
            Self::Known(value) => Some(value),
            Self::Unknown(_) | Self::WrongType(_) => None,
        }
    }
}

/// A setting's documented type: the words of a string setting, or a boolean.
pub(crate) trait Setting: Sized + Copy + 'static {
    /// The value for a JSON string; `None` when a string is the wrong type here.
    fn from_text(_text: &str) -> Option<Named<Self>> {
        None
    }

    fn from_bool(_value: bool) -> Option<Self> {
        None
    }
}

impl Setting for bool {
    fn from_bool(value: bool) -> Option<Self> {
        Some(value)
    }
}

pub(crate) trait Word: Sized + Copy + PartialEq + 'static {
    const WORDS: &'static [(&'static str, Self)];

    fn literal(self) -> &'static str {
        Self::WORDS
            .iter()
            .find(|(_, word)| *word == self)
            .map_or("", |(literal, _)| literal)
    }

    fn named(text: &str) -> Named<Self> {
        Self::WORDS
            .iter()
            .find(|(literal, _)| *literal == text)
            .map_or_else(
                || Named::Unknown(capped(text)),
                |(_, word)| Named::Known(*word),
            )
    }
}

/// Reads any JSON value; never fails on a value, so a wrong type cannot fail the file.
impl<'de, T: Setting> Deserialize<'de> for Named<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ValueVisitor<T>(std::marker::PhantomData<T>);
        impl<'de, T: Setting> Visitor<'de> for ValueVisitor<T> {
            type Value = Named<T>;
            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("a JSON value")
            }
            fn visit_str<E>(self, text: &str) -> Result<Named<T>, E> {
                Ok(T::from_text(text).unwrap_or(Named::WrongType(JsonType::String)))
            }
            fn visit_bool<E>(self, value: bool) -> Result<Named<T>, E> {
                Ok(T::from_bool(value).map_or(Named::WrongType(JsonType::Boolean), Named::Known))
            }
            fn visit_i64<E>(self, _: i64) -> Result<Named<T>, E> {
                Ok(Named::WrongType(JsonType::Number))
            }
            fn visit_u64<E>(self, _: u64) -> Result<Named<T>, E> {
                Ok(Named::WrongType(JsonType::Number))
            }
            fn visit_f64<E>(self, _: f64) -> Result<Named<T>, E> {
                Ok(Named::WrongType(JsonType::Number))
            }
            fn visit_unit<E>(self) -> Result<Named<T>, E> {
                Ok(Named::WrongType(JsonType::Null))
            }
            fn visit_none<E>(self) -> Result<Named<T>, E> {
                Ok(Named::WrongType(JsonType::Null))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Named<T>, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Named::WrongType(JsonType::Array))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Named<T>, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Named::WrongType(JsonType::Object))
            }
        }
        deserializer.deserialize_any(ValueVisitor(std::marker::PhantomData))
    }
}

macro_rules! word_setting {
    ($($word:ty),*) => {$(
        impl Setting for $word {
            fn from_text(text: &str) -> Option<Named<Self>> {
                Some(Self::named(text))
            }
        }
    )*};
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

word_setting!(ModeWord, DisableWord, Inbound);

/// One file's named settings; `None` where the file does not set the key.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct SkipFields {
    pub default_mode: Option<Named<ModeWord>>,
    /// Either spelling; a documented value from either one when both are set.
    pub disable_auto_mode: Option<Named<DisableWord>>,
    pub skip_bypass_prompt: Option<Named<bool>>,
    pub sandbox_enabled: Option<Named<bool>>,
    pub auto_allow_sandboxed: Option<Named<bool>>,
    pub project_mcp: Option<Named<bool>>,
    pub inbound: Option<Named<Inbound>>,
}

impl SkipFields {
    pub(crate) fn disables_auto(&self) -> bool {
        self.disable_auto_mode == Some(Named::Known(DisableWord::Disable))
    }
}
