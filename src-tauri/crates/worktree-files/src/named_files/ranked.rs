//! Which names fit what is typed, and in which order.

use confined_files::folded_name;

/// So many of the best are put in order, as some of them may be deleted by now.
const PUT_IN_ORDER: usize = 200;

/// The best first.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Fit {
    /// Right in the folder that is typed with its `/`.
    FolderIn,
    FileIn,
    HiddenIn,
    /// Its name begins so.
    NameBegins {
        letters: usize,
    },
    PartBegins {
        letters: usize,
    },
    PathHolds {
        letters: usize,
    },
}

/// O(names) for each call, and no more than `PUT_IN_ORDER` of them are sorted.
pub(super) fn best<'names>(
    names: &'names [String],
    typed: &str,
) -> impl Iterator<Item = &'names str> {
    let typed = folded_name(typed);
    let mut fitting: Vec<(Fit, &str)> = names
        .iter()
        .filter_map(|name| Some((fit_of(name, &typed)?, name.as_str())))
        .collect();
    if fitting.len() > PUT_IN_ORDER {
        fitting.select_nth_unstable(PUT_IN_ORDER);
        fitting.truncate(PUT_IN_ORDER);
    }
    fitting.sort_unstable();
    fitting.into_iter().map(|(_, name)| name)
}

/// `typed` is folded.
fn fit_of(path: &str, typed: &str) -> Option<Fit> {
    let folded = folded_name(path);
    if typed.is_empty() || typed.ends_with('/') {
        let rest = folded.strip_prefix(typed)?;
        let name = rest.strip_suffix('/').unwrap_or(rest);
        let is_right_in = !name.is_empty() && !name.contains('/');
        return is_right_in.then_some(if name.starts_with('.') {
            Fit::HiddenIn
        } else if path.ends_with('/') {
            Fit::FolderIn
        } else {
            Fit::FileIn
        });
    }
    let at = folded.find(typed)?;
    let letters = folded.chars().count();
    let whole = folded.strip_suffix('/').unwrap_or(&folded);
    let name_at = whole.rfind('/').map_or(0, |slash| slash + 1);
    // Of `src/ma` the name is `ma`: what stands before it is on the way there.
    let typed_name_at = typed.rfind('/').map_or(0, |slash| slash + 1);
    let mut found = folded.match_indices(typed).map(|(at, _)| at);
    if found.clone().any(|at| at + typed_name_at == name_at) {
        return Some(Fit::NameBegins { letters });
    }
    let is_begun_from_the_top = at == 0 && typed_name_at > 0;
    let is_part =
        is_begun_from_the_top || found.any(|at| at > name_at && is_part_begun(path, &folded, at));
    Some(if is_part {
        Fit::PartBegins { letters }
    } else {
        Fit::PathHolds { letters }
    })
}

/// Whether a word of the name begins at `at`: after a sign, or with a capital after a small letter.
fn is_part_begun(path: &str, folded: &str, at: usize) -> bool {
    let before = folded
        .get(..at)
        .and_then(|before| before.chars().next_back());
    let is_after_a_sign = before.is_none_or(|before| !before.is_alphanumeric());
    // Only letters of ASCII are sure to stand at the same place in both.
    let is_a_capital = path.is_ascii()
        && matches!(
            path.as_bytes().get(at.saturating_sub(1)..=at),
            Some([before, first]) if before.is_ascii_lowercase() && first.is_ascii_uppercase()
        );
    is_after_a_sign || is_a_capital
}
