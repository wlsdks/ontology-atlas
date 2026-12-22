//! What the look names is what `git pull` itself would take away, whatever the settings: each case is
//! pulled by Git in a copy of the folder first.

use std::collections::BTreeMap;

use super::*;

mod drivers;

impl Pair {
    fn config(&self, key: &str, value: &str) {
        self.scratch.git(&["config", key, value]);
    }

    /// A copy of this folder in which Git itself has pulled, with the config of `with_own_config`.
    fn pulled_by_git(&self) -> PathBuf {
        let copy = self.here().with_file_name("copy");
        let folders = [self.here(), &copy];
        let copied = Command::new("cp").arg("-Rp").args(folders).status();
        assert!(copied.unwrap().success());
        let own = self.here().with_file_name(OWN_CONFIG);
        // The copied files are other files; Git must not take that for an edit.
        for args in [
            &["update-index", "-q", "--refresh"][..],
            &["pull", "-q", "--no-rebase"],
        ] {
            let mut git = Command::new("git");
            if own.exists() {
                git.env("GIT_CONFIG_GLOBAL", &own);
            }
            let out = git.args(args).current_dir(&copy).output();
            eprintln!(
                "{args:?}: {}",
                String::from_utf8_lossy(&out.unwrap().stderr)
            );
        }
        copy
    }

    /// Which of `names` Git's own pull takes away or changes, in a copy of this folder.
    fn taken_by_git(&self, names: &[&str]) -> Vec<String> {
        let copy = self.pulled_by_git();
        let is_taken = |name: &&&str| contents(self.here(), name) != contents(&copy, name);
        let taken = names.iter().filter(is_taken).map(ToString::to_string);
        let taken = taken.collect();
        fs::remove_dir_all(copy).unwrap();
        taken
    }

    #[track_caller]
    fn is_not_foreseen(&self, setting: &str) {
        let before = self.state();
        assert_eq!(self.pull(), Err(format!("pull-not-foreseeable: {setting}")));
        assert_eq!(before, self.state());
    }

    /// Git would take exactly `taken` of `names`, and Atlas stops and names them.
    #[track_caller]
    fn stops_where_git_takes(&self, names: &[&str], taken: &[&str]) {
        assert_eq!(self.taken_by_git(names), taken, "Git's own pull");
        self.stops_for(taken);
    }

    /// Git would leave every one of `names`, and Atlas pulls.
    #[track_caller]
    fn brings_beside(&self, names: &[&str], changed: usize) {
        assert_eq!(self.taken_by_git(names), Vec::<String>::new());
        let before: Vec<_> = names
            .iter()
            .map(|name| contents(self.here(), name))
            .collect();
        self.brings(changed);
        let after: Vec<_> = names
            .iter()
            .map(|name| contents(self.here(), name))
            .collect();
        assert_eq!(before, after, "the pull took a file away");
    }
}

const MERGE_OPTIONS: &str = "branch.main.mergeOptions";
/// The person's own config, beside the folder.
const OWN_CONFIG: &str = "own.cfg";

/// A file's text, a link's target, or the files of a folder.
fn contents(folder: &Path, name: &str) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut found = BTreeMap::new();
    let mut paths = vec![folder.join(name)];
    while let Some(path) = paths.pop() {
        let Ok(stands) = fs::symlink_metadata(&path) else {
            continue;
        };
        let below = path.strip_prefix(folder).unwrap().to_path_buf();
        if stands.is_dir() {
            paths.extend(
                fs::read_dir(&path)
                    .unwrap()
                    .map(|entry| entry.unwrap().path()),
            );
        } else if stands.is_symlink() {
            let target = fs::read_link(&path).unwrap();
            found.insert(below, target.to_string_lossy().into_owned().into_bytes());
        } else {
            found.insert(below, fs::read(&path).unwrap());
        }
    }
    found
}

/// `conf/` was moved away and linked back. Git takes the link for a folder that is gone, and makes it
/// again to write the changed file in.
#[test]
fn a_link_above_a_changed_file_stops_the_pull() {
    for ignored in [true, false] {
        let name = format!("in-way-link-above-{ignored}");
        let pair = Pair::new(&name, &[("conf/a", "one\n"), ("conf/b", "b\n")]);
        if ignored {
            pair.ignore("conf\n");
        }
        fs::remove_dir_all(pair.here().join("conf")).unwrap();
        write(&pair.here().with_file_name("away"), "z", "away\n");
        std::os::unix::fs::symlink("../away", pair.here().join("conf")).unwrap();
        pair.arrives(|other| write(other, "conf/a", "two\n"));
        pair.stops_where_git_takes(&["conf"], &["conf"]);
    }
}

