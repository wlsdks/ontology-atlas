use git_calls::test_git::a_turn;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use tauri::async_runtime::block_on;

#[cfg(unix)]
use super::own_config::create_with;
use super::settings::{Field, Settings, Source, Surroundings};
use super::test_support::Planted;
use super::{
    GitIdentity, GitIdentitySet, SettingsElsewhere, Why, read_identity, set_identity, undo_identity,
};
use git_calls::repo::find_repo_root;
use shown_changes::test_support::of_a_person::{assert_recorded, call};

const KIM: (&str, &str) = ("Kim", "kim@home.example");
const WORK: (&str, &str) = ("Kim at work", "kim@work.example");

fn root(folder: &Path) -> PathBuf {
    find_repo_root(folder).unwrap().expect("a repository")
}

impl Planted {
    /// The person's own settings, as they type them once for this computer.
    fn is_known_as(&self, (name, email): (&str, &str)) {
        self.git(&["config", "--global", "user.name", name]);
        self.git(&["config", "--global", "user.email", email]);
    }

    fn identity_in(&self, folder: &Path) -> GitIdentity {
        read_identity(&root(folder), &self.surroundings()).unwrap()
    }

    fn identity(&self) -> GitIdentity {
        self.identity_in(&self.work)
    }

    fn set_in(&self, folder: &Path, (name, email): (&str, &str)) -> GitIdentitySet {
        set_identity(&a_turn(), &root(folder), &self.surroundings(), name, email).unwrap()
    }

    /// Sets it and answers the number of the undo.
    fn set(&self, person: (&str, &str)) -> u32 {
        match self.set_in(&self.work, person) {
            GitIdentitySet::Set { undo, identity } => {
                assert_eq!(person_of(&identity), Some(person));
                undo
            }
            GitIdentitySet::Elsewhere(refused) => panic!("{refused:?}"),
        }
    }

    fn undo(&self, number: u32) -> Result<GitIdentity, String> {
        undo_identity(&a_turn(), &root(&self.work), &self.surroundings(), number)
    }

    fn add_to_config(&self, text: &str) {
        let config = fs::read_to_string(self.config()).unwrap();
        fs::write(self.config(), config + text).unwrap();
    }

    /// Asserts that a press in `folder` writes nothing in any of `files` and names `file`, for `why`.
    #[track_caller]
    fn refuses_to_write(&self, folder: &Path, (file, why): (&Path, Why), files: &[&Path]) {
        let before: Vec<_> = files.iter().map(|file| fs::read(file).unwrap()).collect();
        let GitIdentitySet::Elsewhere(refused) = self.set_in(folder, WORK) else {
            panic!("it was set");
        };
        assert_eq!((Path::new(&refused.file), refused.why), (file, why));
        let after: Vec<_> = files.iter().map(|file| fs::read(file).unwrap()).collect();
        assert!(before == after, "a settings file changed");
        for file in files {
            assert!(!file.with_file_name("config.lock").exists(), "a lock stays");
        }
    }
}

fn person_of(identity: &GitIdentity) -> Option<(&str, &str)> {
    identity.name.as_deref().zip(identity.email.as_deref())
}

fn by(person: (&str, &str)) -> String {
    let (name, email) = person;
    format!("{name} <{email}> {name} <{email}>")
}

#[test]
fn a_name_set_here_is_on_every_later_commit_of_the_repository_and_on_no_other() {
    let planted = Planted::new("identity-set");
    planted.is_known_as(KIM);
    let persons = fs::read(planted.persons_config()).unwrap();
    planted.committed_by(&planted.work);
    let linked = planted.top.join("linked");
    planted.git(&["worktree", "add", "-q", &linked.to_string_lossy()]);

    planted.set(WORK);
    assert_eq!(planted.committed_by(&planted.work), by(WORK));
    assert_eq!(planted.committed_by(&linked), by(WORK));
    assert_eq!(planted.committed_by(&planted.init("other")), by(KIM));

    let moved = planted.top.join("moved");
    fs::rename(&planted.work, &moved).unwrap();
    assert_eq!(planted.committed_by(&moved), by(WORK));
    assert_eq!(fs::read(planted.persons_config()).unwrap(), persons);
}

