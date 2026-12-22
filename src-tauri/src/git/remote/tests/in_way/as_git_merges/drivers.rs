//! The look runs none of the person's merge drivers, and names what a merge with them would take.

use super::*;

impl Pair {
    /// Gives this person a config of their own, in which `driver` is the merge driver `lock`. Atlas's
    /// Git reads it until the guard drops.
    fn with_own_driver(&self, driver: &str) -> crate::git::stand_in::Guard {
        let own = self.here().with_file_name(OWN_CONFIG);
        let file = own.to_string_lossy().into_owned();
        for (key, value) in [
            ("merge.lock.name", "lock files"),
            ("merge.lock.driver", driver),
            ("user.name", "atlas test"),
            ("user.email", "test@example.invalid"),
        ] {
            git_in(self.here(), &["config", "--file", &file, key, value]);
        }
        let folder = self.here().with_file_name("own-git");
        fs::create_dir(&folder).unwrap();
        let real_path = std::env::var("PATH").unwrap();
        crate::test_program::write_stand_in(
            &folder.join("git"),
            &format!("GIT_CONFIG_GLOBAL='{file}' PATH='{real_path}' exec git \"$@\""),
        );
        crate::git::stand_in::install(&folder, std::time::Duration::from_secs(60))
    }

    /// How often the driver ran since this was last asked.
    fn runs(&self) -> usize {
        let ran = self.here().with_file_name("ran");
        let runs = fs::read_to_string(&ran).unwrap_or_default().lines().count();
        let _ = fs::remove_file(ran);
        runs
    }
}

/// As a public driver for lock files does: it writes the merged text to the file in the folder, runs
/// the package manager there, and copies it back.
const WRITES_THE_FILE: &str = "echo ran >> ../ran; echo merged > %P; cp %P %A";
const LOCK: &str = "one\ntwo\nthree\nfour\n";

#[test]
fn a_driver_that_writes_the_file_itself_runs_in_the_merge_alone() {
    for names_it in ["the repository", "this clone", "the person"] {
        let mut files = vec![("lock.yaml", LOCK)];
        if names_it == "the repository" {
            files.push((".gitattributes", "lock.yaml merge=lock\n"));
        }
        let name = format!("in-way-driver-{}", names_it.replace(' ', "-"));
        let pair = Pair::new(&name, &files);
        let _own = pair.with_own_driver(WRITES_THE_FILE);
        let attributes = match names_it {
            "this clone" => pair.here().join(".git/info/attributes"),
            _ => pair.here().with_file_name("attributes"),
        };
        if names_it != "the repository" {
            fs::write(&attributes, "lock.yaml merge=lock\n").unwrap();
        }
        if names_it == "the person" {
            let own = pair.here().with_file_name(OWN_CONFIG);
            let own = own.to_string_lossy();
            let attributes = attributes.to_string_lossy();
            let set = ["config", "--file", &own, "core.attributesFile", &attributes];
            pair.scratch.git(&set);
        }

        for press in ["first", "second"] {
            pair.scratch
                .commit("lock.yaml", &format!("ours {press}\n{LOCK}"));
            pair.arrives(|other| write(other, "lock.yaml", &format!("theirs {press}\n{LOCK}")));
            let copy = pair.pulled_by_git();
            assert_eq!(pair.runs(), 1, "Git's own pull, {names_it}, {press}");
            assert_eq!(contents(&copy, "lock.yaml").len(), 1);
            pair.brings(1);
            assert_eq!(pair.runs(), 1, "{names_it}, {press}");
            let is_as_git_leaves_it = contents(pair.here(), "lock.yaml");
            assert_eq!(is_as_git_leaves_it, contents(&copy, "lock.yaml"));
            assert_eq!(pair.scratch.git(&["status", "--porcelain"]), "");
            fs::remove_dir_all(copy).unwrap();
        }

        pair.scratch.git(&["push", "-q", "origin", "main"]);
        git_in(&pair.other, &["pull", "-q", "origin", "main"]);
        pair.arrives(|other| write(other, "lock.yaml", LOCK));
        pair.brings(1);
        assert_eq!(pair.runs(), 0, "a fast-forward merges no text");
        let there = fs::read_to_string(pair.here().join("lock.yaml")).unwrap();
        assert_eq!(there, LOCK);
    }
}

