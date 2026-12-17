const PACKAGED: &str = "ontology/";

/// The note an address names: the one it spells, the one that moved from there, or the one whose
/// slug differs only by the `ontology/` a packaged vault puts in front. An address that names none
/// is answered as written.
pub fn document_address(
    slug: &str,
    moved_to: Option<&str>,
    is_listed: impl Fn(&str) -> bool,
) -> String {
    if is_listed(slug) {
        return slug.to_string();
    }
    if let Some(moved) = moved_to.filter(|moved| is_listed(moved)) {
        return moved.to_string();
    }
    let other = match slug.strip_prefix(PACKAGED) {
        Some(local) => local.to_string(),
        None => format!("{PACKAGED}{slug}"),
    };
    if is_listed(&other) {
        other
    } else {
        slug.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_finds_its_note_as_written_where_it_moved_or_beside_the_packaged_prefix() {
        let listed = |slug: &str| ["a", "new", "ontology/b", "c"].contains(&slug);
        for (slug, moved_to, found) in [
            ("a", Some("new"), "a"),
            ("old", Some("new"), "new"),
            ("old", Some("gone"), "old"),
            ("b", None, "ontology/b"),
            ("ontology/c", None, "c"),
            ("ontology/x", None, "ontology/x"),
        ] {
            assert_eq!(document_address(slug, moved_to, listed), found, "{slug}");
        }
    }
}
