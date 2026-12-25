//! I6: which acts may change something while the disk has no room for their line. The types keep every
//! act out that does not declare it; this list keeps the declaration itself to what was decided.

use syn::{ImplItem, Item};

use crate::shipped_source::Module;

const DECLARATION: &str = "REMOVES_REMADE";
const DECIDED: [&str; 1] = ["ontology_atlas::work_status::operations::build_output_clear"];

pub fn offences(modules: &[Module]) -> Vec<String> {
    let declaring = modules.iter().filter(|module| declares(module));
    declaring
        .filter(|module| !DECIDED.contains(&module.path.as_str()))
        .map(|module| {
            format!(
                "[I6] `{}` declares `{DECLARATION}`, so it changes things without its line on a full \
                 disk: that takes a decision record, then a line in `lines_afterwards.rs`",
                module.path
            )
        })
        .collect()
}

fn declares(module: &Module) -> bool {
    module.items.iter().any(|item| {
        let Item::Impl(found) = item else {
            return false;
        };
        found
            .items
            .iter()
            .any(|item| matches!(item, ImplItem::Const(constant) if constant.ident == DECLARATION))
    })
}
