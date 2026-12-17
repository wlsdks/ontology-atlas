//! Little-endian reading that refuses instead of panicking, and the matching writing. A reader
//! checks every count against the bytes left before it allocates, so a hostile length cannot make
//! it reserve more than the body could hold, and charges every id it copies out of the string
//! table to a budget, so a long id named many times cannot make it hold more than
//! [`COPY_BUDGET_PER_BYTE`] times the body.

use std::collections::HashMap;
use std::mem::size_of;

/// Bytes of copied ids, each counted with the `(usize, String)` entry a list holds it in, a body
/// may make the reader hold per byte it carries. The goldens need at most 4.5 (`synth-20000`), so
/// 16 leaves three and a half times that room.
pub(super) const COPY_BUDGET_PER_BYTE: usize = 16;

use super::WireError;

pub(super) struct Reader<'a> {
    all: &'a [u8],
    rest: &'a [u8],
    /// Bytes of ids the reader may still copy out of the string table.
    copy_budget: usize,
}

impl<'a> Reader<'a> {
    pub(super) fn new(bytes: &'a [u8]) -> Self {
        Reader {
            all: bytes,
            rest: bytes,
            copy_budget: bytes.len().saturating_mul(COPY_BUDGET_PER_BYTE),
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

    pub(super) fn i32(&mut self) -> Result<i32, WireError> {
        Ok(i32::from_le_bytes(self.array()?))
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

    /// A string read in place: it borrows the body and is charged to no budget.
    pub(super) fn text(&mut self) -> Result<&'a str, WireError> {
        let length = self.count(1)?;
        let bytes = self.take(length)?;
        std::str::from_utf8(bytes).map_err(|_| self.refuse("a string is not UTF-8"))
    }

    pub(super) fn string(&mut self) -> Result<String, WireError> {
        Ok(self.text()?.to_string())
    }

    /// A `u32` position in the string table, refused when it lies past the table's end.
    pub(super) fn index(&mut self, table_length: usize) -> Result<usize, WireError> {
        let position = self.u32()?;
        match usize::try_from(position) {
            Ok(index) if index < table_length => Ok(index),
            _ => Err(self.refuse("an id is outside the string table")),
        }
    }

    /// An id and its position in the table; its copy is charged to the budget.
    pub(super) fn id_at(&mut self, table: &[String]) -> Result<(usize, String), WireError> {
        let index = self.index(table.len())?;
        let id = table
            .get(index)
            .ok_or_else(|| self.refuse("an id is outside the string table"))?;
        let cost = id.len() + size_of::<(usize, String)>();
        self.copy_budget = self
            .copy_budget
            .checked_sub(cost)
            .ok_or_else(|| self.refuse("the ids repeat more bytes than the body allows"))?;
        Ok((index, id.clone()))
    }

    pub(super) fn id(&mut self, table: &[String]) -> Result<String, WireError> {
        Ok(self.id_at(table)?.1)
    }

    /// A `u32` count and that many ids.
    pub(super) fn ids(&mut self, table: &[String]) -> Result<Vec<String>, WireError> {
        Ok(self.ids_at(table)?.into_iter().map(|(_, id)| id).collect())
    }

    /// A `u32` count and that many ids, each with its position in the table.
    pub(super) fn ids_at(&mut self, table: &[String]) -> Result<Vec<(usize, String)>, WireError> {
        let count = self.count(4)?;
        let mut ids = Vec::with_capacity(count);
        for _ in 0..count {
            ids.push(self.id_at(table)?);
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

    pub(super) fn i32(&mut self, value: i32) {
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
