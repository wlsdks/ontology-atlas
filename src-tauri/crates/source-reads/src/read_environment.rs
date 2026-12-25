//! What one call of `sourceReads` shares between its selectors: the root, the names a read
//! refuses, the files already opened, and what a symbol read draws its callees and callers from,
//! each made once and only when one is asked for.

use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use crate::call_sites::{CallSites, call_sites_of};
use crate::declaration_span::last_name;
use crate::declaration_survey::DeclarationSurvey;
use crate::opened_file::FileOpener;
use crate::product_index::ProductIndex;
use crate::selector::ReadTarget;
use crate::source_evidence::ReadRequest;

pub struct ReadEnvironment<'a> {
    request: &'a ReadRequest<'a>,
    pub opener: FileOpener<'a>,
    products: OnceCell<ProductIndex>,
    survey: OnceCell<DeclarationSurvey>,
    call_sites: RefCell<HashMap<String, Rc<CallSites>>>,
}

impl<'a> ReadEnvironment<'a> {
    pub fn new(request: &'a ReadRequest<'a>, ignore: &'a HashSet<String>) -> Self {
        Self {
            request,
            opener: FileOpener::new(request.root, ignore),
            products: OnceCell::new(),
            survey: OnceCell::new(),
            call_sites: RefCell::default(),
        }
    }

    /// The product files and their declarations: the caller's survey when it is still true, else a
    /// walk.
    pub fn products(&self) -> &ProductIndex {
        self.products.get_or_init(|| {
            let request = self.request;
            (request.current_survey)().map_or_else(
                || {
                    let vault_exclusion = request.vault_exclusion.clone();
                    ProductIndex::walk(request.root, request.ignore, vault_exclusion)
                },
                |survey| ProductIndex::of(&survey.collection, request.root),
            )
        })
    }

    /// Where each declared name lives.
    pub fn survey(&self) -> &DeclarationSurvey {
        self.survey
            .get_or_init(|| DeclarationSurvey::of(self.products()))
    }

    /// Where product code calls `name`. The files are read once for every symbol the call asks
    /// about, whichever comes first.
    pub fn call_sites(&self, name: &str) -> Rc<CallSites> {
        if let Some(found) = self.call_sites.borrow().get(name) {
            return Rc::clone(found);
        }
        let mut names = vec![name.to_string()];
        for selector in self.request.selectors {
            if let ReadTarget::Symbol { symbol, .. } = &selector.target {
                let asked = last_name(symbol);
                if !names.iter().any(|held| held == asked) {
                    names.push(asked.to_string());
                }
            }
        }
        let found = call_sites_of(self.products(), &names);
        let mut kept = self.call_sites.borrow_mut();
        kept.extend(names.into_iter().zip(found.into_iter().map(Rc::new)));
        kept.get(name).map_or_default(Rc::clone)
    }
}