#[test]
fn a_linked_worktree_sets_the_name_of_the_repository_it_belongs_to() {
    let planted = Planted::new("identity-linked");
    planted.is_known_as(KIM);
    planted.committed_by(&planted.work);
    let linked = planted.top.join("linked");
    planted.git(&["worktree", "add", "-q", &linked.to_string_lossy()]);
    let set = planted.set_in(&linked, WORK);
    assert!(matches!(set, GitIdentitySet::Set { .. }));
    assert_eq!(planted.committed_by(&planted.work), by(WORK));
}

#[test]
fn a_submodule_sets_its_own_name() {
    let planted = Planted::new("identity-submodule");
    planted.is_known_as(KIM);
    let part = planted.init("part");
    planted.committed_by(&part);
    planted.git(&["submodule", "add", "-q", "../part", "part"]);
    let inside = planted.work.join("part");
    let set = planted.set_in(&inside, WORK);
    assert!(matches!(set, GitIdentitySet::Set { .. }), "{set:?}");
    assert_eq!(planted.committed_by(&inside), by(WORK));
    assert_eq!(planted.committed_by(&planted.work), by(KIM));
}

/// With one email for the whole computer the line is there before the first commit, then not again.
#[test]
fn the_line_is_drawn_for_a_missing_an_unknown_and_a_repositorys_own_email() {
    let planted = Planted::new("identity-draw");
    let nobody = planted.identity();
    assert!(nobody.draw && nobody.source.is_none());
    assert_eq!((nobody.name, nobody.email), (None, None));

    planted.git(&["config", "--global", "user.name", KIM.0]);
    let without_email = planted.identity();
    assert!(without_email.draw);
    assert_eq!(without_email.name.as_deref(), Some(KIM.0));
    assert_eq!(without_email.email, None);

    planted.is_known_as(KIM);
    assert!(planted.identity().draw, "before the first commit");
    planted.committed_by(&planted.work);
    let known = planted.identity();
    assert!(!known.draw);
    assert_eq!(known.source, Some(Source::Person));
    assert_eq!(
        known.source_name.as_deref().map(Path::new),
        Some(planted.persons_config().as_path())
    );

    planted.is_known_as(WORK);
    assert!(planted.identity().draw, "an email no commit here has");
    planted.is_known_as(KIM);
    planted.git(&["config", "user.email", KIM.1]);
    let own = planted.identity();
    assert!(own.draw, "this repository sets its own");
    assert_eq!(own.source, Some(Source::Repository));
}

#[test]
fn only_the_last_200_commits_make_an_email_known() {
    let planted = Planted::new("identity-last-commits");
    planted.is_known_as(KIM);
    planted.committed_by(&planted.work);
    let grow = |count: usize| {
        let commit =
            "commit refs/heads/main\ncommitter Lee <lee@x.example> 1797724800 +0900\ndata 1\nx";
        let first = format!("{commit}\nfrom refs/heads/main^0\n\n");
        planted.feed(
            &["fast-import", "--quiet"],
            &(first + &format!("{commit}\n\n").repeat(count - 1)),
        );
    };
    grow(199);
    assert!(!planted.identity().draw);
    grow(1);
    assert!(planted.identity().draw);
}

