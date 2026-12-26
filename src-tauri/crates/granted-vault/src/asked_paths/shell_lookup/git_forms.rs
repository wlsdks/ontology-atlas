//! The forms of Git that Claude Code itself takes for reads. A table alone: it starts nothing.

const GIT_DIFF_FLAGS: &[&str] = &[
    "--",
    "-p",
    "--patch",
    "--no-patch",
    "-s",
    "--stat",
    "--shortstat",
    "--numstat",
    "--name-only",
    "--name-status",
    "--summary",
    "--cached",
    "--staged",
    "--no-color",
    "--color",
    "--word-diff",
    "--unified",
    "--ignore-all-space",
    "--ignore-space-change",
    "--diff-filter",
    "--find-renames",
    "-w",
    "-b",
    "-M",
];

/// Forms of Git that read, each with the only flags it takes here. `-<number>` passes for those that count.
pub(super) const GIT_READS: &[(&str, &[&str])] = &[
    (
        "status",
        &[
            "--",
            "-s",
            "-b",
            "-sb",
            "-u",
            "-uno",
            "-uall",
            "--short",
            "--branch",
            "--porcelain",
            "--untracked-files",
            "--ignored",
            "--no-color",
        ],
    ),
    ("diff", GIT_DIFF_FLAGS),
    ("show", GIT_DIFF_FLAGS),
    ("log", GIT_DIFF_FLAGS),
    ("shortlog", GIT_LOG_FLAGS),
    ("rev-parse", super::GIT_REV_PARSE_FLAGS),
    (
        "ls-tree",
        &[
            "-r",
            "-t",
            "-d",
            "-l",
            "-z",
            "--name-only",
            "--name-status",
            "--full-tree",
            "--full-name",
            "--long",
            "--abbrev",
        ],
    ),
    ("blame", &["--", "-w", "-L", "--date"]),
    (
        "ls-files",
        &[
            "--",
            "-m",
            "-o",
            "-d",
            "-c",
            "-s",
            "--modified",
            "--others",
            "--deleted",
            "--cached",
            "--stage",
            "--exclude-standard",
        ],
    ),
];

/// These name a branch or a remote to make one, so they pass with these flags alone. `remote -v` prints an
/// address, which may hold a password.
pub(super) const GIT_LISTS: &[(&str, &[&str])] = &[
    (
        "branch",
        &[
            "-a",
            "-r",
            "-v",
            "-vv",
            "-av",
            "--all",
            "--remotes",
            "--list",
            "--show-current",
            "--verbose",
            "--no-color",
        ],
    ),
    ("remote", &[]),
];

/// No patch, stat or signature flag: those run diff drivers, text conversion or GPG.
pub(super) const GIT_LOG_FLAGS: &[&str] = &[
    "--",
    "--oneline",
    "--graph",
    "--decorate",
    "--no-decorate",
    "--all",
    "--reverse",
    "--no-merges",
    "--merges",
    "--first-parent",
    "--abbrev-commit",
    "--name-only",
    "--name-status",
    "--format",
    "--pretty",
    "--date",
    "--relative-date",
    "--since",
    "--until",
    "--after",
    "--before",
    "--author",
    "--committer",
    "--grep",
    "--all-match",
    "-i",
    "--regexp-ignore-case",
    "--max-count",
    "--skip",
    "-n",
    "--no-color",
    "--topo-order",
    "--date-order",
    "-s",
    "-e",
    "--summary",
    "--numbered",
    "--email",
];

/// `-20` or `-n20`.
pub(super) fn is_count_flag(flag: &str) -> bool {
    let digits = flag
        .strip_prefix("-n")
        .or_else(|| flag.strip_prefix('-'))
        .unwrap_or_default();
    !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit())
}
