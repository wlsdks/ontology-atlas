//! Both questions of the Wiki against a real repository whose map a test plays.

use std::path::{Path, PathBuf};
use std::process::Command;

use atlas_contract::{Budget, Fetch, Fetches};
use folder_answers::evidence::{Belonging, Placing};
use serde_json::{Value, json};

use super::WikiRecent;
use crate::compositions::wiki::operations::wiki_find::WikiFind;
use crate::compositions::wiki::operations::wiki_part::WikiPart;
use crate::compositions::wiki::reads::{Needs, Reads};
use crate::open_vault::FilesAndCode;
use crate::test_folder::TestFolder;

/// The concepts of the played map, each with the folder its files are in.
const MAP: [(&str, &str); 2] = [
    ("capabilities/pay", "src/pay"),
    ("capabilities/door", "src/door"),
];
const WHY: &str = "The till closed before the last guest had paid, so a day never added up.";

struct Shop {
    root: TestFolder,
    reads: Reads,
}

impl Shop {
    fn new(label: &str) -> Self {
        let root = TestFolder::new(label);
        test_git_settings::repository(root.as_path(), &test_git_settings::TESTER);
        // As the open folder spells where a concept's code is.
        let top = confined_files::real_path(root.as_path()).expect("the folder");
        let reads = Reads::of(Needs {
            is_granted: |folder| !folder.ends_with("not-granted"),
            belongings: Box::new(move |map, files, concepts| {
                (map.revision == 3).then(|| played(&top, files, concepts))
            }),
        });
        Self { root, reads }
    }

    fn commit(&self, day: &str, files: &[(&str, usize)], message: &str) {
        for (name, lines) in files {
            let file = self.root.as_path().join(name);
            std::fs::create_dir_all(file.parent().expect("a folder")).expect("the folder");
            let text: String = (0..*lines)
                .map(|at| format!("  let {day} = {at};\n"))
                .collect();
            std::fs::write(file, text.replace('-', "_")).expect("the file");
        }
        self.git(&["add", "-A"], day);
        self.git(&["commit", "-q", "-m", message], day);
    }

    fn git(&self, args: &[&str], day: &str) {
        let done = Command::new("git")
            .current_dir(self.root.as_path())
            .env("GIT_COMMITTER_DATE", format!("{day}T23:30:00+09:00"))
            .args(args)
            .output()
            .expect("git runs");
        assert!(
            done.status.success(),
            "{}",
            String::from_utf8_lossy(&done.stderr)
        );
    }

    fn ask<F>(&self, input: Value) -> Value
    where
        F: Fetch,
        Reads: Fetches<F>,
        F::Input: serde::de::DeserializeOwned,
        F::Output: serde::Serialize,
        F::Failure: std::fmt::Debug,
    {
        let input = serde_json::from_value(input).expect("the question");
        let told = self.reads.fetch(input, &Budget::of(F::DEADLINE));
        serde_json::to_value(told.expect("an answer")).expect("the answer")
    }

    fn recent(&self, revision: Option<u32>) -> Value {
        let map = revision.map(|revision| json!({"openId": 1, "revision": revision, "look": 0}));
        let concepts: Vec<&str> = MAP.iter().map(|(slug, _)| *slug).collect();
        self.ask::<WikiRecent>(json!({
            "repositoryPath": self.root.as_path(),
            "concepts": if map.is_some() { concepts } else { Vec::new() },
            "map": map,
            "minutesEast": 540,
        }))
    }

    fn find(&self, words: &str) -> Value {
        self.find_by("all", words)
    }

    /// As the page asks first, which waits for no look at the history.
    fn find_at_once(&self, words: &str) -> Value {
        self.find_by("as-known", words)
    }

    fn find_by(&self, moved_files: &str, words: &str) -> Value {
        self.ask::<WikiFind>(json!({
            "movedFiles": moved_files,
            "repositoryPath": self.root.as_path(),
            "concepts": MAP.map(|(slug, _)| slug),
            "map": {"openId": 1, "revision": 3, "look": 0},
            "words": words,
        }))
    }

    fn part(&self, part: &Value) -> Value {
        self.ask::<WikiPart>(json!({"repositoryPath": self.root.as_path(), "part": part}))
    }

    fn concept(&self, slug: &str) -> Value {
        let map = json!({"openId": 1, "revision": 3, "look": 0});
        self.part(&json!({"kind": "concept", "slug": slug, "map": map}))
    }
}

fn played(top: &Path, files: &[Vec<String>], concepts: &[String]) -> FilesAndCode {
    let is_asked = |slug: &str| concepts.iter().any(|one| one == slug);
    let map = MAP.iter().filter(|(slug, _)| is_asked(slug));
    let lies_in = |names: &Vec<String>| {
        let has = |folder: &str| {
            names
                .iter()
                .any(|name| Path::new(name).starts_with(top.join(folder)))
        };
        let its = map.clone().filter(|(_, folder)| has(folder));
        its.map(|(slug, _)| (*slug).to_string()).collect()
    };
    FilesAndCode {
        files: files
            .iter()
            .map(|names| Belonging {
                place: Placing::Nowhere,
                lies_in: lies_in(names),
                lies_near: Vec::new(),
            })
            .collect(),
        code_of: map
            .clone()
            .map(|(slug, folder)| ((*slug).to_string(), vec![PathBuf::from(top).join(folder)]))
            .collect(),
        ..FilesAndCode::default()
    }
}

