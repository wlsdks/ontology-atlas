//! Setting or removing whole keys, as a patch does, when their lines hold text no reader gives back.
//!
//! A key whose lines are all read is written as `document_edit` writes it. One that holds more is
//! changed by its entries: an entry that stays keeps its lines, comments included, a new one gets a
//! line, and one that goes takes its own line alone. A comment that still goes (it was on a line that
//! is replaced, or its key is removed) is given back with its line number. Text a read does not show
//! at all (a block text in a map, words under an item, a list where the reader finds a text) is
//! never dropped: the patch is refused and says the line.

use std::collections::{HashMap, HashSet, VecDeque};
use std::ops::Range;

use answer_format::whitespace::trim;
use vault_document::Document;
use vault_document::frontmatter::{
    Line, block_text_end, entry_parts, indentation, is_block_indicator, is_structural,
};
use vault_document::schema::GRAPH_ARRAY_KEYS;

use crate::comments::{self, TakenText};
use crate::document_edit::{EditRefusal, KeyChange, apply, framed};
use crate::held_value::{
    BlockEntry, HeldNote, HeldValue, NoteLines, Written, has_text_under_its_name,
};
use crate::serialized_frontmatter::{entry_text, flow_value, key_text};
use crate::setting::Setting;
use crate::unread_text::{member_lines, shown_lines};
use crate::value_edit::{
    Emptied, Kept, LineEdit, edit_list, emptied, only_changing, with_edits, with_key_line,
};
use crate::work::each;

/// A file after a patch of its keys, or of its notes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatchedFrontmatter {
    pub text: String,
    /// What the file held before and no more, in the order of its lines.
    pub taken: Vec<TakenText>,
}

/// `raw` with `changes` applied in order, and the text that went with the values they replaced.
pub fn patch_frontmatter(
    raw: &str,
    changes: &[KeyChange],
) -> Result<PatchedFrontmatter, EditRefusal> {
    let original = framed(raw)?;
    let before = Document::from_text(&original);
    let mut text = original;
    for change in changes {
        let (key, setting) = match change {
            KeyChange::Set { key, value } => (key.as_str(), value),
            KeyChange::Remove { key } => (key.as_str(), &Setting::Null),
        };
        text = KeyPatch {
            text: &text,
            key,
            setting,
            line: first_line(&before, key),
        }
        .apply(change)?;
    }
    let mut taken = comments::taken(&before, &Document::from_text(&text));
    for change in changes {
        let (KeyChange::Set {
            key,
            value: Setting::Null,
        }
        | KeyChange::Remove { key }) = change
        else {
            continue;
        };
        let older = lines_of_older_values(&before, key);
        let given: HashSet<usize> = each(&older).map(|held| held.line).collect();
        taken.retain(|comment| !given.contains(&comment.line));
        taken.extend(older);
    }
    taken.sort_by_key(|held| held.line);
    Ok(PatchedFrontmatter { text, taken })
}

/// The number of the line `at` is on.
fn line_number(document: &Document, at: usize) -> usize {
    let above = document.raw().get(..at).unwrap_or_default();
    above.matches('\n').count() + 1
}

fn first_line(document: &Document, key: &str) -> usize {
    let at = document.entry_range(key).map_or(0, |range| range.start);
    line_number(document, at)
}

/// Every line of the values of `key` above the last one, which a removal takes too: the reader gives
/// the last value alone.
fn lines_of_older_values(document: &Document, key: &str) -> Vec<TakenText> {
    let mut lines = Vec::new();
    let mut rest = document.clone();
    while rest.times_written(key) > 1 {
        let Some(last) = rest.entry_range(key) else {
            break;
        };
        // Blank lines in its place keep every number above it.
        let blanks = "\n".repeat(
            rest.raw()
                .get(last.clone())
                .unwrap_or_default()
                .matches('\n')
                .count(),
        );
        let Some(without) = rest.with_range_replaced(last, &blanks) else {
            break;
        };
        rest = Document::from_text(&without);
        let Some(older) = rest.entry_range(key) else {
            break;
        };
        let first = line_number(&rest, older.start);
        let written = rest.raw().get(older).unwrap_or_default();
        lines.extend(
            Line::all(written)
                .iter()
                .enumerate()
                .filter(|(_, line)| !trim(line.text).is_empty())
                .map(|(index, line)| TakenText {
                    line: first + index,
                    text: line.text.trim_end().to_string(),
                }),
        );
    }
    lines
}

