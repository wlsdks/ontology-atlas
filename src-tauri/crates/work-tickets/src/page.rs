//! The text of a ticket's file, changed line by line: whatever a person wrote there, keys, headings and
//! lines this build does not know, stays word for word.

const FENCE: &str = "---";
const BYTE_ORDER_MARK: char = '\u{feff}';

/// The order a new key and a new heading are put in.
const KEYS: [&str; 22] = [
    "format",
    "number",
    "id",
    "written_by",
    "written",
    "began",
    "closed",
    "agent",
    "branch",
    "folder",
    "start",
    "base",
    "commit",
    "landed",
    "landed_at",
    "asked_is",
    "from",
    "mends",
    "seen_in",
    "may_change",
    "must_not_change",
    "concept_uids",
];
const HEADINGS: [&str; 11] = [
    "Asked",
    "Must not",
    "Done when",
    "Widened",
    "Went on",
    "Found",
    "Did",
    "Decided",
    "Left out",
    "Not checked",
    "Settled",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Page {
    /// Each with its line ending.
    lines: Vec<String>,
    ending: &'static str,
}

/// A line of a list, and what is indented below it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Bullet {
    pub(crate) text: String,
    pub(crate) below: Vec<String>,
    /// Its line, and the one behind its last.
    from: usize,
    to: usize,
}

impl Page {
    pub(crate) fn new(title: &str) -> Self {
        let lines = [FENCE, FENCE, &format!("# {title}")];
        Self {
            lines: lines.map(|line| format!("{line}\n")).to_vec(),
            ending: "\n",
        }
    }

    /// `None` for a text without a frontmatter.
    pub(crate) fn read(text: &str) -> Option<Self> {
        let lines: Vec<String> = text.split_inclusive('\n').map(str::to_string).collect();
        let is_windows = lines.first()?.ends_with("\r\n");
        let page = Self {
            lines,
            ending: if is_windows { "\r\n" } else { "\n" },
        };
        let first = page.line(0).trim_start_matches(BYTE_ORDER_MARK);
        (first == FENCE && page.end_of_keys().is_some()).then_some(page)
    }

    pub(crate) fn text(&self) -> String {
        self.lines.concat()
    }

    /// Line `at` without its ending.
    fn line(&self, at: usize) -> &str {
        self.lines.get(at).map_or("", |line| line.trim_end())
    }

    fn end_of_keys(&self) -> Option<usize> {
        (1..self.lines.len()).find(|at| self.line(*at) == FENCE)
    }

    fn insert(&mut self, at: usize, line: &str) {
        let at = at.min(self.lines.len());
        if let Some(before) = at.checked_sub(1).and_then(|at| self.lines.get_mut(at))
            && !before.ends_with('\n')
        {
            before.push_str(self.ending);
        }
        self.lines.insert(at, format!("{line}{}", self.ending));
    }

    fn keys(&self) -> impl Iterator<Item = (usize, &str, &str)> {
        let end = self.end_of_keys().unwrap_or(0);
        (1..end.max(1)).filter_map(|at| {
            let line = self.line(at);
            let (key, value) = line.split_once(':')?;
            let is_key = !key.is_empty() && !key.starts_with([' ', '\t', '-', '#']);
            is_key.then_some((at, key, value))
        })
    }

    fn key_at(&self, wanted: &str) -> Option<usize> {
        let mut keys = (1..self.lines.len()).take_while(|at| self.line(*at) != FENCE);
        keys.find(|at| {
            let value = self.line(*at).strip_prefix(wanted);
            value.is_some_and(|value| value.starts_with(':'))
        })
    }

    /// The value of a key, none where it is empty.
    pub(crate) fn value(&self, wanted: &str) -> Option<String> {
        let (_, _, value) = self.keys().find(|(_, key, _)| *key == wanted)?;
        unquoted(value).filter(|value| !value.is_empty())
    }

    /// The lines of the list below a key: where they begin and end, too.
    fn list_at(&self, wanted: &str) -> Option<(usize, usize)> {
        let from = self.key_at(wanted)? + 1;
        let end = self.end_of_keys()?;
        let is_item = |at: &usize| self.line(*at).trim_start().starts_with('-');
        let to = (from..end).find(|at| !is_item(at)).unwrap_or(end);
        Some((from, to))
    }

    pub(crate) fn list(&self, wanted: &str) -> Vec<String> {
        let items = self.items(wanted);
        items.filter(|item| !item.is_empty()).collect()
    }

    /// The items of a list one after the other, so that who wants only the first few reads no more.
    pub(crate) fn items(&self, wanted: &str) -> impl Iterator<Item = String> {
        let from = self.key_at(wanted).map_or(self.lines.len(), |at| at + 1);
        let below = (from..self.lines.len()).map(|at| self.line(at));
        let items = below.take_while(|line| *line != FENCE);
        let items = items.map_while(|line| line.trim_start().strip_prefix('-'));
        items.map(|item| unquoted(item).unwrap_or_default())
    }

