use std::collections::HashMap;

use confined_files::{MemoryFileIn, MemoryFolder};
use open_folder::{Cancellation, FolderEvent, FolderMessage, OpenFolder};

use super::{
    ConceptHolding, DocumentsGroup, DocumentsSort, ReaderLanguage, RealmFacts, TreeFactsQuestion,
    TreeFactsReply, documents_tree, tree_facts,
};
use crate::FolderRows;

/// The folder held, and every message its first read sent.
pub(crate) fn held(files: &[(&str, &str)]) -> (OpenFolder, Vec<FolderMessage>) {
    let files = files
        .iter()
        .zip(1..)
        .map(|(&(path, text), modified_ms)| MemoryFileIn {
            relative: path.to_string(),
            modified_ms,
            bytes: Some(text.as_bytes().to_vec()),
        });
    let files = MemoryFolder::new(files.collect()).unwrap();
    let mut folder = OpenFolder::new(files.root(), 1);
    let mut sent = Vec::new();
    folder.open(&Cancellation::default(), &mut |message| sent.push(message));
    (folder, sent)
}

const SHOP: [(&str, &str); 7] = [
    (
        "project.md",
        "---\nkind: project\nslug: shop\ntitle: Shop\ndomains: [domains/pay, domains/sell]\n---\n",
    ),
    (
        "domains/pay.md",
        "---\nkind: domain\ntitle: Pay\ndisplay_ko: \u{ac00}\u{acb0}\u{c81c}\ncapabilities: [capabilities/take]\nelements: [elements/till]\n---\n",
    ),
    (
        "domains/sell.md",
        "---\nkind: domain\ntitle: Sell\ndisplay_ko: \u{d310}\u{b9e4}\n---\n",
    ),
    (
        "capabilities/take.md",
        "---\nkind: capability\ntitle: Take\nelements: [elements/card, elements/bank]\ndepends_on: [domains/sell]\n---\n",
    ),
    (
        "elements/card.md",
        "---\nkind: element\ntitle: Card\ndepends_on: [elements/bank]\n---\n",
    ),
    ("elements/bank.md", "---\nkind: element\ntitle: Bank\n---\n"),
    ("elements/till.md", "---\nkind: element\ntitle: Till\n---\n"),
];

fn titles(folder: &OpenFolder, positions: &[u32]) -> Vec<String> {
    positions
        .iter()
        .map(|&at| folder.concepts()[at as usize].title.to_string())
        .collect()
}

#[test]
fn the_index_lists_concepts_under_their_container_in_the_reader_s_alphabet() {
    let (folder, _) = held(&SHOP);
    let TreeFactsReply::ConceptIndex { index } = tree_facts(
        &FolderRows::of(&folder),
        TreeFactsQuestion::ConceptIndex {
            language: ReaderLanguage::En,
        },
    ) else {
        panic!("another list was answered");
    };
    assert_eq!(
        titles(&folder, &index.concepts),
        ["Shop", "Pay", "Take", "Bank", "Card", "Till", "Sell"]
    );
    assert_eq!(index.depths, [0, 1, 2, 3, 3, 2, 1]);
    assert_eq!(index.map.concepts, 7);
    let held = |row: &ConceptHolding| (row.domains, row.capabilities, row.elements);
    let fullest: Vec<_> = index.holdings.iter().map(held).collect();
    let named: Vec<_> = index.holdings.iter().map(|row| row.concept).collect();
    assert_eq!(titles(&folder, &named), ["Shop", "Pay", "Sell"]);
    assert_eq!(fullest, [(2, 1, 3), (0, 1, 3), (0, 0, 0)]);
}

