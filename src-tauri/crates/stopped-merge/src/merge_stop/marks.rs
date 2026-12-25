//! The marks Git writes into a file in conflict, and the two sides between them.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use super::conflicts::{Blobs, LARGEST_PICTURE};
use super::entries::Entries;
use atlas_contract::coded_error::coded;
use git_review::repository_files::printed;
use shown_changes::held_files::readable;

/// How long the marks are where no attribute says otherwise.
const USUAL: usize = 7;

/// The marks of one file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Marks {
    size: usize,
}

/// What stands between a start and an end mark.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Place<'a> {
    /// The line of the start mark, counted from 1.
    pub(super) line: usize,
    pub(super) ours: Vec<&'a str>,
    /// The line after the mark between the sides.
    pub(super) theirs_line: usize,
    pub(super) theirs: Vec<&'a str>,
    /// The line of the end mark.
    pub(super) end: usize,
}

/// The mark before what a side is called.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Sign {
    Ours = b'<' as isize,
    Common = b'|' as isize,
    Theirs = b'>' as isize,
}

impl Default for Marks {
    fn default() -> Self {
        Self { size: USUAL }
    }
}

impl Marks {
    /// Whether `line` is a mark of `sign`: that many of them, alone or before a name.
    fn is(self, line: &[u8], sign: u8) -> bool {
        line.iter().take_while(|byte| **byte == sign).count() == self.size
            && line.get(self.size).is_none_or(u8::is_ascii_whitespace)
    }

    /// Whether a line starts or ends a conflict. The line between the sides is none: a heading of
    /// Markdown looks the same.
    pub(super) fn are_in(self, text: &[u8]) -> bool {
        text.split(|byte| *byte == b'\n')
            .any(|line| self.is(line, b'<') || self.is(line, b'>'))
    }

    /// The lines that start or end a conflict, whole.
    pub(super) fn ends_in(self, text: &[u8]) -> BTreeSet<&[u8]> {
        text.split(|byte| *byte == b'\n')
            .filter(|line| self.is(line, b'<') || self.is(line, b'>'))
            .collect()
    }

    /// How many conflicts start in `text`.
    pub(super) fn places_in(self, text: &[u8]) -> usize {
        text.split(|byte| *byte == b'\n')
            .filter(|line| self.is(line, b'<'))
            .count()
    }

    /// Whether `here` is the text Git had `written` but for what its marks call the sides, where
    /// `is_gits` says that Git may call the side of that sign so.
    pub(super) fn are_all_that_differs(
        self,
        written: &[u8],
        here: &[u8],
        mut is_gits: impl FnMut(Sign, &str) -> bool,
    ) -> bool {
        let lines = |text| <[u8]>::split(text, |byte| *byte == b'\n');
        let mut is_same = |written: &[u8], here: &[u8]| {
            if written == here {
                return true;
            }
            let named = |sign: Sign| {
                let is_of = self.is(written, sign as u8) && self.is(here, sign as u8);
                let (_, after) = self.side_in(written).filter(|_| is_of)?;
                let (name, of_here) = self.side_in(here)?;
                (after == of_here).then_some((sign, name))
            };
            let mut signs = [Sign::Ours, Sign::Common, Sign::Theirs].into_iter();
            let named = signs.find_map(named);
            named.is_some_and(|(sign, name)| is_gits(sign, name))
        };
        let (mut written, mut here) = (lines(written), lines(here));
        loop {
            match (written.next(), here.next()) {
                (None, None) => return true,
                (Some(written), Some(here)) if is_same(written, here) => {}
                _ => return false,
            }
        }
    }

    /// The name of the side in a mark, and what follows: the file's own name there after a colon,
    /// where the sides call it otherwise, and the end of the line.
    fn side_in(self, mark: &[u8]) -> Option<(&str, &str)> {
        let named = mark.get(self.size..)?.strip_prefix(b" ")?;
        let named = std::str::from_utf8(named).ok()?;
        let end = named.find([':', '\r']).unwrap_or(named.len());
        named.split_at_checked(end)
    }

