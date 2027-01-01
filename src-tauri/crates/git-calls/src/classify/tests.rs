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
