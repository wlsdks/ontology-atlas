//! The next revision as what differs from the one before it: one saved file sends its own rows, not
//! the folder. Writer: `src/shared/lib/open-vault/encode-snapshot-change.ts`.
//!
//! Format, little-endian, version [`SNAPSHOT_CHANGE_VERSION`], which no whole body starts with:
//! `u8` version, `u32` open id, `u32` revision it changes, `u32` count of project ids it adds; then
//! for the concepts, the documents and the projects a `u32` count of splices, each a `u32` position
//! in the list as it was, a `u32` count of rows that leave there and a `u32` count that arrive. Then
//! the added project ids, and every arriving row in order: a concept or a document as its kind byte
//! and its row in a whole body, a project as its row. A concept names its projects by position among
//! the ids its revision already held, then the added ones; an id nothing names any more stays until
//! the next whole body.
//!
//! The caps of a whole body hold for the revision a change makes, not for the change: they are
//! checked against what that revision's own body would take, before any row is read.

use std::sync::Arc;

use crate::splice::{Splice, leaving, spliced};

use super::size::{RowSize, SnapshotSize, total};
use super::snapshot::{
    PROJECT_BYTES_MIN, Reader, SNAPSHOT_BYTES_MAX, SNAPSHOT_ENTRIES_MAX, SNAPSHOT_FORMAT_VERSION,
    SNAPSHOT_STRINGS_MAX, SnapshotMalformed,
};
use super::{PreparedSnapshot, search_node};

/// The first byte of a change: the format version it belongs to, with the top bit set.
pub const SNAPSHOT_CHANGE_VERSION: u8 = SNAPSHOT_FORMAT_VERSION | 0x80;

/// A kind, an empty id and summary, and no names and projects.
const CONCEPT_BYTES_MIN: usize = 1 + 4 * 4;
/// A kind, an empty slug, path and summary, and no names and tags.
const DOCUMENT_BYTES_MIN: usize = 1 + 5 * 4;

/// The revision a change is made of.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChangeHead {
    pub open_id: u32,
    pub base_revision: u32,
}

/// What `body` changes, or `None` when it is a whole body.
pub fn change_head(body: &[u8]) -> Result<Option<ChangeHead>, SnapshotMalformed> {
    if body.first() != Some(&SNAPSHOT_CHANGE_VERSION) {
        return Ok(None);
    }
    read_head(&mut Reader {
        rest: body,
        strings_left: 0,
    })
    .map(Some)
}

fn read_head(reader: &mut Reader<'_>) -> Result<ChangeHead, SnapshotMalformed> {
    if reader.u8()? != SNAPSHOT_CHANGE_VERSION {
        return Err(SnapshotMalformed);
    }
    Ok(ChangeHead {
        open_id: reader.u32()?,
        base_revision: reader.u32()?,
    })
}

/// The splices of one list, checked against the `length` it has.
struct ListChange {
    splices: Vec<Splice>,
    added: usize,
    /// The length the list will have.
    length: usize,
}

fn read_splices(reader: &mut Reader<'_>, length: usize) -> Result<ListChange, SnapshotMalformed> {
    let count = reader.count()?;
    let mut splices: Vec<Splice> = reader.vec(count, 3 * 4);
    let (mut free_from, mut removed, mut added) = (0usize, 0usize, 0usize);
    for _ in 0..count {
        let splice = Splice {
            position: reader.count()?,
            removed: reader.count()?,
            added: reader.count()?,
        };
        let end = splice
            .position
            .checked_add(splice.removed)
            .ok_or(SnapshotMalformed)?;
        if splice.position < free_from || end > length || splice.removed + splice.added == 0 {
            return Err(SnapshotMalformed);
        }
        free_from = end;
        removed += splice.removed;
        added = added.checked_add(splice.added).ok_or(SnapshotMalformed)?;
        splices.push(splice);
    }
    Ok(ListChange {
        splices,
        added,
        length: (length - removed)
            .checked_add(added)
            .ok_or(SnapshotMalformed)?,
    })
}