#[test]
fn undo_puts_the_same_bytes_back_or_only_the_two_values_beside_a_later_line() {
    let planted = Planted::new("identity-undo");
    planted.is_known_as(KIM);
    planted.add_to_config("[user] # mine\n\tname = Old name # a reason\n");
    let before = fs::read(planted.config()).unwrap();

    let number = planted.set(WORK);
    planted.undo(number).unwrap();
    assert_eq!(fs::read(planted.config()).unwrap(), before);

    let number = planted.set(WORK);
    planted.git(&["config", "alias.last", "log -1"]);
    let identity = planted.undo(number).unwrap();
    assert_eq!(person_of(&identity), Some(("Old name", KIM.1)));
    assert_eq!(planted.git(&["config", "alias.last"]), "log -1");
    let own = planted.git(&["config", "--local", "--get-regexp", "^user\\."]);
    assert_eq!(own, "user.name Old name");
}

#[test]
fn undo_keeps_a_value_that_another_program_wrote_meanwhile() {
    let planted = Planted::new("identity-undo-meanwhile");
    planted.is_known_as(KIM);
    let number = planted.set(WORK);
    planted.git(&["config", "user.email", "later@x.example"]);
    let identity = planted.undo(number).unwrap();
    assert_eq!(person_of(&identity), Some((KIM.0, "later@x.example")));
}

#[test]
fn an_undo_is_taken_once_and_only_in_its_own_repository() {
    let planted = Planted::new("identity-undo-once");
    planted.is_known_as(KIM);
    let number = planted.set(WORK);
    let other = planted.init("other");
    let elsewhere = undo_identity(&a_turn(), &root(&other), &planted.surroundings(), number);
    assert_eq!(elsewhere.unwrap_err(), "git-identity-undo-gone");
    assert_eq!(person_of(&planted.identity()), Some(WORK));
    planted.undo(number).unwrap();
    assert_eq!(planted.undo(number).unwrap_err(), "git-identity-undo-gone");
    assert_eq!(
        planted.undo(u32::MAX).unwrap_err(),
        "git-identity-undo-gone"
    );
}

#[test]
fn a_name_set_twice_is_said_and_both_come_back() {
    let planted = Planted::new("identity-twice");
    planted.add_to_config("[user]\n\tname = One\n\tname = Two\n\temail = two@x.example\n");
    let twice = planted.identity();
    assert!(twice.set_twice);
    assert_eq!(person_of(&twice), Some(("Two", "two@x.example")));

    let number = planted.set(WORK);
    assert!(!planted.identity().set_twice);
    planted.git(&["config", "alias.last", "log -1"]);
    assert!(planted.undo(number).unwrap().set_twice);
    let names = planted.git(&["config", "--local", "--get-all", "user.name"]);
    assert_eq!(names.lines().collect::<Vec<_>>(), ["One", "Two"]);
}

#[cfg(unix)]
#[test]
fn a_settings_file_that_is_a_link_is_named_and_not_written() {
    let planted = Planted::new("identity-config-link");
    planted.is_known_as(KIM);
    let persons = planted.persons_config();
    planted.git(&["config", "--global", "core.repositoryformatversion", "0"]);
    fs::remove_file(planted.config()).unwrap();
    std::os::unix::fs::symlink(&persons, planted.config()).unwrap();
    planted.refuses_to_write(&planted.work, (&persons, Why::Outside), &[&persons]);
    let named = planted.identity().settings_elsewhere.unwrap();
    assert_eq!(
        (Path::new(&named.file), named.why),
        (persons.as_path(), Why::Outside)
    );
    assert!(fs::symlink_metadata(planted.config()).unwrap().is_symlink());
}

#[cfg(unix)]
#[test]
fn a_git_folder_that_is_a_link_is_named_and_not_written() {
    let planted = Planted::new("identity-folder-link");
    planted.is_known_as(KIM);
    let received = planted.top.join("received");
    fs::create_dir(&received).unwrap();
    std::os::unix::fs::symlink(planted.work.join(".git"), received.join(".git")).unwrap();
    let theirs = planted.config();
    planted.refuses_to_write(
        &received,
        (&theirs, Why::Outside),
        &[&theirs, &planted.persons_config()],
    );
}