/// One key of a file and what a patch sets it to; `Null` removes it.
struct KeyPatch<'a> {
    text: &'a str,
    key: &'a str,
    setting: &'a Setting,
    /// The line of the key in the file as it was read, before the patch's earlier keys.
    line: usize,
}

/// Text under a key that a read does not show.
struct Unread {
    at: usize,
    what: String,
    instead: String,
}

impl KeyPatch<'_> {
    fn apply(&self, change: &KeyChange) -> Result<String, EditRefusal> {
        let document = Document::from_text(self.text);
        let plain = || Ok(apply(self.text, change));
        let Some(held) = HeldValue::of(&document, self.key) else {
            return plain();
        };
        let read = document.frontmatter().get(self.key).map(Setting::from);
        if read.as_ref() == Some(self.setting) {
            return plain();
        }
        let unread = self.unread(&document, &held, read.as_ref());
        let has_comments = comments::any_in(&document, &held.lines);
        let after = match (&held.written, self.setting) {
            _ if unread.is_none() && !has_comments => return plain(),
            (Written::BlockList(entries), Setting::List(items)) => {
                self.list(&document, &held, entries, items)?
            }
            (Written::BlockMap(entries), Setting::Map(members)) => {
                self.map(&document, &held, entries, members)?
            }
            (Written::FlowMap(written), Setting::Map(members)) if unread.is_some() => {
                self.flow_map(&held, written, members, read.as_ref())?
            }
            (Written::Blank, setting) if is_one_line(setting) => {
                with_key_line(self.text, &held, self.key, &flow_value(setting))
            }
            // Lines under a one-line value stay under the one that takes its place.
            (Written::Scalar, Setting::Text(_) | Setting::Number(_) | Setting::Bool(_))
            | (Written::FlowList, _)
                if is_one_line(self.setting) && !self.is_block_text(&document) =>
            {
                return plain();
            }
            _ => match unread {
                Some(unread) => return Err(self.refused(&held, unread)),
                None => return plain(),
            },
        };
        only_changing(self.text, after, self.key)
    }

    fn refused(&self, held: &HeldValue, unread: Unread) -> EditRefusal {
        let above = self
            .text
            .get(held.lines.start..unread.at)
            .unwrap_or_default();
        EditRefusal::Unread {
            key: self.key.to_string(),
            line: self.line + above.matches('\n').count(),
            what: unread.what,
            instead: unread.instead,
        }
    }

    fn is_block_text(&self, document: &Document) -> bool {
        self.written_value(document)
            .is_some_and(|value| is_block_indicator(&value))
    }

    fn written_value(&self, document: &Document) -> Option<String> {
        let line = self.text.get(document.entry_range(self.key)?)?;
        let (_, value) = entry_parts(line.lines().next()?)?;
        Some(value.to_string())
    }

    /// The first text of the key that a read does not show, comments aside.
    fn unread(
        &self,
        document: &Document,
        held: &HeldValue,
        read: Option<&Setting>,
    ) -> Option<Unread> {
        let key = self.key;
        let leave_out = || format!("Leave {key}: out of the patch to keep it");
        let written = self.text.get(held.lines.clone()).unwrap_or_default();
        let lines = Line::all_from(written, held.lines.start);
        let under = lines.get(1..).unwrap_or_default();
        let no_entry = |at: usize| Unread {
            at,
            what: format!("{key}: holds text that a read does not show"),
            instead: leave_out(),
        };
        let value = document.frontmatter().get(key);
        let first_not_shown = || {
            let shown: HashSet<usize> = shown_lines(document, value, held).into_iter().collect();
            each(under)
                .find(|line| is_structural(line.text) && !shown.contains(&line.start))
                .map(|line| no_entry(line.start))
        };
        let more_under = |from: usize| {
            let mut after = lines.iter().skip(from);
            let line = after.find(|line| is_structural(line.text))?;
            Some(Unread {
                at: line.start,
                what: format!("{key}: is read as one line and has more under it"),
                instead: leave_out(),
            })
        };
        match &held.written {
            Written::Blank => None,
            Written::BlockList(entries) => entries
                .iter()
                .find(|entry| entry.has_lines_under)
                .map(|entry| self.words_under(entry))
                .or_else(first_not_shown),
            Written::BlockMap(entries) => {
                let read_at = member_lines(value, under);
                each(entries)
                    .find_map(|entry| self.block_text(document, entry, &read_at))
                    .or_else(first_not_shown)
            }
            Written::FlowMap(members) => {
                let shown = members_of(read).len();
                let is_whole = members.len() <= shown;
                if is_whole {
                    more_under(1)
                } else {
                    Some(no_entry(held.key_line.start))
                }
            }
            Written::FlowList | Written::Scalar => {
                let start = match self.written_value(document) {
                    Some(value) => {
                        block_text_end(&lines, 1, indentation(&held.indentation), &value)
                            .unwrap_or(1)
                    }
                    None => 1,
                };
                more_under(start)
            }
        }
    }

    fn words_under(&self, entry: &BlockEntry) -> Unread {
        Unread {
            at: entry.line.end,
            what: format!(
                "{} in {}: has lines under it that a read does not show",
                entry.name, self.key
            ),
            instead: format!("Keep {} in the list", entry.name),
        }
    }

    fn block_text(
        &self,
        document: &Document,
        entry: &BlockEntry,
        read_at: &HashMap<String, usize>,
    ) -> Option<Unread> {
        has_text_under_its_name(document, entry).then(|| {
            let shown = answer_format::json::quote(&entry.value);
            let beside = self.names_under(entry, read_at);
            let as_read = if beside.is_empty() {
                String::new()
            } else {
                format!(" and {} as read", beside.join(", "))
            };
            Unread {
                at: entry.line.start,
                what: format!(
                    "{} in {}: holds a text of several lines that a read shows as {shown}",
                    entry.name, self.key
                ),
                instead: format!("Send {} as {shown}{as_read} to keep it", entry.name),
            }
        })
    }

    /// The list set to `items`. A relation list is a set: its entries keep their order.
    fn list(
        &self,
        document: &Document,
        held: &HeldValue,
        entries: &[BlockEntry],
        items: &[Setting],
    ) -> Result<String, EditRefusal> {
        let wanted: Vec<String> = items
            .iter()
            .map(|item| match item {
                Setting::Text(text) => text.clone(),
                other => other.display(),
            })
            .filter(|name| !name.is_empty())
            .collect();
        let wanted_names: HashSet<&str> = wanted.iter().map(String::as_str).collect();
        if let Some(entry) = each(entries)
            .find(|entry| entry.has_lines_under && !wanted_names.contains(entry.name.as_str()))
        {
            return Err(self.refused(held, self.words_under(entry)));
        }
        let is_set = GRAPH_ARRAY_KEYS.contains(&self.key);
        let after = if is_set {
            let keep = |name: &str| {
                if wanted_names.contains(name) {
                    Kept::Same
                } else {
                    Kept::Gone
                }
            };
            edit_list(self.text, self.key, &keep, &wanted, Emptied::EmptyValue)?
        } else {
            self.ordered_list(document, held, entries, &wanted)?
        };
        let reading = Document::from_text(&after);
        let mut read = reading
            .frontmatter()
            .list(self.key)
            .unwrap_or_default()
            .to_vec();
        let mut expected = wanted;
        if is_set {
            read.sort();
            read.dedup();
            expected.sort();
            expected.dedup();
        }
        self.when(read == expected, after)
    }

    fn when(&self, reads_as_sent: bool, after: String) -> Result<String, EditRefusal> {
        if reads_as_sent {
            Ok(after)
        } else {
            Err(EditRefusal::OtherLinesChange {
                key: self.key.to_string(),
            })
        }
    }

    /// The lines of `entries` in the order of `wanted`: each entry that stays with the lines above it
    /// since the entry before, and what was above one that goes above the next one.
    fn ordered_list(
        &self,
        document: &Document,
        held: &HeldValue,
        entries: &[BlockEntry],
        wanted: &[String],
    ) -> Result<String, EditRefusal> {
        let piece = |range: Range<usize>| self.text.get(range).unwrap_or_default();
        // The places of each name that no name sent has taken yet.
        let mut free: HashMap<&str, VecDeque<usize>> = HashMap::new();
        for (at, entry) in each(entries.iter().enumerate()) {
            free.entry(&entry.name).or_default().push_back(at);
        }
        let order: Vec<Result<usize, &String>> = each(wanted)
            .map(|name| {
                let places = free.get_mut(name.as_str());
                places.and_then(VecDeque::pop_front).ok_or(name)
            })
            .collect();
        let goes: HashSet<usize> = free.into_values().flatten().collect();
        if let Some((_, entry)) = each(entries.iter().enumerate())
            .find(|(at, entry)| entry.has_lines_under && goes.contains(at))
        {
            return Err(self.refused(held, self.words_under(entry)));
        }
        let mut above: Vec<String> = Vec::with_capacity(entries.len());
        let mut carried = String::new();
        let mut cursor = held.key_line.end;
        for (at, entry) in each(entries.iter().enumerate()) {
            carried.push_str(piece(cursor..entry.line.start));
            cursor = entry.end;
            if goes.contains(&at) {
                carried.push_str(piece(entry.line.end..entry.end));
                above.push(String::new());
            } else {
                above.push(std::mem::take(&mut carried));
            }
        }
        carried.push_str(piece(cursor..held.lines.end));
        let first = piece(held.first_entry_line(self.text));
        let mark = first.split('-').next().unwrap_or_default();
        let ending = document.line_ending();
        let mut under = String::new();
        for place in order {
            match place {
                Ok(at) => {
                    under.push_str(above.get(at).map_or("", String::as_str));
                    under.push_str(
                        entries
                            .get(at)
                            .map_or("", |entry| piece(entry.line.start..entry.end)),
                    );
                }
                Err(name) => {
                    let item = flow_value(&Setting::text(name));
                    under.push_str(&format!("{mark}- {item}{ending}"));
                }
            }
        }
        under.push_str(&carried);
        let edited = with_edits(
            self.text,
            vec![LineEdit {
                range: held.key_line.end..held.lines.end,
                text: under,
            }],
        );
        Ok(if wanted.is_empty() {
            emptied(&edited, self.key, "[]", Emptied::EmptyValue)
        } else {
            edited
        })
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    /// The block map set to `members`, each on its own line; a new one comes last. A line whose value a
    /// read does not give (a name that comes again below) stays, beside the one that it does.
    fn map(
        &self,
        document: &Document,
        held: &HeldValue,
        entries: &[BlockEntry],
        members: &[(String, Setting)],
    ) -> Result<String, EditRefusal> {
        let ending = document.line_ending();
        let value = document.frontmatter().get(self.key);
        let read = value.map(Setting::from);
        let (read, sent) = (by_name(members_of(read.as_ref())), by_name(members));
        let is_as_read = |name: &str| sent.contains_key(name) && sent.get(name) == read.get(name);
        let written = self.text.get(held.lines.clone()).unwrap_or_default();
        let lines_under = Line::all_from(written, held.lines.start);
        let read_at = member_lines(value, lines_under.get(1..).unwrap_or_default());
        let line_like = |line: &Range<usize>, name: &str, value: &Setting| {
            let line = self.text.get(line.clone()).unwrap_or_default();
            let column = line.len() - line.trim_start().len();
            let column = line.get(..column).unwrap_or_default();
            format!("{column}{}{ending}", member_line(name, value))
        };
        let mut lines = Vec::new();
        let mut named: HashSet<String> = HashSet::new();
        let mut expected: Vec<(String, Setting)> = Vec::new();
        let mut left = 0;
        // Whether a line put after the last entry that stays would be text of a note.
        let mut is_under_text = false;
        for entry in each(entries) {
            let under = self.names_under(entry, &read_at);
            named.insert(entry.name.clone());
            named.extend(under.iter().cloned());
            if read_at.get(&entry.name) != Some(&entry.line.start) {
                if read_at.contains_key(&entry.name) && !sent.contains_key(entry.name.as_str()) {
                    return Err(
                        self.refused(held, self.written_twice(&entry.name, entry.line.start))
                    );
                }
                left += 1;
                is_under_text = is_block_indicator(&entry.value);
                continue;
            }
            let stays = is_as_read(&entry.name) && under.iter().all(|name| is_as_read(name));
            let block = self.block_text(document, entry, &read_at);
            if stays
                || (block.is_some()
                    && Self::is_its_text(document, entry, &sent, &under, &is_as_read))
            {
                left += 1;
                is_under_text = is_block_indicator(&entry.value);
                for name in std::iter::once(&entry.name).chain(&under) {
                    if let Some(value) = read.get(name.as_str()) {
                        expected.push((name.clone(), (*value).clone()));
                    }
                }
                continue;
            }
            if let Some(text) = block {
                return Err(self.refused(held, text));
            }
            if entry.has_lines_under {
                return Err(self.refused(
                    held,
                    Unread {
                        at: entry.line.start,
                        what: format!(
                            "{} in {}: has lines under it that a read shows beside it",
                            entry.name, self.key
                        ),
                        instead: format!("Send {} and those lines as read", entry.name),
                    },
                ));
            }
            lines.push(match sent.get(entry.name.as_str()) {
                Some(value) => {
                    left += 1;
                    is_under_text = false;
                    LineEdit {
                        range: entry.line.clone(),
                        text: line_like(&entry.line, &entry.name, value),
                    }
                }
                None => LineEdit {
                    range: entry.line.start..if is_under_text {
                        entry.end
                    } else {
                        entry.line.end
                    },
                    text: String::new(),
                },
            });
        }
        let (last, at) = entries.last().map_or_else(
            || {
                let first = held.first_entry_line(self.text);
                (first.clone(), first.end)
            },
            |entry| (entry.line.clone(), entry.end),
        );
        for (name, value) in each(members).filter(|(name, _)| !named.contains(name)) {
            left += 1;
            lines.push(LineEdit {
                range: at..at,
                text: line_like(&last, name, value),
            });
        }
        let edited = with_edits(self.text, lines);
        let after = if left == 0 {
            emptied(&edited, self.key, "{}", Emptied::EmptyValue)
        } else {
            edited
        };
        let settled: HashSet<String> = expected.iter().map(|(name, _)| name.clone()).collect();
        expected.extend(
            each(members)
                .filter(|(name, _)| !settled.contains(name))
                .cloned(),
        );
        self.when(self.reads_members(&after, &expected), after)
    }

    /// Whether the text sent for `entry` is the whole of its note, with the members a read takes out
    /// of that text left out or as read.
    fn is_its_text(
        document: &Document,
        entry: &BlockEntry,
        sent: &HashMap<&str, &Setting>,
        under: &[String],
        is_as_read: &dyn Fn(&str) -> bool,
    ) -> bool {
        let note = HeldNote::of_entry(document, entry);
        note.lines == NoteLines::Block
            && sent
                .get(entry.name.as_str())
                .and_then(|value| value.as_text())
                == Some(note.text.as_str())
            && under
                .iter()
                .all(|name| !sent.contains_key(name.as_str()) || is_as_read(name))
    }

    /// The `{ name: value }` line set to `members`, with what it holds beside its members last.
    fn flow_map(
        &self,
        held: &HeldValue,
        written: &[String],
        members: &[(String, Setting)],
        read: Option<&Setting>,
    ) -> Result<String, EditRefusal> {
        let mut next: Vec<String> = each(members)
            .map(|(name, value)| member_line(name, value))
            .collect();
        let read = by_name(members_of(read));
        let mut seen: HashSet<String> = HashSet::new();
        for member in each(written) {
            let name = entry_parts(member).map(|(name, _)| name);
            match name.filter(|name| read.contains_key(name.as_str())) {
                None => next.push(member.clone()),
                Some(name) if seen.contains(&name) => {
                    return Err(self.refused(held, self.written_twice(&name, held.lines.start)));
                }
                Some(name) => {
                    seen.insert(name);
                }
            }
        }
        let after = with_key_line(
            self.text,
            held,
            self.key,
            &format!("{{ {} }}", next.join(", ")),
        );
        self.when(self.reads_members(&after, members), after)
    }

    fn reads_members(&self, after: &str, expected: &[(String, Setting)]) -> bool {
        let document = Document::from_text(after);
        let read = document.frontmatter().get(self.key).map(Setting::from);
        let is_map = matches!(read, Some(Setting::Map(_)));
        let read = by_name(members_of(read.as_ref()));
        is_map
            && read.len() == expected.len()
            && each(expected).all(|(name, value)| read.get(name.as_str()) == Some(&value))
    }

    fn written_twice(&self, name: &str, at: usize) -> Unread {
        Unread {
            at,
            what: format!(
                "{name} in {}: is written twice and a read shows the last one",
                self.key
            ),
            instead: format!("Send {name} as read to keep both"),
        }
    }

    /// The members a read gives from the lines under `entry`, as if they were beside it; `read_at` is
    /// where each member of the map is read.
    fn names_under(&self, entry: &BlockEntry, read_at: &HashMap<String, usize>) -> Vec<String> {
        let under = self.text.get(entry.line.end..entry.end).unwrap_or_default();
        Line::each_from(under, entry.line.end)
            .filter(|line| is_structural(line.text))
            .filter_map(|line| Some((entry_parts(line.text)?.0, line.start)))
            .filter(|(name, start)| read_at.get(name) == Some(start))
            .map(|(name, _)| name)
            .collect()
    }
}

fn by_name(members: &[(String, Setting)]) -> HashMap<&str, &Setting> {
    each(members)
        .map(|(name, value)| (name.as_str(), value))
        .collect()
}

fn members_of(read: Option<&Setting>) -> &[(String, Setting)] {
    match read {
        Some(Setting::Map(members)) => members,
        _ => &[],
    }
}

fn member_line(name: &str, value: &Setting) -> String {
    format!("{}: {}", key_text(name), flow_value(value))
}

fn is_one_line(setting: &Setting) -> bool {
    entry_text("key", setting, "\n").is_some_and(|text| !text.contains('\n'))
}
