//! What `.gitattributes` and its like say of the changed files.

use std::collections::HashMap;
use std::path::Path;

use super::{ended_by_nul, printed};
use shown_changes::held_files::readable;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(super) struct Attributes {
    pub(super) filter: Option<String>,
    pub(super) is_never_compared: bool,
    /// How long the marks of a conflict are.
    pub(super) marker: Option<usize>,
    /// Every one that is set, since any may change how Git counts the lines.
    all: Vec<(String, String)>,
}

/// By name, the attributes of the files among `names` that have any.
pub(super) fn attributes(
    repo_root: &Path,
    names: &[String],
) -> Result<HashMap<String, Attributes>, String> {
    let names = ended_by_nul(names.iter().map(String::as_str));
    let answer = printed(repo_root, &["check-attr", "-z", "--stdin", "--all"], &names)?;
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    let mut found: HashMap<String, Attributes> = HashMap::new();
    while let (Some(name), Some(attribute), Some(value)) =
        (fields.next(), fields.next(), fields.next())
    {
        let of_file = found.entry(name).or_default();
        match attribute.as_str() {
            "filter" => of_file.filter = Some(value.clone()),
            "diff" => of_file.is_never_compared = value == "unset",
            "conflict-marker-size" => {
                of_file.marker = value.parse().ok().filter(|size| *size > 0);
            }
            _ => {}
        }
        of_file.all.push((attribute, value));
    }
    Ok(found)
}
