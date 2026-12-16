//! Setting or removing whole keys, as a patch does, when their lines hold text no reader gives back.
//!
//! A key whose lines are all read is written as `document_edit` writes it. One that holds more is
//! changed by its entries: an entry that stays keeps its lines, comments included, a new one gets a
//! line, and one that goes takes its own line alone. A comment that still goes (it was on a line that
//! is replaced, or its key is removed) is given back with its line number. Text a read does not show
//! at all (a block text in a map, words under an item, a list where the reader finds a text) is
//! never dropped: the patch is refused and says the line.

use std::ops::Range;

use answer_format::whitespace::trim;
use vault_document::Document;
use vault_document::frontmatter::{
    Line, block_text_end, entry_parts, indentation, is_block_indicator, is_structural,
};
use vault_document::schema::GRAPH_ARRAY_KEYS;

use crate::comments::{self, TakenText};
use crate::document_edit::{EditRefusal, KeyChange, apply, framed};
use crate::held_value::{BlockEntry, HeldNote, HeldValue, NoteLines, Written};
use crate::serialized_frontmatter::{entry_text, flow_value, key_text};
use crate::setting::Setting;
use crate::value_edit::{
    Emptied, Kept, LineEdit, edit_list, emptied, only_changing, with_edits, with_key_line,
};

