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
