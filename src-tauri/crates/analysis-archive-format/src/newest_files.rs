use std::cmp::Reverse;
use std::collections::BinaryHeap;

use crate::record_file_name::is_record_file_name;

/// The record files with the greatest names, which begin with the moment of the record. O(log most)
/// for each name and O(most) memory, however many files the archive holds.
pub struct NewestFiles {
    kept: BinaryHeap<Reverse<String>>,
    most: usize,
    has_older: bool,
}

impl NewestFiles {
    pub fn up_to(most: usize) -> Self {
        Self {
            kept: BinaryHeap::with_capacity(most),
            most,
            has_older: false,
        }
    }

    /// A name that is no record file's counts for nothing.
    pub fn add(&mut self, name: String) {
        if !is_record_file_name(&name) {
            return;
        }
        self.kept.push(Reverse(name));
        if self.kept.len() > self.most {
            self.kept.pop();
            self.has_older = true;
        }
    }

    pub fn is_empty(&self) -> bool {
        self.kept.is_empty()
    }

    /// Whether there are more than were kept.
    pub fn has_older(&self) -> bool {
        self.has_older
    }

    /// The newest first.
    pub fn names(self) -> impl Iterator<Item = String> {
        let kept = self.kept.into_sorted_vec();
        kept.into_iter().map(|Reverse(name)| name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(minute: u32) -> String {
        format!("2026-09-05T08-{minute:02}-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md")
    }

    fn newest(minutes: impl IntoIterator<Item = u32>, most: usize) -> (Vec<String>, bool) {
        let mut newest = NewestFiles::up_to(most);
        newest.add("notes.md".into());
        for minute in minutes {
            newest.add(name(minute));
        }
        let has_older = newest.has_older();
        (newest.names().collect(), has_older)
    }

    #[test]
    fn the_newest_are_kept_whatever_order_the_folder_lists_them_in() {
        let last_three = (vec![name(9), name(8), name(7)], true);
        assert_eq!(newest(0..10, 3), last_three);
        assert_eq!(newest((0..10).rev(), 3), last_three);
        assert_eq!(newest([4, 9, 1, 7, 8, 0], 3), last_three);
        assert_eq!(newest([1, 0], 2), (vec![name(1), name(0)], false));
    }
}