/// The other side adds `old/c.md`, and this side renamed `old/` to `new/`. Where the file lands is
/// decided by the settings, and an ignored file stands at both places.
#[test]
fn the_look_follows_every_rename_setting_the_merge_follows() {
    let settings = [
        ("merge.renames", "true", "new/c.md"),
        ("merge.renames", "false", "old/c.md"),
        ("diff.renames", "false", "old/c.md"),
        ("merge.directoryRenames", "true", "new/c.md"),
        ("merge.directoryRenames", "false", "old/c.md"),
        ("merge.renameLimit", "1", "new/c.md"),
        ("merge.default", "union", "new/c.md"),
        ("branch.main.mergeOptions", "-X no-renames", "old/c.md"),
        (
            "branch.main.mergeOptions",
            "-Xno-renames --stat",
            "old/c.md",
        ),
        (
            "branch.main.mergeOptions",
            "--no-edit --strategy-option=no-renames",
            "old/c.md",
        ),
        ("branch.main.mergeOptions", "-X theirs", "new/c.md"),
    ];
    for (at, (key, value, lands)) in settings.into_iter().enumerate() {
        let files = [("old/a.md", "a\na\na\n"), ("old/b.md", "b\nb\nb\n")];
        let pair = Pair::new(&format!("in-way-setting-{at}"), &files);
        pair.scratch.git(&["mv", "old", "new"]);
        pair.scratch.git(&["commit", "-qm", "rename the folder"]);
        pair.ignore("c.md\n");
        for folder in ["old", "new"] {
            write(pair.here(), &format!("{folder}/c.md"), "mine\n");
        }
        pair.config(key, value);
        pair.arrives(|other| write(other, "old/c.md", "theirs\n"));
        eprintln!("{key} = {value}");
        pair.stops_where_git_takes(&["old/c.md", "new/c.md"], &[lands]);
    }
}

/// The other side keeps at its top what lies in `lib/` here. A fast-forward takes no notice of the
/// option, so the same file lands at the top then.
#[test]
fn a_shifted_merge_is_looked_at_where_it_lands() {
    for diverged in [true, false] {
        let name = format!("in-way-subtree-{diverged}");
        let files = [("lib/a.md", "one\ntwo\n"), ("lib/b.md", "bbb\n")];
        let pair = Pair::new(&name, &files);
        pair.ignore(".env\n");
        write(pair.here(), ".env", "mine\n");
        write(pair.here(), "lib/.env", "mine\n");
        pair.config(
            "branch.main.mergeOptions",
            "-X subtree=lib --allow-unrelated-histories",
        );
        pair.arrives(|other| {
            for file in ["a.md", "b.md"] {
                fs::rename(other.join("lib").join(file), other.join(file)).unwrap();
            }
            write(other, ".env", "theirs\n");
        });
        if diverged {
            pair.diverge();
        }
        let lands = if diverged { "lib/.env" } else { ".env" };
        pair.stops_where_git_takes(&[".env", "lib/.env"], &[lands]);
    }
}

/// Another strategy decides for itself what it writes, so nothing is merged with one, nor with
/// several, which Git tries in turn. With nothing to merge there is nothing to tell.
#[test]
fn a_merge_the_look_cannot_repeat_is_not_started() {
    for (at, (key, value)) in [
        (MERGE_OPTIONS, "-s ours"),
        (MERGE_OPTIONS, "--strategy=subtree"),
        (MERGE_OPTIONS, "--strategy resolve"),
        (MERGE_OPTIONS, "-s ort -s recursive"),
        (MERGE_OPTIONS, "-X 'subtree=a b'"),
        ("pull.twohead", "resolve"),
        ("pull.twohead", "ort resolve"),
    ]
    .into_iter()
    .enumerate()
    {
        let pair = Pair::new(&format!("in-way-strategy-{at}"), &[]);
        pair.config(key, value);
        pair.brings(0);
        pair.arrives(|other| write(other, "new.md", "theirs\n"));
        pair.diverge();
        pair.is_not_foreseen(&format!("{key} = {value}"));
    }
}

