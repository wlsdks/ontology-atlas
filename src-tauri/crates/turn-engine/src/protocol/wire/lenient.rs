//! Reads of an agent's JSON that lose a member and never the line: a member of another shape reads
//! as absent, as it does in the page.

use std::collections::HashMap;

use serde::de::Error;
use serde::de::value::MapDeserializer;
use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;

pub(super) fn value<'de, D, T>(from: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let text = <&RawValue>::deserialize(from)?;
    Ok(serde_json::from_str(text.get()).ok())
}

pub(super) fn object<'de, D, T>(from: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(read_object(<&RawValue>::deserialize(from)?))
}

/// The objects of a list that read; `None` when it is no list.
pub(super) fn objects<'de, D, T>(from: D) -> Result<Option<Vec<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let rows = value::<_, Vec<&RawValue>>(from)?;
    Ok(rows.map(|rows| rows.into_iter().filter_map(read_object).collect()))
}

/// The objects of a list, or `None` when one does not read.
pub(super) fn every_object<'de, D, T>(from: D) -> Result<Option<Vec<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let rows = value::<_, Vec<&RawValue>>(from)?;
    Ok(rows.and_then(|rows| rows.into_iter().map(read_object).collect()))
}

/// A word its object cannot do without: empty, it names nothing.
pub(super) fn word<'de, D, T>(from: D) -> Result<T, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let text = <&RawValue>::deserialize(from)?;
    if text.get() == "\"\"" {
        return Err(D::Error::custom("an empty word"));
    }
    T::deserialize(text).map_err(D::Error::custom)
}

/// The members of an object. Of two with one name the last stands, as in the page.
pub(super) fn members(text: &str) -> Result<HashMap<String, &RawValue>, serde_json::Error> {
    serde_json::from_str(text)
}

/// Reads an object by its [`members`]: given the text itself, `serde` refuses a struct for a member
/// said twice, and fills one from an array by position.
pub(super) fn read_object<'de, T: Deserialize<'de>>(text: &'de RawValue) -> Option<T> {
    let members = members(text.get()).ok()?;
    T::deserialize(MapDeserializer::new(members.into_iter())).ok()
}

/// The member that says which kind of object this is.
pub(super) fn tag(text: &RawValue, name: &str) -> Option<String> {
    let members = members(text.get()).ok()?;
    serde_json::from_str(members.get(name)?.get()).ok()
}
