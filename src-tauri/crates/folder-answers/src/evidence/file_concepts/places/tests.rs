use crate::evidence::tests::{SHOP, around, rows, shop_folders};

use super::*;

/// `Concept <id>`, `Module <id> <folder>` or neither, for a file at each path, and one moved from
/// `before` for `before > now`.
fn placed(map: &[(&str, &str)], files: &[&str]) -> Vec<String> {
    let concepts = FileConcepts::of(&rows(map), &around());
    let names = |file: &&str| {
        let names = file.split(" > ").collect::<Vec<_>>();
        let names = names.into_iter().rev();
        names.map(|name| format!("/work/shop/{name}")).collect()
    };
    let files: Vec<Vec<String>> = files.iter().map(names).collect();
    let told = |placing| match placing {
        Placing::Concept { concept, .. } => format!("Concept {concept}"),
        Placing::ModuleOf {
            concept, folder, ..
        } => format!("Module {concept} {folder}"),
        Placing::Nowhere => "Nowhere".to_string(),
        Placing::OutsideCode => "OutsideCode".to_string(),
    };
    let placed = concepts.places(&shop_folders(), &[], &files);
    placed.into_iter().map(told).collect()
}

#[test]
fn a_file_stands_with_the_concept_that_cites_it_then_with_the_one_of_its_module() {
    let files = [
        "src/features/refund/refund.ts",
        "src/views/wiki/other.ts",
        "docs/map/elements/sku.md",
        "src/features/refund/ui/Row.tsx",
        "src/features/other/a.ts",
    ];
    assert_eq!(
        placed(&SHOP, &files),
        [
            "Concept capability:refund",
            "Concept capability:wiki",
            "Concept element:sku",
            "Module capability:refund src/features/refund",
            "Nowhere",
        ]
    );
}

#[test]
fn a_name_like_a_cited_file_s_gives_no_place_among_the_files_of_several_concepts() {
    assert_eq!(placed(&SHOP, &["src/entities/sku.test.ts"]), ["Nowhere"]);
}

#[test]
fn a_moved_file_stays_with_the_concept_that_cites_the_name_it_had() {
    let map = [
        (
            "domains/lib.md",
            "---\nkind: domain\ntitle: Library\npath: lib\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n",
        ),
    ];
    let files = [
        "src/pay.ts > lib/pay.ts",
        "src/cart.ts > lib/cart.ts",
        "lib/old.ts > plain/new.ts",
        "plain/a.ts > plain/b.ts",
    ];
    assert_eq!(
        placed(&map, &files),
        [
            "Concept capability:pay",
            "Concept domain:lib",
            "Concept domain:lib",
            "Nowhere",
        ]
    );
}

#[test]
fn a_file_of_another_repository_is_outside() {
    let concepts = FileConcepts::of(&rows(&SHOP), &around());
    let files = [vec!["/elsewhere/src/features/refund/refund.ts".to_string()]];
    let placed = concepts.places(&shop_folders(), &[], &files);
    assert_eq!(placed, [Placing::OutsideCode]);
}

#[test]
fn a_file_lies_in_what_cites_it_or_contains_that_and_near_what_only_looks_alike() {
    let map = [
        ("domains/money.md", "---\nkind: domain\ntitle: Money\n---\n"),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\ndomain: domains/money\npath: src/pay.ts\n---\n",
        ),
        (
            "elements/card.md",
            "---\nkind: element\ntitle: Card\ndomain: domains/money\npath: src/card.ts\n---\n",
        ),
    ];
    let rows = rows(&map);
    let concepts = FileConcepts::of(&rows, &around());
    let asked = ["domains/money", "capabilities/pay", "capabilities/gone"];
    let reach = rows.reach_of(&around(), &asked.map(str::to_string));
    let file = |name: &str| vec![format!("/work/shop/{name}")];
    let files = [
        file("src/pay.ts"),
        file("src/pay.test.ts"),
        file("src/other/a.ts"),
        // It moved: what cites one name of it lies near the other.
        [file("src/card.ts"), file("src/pay.test.ts")].concat(),
    ];
    let told = concepts.belongings(&shop_folders(), &[], &files, &reach);
    let of = |slugs: &[String]| {
        let mut slugs = slugs.to_vec();
        slugs.sort();
        slugs.join(" ")
    };
    let told: Vec<[String; 2]> = told
        .iter()
        .map(|one| [of(&one.lies_in), of(&one.lies_near)])
        .collect();
    let both = "capabilities/pay domains/money";
    let moved = ["domains/money", "capabilities/pay"];
    assert_eq!(told, [[both, ""], ["", both], ["", ""], moved]);
}
