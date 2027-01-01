use super::*;

#[test]
fn classify_git_error_detects_non_fast_forward() {
    let info = classify_git_error("! [rejected] main -> main (non-fast-forward)", "push");
    assert_eq!(info.code, "push-non-fast-forward");
    assert_eq!(info.guidance.as_deref(), Some("git pull"));
}

#[test]
fn a_push_that_the_remote_refuses_is_told_in_the_remotes_words() {
    let told = |raw: &str| classified_error_string(&classify_git_error(raw, "push"));
    let refused = |why: &str| {
        format!(" ! [remote rejected] main -> main ({why})\nerror: failed to push some refs")
    };
    let cases = [
        (
            format!(
                "remote: \nremote: error: The branch is protected.        \nremote: Signing failed, see https://ann:tok3n@host.example/rules\nTo host.example:shop.git\n{}",
                refused("protected branch hook declined")
            ),
            "push-refused-by-remote: error: The branch is protected. Signing failed, see …",
        ),
        (
            refused("pre-receive hook declined"),
            "push-refused-by-remote: pre-receive hook declined",
        ),
        (
            format!(
                "remote: https://ann/tok3n@host.example said no\n{}",
                refused("hook declined")
            ),
            "push-refused-by-remote: hook declined",
        ),
        (refused("non-fast-forward"), "push-non-fast-forward"),
    ];
    for (raw, wanted) in cases {
        assert_eq!(told(&raw), wanted, "{raw}");
    }
    let long = "remote: line\n".repeat(20) + &refused("hook declined");
    assert_eq!(told(&long).matches("line").count(), 8);
}

#[test]
fn classify_git_error_names_a_pull_that_cannot_reconcile() {
    for raw in [
        "hint: You have divergent branches and need to specify how to reconcile them.",
        "fatal: Need to specify how to reconcile divergent branches.",
        "fatal: Not possible to fast-forward, aborting.",
    ] {
        let info = classify_git_error(raw, "pull");
        assert_eq!(info.code, "pull-diverged", "{raw}");
        assert_eq!(info.guidance.as_deref(), Some("git pull --no-rebase"));
    }
}

/// The class each text gets, in the order the tests run.
#[test]
fn the_class_order_is_pinned() {
    let cases: [(&str, &str, &str); 17] = [
        (
            "! [rejected] main -> main (non-fast-forward)",
            "push",
            "push-non-fast-forward",
        ),
        (
            "hint: updates were rejected because a hook declined",
            "push",
            "push-non-fast-forward",
        ),
        (
            "fatal: Not possible to fast-forward, aborting.",
            "pull",
            "pull-diverged",
        ),
        (
            "CONFLICT (content): Merge conflict in a.md",
            "pull",
            "pull-conflict",
        ),
        (
            "error: Your local changes would be overwritten by merge",
            "pull",
            "local-changes",
        ),
        (
            "error: Your local changes to the following files would be overwritten by merge:\n\tmerge/conflicts.rs\n\tgpg/sign.rs\nPlease commit your changes or stash them before you merge.\nAborting",
            "pull",
            "local-changes",
        ),
        (
            "error: Pulling is not possible because you have unmerged files.\nfatal: Exiting because of an unresolved conflict.",
            "pull",
            "pull-conflict",
        ),
        (
            "error: unable to unlink old 'src/conflicts.rs': Permission denied",
            "pull",
            "git-command-failed",
        ),
        (
            "There is no tracking information for the current branch.",
            "pull",
            "no-upstream",
        ),
        ("fatal: repository not found", "fetch", "remote-unreachable"),
        ("fatal: Authentication failed", "push", "remote-auth"),
        (
            "remote: Permission to shop/app.git denied to ann.",
            "push",
            "remote-auth",
        ),
        (
            "git@host: Permission denied (publickey).\nfatal: Could not read from remote repository.",
            "push",
            "remote-auth",
        ),
        (
            "sign_and_send_pubkey: signing failed for ED25519 \"k\" from agent: agent refused operation\n\
             git@host: Permission denied (publickey).\n\
             fatal: Could not read from remote repository.",
            "push",
            "remote-auth",
        ),
        // The agent refused one key and another one opened the door.
        (
            "sign_and_send_pubkey: signing failed for ED25519 \"k\" from agent: agent refused operation\n\
             ERROR: Repository not found.\nfatal: Could not read from remote repository.",
            "pull",
            "remote-unreachable",
        ),
        // A pull's own merge commit, signed with the same kind of key.
        (
            "error: Couldn't sign message: agent refused operation?\nSigning /tmp/x failed: agent refused operation?\n\
             fatal: failed to write commit object\nerror: signing failed: agent refused operation?",
            "pull",
            "gpg-sign-failed",
        ),
        (
            "ssh: connect to host h port 22: Permission denied\n\
             fatal: Could not read from remote repository.",
            "push",
            "remote-unreachable",
        ),
    ];
    for (text, operation, code) in cases {
        assert_eq!(classify_git_error(text, operation).code, code, "{text}");
    }
}