fn titles(list: &Value) -> Vec<&str> {
    let changes = list.as_array().expect("a list").iter();
    changes
        .map(|one| one["title"].as_str().expect("a title"))
        .collect()
}

fn stands(recent: &Value) -> Vec<(&str, &str)> {
    stands_in(&recent["recent"])
}

fn stands_in(list: &Value) -> Vec<(&str, &str)> {
    let recent = list.as_array().expect("a list").iter();
    let told = recent.map(|one| {
        let part = one["part"]["slug"]
            .as_str()
            .or_else(|| one["part"]["path"].as_str());
        (
            part.expect("a part"),
            one["change"]["title"].as_str().expect("a title"),
        )
    });
    told.collect()
}

#[test]
fn the_first_screen_tells_each_part_once_where_most_of_a_change_stands() {
    let shop = Shop::new("wiki-recent");
    shop.commit(
        "2026-01-01",
        &[("src/door/a.ts", 4)],
        &format!("feat: hang a door\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-02",
        &[("src/pay/till.ts", 9), ("src/door/b.ts", 2)],
        &format!("feat(pay): count the till (#7)\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-02",
        &[("src/pay/coin.ts", 3)],
        &format!("fix: a coin\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-03",
        &[("src/pay/late.ts", 5)],
        "feat: no reason in words",
    );

    let told = shop.recent(Some(3));
    assert_eq!(
        stands(&told),
        [
            ("capabilities/pay", "Count the till"),
            ("capabilities/door", "Hang a door")
        ]
    );
    assert_eq!(told["folders"], json!([]));
    let first = &told["recent"][0]["change"];
    assert_eq!((&first["lines"], &first["lead"]), (&json!(9), &json!(WHY)));

    let folders = shop.recent(None);
    assert_eq!(
        stands(&folders),
        [("src/pay", "Count the till"), ("src/door", "Hang a door")]
    );
    assert_eq!(folders["folders"], json!(["src/door", "src/pay"]));
    assert_eq!(shop.recent(Some(2)), json!({"kind": "map-moved"}));
}

#[test]
fn words_find_every_reason_that_still_stands_and_none_that_left() {
    let shop = Shop::new("wiki-find");
    shop.commit(
        "2026-01-01",
        &[("src/pay/till.ts", 9)],
        &format!("feat: open the drawer\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-02",
        &[("src/pay/till.ts", 6)],
        &format!("feat: count the till\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-03",
        &[("src/pay/coin.ts", 3)],
        &format!("feat: take a coin\n\n{WHY}"),
    );
    shop.commit("2026-01-04", &[("src/door/a.ts", 4)], "feat: hang a door\n\nGuests walked in through the wall, which let the cold in.\n\nReviewed-by: Till");

    let told = shop.find(" LAST guest ");
    assert_eq!(
        stands_in(&told["found"]),
        [
            ("capabilities/pay", "Take a coin"),
            ("capabilities/pay", "Count the till")
        ]
    );
    assert_eq!(stands_in(&shop.find("till")["found"]).len(), 2);
    assert_eq!(shop.find("nobody.*")["found"], json!([]));
    assert_eq!(shop.find("  ")["found"], json!([]));
    assert_eq!(shop.find("guest\npaid")["found"], json!([]));
}

#[test]
fn a_reason_is_found_at_the_part_its_file_was_moved_to() {
    let shop = Shop::new("wiki-moved");
    shop.commit(
        "2025-12-31",
        &[("src/door/a.ts", 4)],
        &format!("feat: hang a door\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-01",
        &[("src/door/till.ts", 9)],
        &format!("feat: count the till\n\n{WHY}"),
    );
    let door = ("capabilities/door", "Hang a door");
    let till_at_the_door = ("capabilities/door", "Count the till");
    let first = shop.find_at_once("guest");
    assert_eq!(stands_in(&first["found"]), [till_at_the_door, door]);
    assert_eq!(first["mayMissMoved"], json!(false));
    std::fs::create_dir_all(shop.root.as_path().join("src/pay")).expect("the folder");
    shop.git(
        &["mv", "src/door/till.ts", "src/pay/count.ts"],
        "2026-01-02",
    );
    shop.commit("2026-01-02", &[], "refactor: to the counter");

    // At once it tells what stands under its name, and what moved comes after that, though it is newer.
    let first = shop.find_at_once("guest");
    assert_eq!(stands_in(&first["found"]), [door]);
    assert_eq!(first["mayMissMoved"], json!(true));
    let till = ("capabilities/pay", "Count the till");
    let told = shop.find("guest");
    assert_eq!(stands_in(&told["found"]), [door, till]);
    assert_eq!(told["mayMissMoved"], json!(false));
    assert_eq!(shop.find_at_once("guest"), told);
    let change = &told["found"][1]["change"];
    assert_eq!(change["lines"], json!(9));
    assert_eq!(change["files"][0]["path"], json!("src/pay/count.ts"));
    assert_eq!(stands(&shop.recent(Some(3))), [till, door]);

    // The moves that were read go on with the commits made since.
    shop.git(
        &["mv", "src/pay/count.ts", "src/door/count.ts"],
        "2026-01-03",
    );
    shop.commit("2026-01-03", &[], "refactor: back to the door");
    assert_eq!(shop.find_at_once("guest")["mayMissMoved"], json!(true));
    assert_eq!(
        stands_in(&shop.find("guest")["found"]),
        [door, till_at_the_door]
    );
}

#[test]
fn a_reason_found_by_name_keeps_its_place_though_more_of_it_moved() {
    let shop = Shop::new("wiki-half-moved");
    shop.commit(
        "2026-01-01",
        &[("src/door/a.ts", 4)],
        &format!("feat: hang a door\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-02",
        &[("src/door/till.ts", 9), ("src/door/b.ts", 2)],
        &format!("feat: count the till\n\n{WHY}"),
    );
    std::fs::create_dir_all(shop.root.as_path().join("src/pay")).expect("the folder");
    shop.git(
        &["mv", "src/door/till.ts", "src/pay/count.ts"],
        "2026-01-03",
    );
    shop.commit("2026-01-03", &[], "refactor: to the counter");

    let door = ("capabilities/door", "Hang a door");
    assert_eq!(
        stands_in(&shop.find_at_once("guest")["found"]),
        [("capabilities/door", "Count the till"), door]
    );
    assert_eq!(
        stands_in(&shop.find("guest")["found"]),
        [("capabilities/pay", "Count the till"), door]
    );
}

#[test]
fn a_page_parts_reasons_from_repairs_and_a_replaced_reason_leaves_it() {
    let shop = Shop::new("wiki-part");
    shop.commit(
        "2026-01-01",
        &[("src/pay/till.ts", 9)],
        &format!("feat: count the till\n\n{WHY}"),
    );
    shop.commit(
        "2026-01-02",
        &[("src/pay/coin.ts", 3)],
        &format!("fix: take a coin\n\n{WHY}"),
    );
    shop.commit("2026-01-03", &[("src/pay/late.ts", 5)], "chore: tidy");

    let told = shop.concept("capabilities/pay");
    assert_eq!(told["lines"], json!(17));
    assert_eq!(titles(&told["reasons"]), ["Count the till"]);
    assert_eq!(titles(&told["repairs"]), ["Take a coin"]);
    assert_eq!(
        (titles(&told["rest"]), &told["restCount"]),
        (vec!["Tidy"], &json!(1))
    );

    shop.commit(
        "2026-01-04",
        &[("src/pay/till.ts", 6)],
        &format!("refactor: count it twice\n\n{WHY}"),
    );
    let told = shop.concept("capabilities/pay");
    assert_eq!(titles(&told["reasons"]), ["Count it twice"]);
    let folder = shop.part(&json!({"kind": "folder", "path": "src/pay"}));
    assert_eq!(folder, told);
    assert_eq!(
        shop.part(&json!({"kind": "folder", "path": "src"}))["lines"],
        json!(0)
    );
    assert_eq!(shop.concept("capabilities/gone")["lines"], json!(0));
}

#[test]
fn a_part_whose_commits_have_titles_alone_shows_those() {
    let shop = Shop::new("wiki-titles");
    shop.commit(
        "2026-01-01",
        &[("src/pay/till.ts", 9)],
        "fix: count the till",
    );
    let told = shop.concept("capabilities/pay");
    assert_eq!(titles(&told["reasons"]), ["Count the till"]);
    assert_eq!(
        (&told["reasons"][0]["lead"], &told["repairs"]),
        (&json!(""), &json!([]))
    );
}

#[test]
fn a_repository_without_a_commit_and_a_folder_not_allowed_say_so() {
    let shop = Shop::new("wiki-empty");
    assert_eq!(
        shop.recent(None),
        json!({"kind": "unread", "why": "no-commit"})
    );
    let closed = shop.root.as_path().join("not-granted");
    let asked = json!({"repositoryPath": closed, "part": {"kind": "folder", "path": "."}});
    assert_eq!(
        shop.ask::<WikiPart>(asked),
        json!({"kind": "unread", "why": "not-granted"})
    );
    let alone = TestFolder::new("wiki-no-git");
    let asked = json!({"repositoryPath": alone.as_path(), "part": {"kind": "folder", "path": "."}});
    assert_eq!(
        shop.ask::<WikiPart>(asked),
        json!({"kind": "unread", "why": "no-repository"})
    );
}