#[test]
fn a_realm_names_what_leaves_it_and_where_a_click_goes() {
    let (folder, _) = held(&SHOP);
    let realm = |concept: &str, crossings| {
        let question = TreeFactsQuestion::Realm {
            language: ReaderLanguage::Ko,
            concept: concept.to_string(),
            crossings,
        };
        match tree_facts(&FolderRows::of(&folder), question) {
            TreeFactsReply::Realm { realm } => realm,
            _ => panic!("another list was answered"),
        }
    };
    let pay = realm("domain:pay", 6).unwrap();
    assert_eq!(
        RealmFacts {
            crossings: Vec::new(),
            ..pay
        },
        RealmFacts {
            elements: 3,
            capabilities: 1,
            domains: 0,
            depth: 2,
            boundary: 1,
            crossings: Vec::new(),
        }
    );
    let [crossing] = pay.crossings[..] else {
        panic!("one relation leaves the realm");
    };
    assert_eq!(
        titles(&folder, &[crossing.outside, crossing.jump]),
        ["Sell", "Sell"]
    );
    assert!(realm("domain:pay", 0).unwrap().crossings.is_empty());
    assert_eq!(realm("domain:gone", 6), None);
}

/// The index draws a shared domain under one project; both hold it (the specification's §4).
#[test]
fn two_projects_that_share_a_domain_both_count_what_it_holds() {
    let kiosk = "---\nkind: project\nslug: kiosk\ntitle: Kiosk\ndomains: [domains/pay]\n---\n";
    let files: Vec<_> = SHOP.into_iter().chain([("kiosk.md", kiosk)]).collect();
    let (folder, _) = held(&files);
    let rows = FolderRows::of(&folder);
    let TreeFactsReply::ConceptIndex { index } = tree_facts(
        &rows,
        TreeFactsQuestion::ConceptIndex {
            language: ReaderLanguage::En,
        },
    ) else {
        panic!("another list was answered");
    };
    for project in ["Kiosk", "Shop"] {
        let row = index
            .holdings
            .iter()
            .find(|row| titles(&folder, &[row.concept]) == [project])
            .unwrap();
        assert_eq!((row.capabilities, row.elements), (1, 3), "{project}");
        let question = TreeFactsQuestion::Realm {
            language: ReaderLanguage::En,
            concept: format!("project:{}", project.to_lowercase()),
            crossings: 0,
        };
        let TreeFactsReply::Realm { realm: Some(realm) } = tree_facts(&rows, question) else {
            panic!("the project is a realm");
        };
        assert_eq!((realm.capabilities, realm.elements), (1, 3), "{project}");
    }
}

#[test]
fn a_project_s_capabilities_and_elements_come_most_connected_first() {
    let (folder, _) = held(&SHOP);
    let project = |slug: &str| {
        let question = TreeFactsQuestion::Project {
            language: ReaderLanguage::En,
            slug: slug.to_string(),
        };
        match tree_facts(&FolderRows::of(&folder), question) {
            TreeFactsReply::Project { project } => project,
            _ => panic!("another list was answered"),
        }
    };
    let shop = project("shop");
    assert_eq!((shop.domains, shop.capabilities, shop.elements), (2, 1, 3));
    let TreeFactsReply::ConceptIndex { index } = tree_facts(
        &FolderRows::of(&folder),
        TreeFactsQuestion::ConceptIndex {
            language: ReaderLanguage::En,
        },
    ) else {
        panic!("another list was answered");
    };
    assert_eq!(
        shop.relations, index.map.relations,
        "the only project's relations are the map's"
    );
    let [pay, sell] = &shop.composition[..] else {
        panic!("two domains");
    };
    assert_eq!(
        titles(&folder, &[pay.concept, sell.concept]),
        ["Pay", "Sell"]
    );
    assert_eq!(titles(&folder, &pay.loose), ["Till"]);
    let [take] = &pay.held[..] else {
        panic!("one capability");
    };
    // Equally connected, so by name.
    assert_eq!(titles(&folder, &take.direct), ["Bank", "Card"]);
    assert_eq!((take.elements, take.own_elements), (2, 2));
    assert!(project("gone").composition.is_empty());
}

