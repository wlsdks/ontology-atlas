use std::cmp::Ordering;

use answer_format::utf16;

/// Fewer names than this sort by comparing: building a key costs about what a few comparisons do.
const KEYED_SORT_MIN: usize = 64;

/// The order of names in one language: what `Intl.Collator(language).compare` answers. The tables
/// of each language stay in `answer-format`; this holds the pair of functions built on them, such
/// as `collation::compare_text` and `collation::sort_key`.
#[derive(Debug, Clone, Copy)]
pub struct NameOrder {
    compare: fn(&str, &str) -> Ordering,
    sort_key: fn(&str) -> Vec<u8>,
}

impl NameOrder {
    /// Both functions must order alike: two keys compare by bytes as their names do.
    pub const fn new(compare: fn(&str, &str) -> Ordering, sort_key: fn(&str) -> Vec<u8>) -> Self {
        Self { compare, sort_key }
    }

    /// Names that differ only where the language sees no difference are equal.
    pub fn compare(self, left: &str, right: &str) -> Ordering {
        (self.compare)(left, right)
    }

    /// [`Self::compare`], then UTF-16 units, so only the same text is equal: the order the folder's
    /// own lists are held in.
    pub fn compare_total(self, left: &str, right: &str) -> Ordering {
        self.compare(left, right)
            .then_with(|| utf16::compare(left, right))
    }

    /// Bytes that order `name` among other keys as [`Self::compare`] orders the names.
    pub fn sort_key(self, name: &str) -> Vec<u8> {
        (self.sort_key)(name)
    }

    /// Sorts by `before`, then the name, then `after`. A long list builds one key per item instead
    /// of collating on every comparison.
    pub(crate) fn sort_between<'a, T: Copy, Before: Ord, After: Ord>(
        self,
        items: &mut [T],
        before: impl Fn(T) -> Before,
        name: impl Fn(T) -> &'a str,
        after: impl Fn(T) -> After,
    ) {
        if items.len() < KEYED_SORT_MIN {
            items.sort_by(|&left, &right| {
                before(left)
                    .cmp(&before(right))
                    .then_with(|| self.compare(name(left), name(right)))
                    .then_with(|| after(left).cmp(&after(right)))
            });
        } else {
            items
                .sort_by_cached_key(|&item| (before(item), self.sort_key(name(item)), after(item)));
        }
    }
}

/// Puts `items` into the sorted `list`. A few go in where they belong, O(log list) comparisons and
/// one move of what follows each; more sort the list again with `sort`.
pub(crate) fn place_all<T>(
    list: &mut Vec<T>,
    items: Vec<T>,
    compare: impl Fn(&T, &T) -> Ordering,
    sort: impl FnOnce(&mut Vec<T>),
) {
    if items.len() > list.len() / 16 + 1 {
        list.extend(items);
        sort(list);
        return;
    }
    for item in items {
        let at = list.partition_point(|held| compare(held, &item) == Ordering::Less);
        list.insert(at, item);
    }
}
