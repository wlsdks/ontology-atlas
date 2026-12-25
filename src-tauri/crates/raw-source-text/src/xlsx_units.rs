//! An XLSX as the rows of its sheets: `s<n>r<m>`, where `n` counts sheets in workbook order and `m`
//! is the row's own number in the sheet. Cells are joined with ` | ` so a row reads as one line;
//! shared strings are resolved and a formula gives its cached value.

use std::borrow::Cow;
use std::collections::HashMap;
use std::ops::ControlFlow;

use answer_format::whitespace::{collapse_whitespace, trim};

use crate::citable_unit::{Unit, UnitKind, UnitPlace};
use crate::office_xml::{
    Node, PartStop, ReadStop,
    Vocabulary::{OfficeRelationships, PackageRelationships, Sheet},
    Walked, walk,
};
use crate::unit_sink::UnitSink;
use crate::units_error::UnitsError;
use crate::zip_archive::{UNPACK_BUDGET_BYTES, ZipArchive};

struct SheetEntry {
    number: usize,
    name: String,
    relationship_id: String,
}

/// The workbook's sheets that carry a name and a non-empty `r:id`, numbered in order.
fn sheets_of(workbook_xml: &str) -> (Vec<SheetEntry>, Option<ReadStop>) {
    let mut sheets = Vec::new();
    let walked = walk::<()>(workbook_xml, |node| {
        if let Node::Open(tag) | Node::Empty(tag) = node
            && tag.name.is(Sheet, "sheet")
        {
            let name = tag.attribute(None, "name");
            let id = tag
                .attribute(Some(OfficeRelationships), "id")
                .filter(|id| !id.is_empty());
            if let (Some(name), Some(relationship_id)) = (name, id) {
                sheets.push(SheetEntry {
                    number: sheets.len() + 1,
                    name,
                    relationship_id,
                });
            }
        }
        ControlFlow::Continue(())
    });
    (sheets, walked.stop())
}

/// The part path of each relationship, by its id; a later relationship with the same id wins.
fn targets_of(relationships_xml: &str) -> (HashMap<String, String>, Option<ReadStop>) {
    let mut targets = HashMap::new();
    let walked = walk::<()>(relationships_xml, |node| {
        if let Node::Open(tag) | Node::Empty(tag) = node
            && tag.name.is(PackageRelationships, "Relationship")
        {
            let id = tag.attribute(None, "Id");
            let target = tag
                .attribute(None, "Target")
                .filter(|target| !target.is_empty());
            if let (Some(id), Some(target)) = (id, target) {
                targets.insert(id, target);
            }
        }
        ControlFlow::Continue(())
    });
    (targets, walked.stop())
}

/// The text of each `<si>` in order, an empty `<si/>` holding its place. How a Japanese word is
/// pronounced (`<rPh>`) is no part of what the cell shows.
fn shared_strings_of(shared_xml: &str) -> (Vec<String>, Option<ReadStop>) {
    let mut shared = Vec::new();
    let mut open: Option<String> = None;
    let mut in_pronunciation = false;
    let walked = walk::<()>(shared_xml, |node| {
        match node {
            Node::Open(tag) if tag.name.is(Sheet, "rPh") => in_pronunciation = true,
            Node::Close(name) if name.is(Sheet, "rPh") => in_pronunciation = false,
            Node::Open(tag) if tag.name.is(Sheet, "si") => {
                open.get_or_insert_with(String::new);
            }
            Node::Empty(tag) if tag.name.is(Sheet, "si") && open.is_none() => {
                shared.push(String::new());
            }
            Node::Close(name) if name.is(Sheet, "si") => shared.extend(open.take()),
            Node::Text(text) if !in_pronunciation => {
                if let Some(item) = open.as_mut() {
                    item.push_str(text);
                }
            }
            _ => {}
        }
        ControlFlow::Continue(())
    });
    (shared, walked.stop())
}

/// `target` below `xl/`: a leading `/` and a leading `xl/` are dropped.
fn sheet_part(target: &str) -> String {
    let target = target.strip_prefix('/').unwrap_or(target);
    format!("xl/{}", target.strip_prefix("xl/").unwrap_or(target))
}

/// Which of a cell's children text is being read from.
enum Reading {
    Nothing,
    Value,
    Inline,
    /// How the inline text is pronounced, which the cell does not show.
    Pronunciation,
}

/// A `<c>` as it is read: its type, and the text of its first `<v>` and its first `<is>`.
struct OpenCell {
    cell_type: Option<String>,
    value: Option<String>,
    inline: Option<String>,
    reading: Reading,
}

