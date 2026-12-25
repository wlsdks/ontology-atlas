//! Markdown links written from the folder of the note that holds them, `[Cart](../capabilities/cart.md)`:
//! the note one points at, and how one to another note is written.

fn folder_of(slug: &str) -> &str {
    slug.rfind('/')
        .map_or("", |at| slug.get(..at).unwrap_or_default())
}

/// The slug a Markdown link `target` in the note `referrer` points at, resolved from its folder.
pub(crate) fn resolved_link(target: &str, referrer: &str) -> String {
    let relative = target.strip_prefix("./").unwrap_or(target);
    let folder = folder_of(referrer);
    let joined = if folder.is_empty() {
        relative.to_string()
    } else {
        format!("{folder}/{relative}")
    };
    let mut stack: Vec<&str> = Vec::new();
    for part in joined.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                stack.pop();
            }
            other => stack.push(other),
        }
    }
    let path = stack.join("/");
    path.strip_suffix(".md").unwrap_or(&path).to_string()
}

/// The link from the note `referrer` to the note `to`, relative to the referrer's folder.
pub(crate) fn relative_link(referrer: &str, to: &str) -> String {
    let from: Vec<&str> = folder_of(referrer)
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    let parts: Vec<&str> = to.split('/').collect();
    let mut common = 0;
    while common < from.len() && common + 1 < parts.len() && from.get(common) == parts.get(common) {
        common += 1;
    }
    let ups = std::iter::repeat_n("..", from.len() - common);
    let rest = parts.get(common..).unwrap_or_default().iter().copied();
    format!("{}.md", ups.chain(rest).collect::<Vec<_>>().join("/"))
}