    /// The sides of each conflict, without the text both started from, which `diff3` marks keep.
    /// `None` when the marks do not pair up, or when a line of `=======` could be a side's own: to
    /// guess would put the words of one under the name of the other.
    pub(super) fn sides(self, text: &str) -> Option<Vec<Place<'_>>> {
        #[derive(PartialEq, Eq)]
        enum In {
            Neither,
            Ours,
            Common,
            Theirs,
        }
        let mut places: Vec<Place<'_>> = Vec::new();
        let mut now = In::Neither;
        for (at, line) in text.lines().enumerate() {
            let is = |sign| self.is(line.as_bytes(), sign);
            now = if is(b'<') {
                if now != In::Neither {
                    return None;
                }
                places.push(Place {
                    line: at + 1,
                    ours: Vec::new(),
                    theirs_line: 0,
                    theirs: Vec::new(),
                    end: 0,
                });
                In::Ours
            } else if is(b'>') {
                if now != In::Theirs {
                    return None;
                }
                if let Some(place) = places.last_mut() {
                    place.end = at + 1;
                }
                In::Neither
            } else if is(b'|') && now == In::Ours {
                In::Common
            } else if is(b'=') && now != In::Neither {
                if now == In::Theirs {
                    return None;
                }
                if let Some(place) = places.last_mut() {
                    place.theirs_line = at + 2;
                }
                In::Theirs
            } else {
                let place = places.last_mut();
                match (&now, place) {
                    (In::Ours, Some(place)) => place.ours.push(line),
                    (In::Theirs, Some(place)) => place.theirs.push(line),
                    _ => {}
                }
                now
            };
        }
        (now == In::Neither && !places.is_empty()).then_some(places)
    }
}

/// The longest run that a search counts; `grep -E` knows no count above 255.
const LONGEST_COUNTED: usize = 200;

/// How long the marks of a file may be. Git writes them as the attributes say when the merge begins,
/// and the merge or a person may change those before it is over.
pub(super) struct Lengths {
    /// What no attribute gives, and what those of the merged commits give any file.
    of_sides: BTreeSet<usize>,
    /// What the attributes give a file now.
    now: HashMap<String, usize>,
}

impl Lengths {
    /// Of the files `names`, in a merge of what `sides` hold.
    pub(super) fn read(
        repo_root: &Path,
        sides: &[Entries],
        names: &[&str],
    ) -> Result<Self, String> {
        let mut of_sides = given_in(repo_root, sides)?;
        of_sides.insert(USUAL);
        let now = given_now(repo_root, names)?;
        Ok(Self { of_sides, now })
    }

    /// The marks that `path` may have, those of now first.
    pub(super) fn of(&self, path: &str) -> Vec<Marks> {
        let now = self.now.get(path).copied().unwrap_or(USUAL);
        let others = self.of_sides.iter().copied().filter(|size| *size != now);
        let sizes = std::iter::once(now).chain(others);
        sizes.map(|size| Marks { size }).collect()
    }

    /// Whether the marks of any file can have more than one length.
    pub(super) fn are_many(&self) -> bool {
        let mut now = self.now.values();
        self.of_sides.len() > 1 || now.any(|size| *size != USUAL)
    }

    /// What a search for a line that starts or ends a conflict looks for, as `grep -E` spells it.
    pub(super) fn searched(&self) -> String {
        let sizes: BTreeSet<usize> = self
            .of_sides
            .iter()
            .chain(self.now.values())
            .copied()
            .collect();
        let each = sizes.into_iter().map(|size| {
            if size > LONGEST_COUNTED {
                format!("<{{{LONGEST_COUNTED}}}|>{{{LONGEST_COUNTED}}}")
            } else {
                format!("(<{{{size}}}|>{{{size}}})([[:space:]]|$)")
            }
        });
        format!("^({})", each.collect::<Vec<_>>().join("|"))
    }
}

const ATTRIBUTE: &str = "conflict-marker-size";

/// The length that `value` gives, where it is one.
fn length(value: &str) -> Option<usize> {
    value.parse().ok().filter(|size| *size > 0)
}

/// Every length that an attributes file of `sides` names, for whatever file: an older Git tells
/// nobody what the attributes of a commit give one.
fn given_in(repo_root: &Path, sides: &[Entries]) -> Result<BTreeSet<usize>, String> {
    let is_one = |path: &str| path.rsplit('/').next() == Some(".gitattributes");
    let entries = sides.iter().flatten();
    let entries = entries.filter(|(path, entry)| is_one(path) && entry.is_file());
    let ids: BTreeSet<&str> = entries.map(|(_, entry)| entry.id.as_str()).collect();
    if ids.is_empty() {
        return Ok(BTreeSet::new());
    }
    let asked = ids.iter().map(|id| format!("{id}\n")).collect();
    let files = Blobs::of(repo_root, asked, |_| LARGEST_PICTURE)?;
    let texts = ids.iter().filter_map(|id| files.text(id));
    let given = texts.flat_map(|text| {
        let words = text.split(u8::is_ascii_whitespace).map(readable);
        words.filter_map(|word| length(word.strip_prefix(ATTRIBUTE)?.strip_prefix('=')?))
    });
    Ok(given.collect())
}

