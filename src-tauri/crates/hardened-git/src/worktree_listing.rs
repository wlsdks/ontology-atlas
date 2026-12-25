//! What `git worktree list` says, from a Git of any age.

const ASKED: [&str; 4] = ["worktree", "list", "--porcelain", "-z"];
const FIELDS: [&str; 7] = [
    "worktree", "HEAD", "branch", "detached", "bare", "locked", "prunable",
];

/// The fields of `git worktree list --porcelain -z`, each ended by a NUL. A Git before 2.36, as
/// Ubuntu 22.04 has, refuses `-z`: it is asked for lines, and its first refusal stands when one of
/// them is no field, which a folder with a line break in its name would leave.
pub fn worktree_listing<E>(ask: impl Fn(&[&str]) -> Result<String, E>) -> Result<String, E> {
    ask(&ASKED).or_else(|refusal| {
        let [asked @ .., _nul] = ASKED;
        match ask(&asked) {
            Ok(lines) if lines.lines().all(is_field) => Ok(lines.replace('\n', "\0")),
            _ => Err(refusal),
        }
    })
}

fn is_field(line: &str) -> bool {
    let name = line.split(' ').next().unwrap_or_default();
    line.is_empty() || FIELDS.contains(&name)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Git that takes no `-z` and prints `lines`.
    fn before_2_36(lines: &str) -> impl Fn(&[&str]) -> Result<String, &'static str> {
        move |args| match args.last() {
            Some(&"-z") => Err("unknown switch `z'"),
            _ => Ok(lines.to_string()),
        }
    }

    #[test]
    fn an_older_git_is_read_as_a_newer_one_is() {
        let listing = worktree_listing(before_2_36(
            "worktree /a b\nHEAD 1\nbranch refs/heads/main\n\nworktree /c\nHEAD 2\ndetached\nlocked\n\n",
        ));
        assert_eq!(
            listing.unwrap(),
            "worktree /a b\0HEAD 1\0branch refs/heads/main\0\0worktree /c\0HEAD 2\0detached\0locked\0\0"
        );
    }

    #[test]
    fn a_folder_whose_name_breaks_the_line_is_not_guessed_at() {
        let listing = worktree_listing(before_2_36("worktree /a\nb\nHEAD 1\ndetached\n\n"));
        assert_eq!(listing, Err("unknown switch `z'"));
    }

    #[test]
    fn a_newer_git_is_asked_once() {
        let asked = std::cell::Cell::new(0);
        let listing = worktree_listing(|args| {
            asked.set(asked.get() + 1);
            assert_eq!(args, ASKED);
            Ok::<_, ()>("worktree /a\nb\0bare\0\0".into())
        });
        assert_eq!(
            (listing.unwrap().as_str(), asked.get()),
            ("worktree /a\nb\0bare\0\0", 1)
        );
    }
}
