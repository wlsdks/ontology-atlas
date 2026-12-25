use std::collections::HashSet;
use std::path::Path;

use crate::filters::Filters;
use crate::git::{Git, NoAnswer, fields};

/// What `.gitattributes` and its like say of files that changed.
#[derive(Debug, Default)]
pub(crate) struct Attributes {
    /// These pass through a filter.
    pub(crate) filtered: HashSet<String>,
    /// The repository says that no lines of these are compared.
    pub(crate) never_compared: HashSet<String>,
}

impl Attributes {
    pub(crate) fn of<'n>(
        git: &Git,
        folder: &Path,
        names: impl Iterator<Item = &'n str>,
        filters: &Filters,
    ) -> Result<Self, NoAnswer> {
        let names: Vec<u8> = names
            .flat_map(|name| name.bytes().chain(std::iter::once(0)))
            .collect();
        let mut found = Self::default();
        if names.is_empty() {
            return Ok(found);
        }
        let asked = ["check-attr", "-z", "--stdin", "filter", "diff"];
        let printed = git.printed(folder, &asked, Some(&names))?;
        let mut fields = fields(&printed);
        while let (Some(name), Some(attribute), Some(value)) =
            (fields.next(), fields.next(), fields.next())
        {
            match (attribute.as_str(), value.as_str()) {
                ("filter", filter) if filters.holds(filter) => {
                    found.filtered.insert(name);
                }
                ("diff", "unset") => {
                    found.never_compared.insert(name);
                }
                _ => {}
            }
        }
        Ok(found)
    }
}
