use serde_json::{Value, json};

use crate::compositions::tickets::outside_scope::planted_tests::{
    Merged, concept, folder, line, planted,
};
use crate::compositions::tickets::shop_tests::Shop;

fn numbers(told: &Value) -> Vec<&str> {
    let rows = told["rows"].as_array().unwrap().iter();
    rows.map(|row| row["row"]["number"].as_str().unwrap())
        .collect()
}

/// Adds to ticket `number` that its scope was widened to `place`.
fn widened(shop: &Shop, number: usize, place: &str, why: &str) {
    let file = shop.file_of_ticket(number);
    let mut text = std::fs::read_to_string(&file).unwrap();
    if !text.contains("## Widened") {
        text += "\n## Widened\n\n";
    }
    text += &format!("- 2026-01-0{number}T10:00:00Z `{place}`: {why}\n");
    std::fs::write(file, text).unwrap();
}

#[test]
fn a_line_has_its_tickets_and_the_words_of_those_that_were_widened_into_it() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[("capabilities/hooks", "path: api/webhooks/in.ts")]);
    widened(&shop, 1, "api/", "the hook reads it");
    widened(&shop, 2, "docs/", "the words too");
    widened(&shop, 3, "capabilities/hooks", "it calls back");
    widened(&shop, 3, "lib/", "a name");
    let told = shop.of_line(&folder("src/pay"), &concept("capabilities/hooks"), 0);
    assert_eq!(numbers(&told), ["T-6", "T-5", "T-4", "T-3", "T-2", "T-1"]);
    let counts = [&told["changed"], &told["of"], &told["widened"]];
    assert_eq!(counts, [&json!(6), &json!(10), &json!(2)], "{told}");
    let reasons = told["reasons"].as_array().unwrap().iter();
    let reasons: Vec<Value> = reasons
        .map(|one| json!([one["ticket"], one["why"]]))
        .collect();
    let expected = json!([["T-3", "it calls back"], ["T-1", "the hook reads it"]]);
    assert_eq!(json!(reasons), expected);
    assert_eq!(told["rows"][0]["row"]["state"], "merged");
    assert_eq!(told["hasMore"], false);
}

#[test]
fn a_line_to_a_folder_gathers_what_lies_below_it_and_has_as_many_tickets_as_it_says() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[("capabilities/mail", "path: api/webhooks/mail/send.ts")]);
    // The two files of the first are one ticket for each folder above them.
    let hooks = [
        "in/a.ts in/b.ts",
        "out/a.ts",
        "out/b.ts",
        "deep/er/a.ts",
        "mail/send.ts",
    ];
    for (number, files) in (1..).zip(hooks) {
        let files: Vec<String> = files
            .split(' ')
            .map(|file| format!("api/webhooks/{file}"))
            .collect();
        let mut changed = vec!["src/pay/till.ts"];
        changed.extend(files.iter().map(String::as_str));
        let change = shop.change(&changed);
        shop.merged(
            number,
            &Merged {
                scope: &["src/pay/"],
                change: &change,
                days: 1,
                uids: &[],
            },
        );
    }
    widened(&shop, 2, "api/webhooks/out/", "its answer changed");
    widened(&shop, 3, "api/webhooks/in/", "not the way it went");
    // The ticket for the concept in the folder is no ticket for the folder, and no one folder below has five.
    let (pay, hooks) = (folder("src/pay"), folder("api/webhooks"));
    let told = shop.outside();
    assert_eq!(
        told["standing"]["lines"],
        json!([line(&pay, &hooks, 5, 10)]),
        "{told}"
    );
    let told = shop.of_line(&pay, &hooks, 0);
    assert_eq!(numbers(&told), ["T-4", "T-3", "T-2", "T-1", "T-6"]);
    assert_eq!((&told["changed"], &told["widened"]), (&json!(5), &json!(1)));
}

#[test]
fn a_part_without_another_end_has_all_its_compared_tickets() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    shop.maps(&[]);
    widened(&shop, 1, "api/", "the hook reads it");
    let told = shop.of_line(&folder("src/pay"), &Value::Null, 8);
    assert_eq!((&told["changed"], &told["of"]), (&json!(10), &json!(10)));
    assert_eq!(numbers(&told), ["T-2", "T-1"]);
    assert_eq!(
        (&told["widened"], &told["reasons"]),
        (&json!(0), &json!([]))
    );
}

#[test]
fn the_tickets_of_a_line_come_fifty_at_a_time_and_a_part_nobody_left_for_has_none() {
    let shop = Shop::with_background();
    let change = shop.change(&["src/pay/till.ts", "api/webhooks/in.ts"]);
    for number in 1..=60 {
        let merged = Merged {
            scope: &["src/pay/"],
            change: &change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
    }
    shop.maps(&[]);
    let (pay, hooks) = (folder("src/pay"), folder("api/webhooks"));
    let first = shop.of_line(&pay, &hooks, 0);
    assert_eq!(
        (numbers(&first).len(), &first["hasMore"]),
        (50, &json!(true))
    );
    assert_eq!(numbers(&first)[0], "T-60");
    let rest = shop.of_line(&pay, &hooks, 50);
    assert_eq!(
        (numbers(&rest).len(), &rest["hasMore"]),
        (10, &json!(false))
    );
    let none = shop.of_line(&hooks, &pay, 0);
    assert_eq!((&none["changed"], &none["of"]), (&json!(0), &json!(0)));
    let gone = shop.of_line(&pay, &concept("capabilities/none"), 0);
    assert_eq!((&gone["changed"], &gone["of"]), (&json!(0), &json!(60)));
}

#[test]
fn a_map_that_moves_between_its_questions_gives_no_line_without_its_widenings() {
    let shop = Shop::with_background();
    planted(&shop, "src/pay/", &[]);
    widened(&shop, 1, "capabilities/hooks", "the hook reads it");
    shop.maps(&[("capabilities/hooks", "path: api/webhooks/in.ts")]);
    let hooks = concept("capabilities/hooks");
    shop.outside();
    let after = |questions: usize| {
        shop.plays(|played| played.map_moves_after = Some(questions));
        shop.of_line(&folder("src/pay"), &hooks, 0)
    };
    assert_eq!(after(9)["widened"], 1);
    assert_eq!(after(0), json!({ "kind": "map-moved" }));
    assert_eq!(after(1), json!({ "kind": "map-moved" }));
}