/// A fast-forward merges nothing, so the strategy named for merges says nothing about it. Two of them
/// keep Git from making one: it merges instead.
#[test]
fn a_strategy_stops_no_fast_forward_git_makes() {
    let same = [
        (MERGE_OPTIONS, "-s ort"),
        (MERGE_OPTIONS, "-srecursive"),
        (MERGE_OPTIONS, "--strategy=resolve"),
        (
            MERGE_OPTIONS,
            "--strategy resolve -s ort --no-overwrite-ignore",
        ),
        ("pull.twohead", "recursive"),
        ("pull.twohead", "resolve"),
        ("pull.twohead", "ort resolve"),
    ];
    let merges = [
        (MERGE_OPTIONS, "-s ours"),
        (MERGE_OPTIONS, "--ff -s subtree"),
        ("pull.twohead", "ours"),
    ];
    let all = same.map(|it| (it, true)).into_iter();
    let all = all.chain(merges.map(|it| (it, false)));
    for (at, ((key, value), forwards)) in all.enumerate() {
        let pair = Pair::new(&format!("in-way-forward-with-{at}"), &[]);
        pair.config(key, value);
        pair.arrives(|other| write(other, "new.md", "theirs\n"));
        let copy = pair.pulled_by_git();
        let theirs = pair.scratch.git(&["ls-remote", "origin", "main"]);
        let at_theirs = theirs.starts_with(&git_in(&copy, &["rev-parse", "HEAD"]));
        assert_eq!(at_theirs, forwards, "Git's own pull with {key} = {value}");
        if forwards {
            pair.brings(1);
            let here = pair.scratch.git(&["rev-parse", "HEAD"]);
            assert!(theirs.starts_with(&here), "{key} = {value}");
        } else {
            pair.is_not_foreseen(&format!("{key} = {value}"));
        }
    }
}

/// `ort` is Git's own choice, and `recursive` its other name since Git 2.50. Before that it was a
/// merge of its own.
#[test]
fn the_names_of_gits_own_strategy_stop_no_merge() {
    for (at, (key, value)) in [
        (MERGE_OPTIONS, "-s ort"),
        (MERGE_OPTIONS, "--strategy=recursive"),
        ("pull.twohead", "ort"),
        ("pull.twohead", "recursive"),
        // The option goes over the setting.
        (MERGE_OPTIONS, "-s ort --no-edit"),
    ]
    .into_iter()
    .enumerate()
    {
        let pair = Pair::new(&format!("in-way-default-{at}"), &[]);
        if value.contains("--no-edit") {
            pair.config("pull.twohead", "resolve");
        }
        pair.config(key, value);
        pair.diverge();
        pair.ignore(".env\n");
        write(pair.here(), ".env", "mine\n");
        pair.arrives(|other| write(other, ".env", "theirs\n"));
        pair.stops_where_git_takes(&[".env"], &[".env"]);
        fs::remove_file(pair.here().join(".env")).unwrap();
        let _older = pair.with_git("[ \"$1\" = --version ] && echo 'git version 2.49.1' && exit");
        if value.contains("recursive") {
            pair.is_not_foreseen(&format!("{key} = {value}"));
        } else {
            pair.brings(1);
        }
    }
}

/// Files no commit holds where tracked ones belong: a file for a folder, a folder for a file, and an
/// edit Git was told not to show.
fn with_unheld_places(name: &str) -> Pair {
    let pair = Pair::new(
        name,
        &[
            ("conf/a", "a\n"),
            ("keep", "k\n"),
            (".env", "TOKEN=\n"),
            ("both.md", "one\n"),
            ("other.md", "one\n"),
        ],
    );
    pair.ignore("conf\nkeep/\n");
    fs::remove_dir_all(pair.here().join("conf")).unwrap();
    write(pair.here(), "conf", "mine\n");
    fs::remove_file(pair.here().join("keep")).unwrap();
    write(pair.here(), "keep/key", "mine\n");
    pair.scratch
        .git(&["update-index", "--assume-unchanged", ".env"]);
    write(pair.here(), ".env", "TOKEN=mine\n");
    pair.arrives(|other| write(other, "both.md", "theirs\n"));
    pair
}

