//! I6: which acts may change something while the disk has no room for their line. The types keep every
//! act out that does not declare it; this list keeps the declaration itself to what was decided.

use syn::{ImplItem, Item};

use crate::shipped_source::Module;

const DECIDED: [(&str, &str); 6] = [
    (
        "REMOVES_REMADE",
        "build_output_clearing::operations::build_output_clear",
    ),
    (
        "ONLY_TAKES_AWAY",
        "ontology_atlas::compositions::task_asks::operations::task_ask_answer",
    ),
    (
        "ONLY_TAKES_AWAY",
        "ontology_atlas::compositions::task_asks::from_menu_bar",
    ),
    (
        "ONLY_TAKES_AWAY",
        "ontology_atlas::compositions::task_asks::operations::talk_stop",
    ),
    ("ONLY_TAKES_AWAY", "mac_hand::operations::hand_stop"),
    ("ONLY_TAKES_AWAY", "mac_hand::operations::hand_turn_off"),
];

pub fn offences(modules: &[Module]) -> Vec<String> {
    ["REMOVES_REMADE", "ONLY_TAKES_AWAY"]
        .into_iter()
        .flat_map(|declaration| {
            let declaring = modules
                .iter()
                .filter(move |module| declares(module, declaration));
            declaring
                .filter(move |module| !DECIDED.contains(&(declaration, module.path.as_str())))
                .map(move |module| {
                    format!(
                        "[I6] `{}` declares `{declaration}`, so it changes things without its line on a \
                         full disk: that takes a decision record, then a line in `lines_afterwards.rs`",
                        module.path
                    )
                })
        })
        .collect()
}

fn declares(module: &Module, declaration: &str) -> bool {
    module.items.iter().any(|item| {
        let Item::Impl(found) = item else {
            return false;
        };
        found
            .items
            .iter()
            .any(|item| matches!(item, ImplItem::Const(constant) if constant.ident == declaration))
    })
}
