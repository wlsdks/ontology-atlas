use super::*;
use shown_changes::test_support::Scratch;
use std::fs;

fn read_of(vault: &str, source: Option<&Path>, with_lines: bool) -> Vec<CitedCode> {
    let asked = serde_json::json!([{ "document": "capabilities/pay.md", "source": source }]);
    let read = cited_code(
        &KeptDates::default(),
        &GrantedVault::named(vault).unwrap(),
        serde_json::from_value(asked).unwrap(),
        with_lines,
        &Budget::of(std::time::Duration::from_secs(60)),
    );
    read.unwrap_or_else(|_| panic!("{vault} was not read"))
}

fn cited(scratch: &Scratch, vault: &str, with_lines: bool) -> CitedCode {
    let mut read = read_of(vault, None, with_lines);
    assert_eq!(read.len(), 1, "{}", scratch.work.display());
    read.remove(0)
}

/// A repository whose vault is `docs/`, whose one document cites `src/pay.ts:L3-L5` in its body.
fn citing(name: &str) -> (Scratch, String) {
    let scratch = Scratch::new(name);
    write(&scratch, "src/pay.ts", "one\ntwo\nthree\nfour\nfive\nsix\n");
    write(&scratch, "docs/capabilities/pay.md", DOCUMENT);
    commit_all(&scratch, "the map");
    let vault = scratch.work.join("docs").to_string_lossy().into_owned();
    (scratch, vault)
}

const DOCUMENT: &str =
    "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\nPays once (`src/pay.ts:L3-L5`).\n";