/// Git prints the address of the remote on many lines, and one may hold a password.
#[test]
fn no_word_of_git_names_the_address_of_the_remote() {
    let cases = [
        (
            "To https://ann:tok3n@host.example/shop.git\n ! [rejected] main -> main (fetch first)",
            "push",
            "push-non-fast-forward",
        ),
        (
            "To https://ann:tok3n@host.example/shop.git\n ! [remote rejected] main -> main (pre-receive hook declined)",
            "push",
            "push-refused-by-remote: pre-receive hook declined",
        ),
        (
            "fatal: unable to access 'https://ann:tok3n@host.example/shop.git/': Could not resolve host: host.example",
            "push",
            "remote-unreachable: fatal: unable to access '…': Could not resolve host: host.example",
        ),
        (
            "fatal: unable to access 'https://host.example/shop.git/': Failed to connect to host.example port 443 after 75 ms: Couldn't connect to server",
            "fetch",
            "remote-unreachable: fatal: unable to access '…': Failed to connect to host.example port 443 after 75 ms: Couldn't connect to server",
        ),
        (
            "fatal: Authentication failed for 'https://ann:to'k3n@host.example/shop.git/'",
            "push",
            "remote-auth: fatal: Authentication failed for '…'",
        ),
        (
            "fatal: '/work/a b/shop.git' does not appear to be a git repository",
            "push",
            "remote-unreachable: fatal: '…' does not appear to be a git repository",
        ),
        (
            "tok3n@host.example: Permission denied (publickey).",
            "push",
            "remote-auth: … Permission denied (publickey).",
        ),
        (
            "error: failed to push some refs to '../shop.git'",
            "push",
            "git-command-failed: git push: error: failed to push some refs to '…'",
        ),
        (
            "From https://ann:tok3n@host.example/shop\nfatal: couldn't find remote ref 'refs/heads/main'",
            "fetch",
            "no-upstream: fatal: couldn't find remote ref 'refs/heads/main'",
        ),
        // A `/` that was not escaped ends the name of the host too early, and Git then names the rest.
        (
            "fatal: unable to access 'https://tok/k3n@host.example/shop.git/': Could not resolve host: tok",
            "push",
            "remote-unreachable: fatal: unable to access …",
        ),
        (
            "ssh: Could not resolve hostname ann:tok: nodename nor servname provided\nerror: failed to push some refs to 'ssh://ann:tok/k3n@host.example/shop.git'",
            "push",
            "remote-unreachable",
        ),
    ];
    for (raw, operation, told) in cases {
        let info = classify_git_error(raw, operation);
        assert_eq!(classified_error_string(&info), told, "{raw}");
    }
}

/// The path is all a person has to go by: the lock to delete, the file to give back to themselves.
#[test]
fn a_file_of_this_computer_keeps_its_name() {
    for raw in [
        "fatal: Unable to create '/work/shop/.git/index.lock': File exists.",
        "error: unable to unlink old 'docs/orders.md': Permission denied",
        "warning: unable to access '/work/.config/git/attributes': Permission denied",
    ] {
        let told = classified_error_string(&classify_git_error(raw, "pull"));
        assert!(told.ends_with(raw), "{told}");
    }
}

/// A push, a fetch and a pull are told through the class, the rest through what stands here beside it.
#[test]
fn what_git_and_a_hook_said_is_told_without_its_secret() {
    let token = "sk-madeup0123456789abcdef";
    let hook = format!("blocked\n\u{1b}[31mtoken={token}\u{1b}[0m\npassword: swordfish\n");
    let remote = format!(
        "remote: found token={token}\n ! [remote rejected] main -> main (pre-receive hook declined)"
    );
    let run = GitRun {
        stdout: String::new(),
        stderr: hook.clone(),
        success: false,
    };
    let told = [
        classified_error_string(&classify_git_error(&remote, "push")),
        classified_error_string(&classify_git_error(&format!("token={token}"), "fetch")),
        refused_by_git(&hook),
        first_nonempty_line(&format!("\ntoken={token}")).unwrap(),
        last_lines(&run).join("\n"),
    ];
    for told in told {
        assert!(told.contains("••••"), "{told}");
        assert!(
            !told.contains("madeup") && !told.contains("swordfish"),
            "{told}"
        );
    }
    assert_eq!(last_lines(&run)[0], "blocked");
}

/// Git's own words of a sign-in stay whole.
#[test]
fn words_about_a_password_or_a_key_are_no_secret() {
    for said in [
        "remote: Invalid username or token. Password authentication is not supported.",
        "git@host.example: Permission denied (publickey).",
        "fatal: Authentication failed for 'the remote'",
    ] {
        assert_eq!(first_nonempty_line(said).as_deref(), Some(said));
    }
}

/// A key above the lines shown would leave its last ones looking like plain letters.
#[test]
fn the_end_of_a_private_key_is_told_apart_from_plain_lines() {
    let row = "bWFkZXVwbWFkZXVwbWFkZXVwbWFkZXVw\n".repeat(30);
    let (open, close) = ("-----BEGIN PRIVATE KEY-----", "-----END PRIVATE KEY-----");
    let run = GitRun {
        stdout: String::new(),
        stderr: format!("{open}\n{row}{close}\nrefused\n"),
        success: false,
    };
    let told = last_lines(&run);
    assert!(told.iter().all(|line| !line.contains("bWFk")), "{told:?}");
    assert_eq!(told.last().map(String::as_str), Some("refused"));
}

#[test]
fn a_held_index_is_known_where_the_folders_name_reads_as_a_secret() {
    let refused = |folder: &str, file: &str| {
        refused_by_git(&format!(
            "fatal: Unable to create '{folder}/.git/{file}': File exists."
        ))
    };
    let odd = "/work/x1_9bb5s0hj1qz7c0n2m8r4w0000gn/shop";
    assert!(refused(odd, "index.lock").contains(MASK));
    assert!(is_over_the_index_lock(&refused(odd, "index.lock")));
    assert!(is_over_the_index_lock(&refused("/work/shop", "index.lock")));
    assert!(!is_over_the_index_lock(&refused("/work/shop", "HEAD.lock")));
    assert!(!is_over_the_index_lock("token=••••"));
}
