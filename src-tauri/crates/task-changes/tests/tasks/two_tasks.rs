//! Which place a file stands in, and which other task changes the same one.

use crate::shop::{Shop, write};
use task_changes::{Place, PlaceOf, Shares, TaskChanges, TaskRead, told};

fn cited(concept: &str) -> PlaceOf {
    PlaceOf::Concept {
        concept: concept.into(),
        note: format!("{concept}.md"),
    }
}

/// `Payment` cites `src/pay.ts` and `src/card.ts`, and `Cart` cites `src/basket.ts`; `src/near.ts` and
/// `src/near-too.ts` only lie in the module of `Cart`.
fn map(files: &[Vec<String>]) -> Vec<Option<PlaceOf>> {
    let place = |names: &Vec<String>| match names.first().map(String::as_str) {
        Some("src/pay.ts" | "src/card.ts") => Some(cited("Payment")),
        Some("src/basket.ts") => Some(cited("Cart")),
        Some("src/near.ts" | "src/near-too.ts") => Some(PlaceOf::ModuleOf {
            concept: "Cart".into(),
            note: "cart.md".into(),
            folder: "src".into(),
        }),
        _ => None,
    };
    files.iter().map(place).collect()
}

fn places<'t>(told: &'t [TaskChanges], task: &str) -> &'t [Place] {
    let mut tasks = told.iter();
    match &tasks.find(|one| one.task.0 == task).expect("told").read {
        TaskRead::Read { places, .. } => places,
        TaskRead::NotRead { .. } => &[],
    }
}

fn shared(told: &[TaskChanges], task: &str) -> Vec<(String, Shares)> {
    let of_all = places(told, task)
        .iter()
        .flat_map(|place| &place.shared_with);
    let mut shared: Vec<(String, Shares)> = of_all
        .map(|with| (with.task.0.clone(), with.shares.clone()))
        .collect();
    shared.sort_by(|one, other| one.0.cmp(&other.0));
    shared
}

fn files(paths: &[&str]) -> Shares {
    Shares::Files {
        paths: paths.iter().map(ToString::to_string).collect(),
    }
}

#[test]
fn tasks_share_a_concept_or_a_file_and_never_a_folder_alone() {
    let mut shop = Shop::new();
    for (task, name) in [
        ("pays", "src/pay.ts"),
        ("pays too", "src/pay.ts"),
        ("cards", "src/card.ts"),
        ("plain", "src/plain.ts"),
        ("plain too", "src/other.ts"),
        ("near", "src/near.ts"),
        ("near too", "src/near-too.ts"),
        ("cites", "src/basket.ts"),
        ("cart", "src/cart.ts"),
        ("cart too", "src/cart.ts"),
    ] {
        let branch = task.replace(' ', "-");
        let folder = shop.start(&branch);
        write(&folder, name, "one\n");
    }
    let told = told(&shop.read().tasks, map);
    assert_eq!(
        shared(&told, "pays"),
        [
            ("cards".to_string(), Shares::Part),
            ("pays-too".to_string(), files(&["src/pay.ts"])),
        ]
    );
    assert_eq!(places(&told, "pays")[0].of, cited("Payment"));
    for alone in ["plain", "plain-too", "near", "near-too", "cites"] {
        assert_eq!(shared(&told, alone), [], "{alone}");
    }
    // One path, where neither task has a concept.
    let folder = "src".to_string();
    assert_eq!(places(&told, "cart")[0].of, PlaceOf::Folder { folder });
    assert_eq!(
        shared(&told, "cart"),
        [("cart-too".to_string(), files(&["src/cart.ts"]))]
    );
}

#[test]
fn a_moved_file_is_shared_with_the_task_that_edits_it_where_it_was() {
    let mut shop = Shop::new();
    let moves = shop.start("moves");
    let edits = shop.start("edits");
    shop.git(&moves, &["mv", "src/cart.ts", "src/basket.ts"]);
    write(&edits, "src/cart.ts", "one\n");
    let told = told(&shop.read().tasks, map);
    assert_eq!(
        shared(&told, "moves"),
        [("edits".to_string(), files(&["src/basket.ts"]))]
    );
    assert_eq!(
        shared(&told, "edits"),
        [("moves".to_string(), files(&["src/cart.ts"]))]
    );
}