fn write(scratch: &Scratch, path: &str, text: &str) {
    let path = scratch.work.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

/// Two repositories are told apart in time by their commits' dates alone.
fn commit_all_on(scratch: &Scratch, day: &str) {
    scratch.git(&["add", "-A"]);
    let committed = std::process::Command::new("git")
        .current_dir(&scratch.work)
        .args(["commit", "-qm", "work"])
        .env("GIT_COMMITTER_DATE", format!("{day}T09:00:00Z"))
        .status();
    assert!(committed.unwrap().success());
}

fn commit_all(scratch: &Scratch, message: &str) {
    scratch.git(&["add", "-A"]);
    scratch.git(&["commit", "-qm", message]);
}

#[test]
fn only_the_cited_lines_are_counted_and_shown() {
    let (scratch, vault) = citing("cited-lines");
    write(
        &scratch,
        "src/pay.ts",
        "one\n2\nthree\nFOUR\nfive\nsix\nseven\n",
    );
    commit_all(&scratch, "change");
    let counted = cited(&scratch, &vault, false);
    let [place] = counted.places.as_slice() else {
        panic!("{counted:?}");
    };
    assert_eq!(
        [place.start, place.end, place.changed, place.added],
        [3, 5, 1, 0].map(Count::of)
    );
    assert_eq!(place.path_now.as_deref(), Some("src/pay.ts"));
    assert_eq!(place.patch, None);
    assert!(counted.compared_at.is_some());
    assert_eq!(
        cited(&scratch, &vault, true).places[0].patch.as_deref(),
        Some("@@ -3,3 +3,3 @@\n three\n-four\n+FOUR\n five\n")
    );
}

/// The person checked the document after its code had moved down: its line numbers are older than
/// the commit it is compared from.
#[test]
fn a_document_checked_later_is_read_at_the_lines_its_cite_moved_to() {
    let (scratch, vault) = citing("cited-checked");
    write(
        &scratch,
        "src/pay.ts",
        "zero\nhalf\none\ntwo\nthree\nfour\nfive\nsix\n",
    );
    commit_all(&scratch, "moves the lines down");
    let head = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();
    let marked = DOCUMENT.replace(
        "\n---\nPays",
        &format!("\nevidence_checked: {head}\n---\nPays"),
    );
    write(&scratch, "docs/capabilities/pay.md", &marked);
    commit_all(&scratch, "still true");
    write(
        &scratch,
        "src/pay.ts",
        "zero\nhalf\none\ntwo\nthree\nfour\n5\nsix\n",
    );
    commit_all(&scratch, "changes a cited line");
    let read = cited(&scratch, &vault, true);
    let place = &read.places[0];
    assert_eq!(
        [place.start, place.end, place.changed],
        [5, 7, 1].map(Count::of)
    );
    assert_eq!(
        place.patch.as_deref(),
        Some("@@ -5,3 +5,3 @@\n three\n four\n-five\n+5\n")
    );
}

#[test]
fn a_moved_file_is_followed_and_a_deleted_one_shows_what_it_held() {
    let (scratch, vault) = citing("cited-moved");
    fs::create_dir_all(scratch.work.join("core")).unwrap();
    scratch.git(&["mv", "src/pay.ts", "core/pay.ts"]);
    commit_all(&scratch, "moves the file");
    let place = cited(&scratch, &vault, false).places.remove(0);
    assert_eq!(place.path, "src/pay.ts");
    assert_eq!(place.path_now.as_deref(), Some("core/pay.ts"));
    assert_eq!([place.changed, place.added], [Count::of(0); 2]);

    scratch.git(&["rm", "-q", "core/pay.ts"]);
    commit_all(&scratch, "removes payments");
    let gone = cited(&scratch, &vault, true).places.remove(0);
    assert_eq!(gone.path_now, None);
    assert_eq!(gone.changed, Count::of(3));
    assert!(gone.patch.unwrap().ends_with("-three\n-four\n-five\n"));
    let removal = gone.removed_by.map(|commit| commit.subject);
    assert_eq!(removal.as_deref(), Some("removes payments"));
}

#[test]
fn the_lines_of_a_file_that_was_a_secret_are_withheld() {
    let scratch = Scratch::new("cited-secret");
    write(&scratch, ".env.production", "TOKEN=hunter2\nB=2\n");
    write(&scratch, "src/pay.ts", "one\ntwo\nthree\nfour\nfive\n");
    write(&scratch, "docs/capabilities/pay.md", DOCUMENT);
    scratch.git(&["add", "-f", ".env.production"]);
    commit_all(&scratch, "the map");
    let vault = scratch.work.join("docs").to_string_lossy().into_owned();
    scratch.git(&["mv", "-f", ".env.production", "src/pay.ts"]);
    commit_all(&scratch, "moves the secret over the cited file");
    let read = cited(&scratch, &vault, true);
    let sent: Vec<_> = read
        .places
        .iter()
        .map(|at| (at.refused, &at.patch))
        .collect();
    assert_eq!(sent, [(true, &None)]);
    assert!(!serde_json::to_string(&read).unwrap().contains("hunter2"));
}

/// What was secret before the document was checked is held against its cited lines, also where the
/// file has only moved since and its diff is empty.
#[test]
fn the_lines_of_a_file_that_was_a_secret_before_the_check_are_withheld() {
    let scratch = Scratch::new("cited-secret-before");
    write(
        &scratch,
        ".env.production",
        "one\ntwo\nTOKEN=hunter2\nfour\nfive\n",
    );
    scratch.git(&["add", "-f", ".env.production"]);
    commit_all(&scratch, "the secret");
    scratch.git(&["rm", "-q", "--cached", ".env.production"]);
    fs::create_dir_all(scratch.work.join("src")).unwrap();
    fs::rename(
        scratch.work.join(".env.production"),
        scratch.work.join("src/pay.ts"),
    )
    .unwrap();
    commit_all(&scratch, "an ordinary name");
    write(&scratch, "docs/capabilities/pay.md", DOCUMENT);
    commit_all(&scratch, "the map");
    let vault = scratch.work.join("docs").to_string_lossy().into_owned();
    let assert_withheld = |when: &str| {
        let read = cited(&scratch, &vault, true);
        let sent: Vec<_> = read
            .places
            .iter()
            .map(|at| (at.refused, &at.patch))
            .collect();
        assert_eq!(sent, [(true, &None)], "{when}");
    };
    assert_withheld("unchanged since");
    scratch.git(&["mv", "src/pay.ts", "src/charge.ts"]);
    commit_all(&scratch, "moves it");
    assert_withheld("moved since");
}

/// The document says which folder its code is in, and that repository answers.
#[test]
fn lines_of_a_connected_code_folder_are_read_there() {
    let (scratch, _) = citing("cited-connected");
    write(
        &scratch,
        "docs/capabilities/pay.md",
        &DOCUMENT.replace("src/pay.ts", "shop/pay.ts"),
    );
    commit_all_on(&scratch, "2026-01-02");
    let vault = scratch.work.join("docs").to_string_lossy().into_owned();
    let code = Scratch::new("cited-connected-code");
    write(&code, "shop/pay.ts", "one\ntwo\nthree\nfour\nfive\n");
    commit_all_on(&code, "2026-01-01");
    let root = confined_files::verbatim::canonicalize(&code.work).unwrap();
    git_calls::test_git::connect(Path::new(&vault), &[("shop", &root)]);
    write(&code, "shop/pay.ts", "one\ntwo\nthree\nFOUR\nfive\n");
    commit_all_on(&code, "2026-01-03");
    let read = read_of(&vault, Some(&root), true);
    let [place] = read[0].places.as_slice() else {
        panic!("{read:?}")
    };
    assert_eq!(
        (place.changed, place.path_now.as_deref()),
        (Count::of(1), Some("shop/pay.ts"))
    );
    assert!(place.patch.as_deref().unwrap().contains("+FOUR"));
}

#[test]
fn a_document_that_cites_no_line_has_no_place() {
    let (scratch, vault) = citing("cited-none");
    write(
        &scratch,
        "docs/capabilities/pay.md",
        &DOCUMENT.replace(":L3-L5", ""),
    );
    commit_all(&scratch, "names no line");
    assert!(cited(&scratch, &vault, false).places.is_empty());
}

#[test]
fn an_ask_for_more_documents_than_a_list_holds_is_refused() {
    let asked = |count: usize| {
        let document = serde_json::json!({ "document": "a.md", "source": null });
        serde_json::from_value::<AskedDocuments>(vec![document; count].into())
    };
    assert!(asked(MARKS_MAX).is_ok());
    assert!(asked(MARKS_MAX + 1).is_err());
}

#[test]
fn cited_lines_that_stayed_the_same_are_shown_too() {
    let (scratch, vault) = citing("cited-kept");
    let kept = "@@ -3,3 +3,3 @@\n three\n four\n five\n";
    let shown = |scratch: &Scratch| cited(scratch, &vault, true).places.remove(0);
    assert_eq!(shown(&scratch).patch.as_deref(), Some(kept));
    write(&scratch, "src/pay.ts", "one\ntwo\nthree\nfour\nfive\n6\n");
    commit_all(&scratch, "beside the cited lines");
    let beside = shown(&scratch);
    assert_eq!(
        (beside.changed, beside.patch.as_deref()),
        (Count::of(0), Some(kept))
    );
    assert_eq!(cited(&scratch, &vault, false).places[0].patch, None);
}

/// Each such read of six at once would otherwise be held whole.
#[test]
fn a_change_too_long_to_read_is_told_as_changed() {
    let (scratch, vault) = citing("cited-long");
    let rewritten = |mark: &str| format!("{mark}\n").repeat(1_200_000);
    write(&scratch, "src/pay.ts", &rewritten("abcd"));
    write(
        &scratch,
        "docs/capabilities/pay.md",
        &DOCUMENT.replace("once", "twice"),
    );
    commit_all(&scratch, "long");
    write(&scratch, "src/pay.ts", &rewritten("wxyz"));
    commit_all(&scratch, "rewritten");
    let place = cited(&scratch, &vault, true).places.remove(0);
    assert_eq!(place.changed, Count::of(3));
}

/// The lines cannot be found where they stand now, which is not that nothing stands there.
#[test]
fn a_cite_that_cannot_be_followed_is_told_as_changed() {
    let (scratch, vault) = citing("cited-unfollowed");
    let rewritten = |mark: &str| format!("{mark}\n").repeat(1_200_000);
    let cites_long = DOCUMENT.replace("once", "twice");
    write(&scratch, "src/pay.ts", &rewritten("abcd"));
    write(&scratch, "docs/capabilities/pay.md", &cites_long);
    commit_all(&scratch, "long");
    write(&scratch, "src/pay.ts", &rewritten("wxyz"));
    write(
        &scratch,
        "docs/capabilities/pay.md",
        &format!("{cites_long}Again.\n"),
    );
    commit_all(&scratch, "rewritten under another line of the document");
    let place = cited(&scratch, &vault, true).places.remove(0);
    assert_eq!((place.changed, place.patch), (Count::of(3), None));
}

#[test]
fn an_ask_past_its_deadline_says_so() {
    let (_scratch, vault) = citing("cited-late");
    let asked = serde_json::json!([{ "document": "capabilities/pay.md", "source": null }]);
    let late = cited_code(
        &KeptDates::default(),
        &GrantedVault::named(&vault).unwrap(),
        serde_json::from_value(asked).unwrap(),
        true,
        &Budget::of(std::time::Duration::ZERO),
    );
    assert!(matches!(late, Err(Halt::Late)));
}

#[cfg(unix)]
#[test]
fn a_document_that_is_a_link_says_nothing() {
    let (scratch, vault) = citing("cited-link");
    write(&scratch, "docs/.env", "TOKEN=hunter2\n");
    std::os::unix::fs::symlink(".env", scratch.work.join("docs/linked.md")).unwrap();
    let granted = GrantedVault::named(&vault).unwrap();
    assert_eq!(description_in(&granted, "linked.md"), None);
}
