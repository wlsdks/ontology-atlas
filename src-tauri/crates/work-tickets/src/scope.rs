//! What a ticket names as the place it may or may not change.

use confined_files::{composed_name, without_invisible_characters};
use secret_text::mask_secrets;

const LONGEST: usize = 200;
/// The top of the repository, and so all of it.
const EVERYTHING: &str = "./";
/// The folders of a map that its concepts' slugs begin with.
const MAP_FOLDERS: [&str; 6] = [
    "capabilities",
    "documents",
    "domains",
    "elements",
    "project",
    "projects",
];

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Scope {
    /// The slug of a concept of the map.
    Concept(String),
    /// The slug of a concept the map does not have any more, by which it has another one now.
    LostConcept(String),
    /// From the top of the repository; a folder written as one ends in `/`.
    Path(String),
}

impl Scope {
    /// `None` for what names no place of a repository: nothing, a way out of it, a pattern with more than
    /// all of a folder at its end, far too long a text, or one with a token in it.
    pub fn of(text: &str) -> Option<Self> {
        let written = composed_name(text.trim()).replace('\\', "/");
        let is_plain = |one: char| !one.is_control() && one != '`';
        if written.is_empty() || !written.chars().all(is_plain) || mask_secrets(&written) != written
        {
            return None;
        }
        let is_folder = ["/", "/.", "/*", "/**"]
            .iter()
            .any(|end| written.ends_with(end))
            || ["*", "**", "."].contains(&written.as_str());
        if written.starts_with('/') && written != "/" || begins_with_a_drive(&written) {
            return None;
        }
        let mut parts: Vec<&str> = written
            .split('/')
            .filter(|part| !part.is_empty() && *part != ".")
            .collect();
        while parts.last().is_some_and(|last| ["*", "**"].contains(last)) {
            parts.pop();
        }
        // What else a pattern would leave out nothing here can tell.
        if parts
            .iter()
            .any(|part| *part == ".." || part.contains(['*', '?']))
        {
            return None;
        }
        let Some((first, below)) = parts.split_first() else {
            return Some(Self::Path(EVERYTHING.to_string()));
        };
        let mut place = parts.join("/");
        if place.chars().count() > LONGEST {
            return None;
        }
        let is_slug = !is_folder && !below.is_empty() && !below.iter().any(|it| it.contains('.'));
        if is_slug && MAP_FOLDERS.contains(first) {
            return Some(Self::Concept(place));
        }
        if is_folder {
            place.push('/');
        }
        Some(Self::Path(place))
    }

    /// One end of a line between two places. `None` also for a name with a character nobody sees, which could
    /// pass for another place, and for one too long to be a place, before anything else of it is read.
    pub fn of_line(text: &str) -> Option<Self> {
        // One more for the `/` of a folder.
        let is_short = text.chars().nth(LONGEST + 1).is_none();
        if !is_short || without_invisible_characters(text) != text {
            return None;
        }
        Self::of(text)
    }

    pub fn text(&self) -> &str {
        match self {
            Self::Concept(text) | Self::LostConcept(text) | Self::Path(text) => text,
        }
    }

    /// Whether the file at `path`, from the top of the repository, lies in it. Which files a concept has
    /// only its map knows, so a concept covers none here.
    pub fn covers(&self, path: &str) -> bool {
        let Self::Path(place) = self else {
            return false;
        };
        let path = composed_name(path);
        let folder = place.strip_suffix('/').unwrap_or(place);
        place == EVERYTHING
            || path
                .strip_prefix(folder)
                .is_some_and(|below| below.is_empty() || below.starts_with('/'))
    }

    /// Whether the two name a place in common.
    pub(crate) fn meets(&self, other: &Self) -> bool {
        self.shared(other).is_some()
    }

    /// The place both name: the narrower of the two.
    fn shared<'a>(&'a self, other: &'a Self) -> Option<&'a str> {
        let is_lost = |scope: &Self| matches!(scope, Self::LostConcept(_));
        if is_lost(self) || is_lost(other) {
            return None;
        }
        let is_concept = |scope: &Self| matches!(scope, Self::Concept(_));
        if is_concept(self) || is_concept(other) {
            return (self == other).then_some(self.text());
        }
        if self.covers(other.text().trim_end_matches('/')) || self.text() == EVERYTHING {
            Some(other.text())
        } else if other.covers(self.text().trim_end_matches('/')) || other.text() == EVERYTHING {
            Some(self.text())
        } else {
            None
        }
    }
}

