//! What `git worktree list` says, from a Git of any age.

const ASKED: [&str; 4] = ["worktree", "list", "--porcelain", "-z"];

/// The fields of `git worktree list --porcelain -z`, each ended by a NUL. A Git before 2.36, as
/// Ubuntu 22.04 has, refuses `-z`: where `has_refused` says that Git ran and refused, it is asked for
/// lines. The refusal stands when they are not whole records, as a line break in a folder's name leaves
/// them: read as one, half a record would hide the branch that is checked out there.
pub fn worktree_listing<E>(
    ask: impl Fn(&[&str]) -> Result<String, E>,
    has_refused: impl Fn(&E) -> bool,
) -> Result<String, E> {
    ask(&ASKED).or_else(|refusal| {
        if !has_refused(&refusal) {
            return Err(refusal);
        }
        let [asked @ .., _nul] = ASKED;
        match ask(&asked) {
            Ok(lines) if are_whole_records(&lines) => Ok(lines.replace('\n', "\0")),
            _ => Err(refusal),
        }
    })
}

fn are_whole_records(lines: &str) -> bool {
    lines
        .strip_suffix("\n\n")
        .is_some_and(|records| records.split("\n\n").all(is_whole_record))
}

/// `worktree`, then `HEAD` or `bare`, then only what may follow those.
fn is_whole_record(record: &str) -> bool {
    let mut names = record
        .split('\n')
        .map(|line| line.split(' ').next().unwrap_or_default());
    names.next() == Some("worktree")
        && matches!(names.next(), Some("HEAD" | "bare"))
        && names.all(|name| matches!(name, "branch" | "detached" | "locked" | "prunable"))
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
        let listing = worktree_listing(
            before_2_36(
                "worktree /a b\nHEAD 1\nbranch refs/heads/main\n\nworktree /c\nHEAD 2\ndetached\nlocked\n\n",
            ),
            |_| true,
        );
        assert_eq!(
            listing.unwrap(),
            "worktree /a b\0HEAD 1\0branch refs/heads/main\0\0worktree /c\0HEAD 2\0detached\0locked\0\0"
        );
    }

    #[test]
    fn a_folder_whose_name_breaks_the_line_is_not_guessed_at() {
        for name in [
            "/a\nb",
            "/a\n",
            "/a\n\n",
            "/a\nbranch x",
            "/a\nHEAD 1",
            "/a\nlocked",
        ] {
            let lines = format!("worktree {name}\nHEAD 1\nbranch refs/heads/kept\n\n");
            let listing = worktree_listing(before_2_36(&lines), |_| true);
            assert_eq!(listing, Err("unknown switch `z'"), "{name:?}");
        }
    }

    #[test]
    fn a_listing_cut_short_is_not_read() {
        for lines in [
            "",
            "worktree /a\nHEAD 1\nbranch refs/hea",
            "worktree /a\n\n",
        ] {
            assert!(
                worktree_listing(before_2_36(lines), |_| true).is_err(),
                "{lines:?}"
            );
        }
    }

    #[test]
    fn a_git_that_did_not_answer_is_not_asked_again() {
        let asked = std::cell::Cell::new(0);
        let late = |_: &[&str]| {
            asked.set(asked.get() + 1);
            Err("late")
        };
        assert_eq!(worktree_listing(late, |why| *why != "late"), Err("late"));
        assert_eq!(asked.get(), 1);
    }

    #[test]
    fn a_newer_git_is_asked_once() {
        let asked = std::cell::Cell::new(0);
        let listing = worktree_listing(
            |args| {
                asked.set(asked.get() + 1);
                assert_eq!(args, ASKED);
                Ok::<_, ()>("worktree /a\nb\0bare\0\0".into())
            },
            |()| true,
        );
        assert_eq!(
            (listing.unwrap().as_str(), asked.get()),
            ("worktree /a\nb\0bare\0\0", 1)
        );
    }
}