    /// Where a key that is not there yet belongs.
    fn place_of_key(&self, wanted: &str) -> usize {
        let place = |key: &str| KEYS.iter().position(|known| *known == key);
        let own = place(wanted);
        let later = self.keys().find(|(_, key, _)| place(key) > own);
        let end = self.end_of_keys().unwrap_or(1);
        later.map_or(end, |(at, _, _)| at)
    }

    pub(crate) fn set(&mut self, key: &str, value: &str) {
        if self.value(key).as_deref() == Some(value) {
            return;
        }
        let line = format!("{key}: {}", quoted(value));
        let standing = self.key_at(key).and_then(|at| self.lines.get_mut(at));
        match standing {
            Some(standing) => *standing = format!("{line}{}", self.ending),
            None => self.insert(self.place_of_key(key), &line),
        }
    }

    pub(crate) fn remove(&mut self, key: &str) {
        if let Some(at) = self.key_at(key) {
            self.lines.remove(at);
        }
    }

    /// Adds what the list of `key` does not have yet.
    pub(crate) fn add_to_list(&mut self, key: &str, items: &[String]) {
        let standing = self.list(key);
        let new = items.iter().filter(|item| !standing.contains(item));
        let new: Vec<&String> = new.collect();
        if new.is_empty() {
            return;
        }
        if self.key_at(key).is_none() {
            self.insert(self.place_of_key(key), &format!("{key}:"));
        }
        for item in new {
            let end = self.list_at(key).map_or(1, |(_, to)| to);
            self.insert(end, &format!("  - {}", quoted(item)));
        }
    }

    fn body(&self) -> usize {
        self.end_of_keys().map_or(0, |end| end + 1)
    }

    pub(crate) fn title(&self) -> String {
        let mut lines = (self.body()..self.lines.len()).map(|at| self.line(at));
        let title = lines.find_map(|line| line.strip_prefix("# "));
        title.unwrap_or_default().trim().to_string()
    }

    pub(crate) fn set_title(&mut self, title: &str) {
        let ending = self.ending;
        let at = (self.body()..self.lines.len()).find(|at| self.line(*at).starts_with("# "));
        if let Some(line) = at.and_then(|at| self.lines.get_mut(at)) {
            *line = format!("# {title}{ending}");
        }
    }

    fn headings(&self) -> impl Iterator<Item = (usize, &str)> {
        (self.body()..self.lines.len())
            .filter_map(|at| Some((at, self.line(at).strip_prefix("## ")?.trim())))
    }

    /// The lines below a heading, up to the next of its rank.
    fn section(&self, heading: &str) -> Option<(usize, usize)> {
        let (at, _) = self.headings().find(|(_, name)| *name == heading)?;
        let is_end = |at: &usize| ["# ", "## "].iter().any(|h| self.line(*at).starts_with(h));
        let end = (at + 1..self.lines.len()).find(is_end);
        Some((at + 1, end.unwrap_or(self.lines.len())))
    }

    /// The words below a heading, as one line.
    pub(crate) fn words(&self, heading: &str) -> String {
        let (from, to) = self.section(heading).unwrap_or((0, 0));
        let lines = (from..to).flat_map(|at| self.line(at).split_whitespace());
        let words = lines.collect::<Vec<_>>().join(" ");
        match words.strip_prefix('\\') {
            Some(heading) if heading.starts_with('#') => heading.to_string(),
            _ => words,
        }
    }

    pub(crate) fn bullets(&self, heading: &str) -> Vec<Bullet> {
        let (from, to) = self.section(heading).unwrap_or((0, 0));
        let mut bullets: Vec<Bullet> = Vec::new();
        for at in from..to {
            let line = self.line(at);
            let is_below = line.starts_with([' ', '\t']);
            let item = ["- ", "* "].iter().find_map(|mark| line.strip_prefix(mark));
            match (item, bullets.last_mut()) {
                (Some(item), _) => bullets.push(Bullet {
                    text: item.trim().to_string(),
                    below: Vec::new(),
                    from: at,
                    to: at + 1,
                }),
                (None, Some(last)) if is_below => {
                    last.below.push(line.trim().to_string());
                    last.to = at + 1;
                }
                _ => {}
            }
        }
        bullets
    }

    /// Adds `line` as the last of a section, which is made where there is none.
    pub(crate) fn add(&mut self, heading: &str, line: &str) {
        if self.section(heading).is_none() {
            let place = |name: &str| HEADINGS.iter().position(|known| *known == name);
            let own = place(heading);
            let later = self.headings().find(|(_, name)| place(name) > own);
            let at = later.map_or(self.lines.len(), |(at, _)| at);
            self.insert(at, &format!("## {heading}"));
        }
        let (from, to) = self.section(heading).unwrap_or_default();
        let last = (from..to).rfind(|at| !self.line(*at).is_empty());
        self.insert(last.map_or(from, |at| at + 1), line);
    }

