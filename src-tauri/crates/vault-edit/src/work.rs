//! The entries, members and lines a change looks at, one at a time. A key can hold tens of thousands
//! of them, so a loop over them goes through [`each`], and a test counts that the steps grow with
//! their number and not with its square.

/// `things` one at a time; a test thread counts each one looked at.
pub(crate) fn each<I>(things: I) -> impl DoubleEndedIterator<Item = I::Item>
where
    I: IntoIterator<IntoIter: DoubleEndedIterator>,
{
    things.into_iter().inspect(|_| {
        #[cfg(test)]
        tests::LOOKED_AT.with(|count| count.set(count.get() + 1));
    })
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use vault_document::Document;

    use crate::{KeyChange, Setting, patch_frontmatter, unread_text};

    thread_local! {
        pub(super) static LOOKED_AT: Cell<usize> = const { Cell::new(0) };
    }

    fn steps(work: impl FnOnce()) -> usize {
        LOOKED_AT.with(|count| count.set(0));
        work();
        LOOKED_AT.with(Cell::get)
    }

    fn written(count: usize, line: impl Fn(usize) -> String) -> String {
        (0..count).map(line).collect()
    }

    fn file(lines: &str) -> String {
        format!("---\nkind: domain\n{lines}---\n")
    }

    fn items(numbers: impl Iterator<Item = usize>) -> Setting {
        Setting::texts(numbers.map(|number| format!("n{number:05}")))
    }

    fn members(numbers: impl Iterator<Item = usize>) -> Setting {
        let member = |number| (format!("n{number:05}"), Setting::text("v"));
        Setting::Map(numbers.map(member).collect())
    }

    /// A file of `count` entries and the change made to it; `None` asks what no read shows.
    type Case = (&'static str, fn(usize) -> (String, Option<KeyChange>));

    const CASES: [Case; 12] = [
        ("a list is removed", |count| {
            let list = written(count, |at| format!("  - n{at:05}\n"));
            (format!("tags:\n{list}"), Some(KeyChange::remove("tags")))
        }),
        ("a list with a comment is reversed", |count| {
            let list = written(count, |at| format!("  - n{at:05}\n"));
            let sent = items((0..count).rev());
            (
                format!("tags:\n  # c\n{list}"),
                Some(KeyChange::set("tags", sent)),
            )
        }),
        ("a list with a comment gets other names", |count| {
            let list = written(count, |at| format!("  - n{at:05}\n"));
            let sent = items(count..2 * count);
            (
                format!("tags:\n  # c\n{list}"),
                Some(KeyChange::set("tags", sent)),
            )
        }),
        ("relations with a comment lose one", |count| {
            let list = written(count, |at| format!("  - n{at:05}\n"));
            let sent = items(1..count);
            (
                format!("relates:\n  # c\n{list}"),
                Some(KeyChange::set("relates", sent)),
            )
        }),
        ("relations with a comment get as many between", |count| {
            let list = written(count, |at| format!("  - n{:05}\n", 2 * at));
            let sent = items(0..2 * count);
            (
                format!("relates:\n  # c\n{list}"),
                Some(KeyChange::set("relates", sent)),
            )
        }),
        ("every item loses its comment", |count| {
            let list = written(count, |at| format!("  - n{at:05} # c{at}\n"));
            (format!("tags:\n{list}"), Some(KeyChange::remove("tags")))
        }),
        ("a map is removed", |count| {
            let map = written(count, |at| format!("  n{at:05}: v\n"));
            (format!("labels:\n{map}"), Some(KeyChange::remove("labels")))
        }),
        ("a map with a comment loses one", |count| {
            let map = written(count, |at| format!("  n{at:05}: v\n"));
            (
                format!("labels:\n  # c\n{map}"),
                Some(KeyChange::set("labels", members(1..count))),
            )
        }),
        ("a map with a comment gets other names", |count| {
            let map = written(count, |at| format!("  n{at:05}: v\n"));
            (
                format!("labels:\n  # c\n{map}"),
                Some(KeyChange::set("labels", members(count..2 * count))),
            )
        }),
        ("a map of one line keeps its loose words", |count| {
            let map = written(count, |at| format!("n{at:05}: v, "));
            (
                format!("labels: {{ {map}loose words }}\n"),
                Some(KeyChange::set("labels", members(1..count))),
            )
        }),
        ("a file of block texts goes", |count| {
            let map = written(count, |at| format!("  n{at:05}: |\n    text\n"));
            (format!("labels:\n{map}"), None)
        }),
        ("a file of many keys goes", |count| {
            (written(count, |at| format!("n{at:05}:\n  k: v\n")), None)
        }),
    ];

    #[test]
    fn the_work_grows_with_the_number_of_entries_and_not_with_its_square() {
        let quadratic: Vec<String> = CASES
            .iter()
            .filter_map(|(name, case)| {
                let count = |entries: usize| {
                    let (lines, change) = case(entries);
                    let raw = file(&lines);
                    steps(|| match change {
                        Some(change) => {
                            patch_frontmatter(&raw, &[change]).expect(name);
                        }
                        None => {
                            unread_text(&Document::from_text(&raw));
                        }
                    })
                };
                let (some, double) = (count(500), count(1_000));
                assert!(some >= 500, "{name}: {some} steps were counted");
                // Twice the entries take twice the steps; a search by halves adds a little.
                (double * 10 > some * 23).then(|| format!("{name}: {some} then {double}"))
            })
            .collect();
        assert!(quadratic.is_empty(), "{quadratic:#?}");
    }
}