const PLACES: [&str; 3] = [".env", "conf", "keep"];

/// Git gives up a diverged merge over unsaved edits, and puts every tracked file back as the last
/// commit has it on the way out.
#[test]
fn a_merge_git_would_give_up_is_stopped_before_it_resets_the_folder() {
    let pair = with_unheld_places("in-way-reset-edit");
    pair.diverge();
    write(pair.here(), "both.md", "unsaved\n");
    assert_eq!(pair.taken_by_git(&PLACES), PLACES);
    pair.stops_for(&[".env", "conf", "keep/"]);

    let pair = with_unheld_places("in-way-reset-staged");
    pair.diverge();
    write(pair.here(), "other.md", "staged\n");
    pair.scratch.git(&["add", "other.md"]);
    assert_eq!(pair.taken_by_git(&PLACES), PLACES);
    pair.stops_for(&[".env", "conf", "keep/"]);
}

/// The same folder where Git's merge fits, or gives up without touching anything.
#[test]
fn the_same_files_hold_no_merge_that_leaves_them() {
    let pair = with_unheld_places("in-way-no-reset");
    pair.diverge();
    write(pair.here(), "other.md", "unsaved\n");
    pair.brings_beside(&PLACES, 1);

    let pair = with_unheld_places("in-way-forward");
    write(pair.here(), "both.md", "unsaved\n");
    let before = pair.state();
    let refused = pair.pull().unwrap_err();
    assert!(refused.starts_with("local-changes"), "{refused}");
    assert_eq!(before, pair.state());
}

/// Told to in `mergeOptions`, Git sets the edits aside first, which puts the tracked files back too.
/// Atlas turns the setting `merge.autoStash` off, so with that alone they stand.
#[test]
fn a_merge_that_sets_edits_aside_first_stops_for_the_places_it_would_fill() {
    let pair = with_unheld_places("in-way-stash-option");
    pair.config("branch.main.mergeOptions", "--autostash");
    assert_eq!(pair.taken_by_git(&PLACES), ["conf", "keep"]);
    pair.stops_for(&["conf", "keep/"]);

    let pair = with_unheld_places("in-way-stash-setting");
    pair.config("merge.autoStash", "true");
    assert_eq!(pair.taken_by_git(&PLACES), ["conf", "keep"]);
    let before = PLACES.map(|name| contents(pair.here(), name));
    pair.brings(1);
    assert_eq!(before, PLACES.map(|name| contents(pair.here(), name)));
}

/// Git before 2.38 cannot say where a merge puts a renamed file, nor repeat an option. A
/// fast-forward needs neither.
#[test]
fn an_old_git_tells_a_forward_and_no_merge_with_a_rename_or_an_option() {
    let files = [("old/a.md", "a\na\na\n"), ("old/b.md", "b\nb\nb\n")];
    let theirs = |other: &Path| write(other, "old/c.md", "theirs\n");
    let forward = Pair::new("in-way-old-forward", &files);
    forward.ignore("c.md\n");
    write(forward.here(), "old/c.md", "mine\n");
    forward.config("branch.main.mergeOptions", "-X no-renames");
    forward.arrives(|other| {
        git_in(other, &["mv", "old/a.md", "renamed.md"]);
        theirs(other);
    });
    {
        let _old = forward.with_old_git();
        forward.stops_for(&["old/c.md"]);
    }

    let renamed = Pair::new("in-way-old-rename", &files);
    renamed.scratch.git(&["mv", "old", "new"]);
    renamed.scratch.git(&["commit", "-qm", "rename the folder"]);
    let optioned = Pair::new("in-way-old-option", &files);
    optioned.config("branch.main.mergeOptions", "-X theirs");
    optioned.diverge();
    for pair in [renamed, optioned] {
        pair.arrives(theirs);
        let _old = pair.with_old_git();
        let before = pair.state();
        assert_eq!(
            pair.pull(),
            Err("pull-not-foreseeable: git < 2.38".to_string())
        );
        assert_eq!(before, pair.state());
    }
}