/// An ignored file stands where the folder `conf/` was, and both sides changed a file of that.
fn with_a_file_above(name: &str) -> Pair {
    let files = [
        ("conf/lock.yaml", LOCK),
        ("note.md", "one\n"),
        (".gitattributes", "lock.yaml merge=lock\n"),
    ];
    let pair = Pair::new(name, &files);
    pair.scratch.commit("conf/lock.yaml", "ours\n");
    pair.ignore("conf\n");
    fs::remove_dir_all(pair.here().join("conf")).unwrap();
    write(pair.here(), "conf", "mine\n");
    pair.arrives(|other| {
        write(other, "conf/lock.yaml", "theirs\n");
        write(other, "note.md", "two\n");
    });
    pair
}

/// What a driver makes of the text is not known before it ran, so the file counts as written, unless
/// the driver is the word for keeping this side's.
#[test]
fn a_file_with_a_driver_counts_as_written_unless_the_driver_keeps_ours() {
    for driver in ["cat %B > %A", "echo merged > %A; exit 1"] {
        let name = format!("in-way-driver-writes-{}", driver.ends_with('1'));
        let pair = with_a_file_above(&name);
        let _own = pair.with_own_driver(driver);
        pair.stops_where_git_takes(&["conf"], &["conf"]);
    }
    let pair = with_a_file_above("in-way-driver-keeps");
    let _own = pair.with_own_driver("true");
    pair.brings_beside(&["conf"], 1);
}

/// The two sides merged each other, which Git first makes one common text of. The file was moved here
/// since, and an ignored one stands where the other side still changes it.
#[test]
fn a_moved_file_is_found_past_a_driver_in_a_merge_of_merges() {
    let attributes = "*.yaml merge=lock\n";
    let files = [("lock.yaml", LOCK), (".gitattributes", attributes)];
    let pair = Pair::new("in-way-driver-crossed", &files);
    pair.scratch.commit("lock.yaml", &format!("ours\n{LOCK}"));
    pair.arrives(|other| write(other, "lock.yaml", &format!("theirs\n{LOCK}")));
    pair.scratch.git(&["push", "-q", "origin", "main:crossed"]);
    git_in(&pair.other, &["fetch", "-q"]);
    pair.scratch.git(&["fetch", "-q"]);
    for (folder, other_side) in [
        (pair.here(), "origin/main"),
        (pair.other.as_path(), "origin/crossed"),
    ] {
        git_in(folder, &["merge", "-q", "-X", "ours", other_side]);
    }
    pair.scratch.git(&["mv", "lock.yaml", "moved.yaml"]);
    pair.scratch.git(&["commit", "-qm", "move the file"]);
    pair.ignore("lock.yaml\n");
    write(pair.here(), "lock.yaml", "mine\n");
    pair.arrives(|other| write(other, "lock.yaml", &format!("later\n{LOCK}")));
    let _own = pair.with_own_driver("cat %B > %A");
    pair.brings_beside(&["lock.yaml"], 1);
}

/// The sparse patterns keep `conf/` off the disk, and Git lays a file of it out all the same when the
/// driver leaves a conflict.
#[test]
fn a_conflict_a_driver_may_leave_is_laid_out_past_the_sparse_patterns() {
    let pair = with_a_file_above("in-way-driver-sparse");
    let _own = pair.with_own_driver("exit 1");
    fs::remove_file(pair.here().join("conf")).unwrap();
    let patterns = ["sparse-checkout", "set", "--no-cone", "/*", "!/conf/"];
    pair.scratch.git(&patterns);
    write(pair.here(), "conf", "mine\n");
    pair.stops_where_git_takes(&["conf"], &["conf"]);
}