impl OpenCell {
    fn new(cell_type: Option<String>) -> Self {
        Self {
            cell_type: cell_type.filter(|cell_type| !cell_type.is_empty()),
            value: None,
            inline: None,
            reading: Reading::Nothing,
        }
    }

    /// What the cell holds before its whitespace is collapsed. A shared string is borrowed, so a
    /// row of cells that all name one megabyte of text costs the cells, not the megabytes.
    fn text(self, shared: &[String]) -> Cow<'_, str> {
        match self.cell_type.as_deref() {
            Some("s") => {
                let index = self.value.unwrap_or_default();
                let digits: String = trim(&index)
                    .chars()
                    .take_while(char::is_ascii_digit)
                    .collect();
                Cow::Borrowed(
                    digits
                        .parse::<usize>()
                        .ok()
                        .and_then(|index| shared.get(index))
                        .map_or("", String::as_str),
                )
            }
            Some("inlineStr") => Cow::Owned(self.inline.unwrap_or_default()),
            _ => Cow::Owned(self.value.unwrap_or_default()),
        }
    }
}

/// A numbered `<row>` as it is read. Its cells stop at the last one with text: an empty cell is
/// only counted until a cell with text follows it, so a row of empty cells costs no memory.
struct OpenRow<'s> {
    number: String,
    cells: Vec<Cow<'s, str>>,
    empty_cells: usize,
    cell: Option<OpenCell>,
}

impl<'s> OpenRow<'s> {
    fn push(&mut self, cell: Cow<'s, str>) {
        if trim(&cell).is_empty() {
            self.empty_cells += 1;
            return;
        }
        self.cells
            .extend(std::iter::repeat_n(Cow::Borrowed(""), self.empty_cells));
        self.empty_cells = 0;
        self.cells.push(cell);
    }
}

/// The digits of a row's `r`, as written; a row without them is not read.
fn row_number(number: Option<String>) -> Option<String> {
    number.filter(|number| !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()))
}

const CELL_SEPARATOR: &str = " | ";

