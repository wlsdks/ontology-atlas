use atlas_contract::Moment;
use serde_json::{Value, json};

use super::planted_tests::{Merged, PAY};
use crate::compositions::tickets::reads::now_ms;
use crate::compositions::tickets::shop_tests::{Shop, held_map};

const MAP: &str = "shop/docs/map";
const PAYS: &str = "capabilities/pay";
/// What is done to a shop, by its name.
type Done<'a> = (&'a str, &'a dyn Fn(&Shop));

const HOUR: i64 = 60 * 60 * 1000;

/// A shop with a map in its repository, on which `code` is what paying cites.
fn shop_that_pays_in(code: &str) -> Shop {
    let shop = Shop::with_background();
    maps(&shop, &[(PAYS, &format!("path: {code}"))]);
    shop
}

fn maps(shop: &Shop, notes: &[(&str, &str)]) {
    shop.maps_in(MAP, notes);
    commits(shop);
}

/// The answer over a map that was read again, as the app does once a note changed.
fn outside_again(shop: &Shop) -> Value {
    let mut map = held_map();
    map["look"] = json!(7);
    shop.outside_on(&map)
}

fn commits(shop: &Shop) {
    shop.git("shop", &["add", "-A"]);
    shop.git("shop", &["commit", "-qm", "work", "--allow-empty"]);
}

fn moves(shop: &Shop, from: &str, to: &str) {
    let to_folder = shop.at("shop").join(to);
    std::fs::create_dir_all(to_folder.parent().unwrap()).unwrap();
    shop.git("shop", &["mv", from, to]);
}