/// A note whose kind the ontology does not know is not on the map, so neither is a relation to it.
#[test]
fn a_project_counts_no_relation_the_map_leaves_out() {
    let feature = "---\nkind: feature\ntitle: Coupon\ndomain: domains/sell\n---\n";
    let sell = "---\nkind: domain\ntitle: Sell\ncontains: [features/coupon]\n---\n";
    let mut files = SHOP.to_vec();
    files[2].1 = sell;
    files.push(("features/coupon.md", feature));
    let (folder, _) = held(&files);
    let rows = FolderRows::of(&folder);
    let language = ReaderLanguage::En;
    let slug = "shop".to_string();
    let (TreeFactsReply::Project { project }, TreeFactsReply::ConceptIndex { index }) = (
        tree_facts(&rows, TreeFactsQuestion::Project { language, slug }),
        tree_facts(&rows, TreeFactsQuestion::ConceptIndex { language }),
    ) else {
        panic!("another list was answered");
    };
    let coupon = folder.concepts().iter().find(|row| &*row.title == "Coupon");
    assert!(
        !coupon.unwrap().project_ids.is_empty(),
        "it is in the project"
    );
    assert_eq!(project.relations, index.map.relations);
}

/// A concept in no domain is in no project: its page leaves it out of the counts and says so, and
/// then they add up to what the map counts.
#[test]
fn a_project_names_the_concepts_the_map_counts_and_it_does_not() {
    let adrift = "---\nkind: capability\ntitle: Adrift\ndepends_on: [capabilities/take]\n---\n";
    let mut files = SHOP.to_vec();
    files.push(("capabilities/adrift.md", adrift));
    let (folder, _) = held(&files);
    let rows = FolderRows::of(&folder);
    let language = ReaderLanguage::En;
    let slug = "shop".to_string();
    let TreeFactsReply::Project { project } =
        tree_facts(&rows, TreeFactsQuestion::Project { language, slug })
    else {
        panic!("another list was answered");
    };
    let TreeFactsReply::ConceptIndex { index } =
        tree_facts(&rows, TreeFactsQuestion::ConceptIndex { language })
    else {
        panic!("another list was answered");
    };
    assert_eq!(titles(&folder, &project.unheld), ["Adrift"]);
    let held = project.domains + project.capabilities + project.elements;
    assert_eq!(held + 1 + 1, index.map.concepts, "and the project itself");
    assert_eq!(project.relations + 1, index.map.relations);
}

/// `refund` sits under another capability, `gateway` under an element, and `shared` is named by
/// the domain after a capability claimed it.
const NESTED: [(&str, &str); 9] = [
    (
        "project.md",
        "---\nkind: project\nslug: shop\ntitle: Shop\ndomains: [domains/idle, domains/pay]\n---\n",
    ),
    ("domains/idle.md", "---\nkind: domain\ntitle: Idle\n---\n"),
    (
        "domains/pay.md",
        "---\nkind: domain\ntitle: Pay\ncapabilities: [capabilities/settle]\nelements: [elements/shared]\n---\n",
    ),
    (
        "capabilities/settle.md",
        "---\nkind: capability\ntitle: Settle\ncapabilities: [capabilities/refund]\n---\n",
    ),
    (
        "capabilities/refund.md",
        "---\nkind: capability\ntitle: Refund\nelements: [elements/ledger, elements/card, elements/shared]\n---\n",
    ),
    (
        "elements/card.md",
        "---\nkind: element\ntitle: Card\nelements: [elements/gateway]\n---\n",
    ),
    (
        "elements/gateway.md",
        "---\nkind: element\ntitle: Gateway\n---\n",
    ),
    (
        "elements/ledger.md",
        "---\nkind: element\ntitle: Ledger\n---\n",
    ),
    (
        "elements/shared.md",
        "---\nkind: element\ntitle: Shared\n---\n",
    ),
];

