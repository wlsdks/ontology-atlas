//! Where a concept's facts are kept: a place that stays the same while the concept's position in the
//! folder's list moves.

use std::num::NonZeroU32;
use std::ops::{Index, IndexMut};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Slot(NonZeroU32);

impl Slot {
    /// A folder holds far fewer names than 2^32, so the last slot is never shared.
    pub(crate) fn from_index(index: usize) -> Self {
        let number = u32::try_from(index).unwrap_or(u32::MAX).saturating_add(1);
        Self(NonZeroU32::new(number).unwrap_or(NonZeroU32::MAX))
    }

    pub(crate) fn index(self) -> usize {
        self.0.get() as usize - 1
    }
}

/// One value per slot of a graph. Slots come only from the graph the list was sized for.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct BySlot<T>(Vec<T>);

impl<T> Default for BySlot<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<T: Clone> BySlot<T> {
    pub(crate) fn filled(count: usize, value: T) -> Self {
        Self(vec![value; count])
    }

    pub(crate) fn grow_to(&mut self, count: usize, value: T) {
        if self.0.len() < count {
            self.0.resize(count, value);
        }
    }
}

impl<T> BySlot<T> {
    pub(crate) fn push(&mut self, value: T) -> Slot {
        self.0.push(value);
        Slot::from_index(self.0.len() - 1)
    }

    pub(crate) fn len(&self) -> usize {
        self.0.len()
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = (Slot, &T)> {
        self.0
            .iter()
            .enumerate()
            .map(|(index, value)| (Slot::from_index(index), value))
    }
}

impl<T> Index<Slot> for BySlot<T> {
    type Output = T;

    #[expect(
        clippy::indexing_slicing,
        reason = "slots come only from the graph this list was sized for"
    )]
    fn index(&self, slot: Slot) -> &T {
        &self.0[slot.index()]
    }
}

impl<T> IndexMut<Slot> for BySlot<T> {
    #[expect(
        clippy::indexing_slicing,
        reason = "slots come only from the graph this list was sized for"
    )]
    fn index_mut(&mut self, slot: Slot) -> &mut T {
        &mut self.0[slot.index()]
    }
}