/// Nothing is lost where the merge writes what is there already. Git refuses an untracked file by
/// itself, whatever its text, so that one is still named.
#[test]
fn an_ignored_file_that_is_what_the_merge_writes_stops_nothing() {
    use std::os::unix::fs::symlink;
    let same = [
        "line\nbreak",
        "메모.md",
        "link",
        "\u{1106}\u{1166}.md",
        "\"a\" \\ b",
    ];
    let pair = Pair::new("in-way-same", &[]);
    let fill = |folder: &Path| {
        for name in same {
            match name {
                "link" => symlink("../away", folder.join(name)).unwrap(),
                _ => write(folder, name, "same\n"),
            }
        }
    };
    pair.ignore("*\n");
    fill(pair.here());
    pair.arrives(|other| {
        fill(other);
        write(other, "first.md", "theirs\n");
        write(other, "second.md", "theirs\n");
    });
    write(pair.here(), "first.md", "mine\n");
    symlink("first.md", pair.here().join("second.md")).unwrap();
    let mut names = same.to_vec();
    names.extend(["first.md", "second.md"]);
    pair.stops_where_git_takes(&names, &["first.md", "second.md"]);
    for name in ["first.md", "second.md"] {
        fs::remove_file(pair.here().join(name)).unwrap();
    }
    pair.brings_beside(&same, same.len() + 2);

    let pair = Pair::new("in-way-same-untracked", &[]);
    write(pair.here(), "note.md", "same\n");
    pair.arrives(|other| write(other, "note.md", "same\n"));
    pair.stops_for(&["note.md"]);
}

/// The bytes are those Git writes here, line ends included, not those of the commit.
#[test]
fn line_ends_are_compared_as_git_writes_them() {
    for (setting, text, is_same) in [
        ("true", "one\r\ntwo\r\n", true),
        ("input", "one\r\ntwo\r\n", false),
        ("false", "one\r\ntwo\r\n", false),
        ("true", "one\r\nTWO\r\n", false),
    ] {
        let name = format!("in-way-ends-{setting}-{}", text.contains("TWO"));
        let pair = Pair::new(&name, &[]);
        pair.config("core.autocrlf", setting);
        pair.ignore("note.txt\n");
        write(pair.here(), "note.txt", text);
        pair.arrives(|other| write(other, "note.txt", "one\ntwo\n"));
        if is_same {
            pair.brings_beside(&["note.txt"], 1);
        } else {
            pair.stops_where_git_takes(&["note.txt"], &["note.txt"]);
        }
    }
}

/// A sparse checkout keeps `big/` off the disk, so the merge writes nothing there, unless both sides
/// changed a file of it: that one Git lays out to be settled.
#[test]
fn a_file_the_sparse_patterns_keep_away_stops_nothing() {
    for cone in ["--cone", "--no-cone"] {
        let files = [("big/a", "a\n"), ("docs/a", "a\n"), ("top", "t\n")];
        let sparse = |name: &str| {
            let pair = Pair::new(&format!("in-way-sparse{cone}-{name}"), &files);
            let wanted: &[&str] = match cone {
                "--cone" => &["docs"],
                _ => &["/*", "!/big/"],
            };
            let args = [&["sparse-checkout", "set", cone], wanted].concat();
            pair.scratch.git(&args);
            pair
        };
        let pair = sparse("adds");
        pair.ignore("cache\n");
        write(pair.here(), "big/cache", "mine\n");
        write(pair.here(), "docs/cache", "mine\n");
        pair.arrives(|other| {
            write(other, "big/cache", "theirs\n");
            write(other, "docs/cache", "theirs\n");
        });
        let names = ["big/cache", "docs/cache"];
        pair.stops_where_git_takes(&names, &["docs/cache"]);
        fs::remove_file(pair.here().join("docs/cache")).unwrap();
        pair.brings_beside(&["big/cache"], 2);

        let pair = sparse("collides");
        pair.scratch.git(&["sparse-checkout", "disable"]);
        pair.scratch.commit("big/a", "ours\n");
        let wanted: &[&str] = if cone == "--cone" {
            &["docs"]
        } else {
            &["/*", "!/big/"]
        };
        pair.scratch
            .git(&[&["sparse-checkout", "set", cone], wanted].concat());
        pair.ignore("big\n");
        let _ = fs::remove_dir_all(pair.here().join("big"));
        write(pair.here(), "big", "mine\n");
        pair.arrives(|other| write(other, "big/a", "theirs\n"));
        pair.stops_where_git_takes(&["big"], &["big"]);
    }
}
