//! The bounds every request about a note's Git history shares: which slugs the page may name and
//! how many one request may ask about.

/// Bounds the notes one request asks Git about.
pub(super) const MAX_FRESHNESS_SLUGS: usize = 64;

/// A slug the page sent that names a note under the vault: no parent step, root, backslash or NUL.
pub(super) fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && !slug.contains("..")
        && !slug.starts_with('/')
        && !slug.contains(['\\', '\0'])
}
