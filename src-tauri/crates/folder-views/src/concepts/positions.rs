//! A concept's place in the folder's list, and a fact about every concept kept by that place.

use std::ops::{Index, IndexMut};

/// Where the folder lists a concept. Given only by the graph, so it is always one of its concepts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) struct Position(u32);

impl Position {
    /// A folder holds far fewer concepts than 2^32, so the last position is never shared.
    pub(super) fn from_index(index: usize) -> Self {
        Self(u32::try_from(index).unwrap_or(u32::MAX))
    }

    pub(crate) fn number(self) -> u32 {
        self.0
    }

    pub(crate) fn index(self) -> usize {
        self.0 as usize
    }
}

/// One value for each concept of a graph.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ByPosition<T>(Vec<T>);

impl<T> Default for ByPosition<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<T: Clone> ByPosition<T> {
    pub(crate) fn filled(count: usize, value: T) -> Self {
        Self(vec![value; count])
    }
}

impl<T> ByPosition<T> {
    pub(crate) fn len(&self) -> usize {
        self.0.len()
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = (Position, &T)> {
        self.0
            .iter()
            .enumerate()
            .map(|(index, value)| (Position::from_index(index), value))
    }

    pub(crate) fn values_mut(&mut self) -> impl Iterator<Item = &mut T> {
        self.0.iter_mut()
    }
}

impl<T> FromIterator<T> for ByPosition<T> {
    fn from_iter<Values: IntoIterator<Item = T>>(values: Values) -> Self {
        Self(values.into_iter().collect())
    }
}

impl<T> Index<Position> for ByPosition<T> {
    type Output = T;

    #[expect(
        clippy::indexing_slicing,
        reason = "positions come only from the graph this list was sized for"
    )]
    fn index(&self, position: Position) -> &T {
        &self.0[position.index()]
    }
}

impl<T> IndexMut<Position> for ByPosition<T> {
    #[expect(
        clippy::indexing_slicing,
        reason = "positions come only from the graph this list was sized for"
    )]
    fn index_mut(&mut self, position: Position) -> &mut T {
        &mut self.0[position.index()]
    }
}