#[test]
fn a_git_file_that_names_another_repository_is_not_written_through() {
    let planted = Planted::new("identity-git-file");
    planted.is_known_as(KIM);
    planted.committed_by(&planted.work);
    let linked = planted.top.join("linked");
    planted.git(&["worktree", "add", "-q", &linked.to_string_lossy()]);
    let theirs = planted.config();
    let git_folder = planted.work.join(".git");

    // The other repository itself, then one of its worktrees.
    for named in [git_folder.clone(), git_folder.join("worktrees/linked")] {
        let received = planted.top.join("received");
        fs::create_dir_all(&received).unwrap();
        let named = format!("gitdir: {}\n", named.to_string_lossy().replace('\\', "/"));
        fs::write(received.join(".git"), named).unwrap();
        planted.refuses_to_write(&received, (&theirs, Why::Outside), &[&theirs]);
    }

    // Folders that came with the documents and name the other repository as the one they share.
    let common = git_folder.to_string_lossy().replace('\\', "/");
    for (label, git_folder) in [("folder", ".git"), ("file", "worktrees/x")] {
        let received = planted.top.join(label);
        let made = received.join(git_folder);
        fs::create_dir_all(&made).unwrap();
        fs::write(made.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(made.join("commondir"), format!("{common}\n")).unwrap();
        if label == "file" {
            fs::write(received.join(".git"), "gitdir: worktrees/x\n").unwrap();
            let back = received.join(".git").to_string_lossy().replace('\\', "/");
            fs::write(made.join("gitdir"), format!("{back}\n")).unwrap();
        }
        planted.refuses_to_write(&received, (&theirs, Why::Outside), &[&theirs]);
    }
}

#[test]
fn a_git_folder_kept_elsewhere_that_does_not_name_this_one_is_not_written() {
    let planted = Planted::new("identity-separate");
    planted.is_known_as(KIM);
    let kept = planted.top.join("kept");
    let kept_text = kept.to_string_lossy().into_owned();
    let work = planted.top.join("apart").to_string_lossy().into_owned();
    planted.git(&["init", "-q", "--separate-git-dir", &kept_text, &work]);
    let config = kept.join("config");
    planted.refuses_to_write(Path::new(&work), (&config, Why::Outside), &[&config]);
}

#[test]
fn a_name_that_would_not_win_is_not_written_and_what_wins_is_named() {
    let planted = Planted::new("identity-not-winning");
    planted.is_known_as(KIM);
    let own = planted.config();

    // A file that this repository's settings include after their own.
    planted.add_to_config("[user]\n\tname = Kim\n[include]\n\tpath = shared\n");
    let shared = own.with_file_name("shared");
    fs::write(&shared, "[user]\n\tname = Shared\n").unwrap();
    let included = planted.identity();
    assert_eq!(included.name.as_deref(), Some("Shared"));
    assert_eq!(included.source, Some(Source::Repository));
    let named = included.source_name.as_deref().map(Path::new);
    assert_eq!(named, Some(shared.as_path()));
    assert!(included.settings_elsewhere.is_none(), "told by the press");
    planted.refuses_to_write(&planted.work, (&shared, Why::Overruled), &[&own, &shared]);

    // The same under a condition that holds here, and one that does not.
    fs::write(
        &own,
        fs::read_to_string(&own)
            .unwrap()
            .replace("[include]", "[includeIf \"gitdir:**/work/\"]"),
    )
    .unwrap();
    planted.refuses_to_write(&planted.work, (&shared, Why::Overruled), &[&own, &shared]);
    let kept = fs::read_to_string(&own).unwrap();
    fs::write(&own, kept.replace("**/work/", "**/another/")).unwrap();
    planted.set(WORK);
}

/// `author.name` wins over the `user.name` that Atlas writes, wherever it stands.
#[test]
fn a_setting_of_the_author_alone_is_named_before_and_at_the_press() {
    let planted = Planted::new("identity-role-setting");
    planted.is_known_as(KIM);
    planted.git(&["config", "--global", "author.name", "Kim as author"]);
    let persons = planted.persons_config();
    let named = planted.identity().settings_elsewhere.unwrap();
    assert_eq!(
        (Path::new(&named.file), named.why),
        (persons.as_path(), Why::Overruled)
    );
    planted.refuses_to_write(
        &planted.work,
        (&persons, Why::Overruled),
        &[&planted.config(), &persons],
    );
}

#[test]
fn a_name_is_written_where_it_stands_after_an_included_one() {
    let planted = Planted::new("identity-winning");
    planted.add_to_config("[include]\n\tpath = shared\n");
    let shared = planted.config().with_file_name("shared");
    fs::write(
        &shared,
        "[user]\n\tname = Shared\n\temail = shared@x.example\n",
    )
    .unwrap();
    planted.set(WORK);
    assert_eq!(planted.committed_by(&planted.work), by(WORK));
}

#[test]
fn a_worktrees_own_settings_and_a_variable_are_named_and_stay() {
    let planted = Planted::new("identity-stronger");
    planted.is_known_as(KIM);
    let own = planted.config();
    let top = root(&planted.work);

    let surroundings = planted
        .surroundings()
        .with("GIT_AUTHOR_EMAIL", "env@x.example");
    let from_variable = read_identity(&top, &surroundings).unwrap();
    assert_eq!(from_variable.source, Some(Source::Environment));
    assert_eq!(
        from_variable.source_name.as_deref(),
        Some("GIT_AUTHOR_EMAIL")
    );
    assert_eq!(person_of(&from_variable), Some((KIM.0, "env@x.example")));
    let before = fs::read(&own).unwrap();
    let set = set_identity(&a_turn(), &top, &surroundings, WORK.0, WORK.1).unwrap();
    assert!(
        matches!(set, GitIdentitySet::Elsewhere(SettingsElsewhere { file, why: Why::Variable })
            if file == "GIT_AUTHOR_EMAIL")
    );
    assert_eq!(fs::read(&own).unwrap(), before);

    // An empty one wins too, and Git would write no email.
    let surroundings = planted.surroundings().with("GIT_AUTHOR_EMAIL", "");
    let emptied = read_identity(&top, &surroundings).unwrap();
    assert_eq!(
        (emptied.email, emptied.source),
        (None, Some(Source::Environment))
    );

    let surroundings = planted
        .surroundings()
        .with("GIT_CONFIG_COUNT", "1")
        .with("GIT_CONFIG_KEY_0", "user.name")
        .with("GIT_CONFIG_VALUE_0", "Counted");
    let counted = read_identity(&top, &surroundings).unwrap();
    assert_eq!(counted.name.as_deref(), Some("Counted"));
    assert_eq!(counted.source_name.as_deref(), Some("GIT_CONFIG_COUNT"));

    planted.git(&["config", "extensions.worktreeConfig", "true"]);
    planted.git(&["config", "--worktree", "user.email", "tree@x.example"]);
    let of_worktree = own.with_file_name("config.worktree");
    let identity = planted.identity();
    assert!(identity.draw);
    assert_eq!(identity.source, Some(Source::Worktree));
    let named = identity.settings_elsewhere.unwrap();
    assert_eq!(
        (Path::new(&named.file), named.why),
        (of_worktree.as_path(), Why::Overruled)
    );
    planted.refuses_to_write(
        &planted.work,
        (&of_worktree, Why::Overruled),
        &[&own, &of_worktree],
    );
}

/// Which setting wins is worked out here and by Git: the two may not differ.
#[test]
fn the_name_is_the_one_git_itself_would_use() {
    let planted = Planted::new("identity-as-git");
    let top = root(&planted.work);
    let with = |lines: &str| {
        fs::write(planted.persons_config(), lines).unwrap();
        let surroundings = planted.surroundings();
        let settings = Settings::read(&top, &surroundings).unwrap();
        let person = |found: [Option<super::Found>; 2]| {
            let [name, email] = found.map(|found| found.and_then(|found| found.value));
            Some(format!("{} <{}>", name?, email?))
        };
        let mut said = Vec::new();
        for (role, person) in [
            (
                "GIT_AUTHOR_IDENT",
                person([Field::Name, Field::Email].map(|field| settings.author(field))),
            ),
            (
                "GIT_COMMITTER_IDENT",
                person([Field::Name, Field::Email].map(|field| settings.committer(field))),
            ),
        ] {
            let mut git = planted.command(&planted.work);
            let git = git
                .args(["-c", "user.useConfigOnly=true", "var", role])
                .output()
                .unwrap();
            let git = git.status.success().then(|| {
                let printed = String::from_utf8_lossy(&git.stdout).into_owned();
                printed.rsplitn(3, ' ').last().unwrap().to_string()
            });
            assert_eq!(person, git, "{role} under {lines}");
            said.push(git.is_some());
        }
        said
    };
    let user = "[user]\n\tname = U\n\temail = u@x\n";
    for (lines, expected) in [
        (String::new(), [false, false]),
        (user.to_string(), [true, true]),
        (
            "[author]\n\tname = A\n\temail = a@x\n".to_string(),
            [true, false],
        ),
        (format!("{user}[author]\n\tname = A\n"), [true, true]),
        (format!("{user}[committer]\n\temail = c@x\n"), [true, true]),
        (format!("{user}[author]\n\tname =\n"), [true, true]),
        (format!("{user}{}", user.replace('U', "V")), [true, true]),
    ] {
        assert_eq!(with(&lines), expected, "{lines}");
    }
}

/// Atlas's commit would stop for want of a committer, so the two fields have to stand.
#[test]
fn a_name_for_the_author_alone_is_none() {
    let planted = Planted::new("identity-author-alone");
    planted.git(&["config", "--global", "author.name", "A"]);
    planted.git(&["config", "--global", "author.email", "a@x.example"]);
    assert_eq!(person_of(&planted.identity()), None);
}

#[test]
fn names_arrive_as_typed_and_unusable_ones_are_refused() {
    let planted = Planted::new("identity-names");
    for name in [
        "-rf",
        "--unset-all",
        "김민아",
        "a=b # \"c\"; [x]\\n",
        "O'Neill",
    ] {
        planted.set((name, "x@y.example"));
        assert_eq!(planted.git(&["config", "user.name"]), name);
    }
    let before = fs::read(planted.config()).unwrap();
    let top = root(&planted.work);
    for (name, email) in [
        ("", "x@y"),
        ("Kim", "  "),
        ("K\nim", "x@y"),
        (",;", "x@y"),
        ("Kim", ",;"),
        ("Kim", "bad email"),
        ("Kim", "kim"),
        ("Kim", "kim@"),
    ] {
        let refused = set_identity(&a_turn(), &top, &planted.surroundings(), name, email);
        assert_eq!(refused.unwrap_err(), "git-identity-invalid", "{name:?}");
    }
    assert_eq!(fs::read(planted.config()).unwrap(), before);
    assert!(!planted.config().with_file_name("config.lock").exists());
}

/// Git leaves some letters out of what it writes on a commit; the history shows it without them.
#[test]
fn a_name_is_shown_as_the_commit_carries_it() {
    let planted = Planted::new("identity-as-carried");
    planted.is_known_as(("Kim <the first>,", KIM.1));
    let by = planted.committed_by(&planted.work);
    let identity = planted.identity();
    let (name, email) = person_of(&identity).unwrap();
    assert!(by.starts_with(&format!("{name} <{email}>")), "{by}");
    assert!(!name.contains('<') && !identity.draw);
}

#[test]
fn an_email_that_git_would_leave_empty_is_missing() {
    let planted = Planted::new("identity-signs");
    planted.is_known_as((KIM.0, ",;"));
    assert_eq!(planted.identity().email, None);
}

#[test]
fn settings_that_another_program_is_writing_are_left_alone() {
    let planted = Planted::new("identity-busy");
    planted.is_known_as(KIM);
    let lock = planted.config().with_file_name("config.lock");
    fs::write(&lock, "theirs").unwrap();
    let before = fs::read(planted.config()).unwrap();
    let top = root(&planted.work);
    let refused =
        set_identity(&a_turn(), &top, &planted.surroundings(), WORK.0, WORK.1).unwrap_err();
    assert!(refused.starts_with("git-settings-busy"), "{refused}");
    assert_eq!(fs::read(planted.config()).unwrap(), before);
    assert_eq!(fs::read_to_string(&lock).unwrap(), "theirs");
}

#[cfg(unix)]
#[test]
fn a_settings_file_keeps_who_may_read_it() {
    use std::os::unix::fs::PermissionsExt;
    let planted = Planted::new("identity-mode");
    fs::set_permissions(planted.config(), fs::Permissions::from_mode(0o600)).unwrap();
    planted.set(WORK);
    let mode = fs::metadata(planted.config()).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);

    // Not only at the end: nobody else can open the copy while it is written.
    let copy = planted.top.join("copy");
    let permissions = fs::metadata(planted.config()).unwrap().permissions();
    let written = create_with(&copy, &permissions).unwrap();
    assert_eq!(
        written.metadata().unwrap().permissions().mode() & 0o777,
        0o600
    );
}

