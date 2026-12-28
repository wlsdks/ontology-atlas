use std::path::Path;

use serde_json::{Value, json};

use crate::operations::{BranchLine, BranchTree};
use crate::reads::Reads;
use atlas_contract::{Budget, Fetch, Fetches};

fn answer(folder: &Path) -> Value {
    let input = serde_json::from_value(json!({ "vaultPath": folder })).unwrap();
    let budget = Budget::of(BranchTree::DEADLINE);
    let answer = Fetches::<BranchTree>::fetch(&Reads, input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

fn line(folder: &Path, hash: &Value, skip: u32, take: u32) -> Value {
    let input = json!({ "vaultPath": folder, "hash": hash, "skip": skip, "take": take });
    let budget = Budget::of(BranchLine::DEADLINE);
    let input = serde_json::from_value(input).unwrap();
    let answer = Fetches::<BranchLine>::fetch(&Reads, input, &budget);
    serde_json::to_value(answer.unwrap()).unwrap()
}

#[test]
#[ignore = "a measurement"]
fn measured() {
    let folder = std::env::var("ATLAS_TREE_OF").unwrap();
    let folder = Path::new(&folder);
    let time = |what: &str, times: usize, before: &dyn Fn()| {
        let mut all: Vec<f64> = (0..times)
            .map(|_| {
                before();
                let start = std::time::Instant::now();
                let told = answer(folder);
                assert_eq!(told["kind"], "read", "{told}");
                start.elapsed().as_secs_f64() * 1e3
            })
            .collect();
        all.sort_by(f64::total_cmp);
        println!(
            "{what}: median {:.1} min {:.1} max {:.1} ms",
            all[times / 2],
            all[0],
            all[times - 1]
        );
    };
    let forget = || super::KEPT.lock().unwrap().clear();
    time("first", 15, &forget);
    time("again", 15, &|| {});
    if let Ok(moves) = std::env::var("ATLAS_TREE_MOVES") {
        let n = std::cell::Cell::new(0);
        time("one ref moved", 10, &|| {
            n.set(n.get() + 1);
            let script = moves.replace('N', &n.get().to_string());
            let done = std::process::Command::new("sh")
                .current_dir(folder)
                .args(["-c", &script])
                .status();
            assert!(done.unwrap().success());
        });
    }
    let told = answer(folder);
    let tree = &told["tree"];
    println!(
        "trunk {} rows {} | mine {} | places {} | inside {} | titles {} | bytes {}",
        tree["trunk"]["against"],
        tree["trunk"]["rows"].as_array().unwrap().len(),
        tree["mine"]["commits"],
        tree["places"].as_array().unwrap().len(),
        tree["inside"].as_array().unwrap().len(),
        tree["commits"].as_object().unwrap().len(),
        told.to_string().len()
    );
    if std::env::var("ATLAS_TREE_SAY").is_ok() {
        println!("{}", serde_json::to_string_pretty(&json!({"trunk": tree["trunk"], "mine": tree["mine"], "places": tree["places"], "inside": tree["inside"]})).unwrap());
        println!("{}", line(folder, &tree["mine"]["hash"], 5, 3));
    }
}
