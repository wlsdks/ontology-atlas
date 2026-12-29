//! Which tasks change one place, asked before another begins there.

use task_changes::{AtPlace, NotRead, at_place};

use crate::shop::{Shop, commit, git, write};

fn below_src(shop: &Shop) -> AtPlace {
    let told = at_place(&shop.read().tasks, |files| {
        let is_there = |names: &Vec<String>| names.iter().any(|name| name.starts_with("src/"));
        Some(files.iter().map(is_there).collect())
    });
    told.expect("the place is known")
}

fn tasks(told: &AtPlace) -> Vec<(&str, u64)> {
    let tasks = told.tasks.iter();
    tasks.map(|one| (&*one.task.0, one.files.get())).collect()
}

#[test]
fn the_task_with_the_most_files_there_stands_first_and_one_elsewhere_is_none() {
    let mut shop = Shop::new();
    let one = shop.start("one");
    write(&one, "src/pay.ts", "one\n");
    let two = shop.start("two");
    write(&two, "src/pay.ts", "two\n");
    write(&two, "src/new.ts", "two\n");
    commit(&two, "two");
    write(&shop.start("elsewhere"), "README.md", "one\n");
    let moved = shop.start("moved");
    std::fs::create_dir(moved.join("lib")).expect("a folder");
    git(&moved, &["mv", "src/cart.ts", "lib/cart.ts"]);
    let told = below_src(&shop);
    assert_eq!(tasks(&told), [("two", 2), ("one", 1), ("moved", 1)]);
    assert_eq!(told.untold.get(), 0);
}

#[test]
fn a_task_that_landed_is_there_only_with_what_waits_for_a_commit() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    write(&task, "src/pay.ts", "one\n");
    commit(&task, "pay");
    git(&shop.main(), &["merge", "-q", "--ff-only", "task"]);
    assert_eq!(tasks(&below_src(&shop)), []);
    write(&task, "src/cart.ts", "one\n");
    assert_eq!(tasks(&below_src(&shop)), [("task", 1)]);
}

#[test]
fn a_task_nobody_could_read_is_told_apart_from_one_that_is_not_there() {
    let mut shop = Shop::new();
    shop.ask("making", Err(NotRead::NotMade));
    shop.ask("gone", Err(NotRead::Gone));
    assert_eq!(below_src(&shop).untold.get(), 0);
    shop.ask("late", Err(NotRead::Late));
    shop.ask("rebases", Err(NotRead::Rebasing));
    let told = below_src(&shop);
    assert_eq!((tasks(&told), told.untold.get()), (Vec::new(), 2));
}

#[test]
fn a_task_whose_files_are_not_all_named_may_be_there() {
    let mut shop = Shop::new();
    let task = shop.start("task");
    for name in ["a.ts", "b.ts", "c.ts"] {
        write(&task, name, "one\n");
    }
    shop.limits.files = 2;
    assert_eq!(below_src(&shop).untold.get(), 1);
    shop.limits.files = 3;
    assert_eq!(below_src(&shop).untold.get(), 0);
}
