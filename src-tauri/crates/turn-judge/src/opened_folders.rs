use confined_files::without_invisible_characters;

const SEPARATORS: [char; 2] = ['/', '\\'];

/// The folders the person opened, as text: the vault, and the project it stands in when the person
/// opened that too. An agent names a path in either system's spelling, so both separators count.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpenedFolders {
    vault: String,
    project: Option<String>,
}

impl OpenedFolders {
    pub fn new(vault: &str, project: Option<&str>) -> Self {
        Self {
            vault: vault.to_string(),
            project: project.map(|project| without_end(project).to_string()),
        }
    }

    /// As it was named, so an edit compares with the path the agent wrote.
    pub(crate) fn vault(&self) -> &str {
        &self.vault
    }

    fn roots(&self) -> impl Iterator<Item = &str> {
        let vault = Some(without_end(&self.vault)).filter(|vault| !vault.is_empty());
        let project = vault.and(self.project.as_deref());
        vault
            .into_iter()
            .chain(project.filter(|project| !project.is_empty()))
    }

    /// The names `path` has below the vault as they are written; `None` when it is not below it.
    pub(crate) fn names_below_the_vault<'a>(&self, path: &'a str) -> Option<Vec<&'a str>> {
        let root = Some(without_end(&self.vault)).filter(|root| !root.is_empty())?;
        let rest = below(root, path)?;
        Some(parts(rest).filter(|name| !name.is_empty()).collect())
    }

    /// Whether `path` is one of the folders themselves. A folder inside one is not: a link could
    /// lead out of it.
    pub(crate) fn is_one(&self, path: &str) -> bool {
        !hides_a_character(path) && self.roots().any(|root| root == without_end(path))
    }

    /// Whether `path` is relative, or absolute in one of the folders, and names neither `..`, a
    /// dot-prefixed part nor a hidden character.
    pub(crate) fn hold(&self, path: &str) -> bool {
        if path.is_empty() || path != trimmed(path) || hides_a_character(path) || climbs(path) {
            return false;
        }
        if is_relative(path) {
            return !parts(path).any(|part| part.starts_with('.') && part != ".");
        }
        self.roots().any(|root| {
            below(root, path).is_some_and(|rest| !parts(rest).any(|part| part.starts_with('.')))
        })
    }
}

pub(crate) fn parts(path: &str) -> impl Iterator<Item = &str> {
    path.split(SEPARATORS)
}

pub(crate) fn climbs(path: &str) -> bool {
    parts(path).any(|part| part == "..")
}

pub(crate) fn hides_a_character(text: &str) -> bool {
    without_invisible_characters(text).len() != text.len()
}

/// As the MCP server's JavaScript ancestor and the page trim: a byte-order mark is a space there and
/// a next-line is not.
pub(crate) fn trimmed(text: &str) -> &str {
    text.trim_matches(|one: char| one == '\u{feff}' || (one.is_whitespace() && one != '\u{85}'))
}

fn without_end(path: &str) -> &str {
    path.trim_end_matches(SEPARATORS)
}

pub(crate) fn is_relative(path: &str) -> bool {
    let names_a_drive =
        matches!(path.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());
    !path.starts_with(['/', '\\', '~']) && !names_a_drive
}

/// What `path` names below `root`; empty for the root itself.
fn below<'a>(root: &str, path: &'a str) -> Option<&'a str> {
    let rest = without_end(path).strip_prefix(root)?;
    (rest.is_empty() || rest.starts_with(SEPARATORS)).then_some(rest)
}