/// A file after a patch of its keys.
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
    let mut text = original.clone();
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
        taken.retain(|comment| older.iter().all(|held| held.line != comment.line));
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
                self.map(&document, &held, entries, members, read.as_ref())?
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
        let no_item = |entries: &[BlockEntry]| {
            under
                .iter()
                .filter(|line| is_structural(line.text))
                .find(|line| entries.iter().all(|entry| entry.line.start != line.start))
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
                .or_else(|| no_item(entries)),
            Written::BlockMap(entries) => entries
                .iter()
                .find_map(|entry| {
                    if let Some(text) = self.block_text(document, entry) {
                        return Some(text);
                    }
                    (!is_shown(entry, entries, read)).then(|| no_entry(entry.line.start))
                })
                .or_else(|| {
                    under
                        .iter()
                        .find(|line| is_structural(line.text) && entry_parts(line.text).is_none())
                        .map(|line| no_entry(line.start))
                }),
            Written::FlowMap(members) => {
                let shown = member_count(read);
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

    fn block_text(&self, document: &Document, entry: &BlockEntry) -> Option<Unread> {
        let has_text = is_block_indicator(&entry.value)
            && HeldNote::of_entry(document, entry) != one_line_note(entry);
        has_text.then(|| {
            let shown = answer_format::json::quote(&entry.value);
            let mut beside = self.names_under(entry);
            beside.dedup();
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
        if let Some(entry) = entries
            .iter()
            .find(|entry| entry.has_lines_under && !wanted.contains(&entry.name))
        {
            return Err(self.refused(held, self.words_under(entry)));
        }
        let is_set = GRAPH_ARRAY_KEYS.contains(&self.key);
        let after = if is_set {
            let keep = |name: &str| {
                if wanted.iter().any(|wanted| wanted == name) {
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
        let mut free: Vec<Option<&BlockEntry>> = entries.iter().map(Some).collect();
        let order: Vec<Result<usize, &String>> = wanted
            .iter()
            .map(|name| {
                let at = free
                    .iter()
                    .position(|entry| entry.is_some_and(|entry| entry.name == *name))
                    .ok_or(name)?;
                if let Some(entry) = free.get_mut(at) {
                    *entry = None;
                }
                Ok(at)
            })
            .collect();
        if let Some(entry) = free.iter().flatten().find(|entry| entry.has_lines_under) {
            return Err(self.refused(held, self.words_under(entry)));
        }
        let mut above: Vec<String> = Vec::with_capacity(entries.len());
        let mut carried = String::new();
        let mut cursor = held.key_line.end;
        for (entry, left) in entries.iter().zip(&free) {
            carried.push_str(piece(cursor..entry.line.start));
            cursor = entry.end;
            if left.is_some() {
                carried.push_str(piece(entry.line.end..entry.end));
                above.push(String::new());
            } else {
                above.push(std::mem::take(&mut carried));
            }
        }
        carried.push_str(piece(cursor..held.lines.end));
        let first = entries
            .first()
            .map_or("", |entry| piece(entry.line.clone()));
        let mark = first.split('-').next().unwrap_or_default();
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
                    let ending = document.line_ending();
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

    /// The block map set to `members`, each on its own line; a new one comes last.
    fn map(
        &self,
        document: &Document,
        held: &HeldValue,
        entries: &[BlockEntry],
        members: &[(String, Setting)],
        read: Option<&Setting>,
    ) -> Result<String, EditRefusal> {
        let ending = document.line_ending();
        let wanted = |name: &str| value_of(members, name);
        let is_as_read = |name: &str| {
            wanted(name).is_some() && wanted(name) == read.and_then(|read| read.member(name))
        };
        let mark = entries.first().map_or("", |entry| {
            let line = self.text.get(entry.line.clone()).unwrap_or_default();
            let depth = line.len() - line.trim_start().len();
            line.get(..depth).unwrap_or_default()
        });
        let mut lines = Vec::new();
        let mut named: Vec<String> = Vec::new();
        let mut expected: Vec<(String, Setting)> = Vec::new();
        let mut left = 0;
        for entry in entries {
            let under = self.names_under(entry);
            named.push(entry.name.clone());
            named.extend(under.iter().cloned());
            if !is_shown(entry, entries, read) {
                let is_older = read.and_then(|read| read.member(&entry.name)).is_some();
                if is_older && wanted(&entry.name).is_none() {
                    return Err(
                        self.refused(held, self.written_twice(&entry.name, entry.line.start))
                    );
                }
                left += 1;
                continue;
            }
            let stays = is_as_read(&entry.name) && under.iter().all(|name| is_as_read(name));
            let block = self.block_text(document, entry);
            let is_its_text = block.is_some()
                && wanted(&entry.name).and_then(Setting::as_text)
                    == Some(HeldNote::of_entry(document, entry).text.as_str())
                && under
                    .iter()
                    .all(|name| wanted(name).is_none() || is_as_read(name));
            if stays || is_its_text {
                left += 1;
                for name in std::iter::once(&entry.name).chain(&under) {
                    if let Some(value) = read.and_then(|read| read.member(name)) {
                        expected.push((name.clone(), value.clone()));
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
            let text = wanted(&entry.name).map_or_else(String::new, |value| {
                left += 1;
                format!("{mark}{}{ending}", member_line(&entry.name, value))
            });
            lines.push(LineEdit {
                range: entry.line.clone(),
                text,
            });
        }
        let at = entries.last().map_or(held.key_line.end, |entry| entry.end);
        for (name, value) in members.iter().filter(|(name, _)| !named.contains(name)) {
            left += 1;
            lines.push(LineEdit {
                range: at..at,
                text: format!("{mark}{}{ending}", member_line(name, value)),
            });
        }
        let edited = with_edits(self.text, lines);
        let after = if left == 0 {
            emptied(&edited, self.key, "{}", Emptied::EmptyValue)
        } else {
            edited
        };
        expected.extend(
            members
                .iter()
                .filter(|(name, _)| value_of(&expected, name).is_none())
                .cloned()
                .collect::<Vec<_>>(),
        );
        self.when(self.reads_members(&after, &expected), after)
    }

    /// The `{ name: value }` line set to `members`, with what it holds beside its members last.
    fn flow_map(
        &self,
        held: &HeldValue,
        written: &[String],
        members: &[(String, Setting)],
        read: Option<&Setting>,
    ) -> Result<String, EditRefusal> {
        let mut next: Vec<String> = members
            .iter()
            .map(|(name, value)| member_line(name, value))
            .collect();
        for member in written {
            let name = entry_parts(member).map(|(name, _)| name);
            match name.filter(|name| read.and_then(|read| read.member(name)).is_some()) {
                None => next.push(member.clone()),
                Some(name) => {
                    let times = written
                        .iter()
                        .filter_map(|other| entry_parts(other))
                        .filter(|(other, _)| *other == name)
                        .count();
                    if times > 1 {
                        return Err(self.refused(held, self.written_twice(&name, held.lines.start)));
                    }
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
        member_count(read.as_ref()) == expected.len()
            && expected.iter().all(|(name, value)| {
                read.as_ref().and_then(|read| read.member(name)) == Some(value)
            })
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

    /// The members the reader finds on the lines under `entry`, which it takes for members beside it.
    fn names_under(&self, entry: &BlockEntry) -> Vec<String> {
        let under = self.text.get(entry.line.end..entry.end).unwrap_or_default();
        Line::all(under)
            .iter()
            .filter(|line| is_structural(line.text))
            .filter_map(|line| entry_parts(line.text))
            .map(|(name, _)| name)
            .collect()
    }
}

fn value_of<'a>(members: &'a [(String, Setting)], name: &str) -> Option<&'a Setting> {
    members
        .iter()
        .find(|(held, _)| held == name)
        .map(|(_, value)| value)
}

fn member_count(read: Option<&Setting>) -> usize {
    match read {
        Some(Setting::Map(members)) => members.len(),
        _ => 0,
    }
}

fn member_line(name: &str, value: &Setting) -> String {
    format!("{}: {}", key_text(name), flow_value(value))
}

fn is_one_line(setting: &Setting) -> bool {
    entry_text("key", setting, "\n").is_some_and(|text| !text.contains('\n'))
}

/// The note a block with no text under it would be.
fn one_line_note(entry: &BlockEntry) -> HeldNote {
    HeldNote {
        name: entry.name.clone(),
        text: String::new(),
        lines: NoteLines::Block,
    }
}

/// Whether the value a read gives for the name of `entry` is the one on its line: the reader refuses
/// some names, and gives the last of two members of one name.
fn is_shown(entry: &BlockEntry, entries: &[BlockEntry], read: Option<&Setting>) -> bool {
    let last = entries.iter().rfind(|other| other.name == entry.name);
    last == Some(entry) && read.and_then(|read| read.member(&entry.name)).is_some()
}