/// Reads `count` rows, each with the part of a body it takes.
fn read_rows<Row>(
    reader: &mut Reader<'_>,
    count: usize,
    bytes_min: usize,
    mut read: impl FnMut(&mut Reader<'_>) -> Result<Row, SnapshotMalformed>,
) -> Result<(Vec<Row>, Vec<RowSize>), SnapshotMalformed> {
    let mut rows = reader.vec(count, bytes_min);
    let mut sizes = reader.vec(count, bytes_min);
    for _ in 0..count {
        let before = (reader.rest.len(), reader.strings_left);
        rows.push(read(reader)?);
        sizes.push(RowSize::new(
            before.0 - reader.rest.len(),
            before.1 - reader.strings_left,
        ));
    }
    Ok((rows, sizes))
}

impl PreparedSnapshot {
    /// The revision `body` makes of this one, which stays whole whatever the body holds. Reading is
    /// O(body) and only the arriving rows are prepared; every other row is shared, O(rows) pointers.
    /// The caller has checked that `body` names this revision ([`change_head`]).
    pub fn changed(&self, body: &[u8]) -> Result<PreparedSnapshot, SnapshotMalformed> {
        if body.len() > SNAPSHOT_BYTES_MAX {
            return Err(SnapshotMalformed);
        }
        let mut reader = Reader {
            rest: body,
            strings_left: 0,
        };
        read_head(&mut reader)?;
        let id_count = reader.count()?;
        let concepts = read_splices(&mut reader, self.concept_count())?;
        let documents = read_splices(&mut reader, self.document_count())?;
        let projects = read_splices(&mut reader, self.project_count())?;

        // Everything below is sized by what is known here: the rows there were, and the bytes left.
        let least = [
            (id_count, 4),
            (concepts.added, CONCEPT_BYTES_MIN),
            (documents.added, DOCUMENT_BYTES_MIN),
            (projects.added, PROJECT_BYTES_MIN),
        ]
        .into_iter()
        .fold(0usize, |least, (count, bytes)| {
            least.saturating_add(count.saturating_mul(bytes))
        });
        let (left_bytes, left_strings) = total(
            leaving(&self.size.concepts, &concepts.splices)
                .chain(leaving(&self.size.documents, &documents.splices))
                .chain(leaving(&self.size.projects, &projects.splices)),
        );
        let bytes = (self.size.bytes - left_bytes).saturating_add(reader.rest.len());
        let kept_strings = self.size.strings - left_strings;
        if least > reader.rest.len()
            || bytes > SNAPSHOT_BYTES_MAX
            || concepts.length.saturating_add(documents.length) > SNAPSHOT_ENTRIES_MAX
            || projects.length > SNAPSHOT_ENTRIES_MAX
        {
            return Err(SnapshotMalformed);
        }
        reader.strings_left = SNAPSHOT_STRINGS_MAX
            .checked_sub(kept_strings)
            .ok_or(SnapshotMalformed)?;

        let mut project_ids = self.project_ids.clone();
        for _ in 0..id_count {
            project_ids.push(Arc::from(reader.string()?));
        }
        let (concept_rows, concept_sizes) =
            read_rows(&mut reader, concepts.added, CONCEPT_BYTES_MIN, |reader| {
                let kind = reader.kind()?;
                let row = reader.concept(project_ids.len())?;
                Ok(search_node(kind, row, &project_ids))
            })?;
        let mut document_kinds = reader.vec(documents.added, DOCUMENT_BYTES_MIN);
        let (document_rows, document_sizes) =
            read_rows(&mut reader, documents.added, DOCUMENT_BYTES_MIN, |reader| {
                document_kinds.push(reader.kind()?);
                reader.document()
            })?;
        let (project_rows, project_sizes) =
            read_rows(&mut reader, projects.added, PROJECT_BYTES_MIN, |reader| {
                reader.project()
            })?;
        if !reader.rest.is_empty() {
            return Err(SnapshotMalformed);
        }

        Ok(PreparedSnapshot {
            concepts: self.concepts.spliced(&concepts.splices, concept_rows),
            documents: self.documents.spliced(&documents.splices, document_rows),
            document_kinds: spliced(&self.document_kinds, &documents.splices, document_kinds),
            projects: self.projects.spliced(&projects.splices, project_rows),
            project_ids,
            size: SnapshotSize {
                bytes,
                strings: SNAPSHOT_STRINGS_MAX - reader.strings_left,
                concepts: spliced(&self.size.concepts, &concepts.splices, concept_sizes),
                documents: spliced(&self.size.documents, &documents.splices, document_sizes),
                projects: spliced(&self.size.projects, &projects.splices, project_sizes),
            },
            // Positions move with a change: whoever holds the folder tells the facts again.
            facts: Arc::default(),
        })
    }
}

#[cfg(test)]
mod tests;
