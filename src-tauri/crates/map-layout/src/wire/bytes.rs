//! Little-endian reading that refuses instead of panicking, and the matching writing. A reader
//! checks every count against the bytes left before it allocates, so a hostile length cannot make
//! it reserve more than the body could hold.

use std::collections::HashMap;

use super::WireError;

pub(super) struct Reader<'a> {
    all: &'a [u8],
    rest: &'a [u8],
}

impl<'a> Reader<'a> {
    pub(super) fn new(bytes: &'a [u8]) -> Self {
        Reader {
            all: bytes,
            rest: bytes,
        }
    }

    /// A refusal at the offset reading has reached.
    pub(super) fn refuse(&self, reason: &'static str) -> WireError {
        WireError::Malformed {
            at: self.all.len() - self.rest.len(),
            reason,
        }
    }

    fn take(&mut self, length: usize) -> Result<&'a [u8], WireError> {
        let (taken, rest) = self
            .rest
            .split_at_checked(length)
            .ok_or_else(|| self.refuse("the body ends early"))?;
        self.rest = rest;
        Ok(taken)
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], WireError> {
        let taken = self.take(N)?;
        taken
            .try_into()
            .map_err(|_| self.refuse("the body ends early"))
    }

    pub(super) fn u8(&mut self) -> Result<u8, WireError> {
        Ok(u8::from_le_bytes(self.array()?))
    }

    pub(super) fn u32(&mut self) -> Result<u32, WireError> {
        Ok(u32::from_le_bytes(self.array()?))
    }

    pub(super) fn flag(&mut self) -> Result<bool, WireError> {
        match self.u8()? {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(self.refuse("a flag is neither 0 nor 1")),
        }
    }

    /// A finite `f64`: no field of either message holds infinity or NaN.
    pub(super) fn f64(&mut self) -> Result<f64, WireError> {
        let value = f64::from_le_bytes(self.array()?);
        if value.is_finite() {
            Ok(value)
        } else {
            Err(self.refuse("a number is not finite"))
        }
    }

    pub(super) fn f32(&mut self) -> Result<f32, WireError> {
        let value = f32::from_le_bytes(self.array()?);
        if value.is_finite() {
            Ok(value)
        } else {
            Err(self.refuse("a number is not finite"))
        }
    }

    /// A `u32` count of entries at least `entry_bytes` long each, refused when the bytes left
    /// could not hold that many.
    pub(super) fn count(&mut self, entry_bytes: usize) -> Result<usize, WireError> {
        let count =
            usize::try_from(self.u32()?).map_err(|_| self.refuse("a count is too large"))?;
        match count.checked_mul(entry_bytes) {
            Some(needed) if needed <= self.rest.len() => Ok(count),
            _ => Err(self.refuse("a count is larger than the bytes left")),
        }
    }

    pub(super) fn string(&mut self) -> Result<String, WireError> {
        let length = self.count(1)?;
        let bytes = self.take(length)?;
        String::from_utf8(bytes.to_vec()).map_err(|_| self.refuse("a string is not UTF-8"))
    }

    /// A `u32` position in the string table, refused when it lies past the table's end.
    pub(super) fn index(&mut self, table_length: usize) -> Result<usize, WireError> {
        let position = self.u32()?;
        match usize::try_from(position) {
            Ok(index) if index < table_length => Ok(index),
            _ => Err(self.refuse("an id is outside the string table")),
        }
    }

    pub(super) fn id(&mut self, table: &[String]) -> Result<String, WireError> {
        let index = self.index(table.len())?;
        table
            .get(index)
            .cloned()
            .ok_or_else(|| self.refuse("an id is outside the string table"))
    }

    /// A `u32` count and that many ids.
    pub(super) fn ids(&mut self, table: &[String]) -> Result<Vec<String>, WireError> {
        let count = self.count(4)?;
        let mut ids = Vec::with_capacity(count);
        for _ in 0..count {
            ids.push(self.id(table)?);
        }
        Ok(ids)
    }

    pub(super) fn end(&self) -> Result<(), WireError> {
        if self.rest.is_empty() {
            Ok(())
        } else {
            Err(self.refuse("bytes follow the end"))
        }
    }
}

#[derive(Default)]
pub(super) struct Writer {
    pub(super) bytes: Vec<u8>,
}

impl Writer {
    pub(super) fn u8(&mut self, value: u8) {
        self.bytes.push(value);
    }

    pub(super) fn u32(&mut self, value: u32) {
        self.bytes.extend_from_slice(&value.to_le_bytes());
    }

    pub(super) fn flag(&mut self, value: bool) {
        self.u8(u8::from(value));
    }

    pub(super) fn f64(&mut self, value: f64) {
        self.bytes.extend_from_slice(&value.to_le_bytes());
    }

    pub(super) fn f32(&mut self, value: f32) {
        self.bytes.extend_from_slice(&value.to_le_bytes());
    }

    /// A count as `u32`; a message never holds more than `u32::MAX` entries of anything.
    pub(super) fn count(&mut self, count: usize) {
        self.u32(u32::try_from(count).unwrap_or(u32::MAX));
    }

    pub(super) fn string(&mut self, value: &str) {
        self.count(value.len());
        self.bytes.extend_from_slice(value.as_bytes());
    }
}

/// The string table a writer builds: each id once, numbered in the order first written. O(1) an id.
#[derive(Default)]
pub(super) struct Interner<'a> {
    pub(super) table: Vec<&'a str>,
    index: HashMap<&'a str, u32>,
}

impl<'a> Interner<'a> {
    pub(super) fn id(&mut self, id: &'a str) -> u32 {
        if let Some(&index) = self.index.get(id) {
            return index;
        }
        let index = u32::try_from(self.table.len()).unwrap_or(u32::MAX);
        self.table.push(id);
        self.index.insert(id, index);
        index
    }
}
