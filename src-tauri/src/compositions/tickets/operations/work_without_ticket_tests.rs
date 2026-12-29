use serde_json::json;

use super::*;
use crate::compositions::tickets::shop_tests::{Shop, held_map};

#[test]
fn the_files_of_work_without_a_ticket_stand_under_the_concept_or_folder_that_has_them() {
    let shop = Shop::new();
    shop.worktree("pay");
    shop.commit("pay", "src/pay/card.ts", "1\n2\n3\n");
    shop.commit("pay", "src/pay/bank.ts", "1\n");
    shop.commit("pay", "docs/a.md", "1\n");
    // What main brings in is none of its work.
    shop.commit("shop", "lib/of-main.ts", "1\n");
    shop.git("pay", &["merge", "-q", "--no-ff", "-m", "main", "main"]);
    let mut told = shop.told::<WorkWithoutTicket>(json!({ "map": held_map() }));
    assert_eq!(told["work"][0]["of"]["branch"], "pay");
    let file = |path: &str, added: u32| {
        let lines = json!({ "added": added, "removed": 0 });
        json!({ "path": path, "lines": lines, "isCommitted": true, "changedAt": null })
    };
    assert_eq!(
        told["work"][0]["places"].take(),
        json!([
            {
                "place": {
                    "kind": "concept",
                    "concept": "capability:pay",
                    "note": "capabilities/pay",
                },
                "files": [file("src/pay/card.ts", 3), file("src/pay/bank.ts", 1)],
            },
            {
                "place": { "kind": "folder", "folder": "docs" },
                "files": [file("docs/a.md", 1)],
            },
        ])
    );
}
