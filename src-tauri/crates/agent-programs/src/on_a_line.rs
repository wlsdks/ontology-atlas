//! What of a call stands on its line of the conversation, whichever program makes it.

use serde_json::{Map, Value};

/// Of one text. More than a person reads there, and as long as a path may be.
const LONGEST: usize = 4 * 1024;

#[derive(Default)]
pub(crate) struct OnALine {
    /// Whether one of the texts is only its beginning.
    pub(crate) is_cut: bool,
}

impl OnALine {
    pub(crate) fn short(&mut self, text: &str) -> String {
        let end = text.floor_char_boundary(LONGEST);
        self.is_cut |= end < text.len();
        text.get(..end).unwrap_or_default().to_owned()
    }
}

/// The concepts that a call of Atlas's tools is about, by the names the map has for them.
pub(crate) fn concepts_named(input: &Map<String, Value>) -> Option<String> {
    const LISTS: [&str; 3] = ["concepts", "patches", "relations"];
    const NAMES: [&str; 8] = [
        "slug",
        "fromSlug",
        "intoSlug",
        "oldSlug",
        "newSlug",
        "from",
        "to",
        "projectSlug",
    ];
    let text = |of: &Map<String, Value>, name: &str| Some(of.get(name)?.as_str()?.to_owned());
    let listed = LISTS.iter().filter_map(|list| input.get(*list)?.as_array());
    let rows = [input]
        .into_iter()
        .chain(listed.flatten().filter_map(Value::as_object));
    let named = rows.flat_map(|row| {
        let names: Vec<String> = NAMES.iter().filter_map(|name| text(row, name)).collect();
        if names.is_empty() {
            text(row, "title").into_iter().collect()
        } else {
            names
        }
    });
    let named: Vec<String> = named.collect();
    (!named.is_empty()).then(|| named.join(", "))
}