#[cfg(unix)]
#[test]
fn a_worktree_named_back_by_no_plain_file_is_not_written() {
    let planted = Planted::new("identity-named-back");
    planted.is_known_as(KIM);
    let linked = planted.top.join("linked");
    planted.git(&["worktree", "add", "-q", &linked.to_string_lossy()]);
    let named = planted.work.join(".git/worktrees/linked/gitdir");
    let moved = planted.top.join("moved");
    fs::rename(&named, &moved).unwrap();
    std::os::unix::fs::symlink(&moved, &named).unwrap();
    let theirs = planted.config();
    planted.refuses_to_write(&linked, (&theirs, Why::Outside), &[&theirs]);
}

#[test]
fn a_key_from_another_setting_than_the_email_may_leave_a_commit_unverified() {
    let planted = Planted::new("identity-signing");
    planted.is_known_as(KIM);
    let set = |key: &str, value: &str| planted.git(&["config", "--global", key, value]);
    set("user.signingKey", "ABC");
    assert!(!planted.identity().may_be_unsigned, "nothing is signed");
    set("commit.gpgSign", "yes");
    assert!(!planted.identity().may_be_unsigned, "beside the email");
    planted.set(WORK);
    assert!(planted.identity().may_be_unsigned);
    planted.git(&["config", "user.signingKey", "DEF"]);
    assert!(!planted.identity().may_be_unsigned);

    planted.git(&["config", "--unset", "user.signingKey"]);
    planted.git(&["config", "--global", "--unset", "user.signingKey"]);
    assert!(!planted.identity().may_be_unsigned, "found by the email");
    set("gpg.format", "ssh");
    set("gpg.ssh.defaultKeyCommand", "ssh-add -L");
    assert!(planted.identity().may_be_unsigned);
    planted.git(&["config", "gpg.ssh.program", "ssh-keygen"]);
    assert!(planted.identity().may_be_unsigned, "a program of its own");
    planted.git(&["config", "commit.gpgSign", "off"]);
    assert!(!planted.identity().may_be_unsigned);
}

