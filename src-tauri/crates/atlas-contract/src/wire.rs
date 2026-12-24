//! What may cross between the page and Rust. `#[wire(input)]` and `#[wire(output)]` make a type one
//! of these; the values below are the parts it is made of.

use std::collections::BTreeMap;

use serde::de::{DeserializeOwned, Error};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use iso_time::{parse_iso, to_iso_string};

/// What the page is answered with.
#[diagnostic::on_unimplemented(
    message = "`{Self}` does not cross to the page",
    label = "no value of the wire",
    note = "[R-SER-6] a 64-bit number is a `Count`, a `ByteSize` or a `Millis`",
    note = "[R-SER-8] a map is a `BTreeMap<String, T>`; no number with a fraction crosses yet",
    note = "a struct or an enum of ours has `#[wire(output)]`; a path leaves as text made for a person"
)]
pub trait WireOutput: Serialize {}

/// What a caller asks with. Its type refuses, as it is read, whatever is over its limit.
#[diagnostic::on_unimplemented(
    message = "`{Self}` is not read from a caller",
    label = "no value a caller sends",
    note = "[R-VAL-2] a text, a list or a 64-bit number has a type that states its limit and refuses what is over it",
    note = "a number is a `u8`, a `u16` or a `u32`: none below zero and none with a fraction is read yet",
    note = "a struct or an enum of ours has `#[wire(input)]`; a folder is an `AskedVault` or an `AskedRepository`"
)]
pub trait WireInput: DeserializeOwned {}

/// Has no way of its own to say nothing, so in an `Option` `null` means one thing: known, and none.
#[diagnostic::on_unimplemented(
    message = "`{Self}` can say nothing by itself, so an `Option` or a type around it would say it twice",
    note = "[R-SER-5] `null` is known and none: what Atlas cannot tell is a variant with its reason, as `Reading::Unknown`",
    note = "a variant named `Unknown` or `Absent`, or an `Option`, already is the word for nothing: take the outer `Option` away, or give the type around it a named field"
)]
pub trait Definite {}

macro_rules! crosses {
    ($($held:ident: $($ty:ty),+;)+) => { $($(impl $held for $ty {})+)+ };
}
crosses! {
    WireOutput: bool, u8, u16, u32, i32, String;
    WireInput: bool, u8, u16, u32;
    Definite: bool, u8, u16, u32, i32, String;
}

/// A text of the program itself, such as a failure's code: what a person wrote cannot be one.
impl WireOutput for &'static str {}
impl Definite for &'static str {}

impl<T: WireOutput + Definite> WireOutput for Option<T> {}
impl<T: WireOutput> WireOutput for Vec<T> {}
impl<T: WireOutput> WireOutput for BTreeMap<String, T> {}
impl<T: WireInput + Definite> WireInput for Option<T> {}
impl<T> Definite for Vec<T> {}
impl<T> Definite for BTreeMap<String, T> {}

/// The largest whole number the page reads exactly, 2^53 - 1.
const EXACT: u64 = (1 << 53) - 1;

macro_rules! quantity {
    ($(#[$doc:meta])+ $name:ident) => {
        $(#[$doc])+
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default, Serialize)]
        #[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
        pub struct $name(u64);

        impl $name {
            /// One over 2^53 - 1 is told as that, the largest the page reads exactly.
            pub fn of(value: u64) -> Self {
                Self(value.min(EXACT))
            }
        }

        impl WireOutput for $name {}
        impl Definite for $name {}
    };
}

quantity! {
    /// How many.
    Count
}
quantity! {
    /// A size in bytes; its field ends in `Bytes`.
    ByteSize
}
quantity! {
    /// A duration or an age in milliseconds; its field ends in `Ms`.
    Millis
}

/// A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
/// in `At`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS), ts(as = "String"))]
pub struct Moment(i64);

impl Moment {
    /// The years RFC 3339 can write, 0000 to 9999, in milliseconds from 1970.
    const YEARS: std::ops::RangeInclusive<i64> = -62_167_219_200_000..=253_402_300_799_999;

    /// Reads `2026-12-24T07:13:54Z`, with a fraction of up to nine digits or an offset where it has
    /// one. Nothing for any other text: a date alone, or a time without its offset, names no
    /// moment, and a leap second or a lower-case `t` is not read.
    pub fn parse(text: &str) -> Option<Self> {
        let (_, clock) = text.split_once('T')?;
        let says_its_offset = clock.contains(['Z', '+', '-']);
        parse_iso(text)
            .filter(|at| says_its_offset && Self::YEARS.contains(at))
            .map(Self)
    }

    /// The moment `later` than this one, or nothing past the last that can be written.
    pub fn after(self, later: Millis) -> Option<Self> {
        self.0
            .checked_add_unsigned(later.0)
            .filter(|at| Self::YEARS.contains(at))
            .map(Self)
    }
}

impl Serialize for Moment {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&to_iso_string(self.0))
    }
}

impl WireOutput for Moment {}
impl Definite for Moment {}

/// A text a caller sends, of at most `BYTES` bytes of UTF-8. A longer one is refused as it is read, and
/// so is one with a control character other than a line feed or a tab. The refusal never quotes it.
#[derive(Clone, PartialEq, Eq)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS), ts(as = "String"))]
pub struct Text<const BYTES: usize>(String);

impl<const BYTES: usize> Text<BYTES> {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl<'de, const BYTES: usize> Deserialize<'de> for Text<BYTES> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        if text.len() > BYTES {
            return Err(D::Error::custom(format_args!(
                "a text of more than {BYTES} bytes"
            )));
        }
        if text
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\t'))
        {
            return Err(D::Error::custom("a text with a control character"));
        }
        Ok(Self(text))
    }
}

impl<const BYTES: usize> WireInput for Text<BYTES> {}
impl<const BYTES: usize> Definite for Text<BYTES> {}

/// The types that crossed before `#[wire(…)]`: each keeps the spelling the page knows, and what they
/// break of the rules is not judged. `src-tauri/shrinking-lists.toml` holds their names.
#[macro_export]
macro_rules! spelled_before_the_rules {
    (input: $($input:ty),+ $(,)?; output: $($output:ty),+ $(,)?) => {
        $(impl $crate::WireInput for $input {})+
        $(
            impl $crate::WireOutput for $output {}
            impl $crate::Definite for $output {}
        )+
    };
}