/// `C:` or `C:/…`, a whole path of Windows. It is none on any system, so that a ticket reads the same on each.
fn begins_with_a_drive(written: &str) -> bool {
    match written.as_bytes() {
        [letter, b':'] | [letter, b':', b'/', ..] => letter.is_ascii_alphabetic(),
        _ => false,
    }
}

/// The places that `one` and `other` both name, each once and in the order of `one`; as many
/// comparisons as the one has places times the other's.
pub fn shared_places(one: &[Scope], other: &[Scope]) -> Vec<String> {
    let mut shared: Vec<String> = Vec::new();
    for place in one
        .iter()
        .flat_map(|mine| other.iter().filter_map(|theirs| mine.shared(theirs)))
    {
        if !shared.iter().any(|known| known == place) {
            shared.push(place.to_string());
        }
    }
    shared
}

#[cfg(test)]
mod tests {
    use super::*;

    fn places(texts: &[&str]) -> Vec<Scope> {
        texts.iter().filter_map(|text| Scope::of(text)).collect()
    }

    #[test]
    fn a_place_is_read_however_an_agent_writes_it() {
        let path = |text: &str| Some(Scope::Path(text.to_string()));
        for (written, read) in [
            ("src/widgets/menu-bar/", path("src/widgets/menu-bar/")),
            ("./src/a.ts", path("src/a.ts")),
            ("src/widgets/**", path("src/widgets/")),
            ("src//widgets/*", path("src/widgets/")),
            ("src\\widgets\\a.ts", path("src/widgets/a.ts")),
            ("**", path("./")),
            (".", path("./")),
            ("/", path("./")),
            ("README.md", path("README.md")),
            (
                "capabilities/menu-bar",
                Some(Scope::Concept("capabilities/menu-bar".into())),
            ),
            ("elements/icon.tsx", path("elements/icon.tsx")),
            ("elements/", path("elements/")),
            ("", None),
            ("../other", None),
            ("src/../../other", None),
            ("src/api/*.ts", None),
            ("src/**/a.ts", None),
            ("src/a?.ts", None),
            ("app/[id]/page.tsx", path("app/[id]/page.tsx")),
            ("/Users/x/shop/src", None),
            ("D:\\shop\\src\\a.ts", None),
            ("d:/shop/src/", None),
            ("C:\\", None),
            ("C:", None),
            ("\\\\?\\D:\\shop\\src", None),
            ("\\\\server\\shop\\src", None),
            ("src/a:/b.ts", path("src/a:/b.ts")),
            ("a`b", None),
            ("a\nb", None),
        ] {
            assert_eq!(Scope::of(written), read, "{written:?}");
            if let Some(read) = read {
                assert_eq!(Scope::of(read.text()), Some(read), "read back");
            }
        }
    }

    #[test]
    fn a_file_lies_in_a_folder_and_not_in_one_whose_name_begins_the_same() {
        let folder = Scope::Path("src/menu".into());
        assert!(folder.covers("src/menu"));
        assert!(folder.covers("src/menu/bar.ts"));
        assert!(!folder.covers("src/menu-bar.ts"));
        assert!(Scope::Path("./".into()).covers("anything/at.all"));
        assert!(!Scope::Concept("capabilities/a".into()).covers("capabilities/a"));
        let korean = Scope::Path("문서/".into());
        assert!(korean.covers(&confined_files::decomposed_name("문서/가.md")));
    }

    #[test]
    fn two_scopes_share_the_narrower_place_once() {
        let one = places(&[
            "src/menu/",
            "capabilities/a",
            "docs/x.md",
            "src/menu/bar.ts",
        ]);
        let other = places(&[
            "src/menu/bar.ts",
            "capabilities/a",
            "capabilities/b",
            "docs",
        ]);
        assert_eq!(
            shared_places(&one, &other),
            ["src/menu/bar.ts", "capabilities/a", "docs/x.md"]
        );
        assert!(shared_places(&one, &places(&["src/menus/"])).is_empty());
        assert_eq!(shared_places(&places(&["."]), &places(&["a/b"])), ["a/b"]);
    }
}