#[test]
fn the_commands_answer_nothing_outside_a_repository() {
    let folder = test_folder::TestFolder::new("identity-outside");
    let vault = || folder.to_string_lossy().into_owned();
    assert!(super::git_identity(vault()).unwrap().is_none());
    let set = super::git_identity_set(vault(), "Kim".into(), "kim@x".into());
    assert!(block_on(set).unwrap().is_none());
    let undone = super::git_identity_undo(vault(), 1);
    assert!(block_on(undone).unwrap().is_none());
}

/// The variables of this process reach Git through the command as they reach it here.
#[test]
fn the_command_reads_the_folder_it_is_given() {
    let planted = Planted::new("identity-command");
    planted.set(WORK);
    let from_here = Surroundings::of_this_process();
    let expected = read_identity(&root(&planted.work), &from_here).unwrap();
    let docs = planted.work.join("docs");
    fs::create_dir(&docs).unwrap();
    let answered = super::git_identity(docs.to_string_lossy().into_owned()).unwrap();
    assert_eq!(
        serde_json::to_value(answered).unwrap(),
        serde_json::to_value(expected).unwrap()
    );
}

/// Every shape of the three answers.
#[test]
fn the_git_screens_stubs_serve_the_identities_rust_answers() {
    let planted = Planted::new("identity-recorded");
    let mut read: Vec<Value> = Vec::new();
    let mut set: Vec<Value> = Vec::new();
    let mut undone: Vec<Value> = Vec::new();
    let person = |(name, email): (&str, &str)| json!({ "name": name, "email": email });
    let top = root(&planted.work);
    let here = |surroundings: &Surroundings| {
        call(
            json!({}),
            planted.steady(read_identity(&top, surroundings).unwrap()),
        )
    };
    let press = |surroundings: &Surroundings| {
        let answer = set_identity(&a_turn(), &top, surroundings, WORK.0, WORK.1).unwrap();
        let number = match &answer {
            GitIdentitySet::Set { undo, .. } => *undo,
            GitIdentitySet::Elsewhere(_) => 0,
        };
        (number, call(person(WORK), planted.steady(answer)))
    };
    let plain = planted.surroundings();

    read.push(here(&plain));
    planted.git(&["config", "--global", "user.name", KIM.0]);
    read.push(here(&plain));
    planted.is_known_as(KIM);
    read.push(here(&plain));
    planted.committed_by(&planted.work);
    read.push(here(&plain));
    let with_variable = planted
        .surroundings()
        .with("GIT_AUTHOR_EMAIL", "env@x.example");
    read.push(here(&with_variable));
    set.push(press(&with_variable).1);

    let (number, pressed) = press(&plain);
    set.push(pressed);
    read.push(here(&plain));
    let answer = planted.steady(planted.undo(number).unwrap());
    undone.push(call(json!({ "undo": 1 }), answer));

    planted.git(&["config", "--global", "commit.gpgSign", "true"]);
    planted.git(&["config", "--global", "user.signingKey", "ABC"]);
    planted.git(&["config", "user.email", WORK.1]);
    planted.git(&["config", "--add", "user.email", "second@x.example"]);
    read.push(here(&plain));
    planted.git(&["config", "extensions.worktreeConfig", "true"]);
    planted.git(&["config", "--worktree", "user.email", "tree@x.example"]);
    read.push(here(&plain));
    set.push(press(&plain).1);

    let apart = planted.top.join("apart");
    let (kept, apart_text) = (planted.top.join("kept"), apart.to_string_lossy());
    planted.git(&[
        "init",
        "-q",
        "--separate-git-dir",
        &kept.to_string_lossy(),
        &apart_text,
    ]);
    let elsewhere = planted.identity_in(&apart);
    read.push(call(json!({}), planted.steady(elsewhere)));
    let refused = planted.set_in(&apart, WORK);
    set.push(call(person(WORK), planted.steady(refused)));
    for calls in [&mut read, &mut set, &mut undone] {
        let args = calls[0]["args"].clone();
        calls.push(call(args, Value::Null));
    }
    assert_recorded("git_identity", &read);
    assert_recorded("git_identity_set", &set);
    assert_recorded("git_identity_undo", &undone);
}
