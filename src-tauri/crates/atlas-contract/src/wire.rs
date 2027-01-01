//! What may cross between the page and Rust. `#[wire(input)]` and `#[wire(output)]` make a type one
//! of these; the values below are the parts it is made of.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::de::{DeserializeOwned, Error};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use iso_time::{parse_iso, to_iso_string};

/// What the page is answered with.
#[diagnostic::on_unimplemented(
    message = "`{Self}` does not cross to the page",
    label = "no value of the wire",
    note = "[R-SER-6] a 64-bit number is a `Count`, a `ByteSize` or a `Millis`",
    note = "[R-SER-8] a map is a `BTreeMap<String, T>`; a number with a fraction is a `Fraction`",
    note = "a struct or an enum of ours has `#[wire(output)]`; a path leaves as text made for a person"
)]
pub trait WireOutput: Serialize {}

/// What a caller asks with. Its type refuses, as it is read, whatever is over its limit.
#[diagnostic::on_unimplemented(
    message = "`{Self}` is not read from a caller",
    label = "no value a caller sends",
    note = "[R-VAL-2] a text is a `Text<MAX>` and a list a `List<T, MAX>`; a 64-bit number has a type that states its limit and refuses what is over it",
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
    WireInput: bool, u8, u16, u32, i32;
    Definite: bool, u8, u16, u32, i32, String;
}

/// A text of the program itself, such as a failure's code: what a person wrote cannot be one.
impl WireOutput for &'static str {}
impl Definite for &'static str {}

/// `null`: an act that was made and has no more to tell. Not `Definite`, so no `Option` holds it.
impl WireOutput for () {}

impl<T: WireOutput + Definite> WireOutput for Option<T> {}
impl<T: WireOutput> WireOutput for Vec<T> {}
impl<T: WireOutput> WireOutput for BTreeMap<String, T> {}
impl<T: WireInput + Definite> WireInput for Option<T> {}
impl<T> Definite for Vec<T> {}
/// The value itself crosses, wherever it is kept.
impl<T: WireOutput> WireOutput for Box<T> {}
impl<T: Definite> Definite for Box<T> {}
impl<T: WireOutput> WireOutput for Arc<T> {}
impl<T: Definite> Definite for Arc<T> {}
impl<T> Definite for BTreeMap<String, T> {}

/// A text a caller sends, of at most `MAX` characters: a longer one is refused as it is read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text<const MAX: usize>(String);

impl<const MAX: usize> Text<MAX> {
    /// `None` past the limit, as an input is refused there.
    pub fn of(text: String) -> Option<Self> {
        text.chars().nth(MAX).is_none().then_some(Self(text))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl<'de, const MAX: usize> Deserialize<'de> for Text<MAX> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        Self::of(text).ok_or_else(|| D::Error::custom(format!("over {MAX} characters")))
    }
}

impl<const MAX: usize> WireInput for Text<MAX> {}
impl<const MAX: usize> Definite for Text<MAX> {}

/// To the page it is a `string`: the limit is Rust's to hold.
#[cfg(feature = "typescript")]
impl<const MAX: usize> ts_rs::TS for Text<MAX> {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;

    fn name(config: &ts_rs::Config) -> String {
        String::name(config)
    }

    fn inline(config: &ts_rs::Config) -> String {
        String::inline(config)
    }
}

/// A list a caller sends, of at most `MAX` items: a longer one is refused as it is read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct List<T, const MAX: usize>(Vec<T>);

impl<T, const MAX: usize> List<T, MAX> {
    pub fn as_slice(&self) -> &[T] {
        &self.0
    }

    pub fn into_vec(self) -> Vec<T> {
        self.0
    }
}

impl<'de, T: Deserialize<'de>, const MAX: usize> Deserialize<'de> for List<T, MAX> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let items = Vec::deserialize(deserializer)?;
        if items.len() > MAX {
            return Err(D::Error::custom(format!("over {MAX} items")));
        }
        Ok(Self(items))
    }
}

impl<T: WireInput, const MAX: usize> WireInput for List<T, MAX> {}
impl<T, const MAX: usize> Definite for List<T, MAX> {}

/// To the page it is an array: the limit is Rust's to hold.
#[cfg(feature = "typescript")]
impl<T: ts_rs::TS, const MAX: usize> ts_rs::TS for List<T, MAX> {
    type WithoutGenerics = Self;
    type OptionInnerType = Self;

    fn name(config: &ts_rs::Config) -> String {
        Vec::<T>::name(config)
    }

    fn inline(config: &ts_rs::Config) -> String {
        Vec::<T>::inline(config)
    }

    fn visit_dependencies(visitor: &mut impl ts_rs::TypeVisitor)
    where
        Self: 'static,
    {
        Vec::<T>::visit_dependencies(visitor);
    }

    fn visit_generics(visitor: &mut impl ts_rs::TypeVisitor)
    where
        Self: 'static,
    {
        Vec::<T>::visit_generics(visitor);
    }
}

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

            pub const fn get(self) -> u64 {
                self.0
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

/// A number that may have a fraction, such as a price or a share. Never `NaN` nor without an end, which
/// JSON has no word for.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
pub struct Fraction(f64);

impl Fraction {
    pub fn of(value: f64) -> Option<Self> {
        value.is_finite().then_some(Self(value))
    }

    pub const fn get(self) -> f64 {
        self.0
    }
}

impl WireOutput for Fraction {}
impl Definite for Fraction {}

/// What another build wrote in a record beside the fields this one knows. The page gives it back as it
/// is when it saves the record, and reads nothing in it.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(
    feature = "typescript",
    derive(ts_rs::TS),
    ts(type = "{ [field: string]: unknown }")
)]
pub struct OtherFields(serde_json::Map<String, serde_json::Value>);

impl OtherFields {
    /// Those of `record` that are none of `known`.
    pub fn beside(known: &[&str], record: &serde_json::Map<String, serde_json::Value>) -> Self {
        let others = record
            .iter()
            .filter(|(name, _)| !known.contains(&name.as_str()));
        Self(
            others
                .map(|(name, value)| (name.clone(), value.clone()))
                .collect(),
        )
    }
}

impl WireOutput for OtherFields {}
impl Definite for OtherFields {}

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

    /// The moment that many milliseconds from 1970, or nothing outside the years RFC 3339 can write.
    pub fn at_epoch_ms(at_ms: i64) -> Option<Self> {
        Self::YEARS.contains(&at_ms).then_some(Self(at_ms))
    }

    /// The milliseconds from 1970 to it.
    pub const fn epoch_ms(self) -> i64 {
        self.0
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

impl<'de> Deserialize<'de> for Moment {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        Self::parse(&text).ok_or_else(|| D::Error::custom("no moment"))
    }
}

impl WireInput for Moment {}
impl WireOutput for Moment {}
impl Definite for Moment {}

/// The types that crossed before `#[wire(…)]`: each keeps the spelling the page knows, and what they
/// break of the rules is not judged. `src-tauri/shrinking-lists.toml` holds their names.
#[macro_export]
macro_rules! spelled_before_the_rules {
    (input: $($input:ty),* $(,)?; output: $($output:ty),+ $(,)?) => {
        $(impl $crate::WireInput for $input {})*
        $(
            impl $crate::WireOutput for $output {}
            impl $crate::Definite for $output {}
        )+
    };
}