fn given_now(repo_root: &Path, names: &[&str]) -> Result<HashMap<String, usize>, String> {
    if names.is_empty() {
        return Ok(HashMap::new());
    }
    let ask = ["check-attr", "-z", "--stdin", ATTRIBUTE];
    let stdin: Vec<u8> = names
        .iter()
        .flat_map(|name| [name.as_bytes(), b"\0"].concat())
        .collect();
    let answer = printed(repo_root, &ask, &stdin)?;
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    let mut found = HashMap::new();
    while let Some(name) = fields.next().filter(|name| !name.is_empty()) {
        let size = fields.nth(1);
        let size = size.ok_or_else(|| coded("git-command-failed", "check-attr"))?;
        found.insert(name, length(&size).unwrap_or(USUAL));
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MARKS: Marks = Marks { size: USUAL };

    #[test]
    fn a_heading_of_markdown_is_no_mark_and_either_end_alone_is() {
        assert!(!MARKS.are_in(b"Heading\n=======\ntext\n"));
        assert!(!MARKS.are_in(b"<<<<<<\n<<<<<<<<\n<<<<<<<x\n"));
        assert!(MARKS.are_in(b"text\n>>>>>>> side\n"));
        assert!(MARKS.are_in(b"<<<<<<< HEAD\r\ntext\r\n"));
        assert!(!Marks { size: 20 }.are_in(b"<<<<<<< HEAD\n"));
    }

    /// `grep -E` refuses a larger count, and with it the whole search.
    #[test]
    fn no_length_asks_a_search_for_a_count_it_refuses() {
        let lengths = Lengths {
            of_sides: [USUAL, 1000].into(),
            now: HashMap::from([("a.txt".to_string(), 20)]),
        };
        let expected = "^((<{7}|>{7})([[:space:]]|$)|(<{20}|>{20})([[:space:]]|$)|<{200}|>{200})";
        assert_eq!(lengths.searched(), expected);
        let sizes = |path| {
            lengths
                .of(path)
                .iter()
                .map(|it| it.size)
                .collect::<Vec<_>>()
        };
        assert_eq!(sizes("a.txt"), [20, 7, 1000]);
        assert_eq!(sizes("b.txt"), [7, 1000]);
    }

    #[test]
    fn a_text_is_the_same_under_another_name_that_git_gives_the_side() {
        let written = "a\n<<<<<<< HEAD:old.txt\nx\n=======\ny\n>>>>>>> 1a2b\n";
        let is_same = |edit: [&str; 2]| {
            let here = written.replace(edit[0], edit[1]);
            assert_ne!(here, written);
            let is_gits = |sign, name: &str| match sign {
                Sign::Ours => name == "ours",
                Sign::Common => false,
                Sign::Theirs => name == "side",
            };
            MARKS.are_all_that_differs(written.as_bytes(), here.as_bytes(), is_gits)
        };
        for same in [["1a2b", "side"], ["HEAD:", "ours:"]] {
            assert!(is_same(same), "{same:?}");
        }
        for edit in [
            ["1a2b", "side, but see below"],
            ["1a2b", "ours"],
            [">>>>>>> 1a2b", ">>>>>>>"],
            ["old.txt", "new.txt"],
            ["HEAD", "side"],
            ["=======", "======= note"],
            ["x\n", "x!\n"],
            ["1a2b\n", "1a2b"],
        ] {
            assert!(!is_same(edit), "{edit:?}");
        }
    }

    #[test]
    fn the_common_text_is_under_no_side_and_marks_that_do_not_pair_give_none() {
        let text = "a\n<<<<<<< H\nx\n||||||| 1a\nold\n=======\ny\n>>>>>>> s\nb\n";
        let places = MARKS.sides(text).unwrap();
        let expected = Place {
            line: 2,
            ours: vec!["x"],
            theirs_line: 7,
            theirs: vec!["y"],
            end: 8,
        };
        assert_eq!(places, [expected]);
        let half_edited = [
            "<<<<<<< H\nx\ny\n>>>>>>> s\n",
            "x\n=======\ny\n>>>>>>> s\n",
            "<<<<<<< H\nx\n=======\ny\n",
            "<<<<<<< H\n<<<<<<< H\nx\n=======\ny\n>>>>>>> s\n",
            "<<<<<<< H\nTitle\n=======\nx\n=======\ny\n>>>>>>> s\n",
            "no mark\n",
        ];
        for text in half_edited {
            assert_eq!(MARKS.sides(text), None, "{text}");
        }
    }
}