#[test]
fn an_element_counts_once_with_its_nearest_capability_so_the_cells_add_up_to_the_domain() {
    let (folder, _) = held(&NESTED);
    let question = TreeFactsQuestion::Project {
        language: ReaderLanguage::En,
        slug: "shop".to_string(),
    };
    let TreeFactsReply::Project { project } = tree_facts(&FolderRows::of(&folder), question) else {
        panic!("another list was answered");
    };
    let [pay, idle] = &project.composition[..] else {
        panic!("two domains, the fullest first");
    };
    assert_eq!(
        titles(&folder, &[pay.concept, idle.concept]),
        ["Pay", "Idle"]
    );
    let held: Vec<_> = pay
        .held
        .iter()
        .map(|one| {
            let name = titles(&folder, &[one.concept]).concat();
            (name, one.elements, one.own_elements)
        })
        .collect();
    assert_eq!(held, [("Refund".into(), 4, 4), ("Settle".into(), 4, 0)]);
    assert_eq!(
        titles(&folder, &pay.held[0].direct),
        ["Card", "Shared", "Ledger"]
    );
    assert!(pay.loose.is_empty());
    let cells: u32 = pay.held.iter().map(|one| 1 + one.own_elements).sum();
    assert_eq!(cells, pay.capabilities + pay.elements);
}

const PAPERS: [(&str, &str); 6] = [
    ("b.md", "---\ntitle: Zebra\n---\n"),
    (
        "a.md",
        "---\ntitle: Apple\ndisplay_ko: \u{d558}\u{b9c8}\n---\n",
    ),
    ("guide/new.md", "# Later\n"),
    ("guide/deep/old.md", "# Deep\n"),
    ("guide.md", "# Guide\n"),
    ("\u{ac00}/note.md", "# Note\n"),
];

fn order(
    folder: &OpenFolder,
    language: ReaderLanguage,
    group: DocumentsGroup,
    sort: DocumentsSort,
) -> HashMap<Box<str>, Vec<u32>> {
    let folders = documents_tree::documents_order(&FolderRows::of(folder), language, group, sort);
    folders
        .into_iter()
        .map(|folder| (folder.path, folder.order))
        .collect()
}

/// The positions of an answer count in the rows the page holds, so the two lists must be one.
#[test]
fn an_order_counts_in_the_rows_the_folder_sent() {
    let (folder, sent) = held(&PAPERS);
    let mut rows: HashMap<String, Vec<String>> = HashMap::new();
    for message in sent {
        if let FolderEvent::Rows(part) | FolderEvent::Changed(part) = message.event {
            for splice in part.rows.tree {
                let list = rows.entry(splice.key.to_string()).or_default();
                let paths = splice.rows.iter().map(|row| row.path.to_string());
                let at = splice.position as usize;
                list.splice(at..at + splice.removed as usize, paths);
            }
        }
    }
    assert_eq!(documents_tree::own_order(&FolderRows::of(&folder)), rows);
    assert_eq!(rows[""], ["\u{ac00}", "a", "b", "guide"]);
}

#[test]
fn rows_come_by_the_name_shown_or_the_newest_note_and_only_moved_folders_are_named() {
    let (folder, _) = held(&PAPERS);
    let by_name = |language, group| order(&folder, language, group, DocumentsSort::Name);
    assert_eq!(
        by_name(ReaderLanguage::En, DocumentsGroup::Folders),
        HashMap::from([("".into(), vec![0, 1, 3, 2])])
    );
    assert_eq!(
        by_name(ReaderLanguage::Ko, DocumentsGroup::Docs),
        HashMap::from([("".into(), vec![1, 3, 2, 0]), ("guide".into(), vec![1, 0])])
    );
    assert_eq!(
        order(
            &folder,
            ReaderLanguage::En,
            DocumentsGroup::Folders,
            DocumentsSort::Recent
        ),
        HashMap::from([("".into(), vec![0, 3, 1, 2])])
    );
}