/// The text of a row of cells: each collapsed, the empty ones at the end already dropped, the rest
/// joined with ` | `. Only a row inside the window is ever joined.
fn row_text(cells: &[Cow<'_, str>]) -> String {
    // In one buffer: a row may hold as many megabytes as a read unpacks.
    let mut joined = String::new();
    for (at, cell) in cells.iter().enumerate() {
        if at > 0 {
            joined.push_str(CELL_SEPARATOR);
        }
        joined.push_str(&collapse_whitespace(trim(cell)));
    }
    let text = trim(&joined);
    if text.len() == joined.len() {
        return joined;
    }
    text.to_string()
}

/// The characters of a row before its cells are joined, counted with the separators. A row past
/// what one read may unpack is refused, however many cells name the same shared string.
fn row_size(cells: &[Cow<'_, str>]) -> usize {
    cells.iter().fold(0_usize, |size, cell| {
        size.saturating_add(cell.len())
            .saturating_add(CELL_SEPARATOR.len())
    })
}

/// Offers a row that has a cell with text, or refuses one past what a read may unpack.
fn offer_row(
    sheet: &SheetEntry,
    row: &OpenRow<'_>,
    collector: &mut impl UnitSink,
) -> ControlFlow<UnitsError> {
    let anchor = || format!("s{}r{}", sheet.number, row.number);
    if row.cells.is_empty() {
        return ControlFlow::Continue(());
    }
    let size = row_size(&row.cells);
    if size > UNPACK_BUDGET_BYTES {
        return ControlFlow::Break(UnitsError::RowPastBudget { anchor: anchor() });
    }
    if !collector.has_room_for(size) {
        return ControlFlow::Continue(());
    }
    collector.offer(|| Unit {
        anchor: anchor(),
        place: UnitPlace::Sheet(sheet.name.clone()),
        text: row_text(&row.cells),
        kind: UnitKind::Row,
    });
    ControlFlow::Continue(())
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub(crate) fn offer_xlsx_units(
    archive: &mut ZipArchive<'_>,
    only_sheet: Option<usize>,
    collector: &mut impl UnitSink,
    stops: &mut Vec<PartStop>,
) -> Result<(), UnitsError> {
    let mut note_stop = |stop: Option<ReadStop>, part: &str, kind: &str| {
        stops.extend(stop.map(|stop| stop.in_part(part, kind)));
    };
    let workbook = archive
        .unpack("xl/workbook.xml")?
        .ok_or(UnitsError::MissingPart {
            part: "xl/workbook.xml",
        })?;
    let (sheets, stop) = sheets_of(&String::from_utf8_lossy(&workbook));
    note_stop(stop, "xl/workbook.xml", "the workbook part");
    let relationships = archive
        .unpack("xl/_rels/workbook.xml.rels")?
        .map_or_default(|bytes| String::from_utf8_lossy(&bytes).into_owned());
    let (targets, stop) = targets_of(&relationships);
    note_stop(
        stop,
        "xl/_rels/workbook.xml.rels",
        "the workbook's relationships part",
    );
    let (shared, stop) = archive
        .unpack("xl/sharedStrings.xml")?
        .map_or_default(|bytes| shared_strings_of(&String::from_utf8_lossy(&bytes)));
    note_stop(stop, "xl/sharedStrings.xml", "the shared strings part");
    for sheet in sheets {
        if only_sheet.is_some_and(|wanted| wanted != sheet.number) {
            continue;
        }
        let target = targets
            .get(&sheet.relationship_id)
            .cloned()
            .unwrap_or_else(|| format!("worksheets/sheet{}.xml", sheet.number));
        let part = sheet_part(&target);
        let Some(bytes) = archive.unpack(&part)? else {
            continue;
        };
        let xml = String::from_utf8_lossy(&bytes);
        let mut row: Option<OpenRow<'_>> = None;
        let walked = walk(&xml, |node| {
            match node {
                Node::Open(tag) if tag.name.is(Sheet, "row") => {
                    if row.is_none() {
                        row = row_number(tag.attribute(None, "r")).map(|number| OpenRow {
                            number,
                            cells: Vec::new(),
                            empty_cells: 0,
                            cell: None,
                        });
                    }
                }
                Node::Close(name) if name.is(Sheet, "row") => {
                    if let Some(row) = row.take() {
                        return offer_row(&sheet, &row, collector);
                    }
                }
                Node::Open(tag) if tag.name.is(Sheet, "c") => {
                    if let Some(row) = row.as_mut() {
                        row.cell
                            .get_or_insert_with(|| OpenCell::new(tag.attribute(None, "t")));
                    }
                }
                Node::Empty(tag) if tag.name.is(Sheet, "c") => {
                    if let Some(row) = row.as_mut().filter(|row| row.cell.is_none()) {
                        row.push(Cow::Borrowed(""));
                    }
                }
                Node::Close(name) if name.is(Sheet, "c") => {
                    if let Some(row) = row.as_mut()
                        && let Some(cell) = row.cell.take()
                    {
                        row.push(cell.text(&shared));
                    }
                }
                Node::Open(tag) => {
                    if let Some(cell) = row.as_mut().and_then(|row| row.cell.as_mut()) {
                        if tag.name.is(Sheet, "v") && cell.value.is_none() {
                            cell.value = Some(String::new());
                            cell.reading = Reading::Value;
                        } else if tag.name.is(Sheet, "is") && cell.inline.is_none() {
                            cell.inline = Some(String::new());
                            cell.reading = Reading::Inline;
                        } else if tag.name.is(Sheet, "rPh")
                            && matches!(cell.reading, Reading::Inline)
                        {
                            cell.reading = Reading::Pronunciation;
                        }
                    }
                }
                Node::Close(name) => {
                    if let Some(cell) = row.as_mut().and_then(|row| row.cell.as_mut()) {
                        match cell.reading {
                            Reading::Value if name.is(Sheet, "v") => {
                                cell.reading = Reading::Nothing;
                            }
                            Reading::Inline if name.is(Sheet, "is") => {
                                cell.reading = Reading::Nothing;
                            }
                            Reading::Pronunciation if name.is(Sheet, "rPh") => {
                                cell.reading = Reading::Inline;
                            }
                            _ => {}
                        }
                    }
                }
                Node::Text(text) => {
                    if let Some(cell) = row.as_mut().and_then(|row| row.cell.as_mut()) {
                        let into = match cell.reading {
                            Reading::Value => cell.value.as_mut(),
                            Reading::Inline => cell.inline.as_mut(),
                            Reading::Nothing | Reading::Pronunciation => None,
                        };
                        if let Some(into) = into {
                            into.push_str(text);
                        }
                    }
                }
                Node::Empty(_) => {}
            }
            ControlFlow::Continue(())
        });
        match walked {
            Walked::Broke(refused) => return Err(refused),
            Walked::Stopped(stop) => note_stop(Some(stop), &part, "a worksheet part"),
            Walked::Whole => {}
        }
    }
    Ok(())
}