/// Ten tickets for `scope` that changed `files`, and sixty for another place, all begun `began_in` from now.
fn ten_for(shop: &Shop, scope: &str, files: &[&str], began_in: i64) {
    let (change, elsewhere) = (shop.change(files), shop.change(&["other/names.ts"]));
    let began = Moment::at_epoch_ms(now_ms() + began_in);
    let began = serde_json::to_value(began).unwrap();
    for number in 1..=70 {
        let (scope, change) = match number {
            1..=10 => (scope, &change),
            _ => ("other/", &elsewhere),
        };
        let merged = Merged {
            scope: &[scope],
            change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let began = format!("began: {}", began.as_str().unwrap());
        std::fs::write(&file, text.replace("began: 2025-12-29T14:57:44Z", &began)).unwrap();
    }
}

/// Where the lines from what the ten were meant for lead.
fn led_to(told: &Value) -> Vec<String> {
    let lines = ["lines", "weaker"].map(|which| told["standing"][which].as_array());
    let lines = lines.into_iter().flatten().flatten();
    let place = |to: &Value| {
        to["folder"]
            .as_str()
            .or_else(|| to["concept"].as_str())
            .map(str::to_string)
    };
    let mut to: Vec<String> = lines.filter_map(|line| place(&line["to"])).collect();
    to.sort();
    to
}

const WENT_ALONG: [&str; 2] = ["src/pay/till.ts", "lib/coins.ts"];

#[test]
fn a_module_that_moved_since_still_holds_what_was_changed_where_it_was() {
    let left_behind =
        |shop: &Shop| shop.write("shop", "src/pay/till.ts", "export * from 'web/pay'");
    let cases: [Done<'_>; 5] = [
        ("alone", &|shop| maps(shop, &[(PAYS, "path: web/pay")])),
        ("beside another", &|shop| {
            shop.write("shop", "web/main.ts", "");
            left_behind(shop);
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("not committed", &|shop| {
            left_behind(shop);
            shop.git("shop", &["add", "src"]);
            shop.maps_in(MAP, &[(PAYS, "path: web/pay")]);
        }),
        ("in two steps", &|shop| {
            left_behind(shop);
            maps(shop, &[(PAYS, "path: app/pay")]);
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("with a merge", &|shop| {
            left_behind(shop);
            commits(shop);
            shop.git("shop", &["checkout", "-qb", "moves"]);
            maps(shop, &[(PAYS, "path: web/pay")]);
            shop.git("shop", &["checkout", "-q", "-"]);
            shop.git("shop", &["merge", "-q", "--no-ff", "--no-edit", "moves"]);
        }),
    ];
    for (name, moved) in cases {
        let shop = shop_that_pays_in("src/pay");
        ten_for(&shop, PAYS, &WENT_ALONG, 0);
        assert_eq!(led_to(&shop.outside()), ["lib"], "{name}, before");
        moves(&shop, "src/pay", "web/pay");
        moved(&shop);
        let told = outside_again(&shop);
        assert_eq!(led_to(&told), ["lib"], "{name}");
        assert_eq!(told["isMapHistoryKnown"], true, "{name}");
    }
}

#[test]
fn a_file_beside_where_a_concept_went_does_not_hide_what_it_had() {
    let shop = shop_that_pays_in("src/pay/till.ts");
    ten_for(&shop, PAYS, &["src/pay/till.ts", "src/shop/main.ts"], 0);
    shop.write("shop", "src/shop/pay.ts", "");
    maps(&shop, &[(PAYS, "path: src/shop/pay.ts")]);
    assert_eq!(led_to(&shop.outside()), ["src/shop"]);
}

#[test]
fn a_note_that_was_renamed_as_well_has_what_it_had_under_its_old_name() {
    let shop = Shop::with_background();
    let uid = format!("uid: {PAY}");
    maps(&shop, &[(PAYS, &format!("{uid}\npath: src/pay"))]);
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    for number in 1..=10 {
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let uids = format!("concept_uids:\n  - {PAYS} {PAY}\n---\n# ");
        std::fs::write(&file, text.replace("---\n# ", &uids)).unwrap();
    }
    maps(&shop, &[(PAYS, &format!("{uid}\npath: app/pay"))]);
    maps(
        &shop,
        &[("capabilities/settle", &format!("{uid}\npath: web/pay"))],
    );
    let told = shop.outside();
    assert_eq!(led_to(&told), ["lib"]);
    assert_eq!(
        told["standing"]["lines"][0]["from"]["concept"],
        "capabilities/settle"
    );
}

#[test]
fn a_ticket_that_touched_nothing_its_concept_had_went_elsewhere() {
    let shop = shop_that_pays_in("src/pay/till.ts");
    ten_for(&shop, PAYS, &["lib/coins.ts"], 0);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
    // What the concept takes on and gives up elsewhere says nothing of these.
    maps(&shop, &[(PAYS, "path: src/purse/till.ts")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn what_a_concept_gave_up_before_a_ticket_began_is_outside_it() {
    let shop = shop_that_pays_in("src/pay");
    ten_for(&shop, PAYS, &WENT_ALONG, HOUR);
    maps(&shop, &[(PAYS, "path: web/pay")]);
    assert_eq!(led_to(&shop.outside()), ["lib", "src/pay"]);
}

#[test]
fn a_domain_has_what_a_concept_had_that_it_contained() {
    let shop = Shop::with_background();
    let (money, till) = ("domains/money", "elements/till");
    let domain = (money, "elements:\n  - lib/money.ts");
    let pays = "domain: domains/money\npath: src/pay/index.ts";
    let has_till = format!("{pays}\nelements:\n  - {till}");
    let tills = (till, "path: src/tills/till.ts");
    maps(&shop, &[domain, (PAYS, &has_till), tills]);
    let files = ["src/pay/index.ts", "src/tills/till.ts", "web/a.ts"];
    ten_for(&shop, money, &files, 0);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    // The capability gives up its element, and then the domain gives up the capability.
    maps(&shop, &[domain, (PAYS, pays), tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    maps(&shop, &[domain, (PAYS, "path: src/pay/index.ts"), tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    maps(&shop, &[domain, tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
}

#[test]
fn where_git_does_not_tell_what_a_concept_had_no_ticket_that_missed_it_went_elsewhere() {
    let cases: [Done<'_>; 5] = [
        ("a map in no repository", &|shop| {
            shop.maps_in("map", &[(PAYS, "path: web/pay")]);
        }),
        ("a note Git does not follow", &|shop| {
            shop.git("shop", &["rm", "-rq", "--cached", "docs/map"]);
        }),
        ("a map that lay elsewhere before", &|shop| {
            shop.git("shop", &["mv", "docs/map", "docs/later"]);
            shop.maps_in("shop/docs/later", &[(PAYS, "path: web/pay")]);
            commits(shop);
        }),
        ("a note Git shows no lines of", &|shop| {
            shop.write("shop", ".gitattributes", "*.md -diff\n");
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("a history cut short", &|shop| {
            let last = shop.git("shop", &["rev-parse", "HEAD"]);
            std::fs::write(shop.at("shop/.git/shallow"), format!("{last}\n")).unwrap();
        }),
    ];
    for (name, untold) in cases {
        let shop = shop_that_pays_in("src/pay");
        ten_for(&shop, PAYS, &["lib/coins.ts"], 0);
        // Times are told by the second.
        std::thread::sleep(std::time::Duration::from_millis(1100));
        assert_eq!(led_to(&shop.outside()), ["lib"], "{name}, before");
        untold(&shop);
        let told = outside_again(&shop);
        assert_eq!(told["standing"], json!({ "kind": "no-line" }), "{name}");
        assert_eq!(told["isMapHistoryKnown"], false, "{name}");
    }
}
