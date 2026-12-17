//! Lists kept under a name: the rows of each tree folder, the notes that link to each note, the
//! notes of each tag. An edit remembers what each list it touched was, so only those are compared.

use std::sync::Arc;

use indexmap::IndexMap;

use crate::message::KeyedSplice;
use crate::splices::{RowKey, splices_between};

type Rows<Row> = Arc<Vec<Arc<Row>>>;

/// A list is never empty: one left empty leaves with its name.
#[derive(Debug)]
pub(crate) struct KeyedLists<Row: ?Sized> {
    lists: IndexMap<Arc<str>, Rows<Row>>,
    /// Each list touched since the changes were last taken, as it was.
    before: IndexMap<Arc<str>, Option<Rows<Row>>>,
}

impl<Row: ?Sized> Default for KeyedLists<Row> {
    fn default() -> Self {
        Self {
            lists: IndexMap::new(),
            before: IndexMap::new(),
        }
    }
}

impl<Row: ?Sized> KeyedLists<Row> {
    /// Lists nothing was told of yet.
    pub fn of(lists: impl IntoIterator<Item = (Arc<str>, Vec<Arc<Row>>)>) -> Self {
        Self {
            lists: lists
                .into_iter()
                .map(|(key, mut rows)| {
                    rows.shrink_to_fit();
                    (key, Arc::new(rows))
                })
                .collect(),
            before: IndexMap::new(),
        }
    }

    pub fn get(&self, key: &str) -> &[Arc<Row>] {
        self.lists.get(key).map_or(&[], |rows| rows)
    }

    pub fn contains_key(&self, key: &str) -> bool {
        self.lists.contains_key(key)
    }

    pub fn iter(&self) -> impl Iterator<Item = (&Arc<str>, &[Arc<Row>])> {
        self.lists.iter().map(|(key, rows)| (key, rows.as_slice()))
    }

    /// Edits the list under `key`, O(length) for the copy `before` keeps.
    pub fn edit(&mut self, key: &Arc<str>, edit: impl FnOnce(&mut Vec<Arc<Row>>)) {
        let held = self.lists.get(key).cloned();
        self.before
            .entry(key.clone())
            .or_insert_with(|| held.clone());
        let mut rows = held.map_or_else(Vec::new, |rows| rows.to_vec());
        edit(&mut rows);
        if rows.is_empty() {
            self.lists.swap_remove(key);
        } else {
            self.lists.insert(key.clone(), Arc::new(rows));
        }
    }
}

impl<Row: ?Sized + PartialEq> KeyedLists<Row> {
    /// What changed since the last call, O(rows of the lists touched).
    pub fn take_changes(
        &mut self,
        key_of: impl for<'a> Fn(&'a Row) -> RowKey<'a> + Copy,
    ) -> Vec<KeyedSplice<Row>> {
        let before = std::mem::take(&mut self.before);
        before
            .iter()
            .flat_map(|(key, held)| {
                let held = held.as_ref().map_or(&[][..], |rows| rows);
                under(key, held, self.get(key), key_of)
            })
            .collect()
    }

    /// What turns `held` into these lists, O(rows of both).
    pub fn changes_from(
        &self,
        held: &Self,
        key_of: impl for<'a> Fn(&'a Row) -> RowKey<'a> + Copy,
    ) -> Vec<KeyedSplice<Row>> {
        let gone = held
            .iter()
            .filter(|(key, _)| !self.contains_key(key))
            .map(|(key, rows)| (key, rows, &[][..]));
        self.iter()
            .map(|(key, rows)| (key, held.get(key), rows))
            .chain(gone)
            .flat_map(|(key, held, rows)| under(key, held, rows, key_of))
            .collect()
    }
}

fn under<Row: ?Sized + PartialEq>(
    key: &Arc<str>,
    held: &[Arc<Row>],
    next: &[Arc<Row>],
    key_of: impl for<'a> Fn(&'a Row) -> RowKey<'a>,
) -> impl Iterator<Item = KeyedSplice<Row>> {
    splices_between(held, next, key_of)
        .into_iter()
        .map(|splice| KeyedSplice {
            key: key.clone(),
            position: splice.position,
            removed: splice.removed,
            rows: splice.rows,
        })
}