    /// Adds the words of a paragraph, which begin no heading of their own.
    pub(crate) fn add_words(&mut self, heading: &str, words: &str) {
        let escape = if words.starts_with('#') { "\\" } else { "" };
        self.add(heading, &format!("{escape}{words}"));
    }

    /// Puts `line` below `bullet`, behind what is there.
    pub(crate) fn add_below(&mut self, bullet: &Bullet, line: &str) {
        self.insert(bullet.to, &format!("  - {line}"));
    }

    /// Puts `mark` into the box of `bullet`; a line without one gets it.
    pub(crate) fn set_box(&mut self, bullet: &Bullet, mark: char) {
        let Some(line) = self.lines.get_mut(bullet.from) else {
            return;
        };
        let (start, rest) = line.split_at(2);
        let boxed = rest.trim_start();
        let is_boxed = boxed.starts_with('[') && boxed.chars().nth(2) == Some(']');
        let words = if is_boxed {
            boxed.chars().skip(3).collect::<String>()
        } else {
            format!(" {rest}")
        };
        *line = format!("{start}[{mark}]{words}");
    }
}

/// A value of YAML as it is written plain, where every reader takes it for the same text.
fn quoted(value: &str) -> String {
    let begins_plain = value.starts_with(|first: char| {
        first.is_alphabetic() || ['/', '.', '_'].contains(&first) || first.is_ascii_digit()
    });
    let is_plain = begins_plain
        && !value.contains(": ")
        && !value.contains(" #")
        && !value.ends_with([':', ' '])
        && !value.chars().any(char::is_control);
    if is_plain {
        value.to_string()
    } else {
        serde_json::Value::from(value).to_string()
    }
}

/// The text of a value, without a comment behind a plain one. `None` for a quoted one cut short.
fn unquoted(value: &str) -> Option<String> {
    let value = value.trim();
    if value.starts_with('"') {
        let mut read = serde_json::Deserializer::from_str(value).into_iter::<String>();
        return read.next()?.ok();
    }
    if let Some(rest) = value.strip_prefix('\'') {
        return rest.split_once('\'').map(|(text, _)| text.to_string());
    }
    let plain = value.split_once(" #").map_or(value, |(plain, _)| plain);
    let plain = if plain.starts_with('#') { "" } else { plain };
    Some(plain.trim_end().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_value_comes_back_as_it_went_in() {
        for value in [
            "feat/mac-heat",
            "/Users/x/My shop: old/#1",
            "a: b",
            "a #b",
            "C:\\shop",
            "- item",
            "'quoted'",
            "\"quoted\"",
            "가나다",
            "[x]",
            "ends:",
            "214",
        ] {
            let mut page = Page::new("t");
            page.set("folder", value);
            page.add_to_list("may_change", &[value.to_string()]);
            let page = Page::read(&page.text()).unwrap();
            assert_eq!(page.value("folder").as_deref(), Some(value));
            assert_eq!(page.list("may_change"), [value]);
        }
        assert_eq!(unquoted(" agent   # agent | person").unwrap(), "agent");
    }

    #[test]
    fn a_file_of_windows_keeps_its_line_endings_and_one_without_the_last_gets_it() {
        let text = "\u{feff}---\r\nformat: x\r\n---\r\n# A\r\n## Found\r\n- one";
        let mut page = Page::read(text).unwrap();
        page.add("Found", "- two");
        page.set("commit", "abc");
        assert_eq!(
            page.text(),
            "\u{feff}---\r\nformat: x\r\ncommit: abc\r\n---\r\n# A\r\n## Found\r\n- one\r\n- two\r\n"
        );
    }

    #[test]
    fn a_new_heading_and_a_new_key_stand_in_their_order() {
        let mut page = Page::new("t");
        for heading in ["Settled", "Found", "Asked", "Done when"] {
            page.add(heading, "- x");
        }
        page.set("landed", "a");
        page.set("began", "b");
        assert_eq!(
            page.text(),
            "---\nbegan: b\nlanded: a\n---\n# t\n## Asked\n- x\n## Done when\n- x\n## Found\n- x\n## Settled\n- x\n"
        );
    }

    #[test]
    fn a_line_goes_behind_the_last_one_and_above_the_blank_ones() {
        let mut page =
            Page::read("---\n---\n# t\n\n## Found\n\n- a\n  more\n\n\n## Mine\nx\n").unwrap();
        page.add("Found", "- b");
        assert_eq!(
            page.text(),
            "---\n---\n# t\n\n## Found\n\n- a\n  more\n- b\n\n\n## Mine\nx\n"
        );
    }

    #[test]
    fn words_that_look_like_a_heading_open_no_section() {
        let mut page = Page::new("t");
        page.add_words("Asked", "## Found");
        let page = Page::read(&page.text()).unwrap();
        assert_eq!(page.words("Asked"), "## Found");
        assert!(page.section("Found").is_none());
    }
}
